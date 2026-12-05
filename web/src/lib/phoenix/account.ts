import { freeMargin } from "../carry-risk";
import { getJson, phoenix } from "./client";

export interface Position {
  symbol: string;
  /** Signed base units: >0 long, <0 short. */
  units: number;
  entryPrice: number;
  /** Raw funding fields (quote lots) until units are confirmed. */
  accumulatedFundingQuoteLots: number;
  unsettledFundingQuoteLots: number;
}

export interface AccountState {
  authority: string;
  /** Phoenix capability state: "uninitialized" means no Phoenix account yet. */
  state: string;
  canTrade: boolean;
  collateralUsd: number;
  effectiveCollateralUsd: number;
  withdrawableUsd: number;
  freeMarginUsd: number | null;
  /** Equity at which Phoenix liquidates the cross account (sum over positions). */
  maintenanceMarginUsd: number;
  positions: Position[];
}

interface RawPosition {
  symbol: string;
  basePositionLots: string;
  basePositionUnits?: string;
  entryPriceUsd?: string;
  accumulatedFundingQuoteLots?: string;
  unsettledFundingQuoteLots?: string;
}

export async function loadAccount(authority: string): Promise<AccountState> {
  const client = await phoenix();
  const snap = await client.api.traders().getTraderStateSnapshot(authority, { traderPdaIndex: 0 });
  const s = snap.snapshot as unknown as {
    capabilities: { state: string; capabilities: { placeMarketOrder: { immediate: boolean } } };
    subaccounts: {
      subaccountIndex: number;
      collateral: string;
      positions?: RawPosition[];
      margin?: {
        initialMargin?: { ui: string };
        maintenanceMargin?: { ui: string };
        effectiveCollateral?: { ui: string };
        withdrawableQuoteCollateral?: { ui: string };
      };
    }[];
  };
  const cross = s.subaccounts.find((x) => x.subaccountIndex === 0);
  const positions: Position[] = (cross?.positions ?? []).map((p) => {
    const decimals = client.exchange.market(p.symbol)?.baseLotsDecimals ?? 0;
    const units = p.basePositionUnits != null ? Number(p.basePositionUnits) : Number(p.basePositionLots) / 10 ** decimals;
    return {
      symbol: p.symbol,
      units,
      entryPrice: Number(p.entryPriceUsd ?? 0),
      accumulatedFundingQuoteLots: Number(p.accumulatedFundingQuoteLots ?? 0),
      unsettledFundingQuoteLots: Number(p.unsettledFundingQuoteLots ?? 0),
    };
  });
  return {
    authority,
    state: s.capabilities.state,
    canTrade: s.capabilities.capabilities.placeMarketOrder.immediate,
    collateralUsd: Number(cross?.collateral ?? 0) / 1e6,
    effectiveCollateralUsd: Number(cross?.margin?.effectiveCollateral?.ui ?? 0),
    freeMarginUsd: freeMargin(cross?.margin),
    withdrawableUsd: Number(cross?.margin?.withdrawableQuoteCollateral?.ui ?? 0),
    maintenanceMarginUsd: Number(cross?.margin?.maintenanceMargin?.ui ?? 0),
    positions,
  };
}

export interface FillSummary {
  symbol: string;
  /** Signed base units filled (>0 bought). */
  units: number;
  /** Volume-weighted fill price. */
  price: number;
  feesUsd: number;
  realizedPnlUsd: number;
}

interface RawFill {
  marketSymbol: string;
  signature: string;
  baseLotsDelta: string;
  price: string;
  fees: string;
  realizedPnl: string;
}

/**
 * Actual fills for one transaction, aggregated per market. The indexer lags the
 * chain by a few seconds, so this polls briefly; returns [] if not indexed yet.
 */
export async function fetchFills(authority: string, signature: string, waitMs = 15_000): Promise<FillSummary[]> {
  const deadline = Date.now() + waitMs;
  while (true) {
    const { data } = await getJson<{ data: RawFill[] }>(`/v1/trader/${authority}/trades-history?limit=50`);
    const mine = data.filter((f) => f.signature === signature);
    if (mine.length || Date.now() > deadline) {
      const bySymbol = new Map<string, FillSummary & { notional: number }>();
      for (const f of mine) {
        const units = Number(f.baseLotsDelta);
        const cur = bySymbol.get(f.marketSymbol) ?? {
          symbol: f.marketSymbol, units: 0, price: 0, feesUsd: 0, realizedPnlUsd: 0, notional: 0,
        };
        cur.units += units;
        cur.notional += Math.abs(units) * Number(f.price);
        cur.feesUsd += Number(f.fees);
        cur.realizedPnlUsd += Number(f.realizedPnl);
        bySymbol.set(f.marketSymbol, cur);
      }
      return [...bySymbol.values()].map(({ notional, ...s }) => ({
        ...s,
        price: s.units !== 0 ? notional / Math.abs(s.units) : 0,
      }));
    }
    await new Promise((r) => setTimeout(r, 1_500));
  }
}
