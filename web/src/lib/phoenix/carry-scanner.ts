// Carry Scanner: every Phoenix perp with a price-verified Solana spot token,
// ranked by current funding, then costed at the user's size with real Jupiter
// quotes so thin markets fall out on net yield, not headline funding.
import { quoteSwap, SOL_MINT, USDC_MINT } from "../jupiter";
import { CARRY_ASSETS, type CarryAsset } from "./carry";
import type { MarketStats } from "./markets";
import spotMap from "./spot-map.json";

export interface SpotMarket {
  perp: string;
  assetClass: string;
  spotMint: string;
  spotSymbol: string;
  spotDecimals: number;
  /** Perp base units represented by one spot token (1/1000 for k-markets like kBONK). */
  perpUnitsPerToken: number;
  listedLiquidityUsd: number;
  priceRatioAtBuild: number;
}

export const SPOT_MARKETS: SpotMarket[] = spotMap.markets;
export const SPOT_MAP_BUILT_AT: string = spotMap.builtAt;

/** Any scanner row can be traded with the existing carry planner. */
export function carryAssetFor(m: SpotMarket): CarryAsset {
  return {
    id: `scan-${m.perp.toLowerCase()}`,
    label: m.spotSymbol,
    spotMint: m.spotMint,
    spotDecimals: m.spotDecimals,
    perp: m.perp,
    holdYield: null,
    note: `${m.spotSymbol} hedged with the ${m.perp} perp: earns ${m.perp} funding.`,
  };
}

// Jupiter unwraps native SOL, while carry records track SPL token balances.
export const SCANNER_MARKETS = SPOT_MARKETS.filter(
  market => market.perp !== "SOL" && market.spotMint !== SOL_MINT,
);

const assetsById = new Map(
  [...CARRY_ASSETS, ...SCANNER_MARKETS.map(carryAssetFor)].map(asset => [asset.id, asset]),
);

/** Perps offered as a hedge for spot held against a different market (beta / index hedges). */
export const HEDGE_PERPS = ["SPY", "QQQ", "BTC", "ETH", "SOL"];

/** Spot pools below this listed liquidity are too thin to trade (same floor as the scanner). */
export const MIN_SPOT_LIQUIDITY_USD = 50_000;

/** Tradeable spot token for a perp symbol, if it has a deep enough pool. */
export function spotMarketFor(perp: string): SpotMarket | undefined {
  return SCANNER_MARKETS.find((m) => m.perp === perp && m.listedLiquidityUsd >= MIN_SPOT_LIQUIDITY_USD);
}

const RV_PREFIX = "rv-";

/**
 * Spot held in the wallet, hedged with a short on a different perp (e.g. COINx
 * against BTC). Keeps a relative-value bet while the long side pays no perp
 * funding; the short earns the hedge perp's funding. Same planner and close
 * path as a carry, since everything keys off `perp`.
 */
export function hedgedAsset(spot: SpotMarket, hedgePerp: string): CarryAsset {
  const base = carryAssetFor(spot);
  if (hedgePerp === spot.perp) return base;
  return {
    ...base,
    id: `${RV_PREFIX}${spot.perp}-${hedgePerp}`,
    perp: hedgePerp,
    note: `${spot.spotSymbol} held as spot, hedged with a ${hedgePerp} short: a relative-value position whose long side pays no perp funding.`,
  };
}

export function resolveCarryAsset(id: string) {
  const known = assetsById.get(id);
  if (known || !id.startsWith(RV_PREFIX)) return known;
  const [spotPerp, hedgePerp] = id.slice(RV_PREFIX.length).split("-");
  const spot = SPOT_MARKETS.find((m) => m.perp === spotPerp);
  return spot && hedgePerp ? hedgedAsset(spot, hedgePerp) : undefined;
}

export interface ScanRow {
  market: SpotMarket;
  /** Current funding on the short, annualized fraction (> 0 = short earns). */
  fundingApr: number;
  mark: number;
  volume24hUsd: number;
}

/** Markets where the short currently earns, best first. */
export function rankCarry(
  stats: Record<string, MarketStats>,
  opts: { minLiquidityUsd?: number; minFundingApr?: number; tradable?: Record<string, unknown> } = {},
): ScanRow[] {
  const minLiq = opts.minLiquidityUsd ?? MIN_SPOT_LIQUIDITY_USD;
  const minApr = opts.minFundingApr ?? 0;
  return SCANNER_MARKETS.flatMap((market) => {
    const st = stats[market.perp];
    if (!st || market.listedLiquidityUsd < minLiq) return [];
    // Skip markets the catalog leaves out (isolated-only) once it has loaded.
    if (opts.tradable && Object.keys(opts.tradable).length && !opts.tradable[market.perp]) return [];
    const fundingApr = st.fundingDailyRate * 365;
    return fundingApr > minApr ? [{ market, fundingApr, mark: st.mark, volume24hUsd: st.volume24hUsd }] : [];
  }).sort((a, b) => b.fundingApr - a.fundingApr);
}

export interface CarryCost {
  sizeUsd: number;
  /** Swap in + swap out shortfall vs. size, USD (price impact + AMM fees). */
  swapCostUsd: number;
  /** Phoenix taker fee to open and close the short, USD. */
  perpFeesUsd: number;
  roundTripUsd: number;
  /** Funding earned per day at the current rate, USD. */
  dailyCarryUsd: number;
  /** Days of current funding needed to pay back the round trip. */
  breakEvenDays: number;
  /** Annualized net yield if held `holdDays` at the current rate. */
  netApr: number;
  holdDays: number;
}

/**
 * Cost a carry at `sizeUsd` using live quotes: buy spot with USDC, then quote
 * selling that spot straight back. Funding is the current rate (it changes hourly).
 */
export async function costCarry(row: ScanRow, sizeUsd: number, takerFee: number, holdDays = 30): Promise<CarryCost> {
  const usdcIn = BigInt(Math.round(sizeUsd * 1e6));
  const buy = await quoteSwap({ inputMint: USDC_MINT, outputMint: row.market.spotMint, amount: usdcIn, slippageBps: 100, maxAccounts: 40 });
  const sell = await quoteSwap({
    inputMint: row.market.spotMint, outputMint: USDC_MINT, amount: BigInt(buy.outAmount), slippageBps: 100, maxAccounts: 40,
  });
  const swapCostUsd = Math.max(0, sizeUsd - Number(sell.outAmount) / 1e6);
  const perpFeesUsd = 2 * sizeUsd * takerFee;
  const roundTripUsd = swapCostUsd + perpFeesUsd;
  const dailyCarryUsd = (sizeUsd * row.fundingApr) / 365;
  return {
    sizeUsd,
    swapCostUsd,
    perpFeesUsd,
    roundTripUsd,
    dailyCarryUsd,
    breakEvenDays: dailyCarryUsd > 0 ? roundTripUsd / dailyCarryUsd : Infinity,
    netApr: row.fundingApr - (roundTripUsd / sizeUsd) * (365 / holdDays),
    holdDays,
  };
}
