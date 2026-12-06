// Realized funding per market from settled hourly payments.
//
// Phoenix's `current_funding_rate` is the in-progress estimate for the next
// hour. On equity perps it swings hard (MSTR: -0.08% to +0.05% per hour within
// a day, i.e. -700% to +400% annualized), so annualizing one hour misleads.
// Yields and rankings use the trailing seven-day average of what was actually
// paid; the current estimate is shown only as a secondary "now" figure.

/** One settled hour from GET /v1/funding/overview. Amount is USD per base unit, paid by longs when positive. */
export interface FundingPoint {
  timestamp: number;
  fundingAmountPerUnit: string;
  markPrice: string;
}

export interface FundingSeries {
  symbol: string;
  points: FundingPoint[];
}

export interface FundingSummary {
  /** Mean settled funding per day as a fraction of notional over the window (positive = longs pay). */
  daily7d: number;
  /** Same over the last 24 settled hours. */
  daily24h: number;
  /** Share of settled hours where longs paid shorts. */
  positiveShare: number;
  /** Settled hours in the window (168 = full week). */
  hours: number;
}

export const FUNDING_WINDOW_HOURS = 168;

/**
 * The overview's `fundingRate` field uses different scales per market, so the
 * hourly fraction is derived as amount / mark, which matches the documented
 * settlement basis.
 */
export function summarizeFunding(series: FundingSeries[]): Record<string, FundingSummary> {
  const out: Record<string, FundingSummary> = {};
  for (const { symbol, points } of series) {
    const hourly = points
      .slice()
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-FUNDING_WINDOW_HOURS)
      .map((p) => Number(p.fundingAmountPerUnit) / Number(p.markPrice))
      .filter(Number.isFinite);
    if (!hourly.length) continue;
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    out[symbol] = {
      daily7d: mean(hourly) * 24,
      daily24h: mean(hourly.slice(-24)) * 24,
      positiveShare: hourly.filter((x) => x > 0).length / hourly.length,
      hours: hourly.length,
    };
  }
  return out;
}
