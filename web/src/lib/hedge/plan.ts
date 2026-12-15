// Ticket and monitoring numbers for a wallet hedge. Pure, client-safe.
import type { HedgeHolding } from "./types";

/** Days used to quote funding and to spread the round-trip fee. */
export const HOLD_DAYS = 30;

export interface HedgeQuote {
  /** USD notional of the Phoenix short. */
  notionalUsd: number;
  /** Taker fee to open and later close the short. */
  roundTripFeeUsd: number;
  /**
   * Funding the short receives over HOLD_DAYS at the trailing 7-day rate
   * (negative = the short pays). Phoenix funding: positive rate = longs pay shorts.
   */
  fundingUsd: number;
  /** Initial margin at the market's highest leverage tier. */
  marginUsd: number;
  /** Fees plus funding paid over HOLD_DAYS (negative = the hedge earns). */
  costUsd: number;
}

export function quoteHedge(
  notionalUsd: number,
  market: { takerFee: number; maxLeverage: number },
  fundingDailyRate: number,
): HedgeQuote {
  const roundTripFeeUsd = 2 * notionalUsd * market.takerFee;
  const fundingUsd = notionalUsd * fundingDailyRate * HOLD_DAYS;
  return {
    notionalUsd,
    roundTripFeeUsd,
    fundingUsd,
    marginUsd: notionalUsd / Math.max(1, market.maxLeverage),
    costUsd: roundTripFeeUsd - fundingUsd,
  };
}

/** Selling every quoted holding instead: USD lost to price impact and fees, and how much of the basket was quoted. */
export function sellAllCost(holdings: HedgeHolding[]) {
  let lostUsd = 0;
  let quotedUsd = 0;
  for (const h of holdings) {
    if (!h.sell) continue;
    quotedUsd += h.valueUsd;
    lostUsd += Math.max(0, h.valueUsd - h.sell.outUsd);
  }
  return { lostUsd, quotedUsd };
}

/** One saved hedge: the Phoenix short and the wallet basket it covers. */
export interface HedgeRecord {
  /** Matches the pair record id that tracks the Phoenix leg (openSig prefix). */
  id: string;
  createdAt: number;
  openSig: string;
  symbol: string;
  /** Short size in Phoenix base units and its entry price. */
  units: number;
  entryPrice: number;
  /** Basket beta to the hedge when opened, and the share of a full hedge chosen (0-1). */
  beta: number;
  hedgeRatio: number;
  /** Basket members and amounts at open; drift re-reads the wallet's current amounts. */
  basket: { mint: string; symbol: string; amount: number }[];
  /** Covered value at open: basket USD × hedgeRatio. */
  basketUsdAtOpen: number;
  status: "open" | "closed";
}

export interface HedgeHealth {
  basketUsd: number;
  /** basketUsd × hedgeRatio: the part of the basket this short covers. */
  coveredUsd: number;
  /** Change in coveredUsd since open (includes balance changes). */
  basketPnlUsd: number;
  shortPnlUsd: number;
  /** USD short the current basket calls for. */
  targetNotionalUsd: number;
  actualNotionalUsd: number;
  /** actual / target − 1: positive = over-hedged. */
  drift: number;
  /** Holdings from the basket that are no longer in the wallet. */
  missing: string[];
}

/** Re-size check: the short should stay at beta × hedgeRatio × the basket's current value. */
export function hedgeHealth(
  record: HedgeRecord,
  current: Record<string, { amount: number; priceUsd: number | null }>,
  mark: number,
): HedgeHealth {
  let basketUsd = 0;
  const missing: string[] = [];
  for (const m of record.basket) {
    const c = current[m.mint];
    if (!c || c.amount <= 0) missing.push(m.symbol);
    else basketUsd += c.amount * (c.priceUsd ?? 0);
  }
  const coveredUsd = basketUsd * record.hedgeRatio;
  const targetNotionalUsd = record.beta * coveredUsd;
  const actualNotionalUsd = record.units * mark;
  return {
    basketUsd,
    coveredUsd,
    basketPnlUsd: coveredUsd - record.basketUsdAtOpen,
    shortPnlUsd: record.units * (record.entryPrice - mark),
    targetNotionalUsd,
    actualNotionalUsd,
    drift: targetNotionalUsd > 0 ? actualNotionalUsd / targetNotionalUsd - 1 : 0,
    missing,
  };
}

const key = (authority: string) => `pairwright:wallet-hedges:v1:${authority}`;
export const HEDGES_EVENT = "pairwright:wallet-hedges-changed";

export function listHedges(authority: string): HedgeRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key(authority)) ?? "[]");
    return Array.isArray(parsed) ? (parsed as HedgeRecord[]) : [];
  } catch {
    return [];
  }
}

function write(authority: string, records: HedgeRecord[]) {
  localStorage.setItem(key(authority), JSON.stringify(records));
  window.dispatchEvent(new Event(HEDGES_EVENT));
}

export function addHedge(authority: string, record: HedgeRecord) {
  write(authority, [record, ...listHedges(authority).filter((r) => r.id !== record.id)]);
}

export function markHedgeClosed(authority: string, id: string) {
  write(
    authority,
    listHedges(authority).map((r) => (r.id === id ? { ...r, status: "closed" } : r)),
  );
}
