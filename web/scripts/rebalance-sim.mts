// Read-only: plan a margin rebalance for a synthetic carry (size check), and
// simulate the Phoenix deposit instructions on their own for a real wallet.
//   APP_ORIGIN=http://localhost:3100 npx tsx scripts/rebalance-sim.mts <authority> <PERP> [usd]
import { Connection, PublicKey } from "@solana/web3.js";
import { quoteSwap, USDC_MINT } from "../src/lib/jupiter";
import { rpcEndpoint } from "../src/lib/phoenix/client";
import { CARRY_ASSETS } from "../src/lib/phoenix/carry";
import { carryAssetFor, spotMarketFor } from "../src/lib/phoenix/carry-scanner";
import { getMark, loadMarkets } from "../src/lib/phoenix/markets";
import { buildTx, depositIxs, simulate } from "../src/lib/phoenix/pair";
import { planMarginRebalance, rebalanceFraction } from "../src/lib/phoenix/rebalance";

const [authority, perp, usdArg] = process.argv.slice(2);
const usd = Number(usdArg ?? 100);
const conn = new Connection(rpcEndpoint(), "confirmed");
const asset = CARRY_ASSETS.find((a) => a.perp === perp) ?? carryAssetFor(spotMarketFor(perp)!);
const market = (await loadMarkets()).find((m) => m.symbol === perp)!;
const mark = await getMark(perp);

// Synthetic carry after a ~25% rally: spot worth 1.25x, short underwater, thin collateral.
const buy = await quoteSwap({ inputMint: USDC_MINT, outputMint: asset.spotMint, amount: BigInt(usd * 1e6), slippageBps: 100, maxAccounts: 40 });
const spotAmount = BigInt(buy.outAmount);
const sell = await quoteSwap({ inputMint: asset.spotMint, outputMint: USDC_MINT, amount: spotAmount, slippageBps: 100, maxAccounts: 40 });
const shortUnits = Math.floor((usd / mark) * 10 ** market.baseLotsDecimals) / 10 ** market.baseLotsDecimals;
const health = {
  spotUnits: Number(sell.outAmount) / 1e6 / mark, shortUnits, mark, market,
  effectiveCollateralUsd: usd * 0.12, maintenanceMarginUsd: usd / (2 * market.maxLeverage),
  accountNotionalUsd: shortUnits * mark, fundingDailyRate: 0, spotSaleUsd: Number(sell.outAmount) / 1e6,
};
console.log(`fraction needed: ${rebalanceFraction(health)?.toFixed(4)}`);
const plan = await planMarginRebalance(conn, asset, { authority, health, spotAmount });
console.log(
  `PLAN ${asset.label}/${perp}: ${plan.bytes} bytes via ${plan.route} | sell ${plan.sellAmount} raw (${(plan.fraction * 100).toFixed(1)}%), ` +
  `buy back ${plan.buyUnits} ${perp}, deposit $${Number(plan.depositAmount) / 1e6} | liq distance ` +
  `${((plan.before.liquidationDistance ?? 0) * 100).toFixed(1)}% -> ${((plan.after.liquidationDistance ?? 0) * 100).toFixed(1)}%, drift after ${(plan.after.drift * 100).toFixed(2)}%`,
);

// The deposit leg on its own against the real wallet (needs ≥ $1 USDC in it).
const { tx } = await buildTx(conn, new PublicKey(authority), await depositIxs(authority, BigInt(1_000_000)));
const sim = await simulate(conn, tx);
console.log(`DEPOSIT $1 sim: ${sim.ok ? "OK" : "FAIL " + sim.reason} CU ${sim.unitsConsumed}`);
if (!sim.ok) console.log(sim.logs.slice(-12).join("\n"));
process.exit(0);
