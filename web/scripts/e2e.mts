// End-to-end check of src/lib against a running dev server (uses its proxies).
//   APP_ORIGIN=http://localhost:3100 npx tsx scripts/e2e.mts            # simulate only
//   APP_ORIGIN=http://localhost:3100 npx tsx scripts/e2e.mts --live     # open + close for real (~$24)
// Needs PHOENIX_PRIVATE_KEY in env (see ../.env). Never prints the key.
import { Connection, Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { fetchFills, loadAccount } from "../src/lib/phoenix/account";
import { rpcEndpoint } from "../src/lib/phoenix/client";
import { getMarks, loadMarkets } from "../src/lib/phoenix/markets";
import { buildCloseIxs, buildOpenIxs, buildTx, confirm, resolveLegs, simulate, solscanTx } from "../src/lib/phoenix/pair";

const live = process.argv.includes("--live");
const kp = Keypair.fromSecretKey(bs58.decode(process.env.PHOENIX_PRIVATE_KEY!));
const authority = kp.publicKey.toBase58();
const conn = new Connection(rpcEndpoint(), "confirmed");

const markets = Object.fromEntries((await loadMarkets()).map((m) => [m.symbol, m]));
console.log(`markets: ${Object.keys(markets).length}  authority: ${authority}`);
const acct = await loadAccount(authority);
console.log(`account: ${acct.state} canTrade=${acct.canTrade} collateral=$${acct.collateralUsd.toFixed(2)} positions=${acct.positions.length}`);

const inputs = [
  { symbol: "SOL", side: "long" as const, usd: 12 },
  { symbol: "ETH", side: "short" as const, usd: 12 },
];
const marks = await getMarks(inputs.map((l) => l.symbol));

// 1. happy path simulation
const legs = resolveLegs(inputs, marks, markets);
const { tx, lastValidBlockHeight } = await buildTx(conn, kp.publicKey, await buildOpenIxs(authority, legs));
const sim = await simulate(conn, tx);
console.log(`sim open: ok=${sim.ok} CU=${sim.unitsConsumed} legs=${legs.map((l) => `${l.side} ${l.units} ${l.symbol}`).join(" / ")}`);

// 2. forced failure: second leg's limit is 50% through the market -> must revert everything
const bad = resolveLegs(inputs, marks, markets);
bad[1] = { ...bad[1], limitPrice: bad[1].mark * 1.5 }; // short that only sells at +50%
const badTx = await buildTx(conn, kp.publicKey, await buildOpenIxs(authority, bad));
const badSim = await simulate(conn, badTx.tx);
console.log(`sim forced-fail: ok=${badSim.ok} failedLeg=${badSim.failedLeg} reason="${badSim.reason}"`);

if (!live) process.exit(0);

// 3. live open
tx.sign([kp]);
const openSig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
await confirm(conn, openSig, lastValidBlockHeight);
console.log(`OPEN confirmed ${solscanTx(openSig)}`);
const fills = await fetchFills(authority, openSig);
console.log("fills:", fills.map((f) => `${f.symbol} ${f.units} @${f.price.toFixed(4)} fee $${f.feesUsd.toFixed(4)}`).join(" | "));

// 4. live close (reduce-only) using fresh positions
const after = await loadAccount(authority);
const closeMarks = await getMarks(inputs.map((l) => l.symbol));
const closeLegs = after.positions
  .filter((p) => inputs.some((l) => l.symbol === p.symbol))
  .map((p) => ({ symbol: p.symbol, units: p.units, mark: closeMarks[p.symbol], decimals: markets[p.symbol].baseLotsDecimals }));
const closeTx = await buildTx(conn, kp.publicKey, await buildCloseIxs(authority, closeLegs));
const closeSim = await simulate(conn, closeTx.tx);
if (!closeSim.ok) throw new Error(`close sim failed: ${closeSim.reason}`);
closeTx.tx.sign([kp]);
const closeSig = await conn.sendRawTransaction(closeTx.tx.serialize(), { skipPreflight: true });
await confirm(conn, closeSig, closeTx.lastValidBlockHeight);
console.log(`CLOSE confirmed ${solscanTx(closeSig)}`);
const closeFills = await fetchFills(authority, closeSig);
console.log("close fills:", closeFills.map((f) => `${f.symbol} ${f.units} @${f.price.toFixed(4)} pnl $${f.realizedPnlUsd.toFixed(4)}`).join(" | "));
const final = await loadAccount(authority);
console.log(`final: collateral=$${final.collateralUsd.toFixed(4)} positions=${final.positions.length}`);
process.exit(0);
