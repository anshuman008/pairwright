// Hedge Health: is an open carry still hedged, and how close is its Phoenix
// short to liquidation? Pure math plus a one-transaction fix.
//
// The spot sits in the wallet, so Phoenix can't see it: when the price rises
// the spot gains in the wallet while the short loses margin on Phoenix. A carry
// can be perfectly hedged in USD and still be liquidated on Phoenix.
import { Connection, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { phoenixLookupTables } from "./carry";
import type { MarketInfo } from "./markets";
import { buildTx, DEFAULT_SLIPPAGE, floorTo, marketOrderIx } from "./pair";

/** Drift beyond this fraction of the spot is worth fixing. */
export const DRIFT_ACT = 0.03;
export const DRIFT_WATCH = 0.01;
/** Distance from mark to liquidation price we consider safe / dangerous. */
export const LIQ_SAFE = 0.3;
export const LIQ_DANGER = 0.15;

export type HealthLevel = "ok" | "watch" | "act";

export interface HedgeInput {
  /** Spot held, expressed in the perp's base units (JitoSOL × stake-pool rate → SOL). */
  spotUnits: number;
  /** Current short on Phoenix, positive base units. */
  shortUnits: number;
  mark: number;
  market: Pick<MarketInfo, "baseLotsDecimals" | "maxLeverage" | "takerFee">;
  /** Cross-account equity and maintenance requirement from Phoenix. */
  effectiveCollateralUsd: number;
  maintenanceMarginUsd: number;
  /** Notional of every open position on the account, for the maintenance ratio. */
  accountNotionalUsd: number;
  /** Funding fraction per day; > 0 means the short receives. */
  fundingDailyRate: number | null;
}

export interface HedgeHealth {
  level: HealthLevel;
  reasons: string[];
  /** short / spot; 1 = fully hedged. */
  hedgeRatio: number;
  /** (short − spot) / spot; > 0 over-hedged, < 0 under-hedged. */
  drift: number;
  driftUsd: number;
  /** Signed base units to trade to re-hedge: > 0 add to the short (sell), < 0 buy back. 0 = leave it. */
  adjustUnits: number;
  /** Approximate maintenance ratio used (fraction of notional). */
  maintenanceRatio: number;
  maintenanceRatioSource: "account" | "assumed";
  /** Mark at which Phoenix would liquidate, holding other positions fixed. */
  liquidationPrice: number | null;
  /** liquidationPrice / mark − 1. */
  liquidationDistance: number | null;
  /** Collateral to add on Phoenix so liquidation is at least LIQ_SAFE away. */
  topUpUsd: number;
  /** $/day the short earns (negative = pays) at the current rate. */
  fundingUsdPerDay: number | null;
}

export function assessHedge(i: HedgeInput): HedgeHealth {
  const reasons: string[] = [];
  let level: HealthLevel = "ok";
  const raise = (to: HealthLevel, why: string) => {
    reasons.push(why);
    if (to === "act" || (to === "watch" && level === "ok")) level = to;
  };

  const hedgeRatio = i.spotUnits > 0 ? i.shortUnits / i.spotUnits : 0;
  const drift = i.spotUnits > 0 ? hedgeRatio - 1 : 0;
  const driftUsd = (i.shortUnits - i.spotUnits) * i.mark;
  const lot = 10 ** -i.market.baseLotsDecimals;
  const rawAdjust = i.spotUnits - i.shortUnits;
  const adjustUnits =
    Math.abs(drift) >= DRIFT_WATCH && Math.abs(rawAdjust) >= lot
      ? Math.sign(rawAdjust) * floorTo(Math.abs(rawAdjust), i.market.baseLotsDecimals)
      : 0;
  if (i.shortUnits <= 0) raise("act", "No short on Phoenix: the spot is fully exposed to price moves.");
  else if (i.spotUnits <= 0) raise("act", "No spot in the wallet: the short is a naked directional bet.");
  else if (Math.abs(drift) >= DRIFT_ACT)
    raise("act", `Hedge is ${drift > 0 ? "over" : "under"}-sized by ${(Math.abs(drift) * 100).toFixed(1)}%.`);
  else if (Math.abs(drift) >= DRIFT_WATCH)
    raise("watch", `Hedge drifted ${(Math.abs(drift) * 100).toFixed(1)}% from the spot.`);

  // Maintenance ratio: observed from the account when it has positions, else half the initial margin.
  const observed = i.accountNotionalUsd > 0 ? i.maintenanceMarginUsd / i.accountNotionalUsd : 0;
  const maintenanceRatio = observed > 0 ? observed : 1 / (2 * i.market.maxLeverage);
  const maintenanceRatioSource = observed > 0 ? "account" : "assumed";

  // Short of u at mark p0 in a cross account, other positions held fixed:
  // equity(p) = C + u(p0 − p); liquidation when equity(p) = MMother + m·u·p.
  const u = i.shortUnits;
  let liquidationPrice: number | null = null;
  let liquidationDistance: number | null = null;
  let topUpUsd = 0;
  if (u > 0 && i.mark > 0) {
    const mmOther = Math.max(0, i.maintenanceMarginUsd - maintenanceRatio * u * i.mark);
    liquidationPrice = (i.effectiveCollateralUsd + u * i.mark - mmOther) / (u * (1 + maintenanceRatio));
    liquidationDistance = liquidationPrice / i.mark - 1;
    const needed = u * (1 + maintenanceRatio) * i.mark * (1 + LIQ_SAFE) - u * i.mark + mmOther;
    topUpUsd = Math.max(0, needed - i.effectiveCollateralUsd);
    if (liquidationDistance <= LIQ_DANGER)
      raise("act", `Liquidation is ${(liquidationDistance * 100).toFixed(1)}% above the mark. Add collateral or shrink the position.`);
    else if (liquidationDistance <= LIQ_SAFE)
      raise("watch", `Liquidation is ${(liquidationDistance * 100).toFixed(1)}% above the mark.`);
  }

  const fundingUsdPerDay = i.fundingDailyRate === null ? null : u * i.mark * i.fundingDailyRate;
  if (fundingUsdPerDay !== null && fundingUsdPerDay < 0)
    raise("watch", `Funding flipped: the short pays about $${Math.abs(fundingUsdPerDay).toFixed(2)}/day at the current rate.`);

  return {
    level,
    reasons,
    hedgeRatio,
    drift,
    driftUsd,
    adjustUnits,
    maintenanceRatio,
    maintenanceRatioSource,
    liquidationPrice,
    liquidationDistance,
    topUpUsd,
    fundingUsdPerDay,
  };
}

export interface HedgeAdjustPlan {
  tx: VersionedTransaction;
  lastValidBlockHeight: number;
  symbol: string;
  /** Signed: > 0 sells more (adds to the short), < 0 buys back (reduce-only). */
  units: number;
  limitPrice: number;
  feeUsd: number;
}

/**
 * One Phoenix order that re-sizes the short to the spot. Buying back is
 * reduce-only, so it can never flip the position long.
 */
export async function planHedgeAdjust(
  connection: Connection,
  args: { authority: string; symbol: string; units: number; mark: number; market: MarketInfo; slippage?: number },
): Promise<HedgeAdjustPlan> {
  if (args.units === 0) throw new Error("Hedge is already sized to the spot.");
  const slippage = args.slippage ?? DEFAULT_SLIPPAGE;
  const addShort = args.units > 0;
  const size = Math.abs(args.units);
  const limitPrice = addShort ? args.mark * (1 - slippage) : args.mark * (1 + slippage);
  const ix = await marketOrderIx(
    args.authority, args.symbol, !addShort, size, args.market.baseLotsDecimals, limitPrice, !addShort,
  );
  const { tx, lastValidBlockHeight } = await buildTx(connection, new PublicKey(args.authority), [ix], {
    lookupTables: await phoenixLookupTables(connection),
  });
  return { tx, lastValidBlockHeight, symbol: args.symbol, units: args.units, limitPrice, feeUsd: size * args.mark * args.market.takerFee };
}
