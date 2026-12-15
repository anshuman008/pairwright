"use client";
// Data hooks for the Wallet Hedge page. The analysis and basket prices come
// from /api/hedge (CoinGecko on the server); hedge records live in local storage.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { WalletHedgeAnalysis } from "@/lib/hedge/types";
import { HEDGES_EVENT, listHedges, type HedgeRecord } from "@/lib/hedge/plan";

export function useWalletHedge(owner: string | null) {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<{
    key: string;
    owner: string | null;
    data: WalletHedgeAnalysis | null;
    error: string | null;
  }>({ key: "", owner: null, data: null, error: null });
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  const key = owner ? `${owner}#${nonce}` : "";

  useEffect(() => {
    if (!owner) return;
    const abort = new AbortController();
    fetch(`/api/hedge?owner=${encodeURIComponent(owner)}`, { signal: abort.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        setState({ key, owner, data: body as WalletHedgeAnalysis, error: null });
      })
      .catch((e) => {
        if (abort.signal.aborted) return;
        setState((s) => ({ key, owner, data: s.owner === owner ? s.data : null, error: String((e as Error).message ?? e) }));
      });
    return () => abort.abort();
  }, [owner, key]);

  const settled = state.key === key;
  return {
    // A refresh keeps showing the previous analysis of the same wallet until the new one lands.
    data: state.owner === owner ? state.data : null,
    error: settled ? state.error : null,
    loading: !!owner && !settled,
    refresh,
  };
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(HEDGES_EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(HEDGES_EVENT, notify);
  };
}

/** Saved wallet hedges for this wallet, newest first. */
export function useHedgeRecords(authority: string | null): HedgeRecord[] {
  const raw = useSyncExternalStore(
    subscribe,
    () => (authority ? JSON.stringify(listHedges(authority)) : "[]"),
    () => "[]",
  );
  return useMemo(() => JSON.parse(raw) as HedgeRecord[], [raw]);
}

export type BasketNow = Record<string, { amount: number; priceUsd: number | null }>;

/** Current wallet amounts and CoinGecko prices for a hedge's basket, refreshed every minute. */
export function useHedgeBasket(owner: string | null, mints: string[]) {
  const key = mints.join(",");
  const [state, setState] = useState<{ key: string; data: BasketNow | null; error: string | null }>({
    key: "",
    data: null,
    error: null,
  });
  useEffect(() => {
    if (!owner || !key) return;
    let stop = false;
    const load = () =>
      fetch(`/api/hedge/basket?owner=${encodeURIComponent(owner)}&mints=${key}`)
        .then(async (r) => {
          const body = await r.json();
          if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
          if (!stop) setState({ key, data: body.holdings as BasketNow, error: null });
        })
        .catch((e) => !stop && setState((s) => ({ ...s, key, error: String((e as Error).message ?? e) })));
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [owner, key]);
  return state.key === key ? state : { key, data: null, error: null };
}
