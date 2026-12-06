import { appOrigin, getJson } from "./client";
import type { FundingSummary } from "./funding-summary";

export type AssetClass = "crypto" | "equities" | "commodities" | "other";

export interface MarketInfo {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  logoUri: string | null;
  color: string | null;
  /** Highest leverage tier for small positions. */
  maxLeverage: number;
  takerFee: number;
  baseLotsDecimals: number;
  status: string;
  /** Equity/commodity perps outside regular hours trade inside a price band. */
  isAfterHours: boolean;
  /** After-hours band half-width as a fraction (0.05 = ±5%); 0 during regular hours. */
  afterHoursBand: number;
  /** Phoenix's raw after-hours radius in USD (absolute price distance); 0 when not reported. */
  afterHoursRadiusUsd: number;
  nextTransitionUtc: string | null;
  featured: boolean;
}

interface RawMarket {
  symbol: string;
  marketStatus: string;
  baseLotsDecimals: number;
  takerFee: number;
  leverageTiers: { maxLeverage: number }[];
  /** Only tradable from an isolated subaccount; Pairwright trades cross-margin. */
  isolatedOnly?: boolean;
  commodityMetadata?: {
    isAfterHours?: boolean;
    afterHoursRadius?: { ui?: string };
    lastKnownIndexPrice?: { ui?: string };
  } | null;
  metadata?: {
    name?: string | null;
    assetClass?: string | null;
    logoUri?: string | null;
    displayColor?: string | null;
    classifications?: string[] | null;
    calendar?: { nextMarketTransitionUtc?: string | null } | null;
  } | null;
}

function toAssetClass(v: string | null | undefined): AssetClass {
  return v === "crypto" || v === "equities" || v === "commodities" ? v : "other";
}

export async function loadMarkets(): Promise<MarketInfo[]> {
  const { markets } = await getJson<{ markets: RawMarket[] }>("/v1/view/exchange");
  // Pairwright trades from the cross-margin account, which Phoenix rejects
  // on isolated-only markets (0x4006), so those markets are not offered.
  return markets
    .filter((m) => !m.isolatedOnly)
    .map((m) => {
      const maxLeverage = Math.max(...m.leverageTiers.map((t) => t.maxLeverage), 1);
      const isAfterHours = Boolean(m.commodityMetadata?.isAfterHours);
      const radiusUsd = Number(m.commodityMetadata?.afterHoursRadius?.ui ?? 0);
      const lastIndex = Number(m.commodityMetadata?.lastKnownIndexPrice?.ui ?? 0);
      // Docs: radius = last external price / max leverage, so fall back to 1/maxLeverage.
      const band = !isAfterHours ? 0 : radiusUsd > 0 && lastIndex > 0 ? radiusUsd / lastIndex : 1 / maxLeverage;
      return {
      symbol: m.symbol,
      name: m.metadata?.name ?? m.symbol,
      assetClass: toAssetClass(m.metadata?.assetClass),
      logoUri: m.metadata?.logoUri ?? null,
      color: m.metadata?.displayColor ?? null,
      maxLeverage,
      takerFee: m.takerFee,
      baseLotsDecimals: m.baseLotsDecimals,
      status: m.marketStatus,
      isAfterHours,
      afterHoursBand: band,
      afterHoursRadiusUsd: radiusUsd,
      nextTransitionUtc: m.metadata?.calendar?.nextMarketTransitionUtc ?? null,
      featured: Boolean(m.metadata?.classifications?.includes("featured")),
      };
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export async function getMark(symbol: string): Promise<number> {
  const r = await getJson<{ markPrice: { price: number } }>(`/v1/market/${encodeURIComponent(symbol)}/mark-price`);
  return r.markPrice.price;
}

export async function getMarks(symbols: string[]): Promise<Record<string, number>> {
  const unique = [...new Set(symbols)];
  const prices = await Promise.all(unique.map(getMark));
  return Object.fromEntries(unique.map((s, i) => [s, prices[i]]));
}

export interface MarketStats {
  symbol: string;
  mark: number;
  oracle: number;
  /** 24h change as a fraction (0.05 = +5%). */
  change24h: number;
  volume24hUsd: number;
  openInterest: number;
  /** Current funding estimate, percentage points per hour (Phoenix units). */
  fundingHourlyPct: number;
  /**
   * Funding as a fraction of notional per day; positive = longs pay shorts.
   * Trailing seven-day average of settled payments (see funding-summary.ts);
   * falls back to the current estimate only when no history is available.
   */
  fundingDailyRate: number;
  /** Which rate fundingDailyRate holds. */
  fundingBasis: "7d" | "current";
  /** The in-progress estimate for the next hour, per day. Noisy: display only. */
  fundingDailyRateNow: number;
  /** Settled hours behind the 7d average, and the share where longs paid. */
  fundingHours: number;
  fundingPositiveShare: number | null;
  timestampMs: number;
}

interface RawStats {
  symbol: string;
  timestamp_ms: string;
  mark_price: number;
  oracle_price: number;
  prev_day_mark_price: number;
  open_interest: number;
  day_volume_usd: number;
  current_funding_rate: number;
}

const SUMMARY_TTL_MS = 5 * 60_000;
let summary: { at: number; markets: Record<string, FundingSummary> } | null = null;
let summaryInflight: Promise<void> | null = null;

/** Realized funding for all markets, refreshed every few minutes (server caches it too). */
async function fundingSummary(): Promise<Record<string, FundingSummary>> {
  if (!summary || Date.now() - summary.at > SUMMARY_TTL_MS) {
    summaryInflight ??= fetch(`${appOrigin()}/api/funding/summary`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((body: { markets: Record<string, FundingSummary> }) => {
        summary = { at: Date.now(), markets: body.markets };
      })
      .finally(() => (summaryInflight = null));
    // First load waits; later refreshes keep serving the previous summary on failure.
    await summaryInflight.catch(() => {});
  }
  return summary?.markets ?? {};
}

/** One request for every market: marks, 24h change, volume, OI, funding. */
export async function loadMarketStats(): Promise<Record<string, MarketStats>> {
  const [{ markets }, realized] = await Promise.all([
    getJson<{ markets: RawStats[] }>("/v1/markets/stats/latest"),
    fundingSummary(),
  ]);
  return Object.fromEntries(
    markets.map((m) => {
      const now = (m.current_funding_rate / 100) * 24;
      const r = realized[m.symbol];
      return [
      m.symbol,
      {
        symbol: m.symbol,
        mark: m.mark_price,
        oracle: m.oracle_price,
        change24h: m.prev_day_mark_price > 0 ? m.mark_price / m.prev_day_mark_price - 1 : 0,
        volume24hUsd: m.day_volume_usd,
        openInterest: m.open_interest,
        fundingHourlyPct: m.current_funding_rate,
        fundingDailyRate: r ? r.daily7d : now,
        fundingBasis: r ? "7d" : "current",
        fundingDailyRateNow: now,
        fundingHours: r?.hours ?? 0,
        fundingPositiveShare: r?.positiveShare ?? null,
        timestampMs: Number(m.timestamp_ms),
      },
    ];
    }),
  );
}

/**
 * Estimated funding cash flow per day for a position, at current rates.
 * signedUnits > 0 for long. Positive result = user receives USD.
 */
export function dailyCarryUsd(signedUnits: number, stats: Pick<MarketStats, "oracle" | "fundingDailyRate">): number {
  return -signedUnits * stats.oracle * stats.fundingDailyRate;
}
