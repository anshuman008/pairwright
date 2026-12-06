// LIVE carry round trip: open (buy spot + short perp in one tx), read Hedge
// Health on the real position, then close (sell spot + reduce-only buyback).
// SENDS REAL TRANSACTIONS signed by PHOENIX_PRIVATE_KEY (never printed).
//   APP_ORIGIN=http://localhost:3100 PHOENIX_PRIVATE_KEY=... npx tsx scripts/carry-live.mts <PERP> <usd> [--rebalance 0.4]
// --rebalance f also runs a margin rebalance (sell f of the spot, buy back f of
// the short, deposit the USDC on Phoenix) before closing what is left.
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { USDC_MINT } from "../src/lib/jupiter";
import { loadAccount } from "../src/lib/phoenix/account";
import { rpcEndpoint } from "../src/lib/phoenix/client";
import { CARRY_ASSETS, planCarryClose, planCarryOpen, type CarryPlan } from "../src/lib/phoenix/carry";
import { carryAssetFor, SPOT_MARKETS } from "../src/lib/phoenix/carry-scanner";
import { assessHedge } from "../src/lib/phoenix/hedge-health";
import { getMark, loadMarkets, loadMarketStats } from "../src/lib/phoenix/markets";
import { planMarginRebalance } from "../src/lib/phoenix/rebalance";
import { confirm, simulate, solscanTx } from "../src/lib/phoenix/pair";

const [perp, usdArg] = process.argv.slice(2);
const usd = Number(usdArg);
if (!perp || !(usd > 0 && usd <= 10)) throw new Error("usage: <PERP> <usd <= 10>");
const kp = Keypair.fromSecretKey(bs58.decode(process.env.PHOENIX_PRIVATE_KEY!));
const authority = kp.publicKey.toBase58();
const conn = new Connection(rpcEndpoint(), "confirmed");
const asset = CARRY_ASSETS.find((a) => a.perp === perp) ?? carryAssetFor(SPOT_MARKETS.find((m) => m.perp === perp)!);
const market = Object.fromEntries((await loadMarkets()).map((m) => [m.symbol, m]))[perp];

const tokenRaw = async (mint: string) => {
  const { value } = await conn.getParsedTokenAccountsByOwner(kp.publicKey, { mint: new PublicKey(mint) });
  return value.reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount as string), BigInt(0));
};
async function send(label: string, plan: Pick<CarryPlan, "tx" | "lastValidBlockHeight" | "bytes"> & { swap?: { route: string }; route?: string }) {
  const sim = await simulate(conn, plan.tx);
  if (!sim.ok) throw new Error(`${label} simulation failed: ${sim.reason}`);
  plan.tx.sign([kp]);
  const sig = await conn.sendRawTransaction(plan.tx.serialize(), { skipPreflight: true });
  await confirm(conn, sig, plan.lastValidBlockHeight);
  console.log(`${label} confirmed: ${plan.bytes} bytes, ${plan.swap?.route ?? plan.route} | ${solscanTx(sig)}`);
  return sig;
}

const before = { usdc: await tokenRaw(USDC_MINT), sol: await conn.getBalance(kp.publicKey), acct: await loadAccount(authority) };
if (before.acct.positions.some((p) => p.symbol === perp)) throw new Error(`already have a ${perp} position`);
console.log(`start: wallet $${Number(before.usdc) / 1e6} USDC, ${before.sol / 1e9} SOL, Phoenix $${before.acct.effectiveCollateralUsd.toFixed(4)}`);

// 1. open
const open = await planCarryOpen(conn, asset, { authority, market, perpMark: await getMark(perp), usd });
console.log(`open plan: buy ~${Number(open.swap.outAmount) / 10 ** asset.spotDecimals} ${asset.label}, short ${open.short.units} ${perp} @${open.short.mark}`);
const spotBefore = await tokenRaw(asset.spotMint);
await send("OPEN", open);
await new Promise((r) => setTimeout(r, 4000));

// 2. hedge health on the live position
const spotHeld = (await tokenRaw(asset.spotMint)) - spotBefore;
const acct = await loadAccount(authority);
const stats = (await loadMarketStats())[perp];
const pos = acct.positions.find((p) => p.symbol === perp);
const sellQuote = await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${asset.spotMint}&outputMint=${USDC_MINT}&amount=${spotHeld}&slippageBps=50`).then((r) => r.json());
const spotUnits = Number(sellQuote.outAmount) / 1e6 / stats.mark;
const health = assessHedge({
  spotUnits, shortUnits: pos && pos.units < 0 ? -pos.units : 0, mark: stats.mark, market,
  effectiveCollateralUsd: acct.effectiveCollateralUsd, maintenanceMarginUsd: acct.maintenanceMarginUsd,
  accountNotionalUsd: acct.positions.reduce((s, p) => s + Math.abs(p.units) * stats.mark, 0),
  fundingDailyRate: stats.fundingDailyRate,
});
console.log(`HEALTH: ${health.level} | spot ${spotHeld} raw (~${spotUnits.toFixed(4)} ${perp}), short ${pos?.units} | drift ${(health.drift * 100).toFixed(2)}% | liq ${health.liquidationPrice?.toFixed(2)} (${((health.liquidationDistance ?? 0) * 100).toFixed(0)}% away, mm ratio ${health.maintenanceRatio.toFixed(4)} ${health.maintenanceRatioSource}) | funding $${health.fundingUsdPerDay?.toFixed(4)}/day | ${health.reasons.join(" ")}`);

// 2b. optional margin rebalance: shrink both legs by f and deposit the USDC on Phoenix
let spotLeft = spotHeld;
let shortLeft = pos ? -pos.units : 0;
const rebalanceAt = process.argv.indexOf("--rebalance");
if (rebalanceAt > 0) {
  const fraction = Number(process.argv[rebalanceAt + 1]);
  if (!(fraction > 0 && fraction < 1)) throw new Error("--rebalance needs a fraction between 0 and 1");
  const rb = await planMarginRebalance(conn, asset, {
    authority, spotAmount: spotHeld, fraction,
    health: {
      spotUnits, shortUnits: shortLeft, mark: stats.mark, market,
      effectiveCollateralUsd: acct.effectiveCollateralUsd, maintenanceMarginUsd: acct.maintenanceMarginUsd,
      accountNotionalUsd: shortLeft * stats.mark, fundingDailyRate: stats.fundingDailyRate, spotSaleUsd: Number(sellQuote.outAmount) / 1e6,
    },
  });
  console.log(`REBALANCE plan: sell ${rb.sellAmount} raw, buy back ${rb.buyUnits} ${perp}, deposit ${Number(rb.depositAmount) / 1e6} USDC | liq ${((rb.before.liquidationDistance ?? 0) * 100).toFixed(0)}% -> ${((rb.after.liquidationDistance ?? 0) * 100).toFixed(0)}%`);
  const collateralBefore = acct.effectiveCollateralUsd;
  await send("REBALANCE", rb);
  await new Promise((r) => setTimeout(r, 4000));
  const mid = await loadAccount(authority);
  const midPos = mid.positions.find((p) => p.symbol === perp);
  spotLeft = (await tokenRaw(asset.spotMint)) - spotBefore;
  shortLeft = midPos ? -midPos.units : 0;
  console.log(`after rebalance: Phoenix collateral ${collateralBefore.toFixed(4)} -> ${mid.effectiveCollateralUsd.toFixed(4)}, short ${shortLeft} ${perp}, spot ${spotLeft} raw`);
}

// 3. close
const close = await planCarryClose(conn, asset, {
  authority, market, perpMark: await getMark(perp), spotAmount: spotLeft, shortUnits: shortLeft,
});
await send("CLOSE", close);
await new Promise((r) => setTimeout(r, 4000));

const after = { usdc: await tokenRaw(USDC_MINT), sol: await conn.getBalance(kp.publicKey), acct: await loadAccount(authority) };
const spotResidual = (await tokenRaw(asset.spotMint)) - spotBefore;
const dWallet = (Number(after.usdc) - Number(before.usdc)) / 1e6;
const dPhoenix = after.acct.effectiveCollateralUsd - before.acct.effectiveCollateralUsd;
console.log(`end: wallet USDC ${dWallet >= 0 ? "+" : ""}${dWallet.toFixed(4)}, Phoenix ${dPhoenix >= 0 ? "+" : ""}${dPhoenix.toFixed(4)}, SOL fees ${((before.sol - after.sol) / 1e9).toFixed(6)}, leftover spot ${spotResidual} raw, positions ${after.acct.positions.map((p) => `${p.symbol} ${p.units}`).join(",") || "none"}`);
console.log(`round trip cost: $${(-(dWallet + dPhoenix)).toFixed(4)} + ${((before.sol - after.sol) / 1e9).toFixed(6)} SOL`);
process.exit(0);
