"use client";
// Minimal functional harness for the core flow. The designed UI replaces this.
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useState, useSyncExternalStore } from "react";
import { useAccount, useMarkets, useMarks, usePairs, usePairTrade } from "@/hooks/use-phoenix";
import { pairPnl } from "@/lib/pairs-store";
import { solscanTx, type LegInput } from "@/lib/phoenix/pair";

export function DevTrade() {
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const { markets, loading } = useMarkets();
  const { authority, account, refresh } = useAccount();
  const pairs = usePairs(authority);
  const { state, open, close, reset } = usePairTrade();
  const [legs, setLegs] = useState<LegInput[]>([
    { symbol: "SOL", side: "long", usd: 12 },
    { symbol: "ETH", side: "short", usd: 12 },
  ]);
  const marks = useMarks([...legs.map((l) => l.symbol), ...pairs.flatMap((p) => p.legs.map((l) => l.symbol))]);
  const busy = ["building", "simulating", "signing", "confirming"].includes(state.stage);

  if (!mounted) return null;
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-6 font-mono text-sm">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">Phoenix Pairs — dev harness</h1>
        <WalletMultiButton />
      </div>

      {account && (
        <section className="rounded border border-neutral-700 p-3">
          <div>state: {account.state} · canTrade: {String(account.canTrade)}</div>
          <div>collateral ${account.collateralUsd.toFixed(2)} · withdrawable ${account.withdrawableUsd.toFixed(2)}</div>
          <div>positions: {account.positions.map((p) => `${p.symbol} ${p.units}`).join(", ") || "none"}</div>
        </section>
      )}

      <section className="space-y-2 rounded border border-neutral-700 p-3">
        {loading && <div>loading markets…</div>}
        {legs.map((leg, i) => (
          <div key={i} className="flex gap-2">
            <select className="bg-neutral-900" value={leg.side}
              onChange={(e) => setLegs(legs.map((l, j) => (j === i ? { ...l, side: e.target.value as "long" | "short" } : l)))}>
              <option value="long">long</option>
              <option value="short">short</option>
            </select>
            <select className="bg-neutral-900" value={leg.symbol}
              onChange={(e) => setLegs(legs.map((l, j) => (j === i ? { ...l, symbol: e.target.value } : l)))}>
              {markets.map((m) => <option key={m.symbol} value={m.symbol}>{m.symbol} ({m.assetClass})</option>)}
            </select>
            <input className="w-24 bg-neutral-900 px-1" type="number" value={leg.usd}
              onChange={(e) => setLegs(legs.map((l, j) => (j === i ? { ...l, usd: Number(e.target.value) } : l)))} />
            <span>@ {marks[leg.symbol] ?? "…"}</span>
          </div>
        ))}
        <button disabled={busy || !authority} className="rounded bg-emerald-700 px-3 py-1 disabled:opacity-40"
          onClick={async () => { await open(legs); refresh(); }}>
          Open pair (1 tx)
        </button>
      </section>

      <section className="rounded border border-neutral-700 p-3">
        <div>stage: {state.stage}{state.failedLeg !== undefined && ` (leg ${state.failedLeg})`}</div>
        {state.error && <div className="text-red-400">{state.error}</div>}
        {state.signature && <a className="text-sky-400 underline" href={solscanTx(state.signature)} target="_blank">{state.signature.slice(0, 20)}…</a>}
        {state.stage !== "idle" && !busy && <button className="ml-2 underline" onClick={reset}>reset</button>}
      </section>

      <section className="space-y-2">
        {pairs.map((p) => (
          <div key={p.id} className="rounded border border-neutral-700 p-3">
            <div>{p.legs.map((l) => `${l.side} ${l.units} ${l.symbol} @${l.entryPrice.toFixed(2)}`).join(" / ")}</div>
            <div>status {p.status} · uPnL ${pairPnl(p.legs, marks).toFixed(4)}</div>
            {p.status === "open" && account && (
              <button disabled={busy} className="mt-1 rounded bg-rose-700 px-3 py-1 disabled:opacity-40"
                onClick={async () => { await close(p, account); refresh(); }}>
                Close pair (1 tx)
              </button>
            )}
          </div>
        ))}
      </section>
    </main>
  );
}
