// Margin rebalance for an open carry, in ONE transaction:
//   1. sell a fraction f of the wallet's spot for USDC (Jupiter),
//   2. buy back the same fraction of the Phoenix short (reduce-only),
//   3. deposit the swap's guaranteed USDC output into the Phoenix account.
// Both legs shrink by the same fraction, so the hedge stays neutral, while the
// short needs less margin and the account gains collateral. This turns the
// spot's wallet-side gains into Phoenix margin before the short is liquidated.
import type { Connection, VersionedTransaction } from "@solana/web3.js";
import { planSwap, USDC_MINT } from "../jupiter";
import { fitSwapTx, phoenixLookupTables, type CarryAsset } from "./carry";
import { assessHedge, LIQ_SAFE, type HedgeHealth, type HedgeInput } from "./hedge-health";
import { DEFAULT_SLIPPAGE, depositIxs, floorTo, marketOrderIx } from "./pair";

/** Rebalance to a buffer a little above the "safe" line so it doesn't re-trigger at once. */
export const REBALANCE_TARGET = LIQ_SAFE + 0.05;

export interface RebalanceInput extends HedgeInput {
  /** USDC (USD) the wallet would receive selling ALL of its spot now. */
  spotSaleUsd: number;
}

/**
 * Fraction f of both legs to unwind so the liquidation price sits `target`
 * above the mark, using Hedge Health's model. With u short at p0, maintenance
 * ratio m, other maintenance MMo and collateral C, the requirement is
 *   C + f·S − f·u·p0·τ + u(1−f)p0 − MMo ≥ u(1−f)(1+m)p0(1+target)
 * which is linear in f. Returns 0 if already safe, > 1 if even a full unwind
 * isn't enough (close the carry instead), null without a short.
 */
export function rebalanceFraction(i: RebalanceInput, target = REBALANCE_TARGET): number | null {
  const u = i.shortUnits;
  const p = i.mark;
  if (u <= 0 || p <= 0) return null;
  const m = assessHedge(i).maintenanceRatio;
  const mmOther = Math.max(0, i.maintenanceMarginUsd - m * u * p);
  const required = u * p * ((1 + m) * (1 + target) - 1);
  const deficit = required + mmOther - i.effectiveCollateralUsd;
  if (deficit <= 0) return 0;
  const perUnitOfF = i.spotSaleUsd - u * p * i.market.takerFee + required;
  return perUnitOfF > 0 ? deficit / perUnitOfF : Infinity;
}

/** Hedge Health after unwinding `sellFraction` of the spot and `buyUnits` of the short and depositing `depositUsd`. */
export function healthAfterRebalance(
  i: RebalanceInput,
  sellFraction: number,
  buyUnits: number,
  depositUsd: number,
): HedgeHealth {
  const m = assessHedge(i).maintenanceRatio;
  const freed = buyUnits * i.mark;
  return assessHedge({
    ...i,
    spotUnits: i.spotUnits * (1 - sellFraction),
    shortUnits: i.shortUnits - buyUnits,
    effectiveCollateralUsd: i.effectiveCollateralUsd + depositUsd - freed * i.market.takerFee,
    maintenanceMarginUsd: Math.max(0, i.maintenanceMarginUsd - m * freed),
    accountNotionalUsd: Math.max(0, i.accountNotionalUsd - freed),
  });
}

export interface RebalancePlan {
  tx: VersionedTransaction;
  lastValidBlockHeight: number;
  bytes: number;
  /** Fraction of both legs unwound. */
  fraction: number;
  /** Raw spot units sold. */
  sellAmount: bigint;
  /** Short base units bought back (reduce-only). */
  buyUnits: number;
  limitPrice: number;
  /** Raw USDC deposited: the swap's minimum output, so the deposit can't fail on balance. */
  depositAmount: bigint;
  /** Quoted USDC out (≥ deposit; any excess stays in the wallet). */
  quotedUsdc: bigint;
  route: string;
  priceImpact: number;
  feeUsd: number;
  before: HedgeHealth;
  after: HedgeHealth;
}

export class RebalanceNotNeeded extends Error {}

export async function planMarginRebalance(
  connection: Connection,
  asset: CarryAsset,
  args: {
    authority: string;
    health: RebalanceInput;
    /** Raw spot units held for this carry. */
    spotAmount: bigint;
    target?: number;
    /** Unwind exactly this fraction instead of solving for `target` (manual or test use). */
    fraction?: number;
    slippage?: number;
  },
): Promise<RebalancePlan> {
  const { health: i, authority } = args;
  const decimals = i.market.baseLotsDecimals;
  const fraction = args.fraction ?? rebalanceFraction(i, args.target);
  if (fraction === null) throw new Error("There is no short to rebalance.");
  if (fraction === 0) throw new RebalanceNotNeeded("The liquidation buffer is already above the target.");
  if (fraction >= 1)
    throw new Error("Selling all of the spot would not restore the buffer. Close the carry or add collateral on Phoenix.");

  // Round the buyback up to a lot, then sell the matching share of spot.
  const lot = 10 ** -decimals;
  const buyUnits = Math.min(i.shortUnits, floorTo(i.shortUnits * fraction + lot * 0.999999, decimals));
  const applied = buyUnits / i.shortUnits;
  const sellAmount = (args.spotAmount * BigInt(Math.round(applied * 1e6))) / BigInt(1e6);
  if (buyUnits <= 0 || sellAmount <= BigInt(0)) throw new Error("The rebalance rounds to zero at this size.");

  const slippage = args.slippage ?? DEFAULT_SLIPPAGE;
  const limitPrice = i.mark * (1 + slippage);
  const buyIx = await marketOrderIx(authority, asset.perp, true, buyUnits, decimals, limitPrice, true);
  const fitted = await fitSwapTx(
    connection,
    authority,
    await phoenixLookupTables(connection),
    (maxAccounts) =>
      planSwap(connection, {
        inputMint: asset.spotMint, outputMint: USDC_MINT, amount: sellAmount, user: authority,
        slippageBps: Math.round(slippage * 10_000), maxAccounts,
      }),
    async (swap) => [buyIx, ...(await depositIxs(authority, BigInt(swap.quote.otherAmountThreshold)))],
  );
  const depositAmount = BigInt(fitted.swap.quote.otherAmountThreshold);
  return {
    tx: fitted.tx,
    lastValidBlockHeight: fitted.lastValidBlockHeight,
    bytes: fitted.bytes,
    fraction: applied,
    sellAmount,
    buyUnits,
    limitPrice,
    depositAmount,
    quotedUsdc: BigInt(fitted.swap.quote.outAmount),
    route: fitted.swap.route,
    priceImpact: fitted.swap.priceImpact,
    feeUsd: buyUnits * i.mark * i.market.takerFee,
    before: assessHedge(i),
    after: healthAfterRebalance(i, applied, buyUnits, Number(depositAmount) / 1e6),
  };
}

