// Response of GET /api/hedge?owner=… (shared by the route and the UI).

export type HoldingStatus =
  /** Part of the measured basket. */
  | "measured"
  /** Stablecoin: no market risk to hedge. */
  | "stable"
  /** Too little trading for the price history to mean anything. */
  | "illiquid"
  /** Not enough history for a held-out test. */
  | "new"
  /** Below the analysis cut-off; counted in the total only. */
  | "small"
  /** CoinGecko has no market for this mint; not counted. */
  | "unpriced";

export type Verdict = "hedges-well" | "partial" | "wont-help";

export interface HoldingRisk {
  mintAuthority: boolean | null;
  freezeAuthority: boolean | null;
  holders: number | null;
  top10Pct: number | null;
  gtScore: number | null;
  honeypot: "yes" | "no" | "unknown";
}

export interface HedgeHolding {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  amount: number;
  /** Raw integer amount and decimals, for exact swap quotes. */
  rawAmount: string;
  decimals: number;
  priceUsd: number | null;
  valueUsd: number;
  status: HoldingStatus;
  /** Why the holding is outside the measured basket. */
  note?: string;
  /** This token's side of the liquidity across its pools (CoinGecko). */
  liquidityUsd: number | null;
  /** Median daily DEX volume over the last 30 days (CoinGecko OHLCV). */
  medianVolumeUsd: number | null;
  /** Days of daily history available. */
  historyDays: number;
  /** Measured holdings only: weight in the basket (0-1). */
  weight?: number;
  /** Beta and R² against the recommended hedge over the last fit window. */
  beta?: number;
  r2?: number;
  /** This token alone, hedged with the recommended perp: held-out variance removed. */
  heldOutReduction?: number | null;
  verdict?: Verdict;
  /** Share of the basket's remaining risk after the hedge (sums to 1 across measured holdings). */
  residualShare?: number;
  /** Phoenix lists a perp on this exact asset. */
  directPerp?: string;
  risk?: HoldingRisk | null;
  /** Jupiter quote to sell the whole holding for USDC. */
  sell?: { outUsd: number; costPct: number; priceImpactPct: number; route: string } | null;
}

export interface HedgeCandidate {
  symbol: string;
  beta: number;
  r2: number;
  days: number;
}

export interface HedgeFold {
  testFrom: number;
  testTo: number;
  hedge: string;
  beta: number;
  fitR2: number;
  reduction: number;
  solReduction: number | null;
  worstUnhedged: number;
  worstHedged: number;
  days: number;
}

export interface WalletHedgeAnalysis {
  owner: string;
  asOf: number;
  fitDays: number;
  testDays: number;
  /** Everything priced, including stablecoins and small balances. */
  totalUsd: number;
  /** The basket the hedge covers. */
  measuredUsd: number;
  stableUsd: number;
  /** Priced but outside the basket (illiquid, new, small). */
  excludedUsd: number;
  holdings: HedgeHolding[];
  /** Hedge candidates ranked by fit R² over the most recent fit window (positive beta only). */
  candidates: HedgeCandidate[];
  recommendation: {
    symbol: string;
    beta: number;
    r2: number;
    /** USD notional to short: beta × measured basket value. */
    notionalUsd: number;
    /** Median held-out variance removed by this selection method across folds. */
    heldOutMedian: number | null;
    /** Held-out months removed enough risk and none made it worse. */
    reliable: boolean;
  } | null;
  /** Walk-forward test windows, most recent first. */
  folds: HedgeFold[];
  /** Most recent fold, cumulative % path of the basket with and without the hedge. */
  chart: { t: number; unhedged: number; hedged: number }[];
  warnings: string[];
}
