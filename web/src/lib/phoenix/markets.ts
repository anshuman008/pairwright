import { getJson } from "./client";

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
  /** Band half-width as a fraction when after hours (e.g. 0.05 = ±5%). 0 when unbounded. */
  afterHoursBand: number;
  nextTransitionUtc: string | null;
  featured: boolean;
}

interface RawMarket {
  symbol: string;
  marketStatus: string;
  baseLotsDecimals: number;
  takerFee: number;
  leverageTiers: { maxLeverage: number }[];
  commodityMetadata?: { isAfterHours?: boolean; afterHoursRadius?: { ui?: string } } | null;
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
  return markets
    .map((m) => ({
      symbol: m.symbol,
      name: m.metadata?.name ?? m.symbol,
      assetClass: toAssetClass(m.metadata?.assetClass),
      logoUri: m.metadata?.logoUri ?? null,
      color: m.metadata?.displayColor ?? null,
      maxLeverage: Math.max(...m.leverageTiers.map((t) => t.maxLeverage), 1),
      takerFee: m.takerFee,
      baseLotsDecimals: m.baseLotsDecimals,
      status: m.marketStatus,
      isAfterHours: Boolean(m.commodityMetadata?.isAfterHours),
      afterHoursBand: Number(m.commodityMetadata?.afterHoursRadius?.ui ?? 0),
      nextTransitionUtc: m.metadata?.calendar?.nextMarketTransitionUtc ?? null,
      featured: Boolean(m.metadata?.classifications?.includes("featured")),
    }))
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
