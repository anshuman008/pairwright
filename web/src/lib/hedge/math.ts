// Hedge statistics on daily closes. Pure functions, no I/O.
//
// Returns are simple daily returns, so a short of `beta × value` dollars on the
// hedge perp offsets `beta × hedge return` of the holding's daily move. A hedge
// is always judged out of sample: beta is fitted on one window and scored on
// the following window it never saw.

export const DAY = 86_400;

/** Close price keyed by UTC midnight (unix seconds). */
export type Prices = Map<number, number>;

export function toPrices(bars: { t: number; close: number }[]): Prices {
  return new Map(bars.filter((b) => b.close > 0).map((b) => [b.t, b.close]));
}

export interface ReturnRow {
  t: number;
  /** Holding's return over the day ending at t. */
  x: number;
  /** Hedge asset's return over the same day. */
  h: number;
}

/** Same-day returns of two series in (from, to], skipping days either one is missing. */
export function pairedReturns(x: Prices, h: Prices, from = -Infinity, to = Infinity): ReturnRow[] {
  const rows: ReturnRow[] = [];
  for (const [t, px] of x) {
    if (t <= from || t > to) continue;
    const x0 = x.get(t - DAY);
    const h0 = h.get(t - DAY);
    const h1 = h.get(t);
    if (x0 && h0 && h1) rows.push({ t, x: px / x0 - 1, h: h1 / h0 - 1 });
  }
  return rows.sort((a, b) => a.t - b.t);
}

const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;

function covariance(a: number[], b: number[]) {
  const ma = mean(a);
  const mb = mean(b);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (a.length - 1);
}

export interface Fit {
  beta: number;
  r2: number;
  n: number;
}

/** Least-squares beta of the holding on the hedge, and the share of variance it explains. */
export function fitBeta(rows: ReturnRow[]): Fit {
  const n = rows.length;
  if (n < 3) return { beta: 0, r2: 0, n };
  const xs = rows.map((r) => r.x);
  const hs = rows.map((r) => r.h);
  const vx = covariance(xs, xs);
  const vh = covariance(hs, hs);
  if (!(vx > 0) || !(vh > 0)) return { beta: 0, r2: 0, n };
  const c = covariance(xs, hs);
  return { beta: c / vh, r2: (c * c) / (vx * vh), n };
}

/** Share of the holding's daily variance removed by shorting `beta` of the hedge (can be negative). */
export function varianceReduction(rows: ReturnRow[], beta: number): number {
  if (rows.length < 3) return 0;
  const xs = rows.map((r) => r.x);
  const vx = covariance(xs, xs);
  if (!(vx > 0)) return 0;
  const hedged = rows.map((r) => r.x - beta * r.h);
  return 1 - covariance(hedged, hedged) / vx;
}

/** Worst single day, unhedged and hedged, as returns on the holding's value. */
export function worstDay(rows: ReturnRow[], beta: number) {
  let unhedged = 0;
  let hedged = 0;
  for (const r of rows) {
    unhedged = Math.min(unhedged, r.x);
    hedged = Math.min(hedged, r.x - beta * r.h);
  }
  return { unhedged, hedged };
}

/** Cumulative path of the holding with and without the hedge, starting at 0. */
export function cumulative(rows: ReturnRow[], beta: number) {
  let u = 1;
  let g = 1;
  const out = rows.length ? [{ t: rows[0].t - DAY, unhedged: 0, hedged: 0 }] : [];
  for (const r of rows) {
    u *= 1 + r.x;
    g *= 1 + r.x - beta * r.h;
    out.push({ t: r.t, unhedged: u - 1, hedged: g - 1 });
  }
  return out;
}

/**
 * Value index of a fixed-weight basket (weights sum to 1), rebalanced daily,
 * on days where every member has a price for that day and the day before.
 */
export function basketIndex(members: { prices: Prices; weight: number }[]): Prices {
  const out: Prices = new Map();
  if (!members.length) return out;
  const days = [...members[0].prices.keys()].sort((a, b) => a - b);
  let level = 1;
  for (const t of days) {
    let r = 0;
    let complete = true;
    for (const m of members) {
      const p0 = m.prices.get(t - DAY);
      const p1 = m.prices.get(t);
      if (!p0 || !p1) {
        complete = false;
        break;
      }
      r += m.weight * (p1 / p0 - 1);
    }
    if (!complete) {
      // Restart the index after a gap so returns never span missing days.
      if (members.every((m) => m.prices.has(t))) out.set(t, level);
      continue;
    }
    if (!out.has(t - DAY)) out.set(t - DAY, level);
    level *= 1 + r;
    out.set(t, level);
  }
  return out;
}

export interface Window {
  fitDays: number;
  testDays: number;
}

export interface Fold {
  /** Test window (fitDays before it were used to choose the hedge and size it). */
  testFrom: number;
  testTo: number;
  hedge: string;
  beta: number;
  fitR2: number;
  /** Out-of-sample share of daily variance removed. */
  reduction: number;
  /** Same test with a SOL-only hedge fitted on the same window, for comparison. */
  solReduction: number | null;
  worstUnhedged: number;
  worstHedged: number;
  days: number;
}

/** Candidate with the highest R² and a positive beta on `rows`, if any. */
export function bestHedge(x: Prices, hedges: Record<string, Prices>, from: number, to: number, minRows: number) {
  let best: (Fit & { symbol: string }) | null = null;
  for (const [symbol, h] of Object.entries(hedges)) {
    const f = fitBeta(pairedReturns(x, h, from, to));
    if (f.n < minRows || f.beta <= 0) continue;
    if (!best || f.r2 > best.r2) best = { ...f, symbol };
  }
  return best;
}

/**
 * Walk-forward test: for each of `folds` consecutive test windows ending at
 * `end`, pick and size the hedge on the preceding fit window only, then score
 * it on the test window. Most recent fold first.
 */
export function walkForward(
  x: Prices,
  hedges: Record<string, Prices>,
  end: number,
  { fitDays, testDays }: Window,
  folds: number,
): Fold[] {
  const out: Fold[] = [];
  for (let k = 0; k < folds; k++) {
    const testTo = end - k * testDays * DAY;
    const testFrom = testTo - testDays * DAY;
    const fitFrom = testFrom - fitDays * DAY;
    const pick = bestHedge(x, hedges, fitFrom, testFrom, Math.ceil(fitDays * 0.8));
    if (!pick) continue;
    const test = pairedReturns(x, hedges[pick.symbol], testFrom, testTo);
    if (test.length < Math.ceil(testDays * 0.8)) continue;
    let solReduction: number | null = null;
    if (hedges.SOL) {
      const sol = fitBeta(pairedReturns(x, hedges.SOL, fitFrom, testFrom));
      if (sol.beta > 0) solReduction = varianceReduction(pairedReturns(x, hedges.SOL, testFrom, testTo), sol.beta);
    }
    const worst = worstDay(test, pick.beta);
    out.push({
      testFrom,
      testTo,
      hedge: pick.symbol,
      beta: pick.beta,
      fitR2: pick.r2,
      reduction: varianceReduction(test, pick.beta),
      solReduction,
      worstUnhedged: worst.unhedged,
      worstHedged: worst.hedged,
      days: test.length,
    });
  }
  return out;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Each member's share of the variance left after hedging the basket, from
 * residuals r_i − β_i·h over the window. Shares sum to 1; a large share marks
 * a holding whose own moves the hedge can't offset.
 */
export function residualShares(
  members: { prices: Prices; weight: number; beta: number }[],
  hedge: Prices,
  from: number,
  to: number,
): number[] {
  const series = members.map((m) => new Map(pairedReturns(m.prices, hedge, from, to).map((r) => [r.t, r.x - m.beta * r.h])));
  const days = [...(series[0]?.keys() ?? [])].filter((t) => series.every((s) => s.has(t)));
  if (days.length < 3) return members.map(() => 0);
  const parts = series.map((s, i) => days.map((t) => members[i].weight * s.get(t)!));
  const total = days.map((_, d) => parts.reduce((sum, p) => sum + p[d], 0));
  const vt = covariance(total, total);
  if (!(vt > 0)) return members.map(() => 0);
  return parts.map((p) => covariance(p, total) / vt);
}
