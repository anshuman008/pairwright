// Pair statistics from aligned Phoenix mark history: the long/short side
// series, their correlation, the hedge beta used for beta-neutral sizing, and
// the z-score of the ratio against its window mean.
import type { HistoryPoint } from "./history";
import { MAX_LEGS, type Side } from "./pair";

export interface StatLeg {
  symbol: string;
  side: Side;
  amount: string;
}

export interface Sample {
  /** Unix seconds (UTC). */
  time: number;
  long: number;
  short: number;
  value: number;
}

const side = <T extends StatLeg>(legs: T[], s: Side) => legs.filter((l) => l.side === s);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/**
 * One sample per aligned bar. A two-leg pair uses raw marks and their ratio.
 * A basket indexes each side to its first bar, weighting legs by their dollar
 * amounts, so the ratio starts at 100.
 */
export function observations(legs: StatLeg[], points: HistoryPoint[]): Sample[] {
  const aligned = points.filter((p) =>
    legs.every((l) => Number.isFinite(p.close[l.symbol]) && p.close[l.symbol] > 0),
  );
  const base = aligned[0]?.close;
  if (!base) return [];
  const baskets = legs.length > 2;
  const sides = (["long", "short"] as const).map((s) => side(legs, s));
  return aligned.flatMap((p) => {
    const [long, short] = sides.map((group) => {
      if (!baskets) return p.close[group[0].symbol];
      const total = group.reduce((s, l) => s + Number(l.amount), 0);
      return group.reduce((s, l) => s + ((Number(l.amount) / total) * p.close[l.symbol]) / base[l.symbol], 0);
    });
    const value = ((baskets ? 100 : 1) * long) / short;
    return Number.isFinite(value) && value > 0 ? [{ time: p.time, long, short, value }] : [];
  });
}

/** Log returns of each side between consecutive bars. */
function returns(samples: Sample[]): [number, number][] {
  return samples
    .slice(1)
    .map((s, i): [number, number] => [Math.log(s.long / samples[i].long), Math.log(s.short / samples[i].short)])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
}

/** Pearson correlation of daily log returns (one sample per UTC day, consecutive days only). */
export function correlation(samples: Sample[]) {
  const days = [...new Map(samples.map((s) => [Math.floor(s.time / 86400), s])).values()];
  const daily = days
    .slice(1)
    .flatMap((s, i) =>
      Math.floor(s.time / 86400) - Math.floor(days[i].time / 86400) === 1
        ? [[Math.log(s.long / days[i].long), Math.log(s.short / days[i].short)]]
        : [],
    );
  const count = daily.length;
  if (count < 5) return { count, value: null };
  const m = [0, 1].map((i) => mean(daily.map((r) => r[i])));
  let sum = 0, x = 0, y = 0;
  for (const [a, b] of daily) {
    sum += (a - m[0]) * (b - m[1]);
    x += (a - m[0]) ** 2;
    y += (b - m[1]) ** 2;
  }
  return { count, value: x * y > 0 ? sum / Math.sqrt(x * y) : null };
}

export const MIN_BETA_RETURNS = 30;
/** Below this correlation a regression hedge ratio is mostly noise. */
export const MIN_BETA_CORRELATION = 0.3;

export interface HedgeBeta {
  /** Regression beta of long-side returns on short-side returns. */
  beta: number | null;
  /** Correlation of the same bar returns. */
  correlation: number | null;
  count: number;
  /** Why beta-neutral sizing isn't offered, if it isn't. */
  issue: string | null;
}

/**
 * Hedge ratio that minimizes the variance of the pair's P&L: short notional =
 * beta × long notional. Uses every bar return in the window (4-hour bars over
 * 30 days gives ~180), not daily returns.
 */
export function hedgeBeta(samples: Sample[]): HedgeBeta {
  const r = returns(samples);
  const count = r.length;
  if (count < MIN_BETA_RETURNS)
    return { beta: null, correlation: null, count, issue: "Not enough overlapping price history to estimate beta." };
  const ml = mean(r.map((x) => x[0]));
  const ms = mean(r.map((x) => x[1]));
  let cov = 0, vl = 0, vs = 0;
  for (const [l, s] of r) {
    cov += (l - ml) * (s - ms);
    vl += (l - ml) ** 2;
    vs += (s - ms) ** 2;
  }
  if (!(vs > 0 && vl > 0)) return { beta: null, correlation: null, count, issue: "The short side's price didn't move." };
  const beta = cov / vs;
  const corr = cov / Math.sqrt(vl * vs);
  const issue =
    corr < MIN_BETA_CORRELATION
      ? `The sides are only ${corr.toFixed(2)} correlated, so a beta hedge ratio would be mostly noise.`
      : null;
  return { beta, correlation: corr, count, issue };
}

export interface RatioZ {
  /** Standard deviations of the latest log ratio from the window mean. */
  z: number;
  mean: number;
  upper: number;
  lower: number;
}

/** Z-score of the latest ratio against the window's log-ratio mean, with ±2σ bands. */
export function ratioZ(samples: Sample[]): RatioZ | null {
  if (samples.length < 20) return null;
  const logs = samples.map((s) => Math.log(s.value));
  const m = mean(logs);
  const sd = Math.sqrt(mean(logs.map((x) => (x - m) ** 2)));
  if (!(sd > 0)) return null;
  return {
    z: (logs[logs.length - 1] - m) / sd,
    mean: Math.exp(m),
    upper: Math.exp(m + 2 * sd),
    lower: Math.exp(m - 2 * sd),
  };
}

const sum = (legs: StatLeg[]) => legs.reduce((s, l) => s + Number(l.amount), 0);

/** Resize each side to a target total, keeping the leg proportions inside the side. */
function resize<T extends StatLeg>(legs: T[], long: number, short: number): T[] {
  const totals = { long: sum(side(legs, "long")), short: sum(side(legs, "short")) };
  const target = { long, short };
  return legs.map((l) => {
    const n = side(legs, l.side).length;
    const share = totals[l.side] > 0 ? Number(l.amount) / totals[l.side] : 1 / n;
    return { ...l, amount: (target[l.side] * share).toFixed(2) };
  });
}

/** Same dollars on each side, same gross notional. */
export function dollarNeutral<T extends StatLeg>(legs: T[]): T[] {
  const gross = sum(legs);
  return resize(legs, gross / 2, gross / 2);
}

/** Short side = beta × long side, same gross notional. */
export function betaNeutral<T extends StatLeg>(legs: T[], beta: number): T[] {
  const gross = sum(legs);
  const long = gross / (1 + beta);
  return resize(legs, long, gross - long);
}

/** Short-to-long dollar ratio of the current amounts. */
export function hedgeRatio(legs: StatLeg[]): number {
  return sum(side(legs, "short")) / sum(side(legs, "long"));
}

// ---------- share links: /?legs=NVDA:long:500,AMD:short:500 ----------

export function encodeLegs(legs: StatLeg[]): string {
  return legs.map((l) => `${l.symbol}:${l.side}:${Number(l.amount) || 0}`).join(",");
}

/** Parses a `legs` query value. Returns null unless it is a valid 2–4 leg pair with both sides. */
export function decodeLegs(value: string | null): StatLeg[] | null {
  if (!value) return null;
  const legs = value.split(",").map((part) => {
    const [symbol, s, amount] = part.split(":");
    return { symbol: (symbol ?? "").trim(), side: s as Side, amount: (amount ?? "").trim() };
  });
  const ok =
    legs.length >= 2 &&
    legs.length <= MAX_LEGS &&
    legs.every((l) => /^[A-Za-z0-9]{1,16}$/.test(l.symbol) && (l.side === "long" || l.side === "short") && /^\d{1,9}(\.\d{0,2})?$/.test(l.amount) && Number(l.amount) > 0) &&
    new Set(legs.map((l) => l.symbol)).size === legs.length &&
    new Set(legs.map((l) => l.side)).size === 2;
  return ok ? legs : null;
}
