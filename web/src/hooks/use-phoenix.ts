"use client";
// Data + action hooks the UI builds on. UI components should only need these.
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { fetchFills, loadAccount, type AccountState } from "@/lib/phoenix/account";
import { getMarks, loadMarkets, loadMarketStats, type MarketInfo, type MarketStats } from "@/lib/phoenix/markets";
import { loadHistory, type HistoryPoint, type HistoryWindow } from "@/lib/phoenix/history";
import {
  buildCloseIxs,
  buildOpenIxs,
  buildTx,
  confirm,
  DEFAULT_SLIPPAGE,
  resolveLegs,
  simulate,
  type CloseLeg,
  type LegInput,
  type ResolvedLeg,
} from "@/lib/phoenix/pair";
import { addPair, basketRatio, listPairs, markPairClosed, type PairRecord } from "@/lib/pairs-store";

// ---------- markets ----------
let marketsPromise: Promise<MarketInfo[]> | null = null;

export function useMarkets() {
  const [markets, setMarkets] = useState<MarketInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    marketsPromise ??= loadMarkets();
    marketsPromise.then(setMarkets).catch((e) => {
      marketsPromise = null;
      setError(String(e?.message ?? e));
    });
  }, []);
  const bySymbol = useMemo(() => Object.fromEntries(markets.map((m) => [m.symbol, m])), [markets]);
  return { markets, bySymbol, loading: markets.length === 0 && !error, error };
}

// ---------- live mark prices ----------
export function useMarks(symbols: string[], intervalMs = 3_000) {
  const [marks, setMarks] = useState<Record<string, number>>({});
  const keyStr = [...new Set(symbols.filter(Boolean))].sort().join(",");
  useEffect(() => {
    if (!keyStr) return;
    let alive = true;
    const tick = () =>
      getMarks(keyStr.split(","))
        .then((m) => alive && setMarks((prev) => ({ ...prev, ...m })))
        .catch(() => {});
    tick();
    const id = setInterval(tick, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [keyStr, intervalMs]);
  return marks;
}

// ---------- Phoenix account for the connected wallet ----------
export function useAccount(intervalMs = 5_000) {
  const { publicKey } = useWallet();
  const authority = publicKey?.toBase58() ?? null;
  const [account, setAccount] = useState<AccountState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!authority) return;
    let alive = true;
    const tick = () =>
      loadAccount(authority)
        .then((a) => alive && (setAccount(a), setError(null)))
        .catch((e) => alive && setError(String(e?.message ?? e)));
    tick();
    const id = setInterval(tick, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [authority, intervalMs, nonce]);

  const current = authority && account?.authority === authority ? account : null;
  return { authority, account: current, loading: Boolean(authority) && !current && !error, error, refresh };
}

// ---------- locally tracked pairs ----------
const PAIRS_EVENT = "phoenix-pairs:changed";
const emitPairsChanged = () => window.dispatchEvent(new Event(PAIRS_EVENT));
const subscribePairs = (cb: () => void) => {
  window.addEventListener(PAIRS_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(PAIRS_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};

export function usePairs(authority: string | null) {
  const snapshot = useSyncExternalStore(
    subscribePairs,
    () => (authority ? localStorage.getItem(`phoenix-pairs:v1:${authority}`) ?? "[]" : "[]"),
    () => "[]",
  );
  return useMemo(() => (authority ? listPairs(authority) : []), [authority, snapshot]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---------- open / close actions ----------
export type TradeStage = "idle" | "building" | "simulating" | "signing" | "confirming" | "confirmed" | "failed";

export interface TradeState {
  stage: TradeStage;
  signature?: string;
  error?: string;
  /** Index of the leg that blocked the trade (all legs reverted). */
  failedLeg?: number;
  legs?: ResolvedLeg[];
}

export function usePairTrade() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const { bySymbol } = useMarkets();
  const [state, setState] = useState<TradeState>({ stage: "idle" });
  const reset = useCallback(() => setState({ stage: "idle" }), []);

  /** Simulate-then-send a set of leg instructions as one transaction. */
  const execute = useCallback(
    async (legIxs: Awaited<ReturnType<typeof buildOpenIxs>>, legs?: ResolvedLeg[]) => {
      if (!publicKey) throw new Error("Connect a wallet first");
      const { tx, lastValidBlockHeight } = await buildTx(connection, publicKey, legIxs);
      setState({ stage: "simulating", legs });
      const sim = await simulate(connection, tx);
      if (!sim.ok) {
        setState({ stage: "failed", error: sim.reason, failedLeg: sim.failedLeg, legs });
        return null;
      }
      setState({ stage: "signing", legs });
      const signature = await sendTransaction(tx, connection, { skipPreflight: false, maxRetries: 3 });
      setState({ stage: "confirming", signature, legs });
      await confirm(connection, signature, lastValidBlockHeight);
      return signature;
    },
    [connection, publicKey, sendTransaction],
  );

  const open = useCallback(
    async (
      inputs: LegInput[],
      slippage = DEFAULT_SLIPPAGE,
      /** Legs exactly as shown in review; when given, these sizes and limits are signed. */
      reviewed?: ResolvedLeg[],
    ): Promise<PairRecord | null> => {
      if (!publicKey) throw new Error("Connect a wallet first");
      const authority = publicKey.toBase58();
      try {
        setState({ stage: "building" });
        const fresh = await loadAccount(authority);
        const overlap = inputs.find((l) => fresh.positions.some((p) => p.symbol === l.symbol));
        if (overlap) {
          setState({
            stage: "failed",
            error: `Your Phoenix account already has a ${overlap.symbol} position. Choose another market to track this pair separately.`,
          });
          return null;
        }
        const legs = reviewed ?? resolveLegs(inputs, await getMarks(inputs.map((l) => l.symbol)), bySymbol, slippage);
        const signature = await execute(await buildOpenIxs(authority, legs), legs);
        if (!signature) return null;

        // Record real fill prices (falls back to mark if indexer is slow).
        const fills = await fetchFills(authority, signature, 10_000).catch(() => []);
        const pairLegs = legs.map((l) => {
          const fill = fills.find((f) => f.symbol === l.symbol);
          return {
            symbol: l.symbol,
            side: l.side,
            units: fill ? Math.abs(fill.units) : l.units,
            entryPrice: fill?.price || l.mark,
            feesUsd: fill?.feesUsd,
            /** false = mark-based estimate (indexer was slow). */
            confirmedFill: Boolean(fill),
          };
        });
        const prices = Object.fromEntries(pairLegs.map((l) => [l.symbol, l.entryPrice]));
        const pair: PairRecord = {
          id: signature.slice(0, 16),
          createdAt: Date.now(),
          legs: pairLegs,
          openSig: signature,
          status: "open",
          entryRatio: basketRatio(pairLegs, prices),
        };
        addPair(authority, pair);
        emitPairsChanged();
        setState({ stage: "confirmed", signature, legs });
        return pair;
      } catch (e) {
        setState((s) => ({ ...s, stage: "failed", error: String((e as Error)?.message ?? e) }));
        return null;
      }
    },
    [bySymbol, execute, publicKey],
  );

  /**
   * Close a tracked pair with reduce-only orders in one transaction. Each leg
   * closes min(pair size, current position) so manual changes on Phoenix
   * can't flip a position.
   */
  const close = useCallback(
    async (pair: PairRecord, account: AccountState, slippage = DEFAULT_SLIPPAGE) => {
      if (!publicKey) throw new Error("Connect a wallet first");
      const authority = publicKey.toBase58();
      try {
        setState({ stage: "building" });
        const marks = await getMarks(pair.legs.map((l) => l.symbol));
        const legs: CloseLeg[] = pair.legs.flatMap((l) => {
          const pos = account.positions.find((p) => p.symbol === l.symbol);
          const sign = l.side === "long" ? 1 : -1;
          if (!pos || Math.sign(pos.units) !== sign) return [];
          const units = Math.min(l.units, Math.abs(pos.units));
          return [{ symbol: l.symbol, units: sign * units, mark: marks[l.symbol], decimals: bySymbol[l.symbol]?.baseLotsDecimals ?? 0 }];
        });
        if (legs.length === 0) {
          markPairClosed(authority, pair.id, "");
          emitPairsChanged();
          setState({ stage: "confirmed" });
          return;
        }
        const signature = await execute(await buildCloseIxs(authority, legs, slippage));
        if (!signature) return;
        markPairClosed(authority, pair.id, signature);
        emitPairsChanged();
        setState({ stage: "confirmed", signature });
      } catch (e) {
        setState((s) => ({ ...s, stage: "failed", error: String((e as Error)?.message ?? e) }));
      }
    },
    [bySymbol, execute, publicKey],
  );

  return { state, open, close, reset };
}

// ---------- price history (for ratio chart) ----------
export type { HistoryPoint, HistoryWindow };

/**
 * Aligned mark-close history for 1-4 symbols (7D = 1h bars, 30D = 4h, 90D = 1d).
 * Timestamps missing in any symbol are dropped. `unavailable` when no data.
 */
export function usePriceHistory(symbols: string[], window: HistoryWindow) {
  const keyStr = [...new Set(symbols.filter(Boolean))].sort().join(",");
  const [result, setResult] = useState<{ key: string; points: HistoryPoint[]; error: string | null }>({
    key: "",
    points: [],
    error: null,
  });
  const reqKey = `${keyStr}|${window}`;
  useEffect(() => {
    if (!keyStr) return;
    let alive = true;
    loadHistory(keyStr.split(","), window)
      .then((points) => alive && setResult({ key: reqKey, points, error: null }))
      .catch((e) => alive && setResult({ key: reqKey, points: [], error: String(e?.message ?? e) }));
    return () => {
      alive = false;
    };
  }, [keyStr, window, reqKey]);
  const fresh = result.key === reqKey;
  const points = fresh ? result.points : [];
  return {
    points,
    loading: Boolean(keyStr) && !fresh,
    error: fresh ? result.error : null,
    unavailable: fresh && points.length < 2,
    source: "Phoenix mark-price candles",
  };
}

// ---------- market stats + funding ----------
let statsCache: { at: number; data: Record<string, MarketStats> } | null = null;

/** Marks, 24h change, volume, OI and funding for every market (one request, polled). */
export function useMarketStats(intervalMs = 10_000) {
  const [stats, setStats] = useState<Record<string, MarketStats>>(statsCache?.data ?? {});
  useEffect(() => {
    let alive = true;
    const tick = () =>
      loadMarketStats()
        .then((d) => {
          statsCache = { at: Date.now(), data: d };
          if (alive) setStats(d);
        })
        .catch(() => {});
    tick();
    const id = setInterval(tick, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [intervalMs]);
  return stats;
}

export interface FundingInfo {
  /** Funding as a fraction of notional per day; positive = longs pay shorts. */
  dailyRate: number;
  /** Phoenix's raw estimate: percentage points per hour. */
  hourlyPct: number;
  /** Oracle price used for funding notional. */
  oracle: number;
}

/** Current funding per symbol; missing keys mean "Unavailable". Use dailyCarryUsd() for $/day. */
export function useFunding(symbols: string[]): Record<string, FundingInfo> {
  const stats = useMarketStats();
  const keyStr = [...new Set(symbols)].sort().join(",");
  return useMemo(() => {
    const out: Record<string, FundingInfo> = {};
    for (const s of keyStr.split(",")) {
      const st = stats[s];
      if (st) out[s] = { dailyRate: st.fundingDailyRate, hourlyPct: st.fundingHourlyPct, oracle: st.oracle };
    }
    return out;
  }, [stats, keyStr]);
}
