// Read-only: simulate an open for a public authority (no key, sigVerify off). Prints raw failure logs.
//   APP_ORIGIN=http://localhost:3100 npx tsx scripts/sim-legs.mts <authority> SYM:long:usd SYM:short:usd ... [--deposit usd]
//   --deposit prepends a wallet USDC → Phoenix deposit to the same transaction.
import { Connection, PublicKey } from "@solana/web3.js";
import { loadAccount } from "../src/lib/phoenix/account";
import { rpcEndpoint } from "../src/lib/phoenix/client";
import { getMarks, loadMarkets } from "../src/lib/phoenix/markets";
import { buildOpenIxs, buildTx, depositIxs, resolveLegs, simulate, txBytes, type Side } from "../src/lib/phoenix/pair";
import { phoenixLookupTables } from "../src/lib/phoenix/carry";

const args = process.argv.slice(2);
const di = args.indexOf("--deposit");
const depositUsd = di >= 0 ? Number(args[di + 1]) : 0;
if (di >= 0) args.splice(di, 2);
const [authority, ...specs] = args;
const conn = new Connection(rpcEndpoint(), "confirmed");
const markets = Object.fromEntries((await loadMarkets()).map((m) => [m.symbol, m]));
const acct = await loadAccount(authority);
console.log(`account ${acct.state} collateral=$${acct.collateralUsd.toFixed(2)} eff=$${acct.effectiveCollateralUsd.toFixed(2)} withdrawable=$${acct.withdrawableUsd.toFixed(2)} positions=${acct.positions.map((p) => `${p.symbol} ${p.units}`).join(",") || "none"}`);
const inputs = specs.map((s) => { const [symbol, side, usd] = s.split(":"); return { symbol, side: side as Side, usd: Number(usd) }; });
for (const l of inputs) { const m = markets[l.symbol]; console.log(`  ${l.symbol}: status=${m?.status} afterHours=${m?.isAfterHours} band=${m?.afterHoursBand} maxLev=${m?.maxLeverage} lotDec=${m?.baseLotsDecimals}`); }
const marks = await getMarks(inputs.map((l) => l.symbol));
const legs = resolveLegs(inputs, marks, markets);
console.log("legs:", legs.map((l) => `${l.side} ${l.units} ${l.symbol} @${l.mark} lim ${l.limitPrice.toFixed(4)} ($${l.notional.toFixed(2)})`).join(" | "));
const legIxs = await buildOpenIxs(authority, legs);
const pre = depositUsd > 0 ? await depositIxs(authority, BigInt(Math.round(depositUsd * 1e6))) : [];
const { tx } = await buildTx(conn, new PublicKey(authority), legIxs, { lookupTables: await phoenixLookupTables(conn), pre });
console.log(`bytes=${txBytes(tx)} / 1232  (deposit $${depositUsd}: ${pre.length} ixs)`);
const sim = await simulate(conn, tx, pre.length);
console.log(`ok=${sim.ok} failedLeg=${sim.failedLeg} reason="${sim.reason}" CU=${sim.unitsConsumed}`);
if (!sim.ok) console.log(sim.logs.filter((l) => !/invoke \[|success$|consumed/.test(l)).slice(-25).join("\n"));
process.exit(0);
