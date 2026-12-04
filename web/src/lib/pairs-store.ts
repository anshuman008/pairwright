// Client-side record of which Phoenix positions belong to which pair.
// Phoenix nets positions per market, so a "pair" is our bookkeeping on top.
import type { Side } from "./phoenix/pair";

export interface PairLeg {
  symbol: string;
  side: Side;
  /** Unsigned base units opened for this pair. */
  units: number;
  entryPrice: number;
  /** Actual opening fee for this leg, when indexed. */
  feesUsd?: number;
  /** True when units/entryPrice come from indexed fills, false when estimated from mark. */
  confirmedFill?: boolean;
}

export interface PairRecord {
  id: string;
  createdAt: number;
  legs: PairLeg[];
  openSig: string;
  status: "open" | "closed";
  closeSig?: string;
  closedAt?: number;
  /** Entry ratio (long basket value / short basket value) at open. */
  entryRatio: number;
}

const key = (authority: string) => `phoenix-pairs:v1:${authority}`;

export function listPairs(authority: string): PairRecord[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key(authority)) ?? "[]") as PairRecord[];
  } catch {
    return [];
  }
}

function write(authority: string, pairs: PairRecord[]) {
  localStorage.setItem(key(authority), JSON.stringify(pairs));
}

export function addPair(authority: string, pair: PairRecord) {
  write(authority, [pair, ...listPairs(authority)]);
}

export function markPairClosed(authority: string, id: string, closeSig: string) {
  write(
    authority,
    listPairs(authority).map((p) => (p.id === id ? { ...p, status: "closed", closeSig, closedAt: Date.now() } : p)),
  );
}

/** Value of long legs / value of short legs at given prices (1 leg sides use the price ratio). */
export function basketRatio(legs: { symbol: string; side: Side; units: number }[], prices: Record<string, number>): number {
  const value = (side: Side) =>
    legs.filter((l) => l.side === side).reduce((s, l) => s + l.units * (prices[l.symbol] ?? 0), 0);
  const short = value("short");
  return short > 0 ? value("long") / short : 0;
}

/** Unrealized PnL of a pair at given prices. */
export function pairPnl(legs: PairLeg[], prices: Record<string, number>): number {
  return legs.reduce((s, l) => {
    const px = prices[l.symbol] ?? l.entryPrice;
    const dir = l.side === "long" ? 1 : -1;
    return s + dir * l.units * (px - l.entryPrice);
  }, 0);
}
