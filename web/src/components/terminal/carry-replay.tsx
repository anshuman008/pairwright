"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { replayHours, replayPosition, replaySources } from "@/lib/carry-replay";
import { quoteSwap, USDC_MINT } from "@/lib/jupiter";
import { CARRY_ASSETS } from "@/lib/phoenix/carry";
import { getJson } from "@/lib/phoenix/client";
import { buybackCost } from "@/lib/carry-risk";
import { getMark } from "@/lib/phoenix/markets";
import { DEFAULT_SLIPPAGE } from "@/lib/phoenix/pair";
import { Row, usd } from "./shared";

const date = (sec: number) =>
  new Date(sec * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
type Point = ReturnType<typeof replayPosition>[number];

function PerformanceChart({ rows, index }: { rows: Point[]; index: number }) {
  const values = rows.flatMap((r) => [r.spotPnl, r.pnl, 0]);
  const min = Math.min(...values),
    max = Math.max(...values);
  const x = (i: number) => 4 + (i / (rows.length - 1)) * 592;
  const y = (v: number) => 145 - ((v - min) / (max - min || 1)) * 135;
  const line = (field: "spotPnl" | "pnl") =>
    rows.map((r, i) => x(i) + "," + y(r[field])).join(" ");
  return (
    <svg
      viewBox="0 0 600 155"
      className="replay-chart"
      role="img"
      aria-label="Seven-day estimated exit P&L for holding JitoSOL and hedged JitoSOL"
    >
      <line x1="0" x2="600" y1={y(0)} y2={y(0)} stroke="var(--line)" />
      <polyline
        points={line("spotPnl")}
        stroke="var(--blue)"
        fill="none"
        strokeWidth="2"
      />
      <polyline
        points={line("pnl")}
        stroke="var(--long)"
        fill="none"
        strokeWidth="2.5"
      />
      <line
        x1={x(index)}
        x2={x(index)}
        y1="2"
        y2="150"
        stroke="var(--muted)"
        strokeDasharray="3 4"
      />
      <circle cx={x(index)} cy={y(rows[index].pnl)} r="4" fill="var(--long)" />
    </svg>
  );
}

function LiveExit({ row }: { row: Point }) {
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  async function price() {
    setBusy(true);
    setResult("");
    try {
      const [spot, book, mark] = await Promise.all([
        quoteSwap({
          inputMint: CARRY_ASSETS[0].spotMint,
          outputMint: USDC_MINT,
          amount: BigInt(Math.floor(row.tokens * 1e9)),
          slippageBps: 100,
          maxAccounts: 64,
        }),
        getJson<{ asks: [number, number][] }>("/v1/view/orderbook/SOL"),
        getMark("SOL"),
      ]);
      const cover = buybackCost(
        book.asks,
        row.units,
        mark * (1 + DEFAULT_SLIPPAGE),
      );
      setResult(
        "Spot sale " +
          usd(Number(spot.outAmount) / 1e6) +
          " · Short buyback " +
          usd(cover) +
          " before the Phoenix fee · " +
          new Date().toLocaleTimeString(),
      );
    } catch (e) {
      setResult(
        e instanceof Error ? e.message : "Live quote unavailable. Retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="live-exit">
      <button className="outline" disabled={busy} onClick={price}>
        {busy ? "Quoting both legs…" : "Quote these sizes live"}
      </button>
      <p className="accountnote" role="status">
        {result ||
          "Read-only Jupiter and Phoenix quotes at current market prices."}
      </p>
    </div>
  );
}

export function CarryReplay() {
  const [budget, setBudget] = useState("100");
  const capital = Number(budget);
  const valid = capital >= 10 && capital <= 100000 && Number.isFinite(capital);
  const rows = useMemo(
    () => replayPosition(valid ? capital : 100),
    [valid, capital],
  );
  const threshold = capital * 0.15;
  const breach = rows.findIndex((r) => r.margin < threshold);
  const [hour, setHour] = useState(168);
  const row = rows[hour];
  const biggest = rows.reduce(
    (best, r, i) =>
      i >= 24 &&
      Math.abs(r.perp / rows[i - 24].perp - 1) >
        Math.abs(rows[best].perp / rows[best - 24].perp - 1)
        ? i
        : best,
    24,
  );
  return (
    <main className="wrap workspace replay-page">
      <div className="top">
        <h1>JitoSOL hedge replay</h1>
        <span className="feed">7 DAYS · PAPER</span>
      </div>
      <p className="intro">
        See how a SOL short changed the outcome of holding JitoSOL through a
        recorded week. Scrub the trade or jump to the first margin alert.
      </p>
      <div className="replay-grid">
        <section className="panel replay-panel">
          <label className="budget">
            Starting capital (USD){" "}
            <input
              type="number"
              value={budget}
              min="10"
              max="100000"
              onChange={(e) => setBudget(e.target.value)}
            />
          </label>
          {!valid ? (
            <p role="status">Enter $10 to $100,000.</p>
          ) : (
            <>
              <div className="replay-totals">
                <div>
                  <span className="k">Hedged exit P&L</span>
                  <strong className="long">{usd(row.pnl)}</strong>
                </div>
                <div>
                  <span className="k">Hold JitoSOL P&L</span>
                  <strong className="blue">{usd(row.spotPnl)}</strong>
                </div>
              </div>
              <PerformanceChart rows={rows} index={hour} />
              <div className="between muted">
                <small>{date(rows[0].time).slice(0, 10)}</small>
                <small>{date(rows[168].time).slice(0, 10)}</small>
              </div>
              <label className="scrub">
                Hour {hour} of 168 · {date(row.time)}
                <input
                  type="range"
                  min={0}
                  max={168}
                  value={hour}
                  onChange={(e) => setHour(Number(e.target.value))}
                />
              </label>
              <div className="jump">
                <button className="outline" onClick={() => setHour(biggest)}>
                  Largest 24h move
                </button>
                {breach >= 0 && (
                  <button className="outline" onClick={() => setHour(breach)}>
                    First margin alert
                  </button>
                )}
              </div>
            </>
          )}
        </section>
        {valid && (
          <section className="panel replay-panel">
            <h2>Position at hour {hour}</h2>
            <dl className="details">
              <Row label="JitoSOL close">{usd(row.spot)}</Row>
              <Row label="SOL perp mark">{usd(row.perp)}</Row>
              <Row label="Spot P&L after modeled costs">{usd(row.spotPnl)}</Row>
              <Row label="Short price P&L">{usd(row.shortPnl)}</Row>
              <Row label="Funding on the paper short">
                {usd(row.funding, true)}
              </Row>
              <Row label="Perp entry + exit fees">{usd(row.fees, true)}</Row>
              <Row label="Modeled free margin">{usd(row.margin)}</Row>
            </dl>
            <p className={row.margin < threshold ? "notice" : "accountnote"}>
              {row.margin < threshold
                ? "Margin alert · "
                : "Above margin threshold · "}
              {usd(threshold)} threshold
            </p>
            <LiveExit key={capital} row={row} />
            <Link className="all" href="/carry">
              Open carry ticket →
            </Link>
          </section>
        )}
      </div>
      <details className="panel replay-panel replay-method">
        <summary>Prices, funding and assumptions</summary>
        <p>
          Both strategies start with the same capital and spend 80% on JitoSOL.
          The remaining 20% stays in cash for the holding comparison and backs
          the Phoenix short for the hedge. Short size rounds down to 0.01 SOL.
          The alert threshold is 15% of starting capital.
        </p>
        <p>
          Kraken hourly USD closes proxy the spot price. Hours with zero trades
          carry the last close forward (
          {replayHours.filter((r) => !r.spotTrades).length} in this window).
          Phoenix provides the hourly SOL mark and settled funding per SOL.
          JitoSOL prices already reflect staking.
        </p>
        <p>
          Paper fills assume 0.10% spot cost per side, Phoenix fills at the mark
          and a 0.035% taker fee per side. Modeled free margin uses 4% initial
          margin and credits short P&L at face value. Historical depth, network
          fees and other account positions are excluded.
        </p>
        <a href={replaySources.spot}>Kraken spot candles ↗</a> ·{" "}
        <a href={replaySources.perp}>Phoenix settlements ↗</a>
      </details>
    </main>
  );
}
