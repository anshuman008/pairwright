"use client";
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { replayHours, replayPosition, replaySources } from "@/lib/carry-replay";
import { quoteSwap, USDC_MINT } from "@/lib/jupiter";
import { CARRY_ASSETS } from "@/lib/phoenix/carry";
import { getJson } from "@/lib/phoenix/client";
import { buybackCost } from "@/lib/carry-risk";
import { getMark } from "@/lib/phoenix/markets";
import { DEFAULT_SLIPPAGE } from "@/lib/phoenix/pair";
import { Icon } from "./icon";
import { ReplayChart, type ReplayMode } from "./replay-chart";
import { Row, usd } from "./shared";

const date = (sec: number) =>
  new Date(sec * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
type Point = ReturnType<typeof replayPosition>[number];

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
  const [mode, setMode] = useState<ReplayMode>("margin");
  const timeline = useRef<HTMLInputElement>(null);
  const recovery =
    breach < 0
      ? -1
      : rows.findIndex((r, i) => i > breach && r.margin >= threshold);
  const end = rows.length - 1;
  const events = [
    { hour: 0, name: "Hedge opened", icon: "entry" },
    { hour: breach, name: "First margin alert", icon: "alert" },
    { hour: recovery, name: "Margin recovered", icon: "settled" },
    { hour: biggest, name: "Largest 24h move", icon: "activity" },
    { hour: end, name: "Week closed", icon: "flag" },
  ] as const;
  const below = row.margin < threshold;
  const delta = row.pnl - row.spotPnl;
  const stamp = (i: number) =>
    new Date(rows[i].time * 1000).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    });
  function inspect(i: number) {
    setHour(i);
    setMode(i === biggest ? "pnl" : "margin");
    timeline.current?.focus({ preventScroll: true });
    timeline.current?.closest("section")?.scrollIntoView({ block: "nearest" });
  }
  return (
    <main className="wrap workspace replay-page">
      <div className="top replay-top">
        <div className="replay-heading">
          <h1>JitoSOL hedge replay</h1>
          <span className="recorded">
            <i className="dot" />
            Recorded week
          </span>
        </div>
        <div className="replay-tools">
          <label>
            Paper capital{" "}
            <span className="capital-input">
              ${" "}
              <input
                type="number"
                aria-label="Starting capital (USD)"
                min="10"
                max="100000"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </span>
          </label>
          <button
            className="btn silver"
            disabled={!valid || breach < 0}
            onClick={() => inspect(breach)}
          >
            <Icon name="history" /> Inspect alert
          </button>
        </div>
      </div>
      {!valid ? (
        <p className="notice" role="status">
          Enter $10 to $100,000.
        </p>
      ) : (
        <>
          <section
            className="replay-metrics"
            aria-label="Paper position summary"
          >
            <article className="panel metric-tile leading metric-feature" data-low={below}>
              <h2>Modeled free margin</h2>
              <strong>{usd(row.margin)}</strong>
              <div className="meter-row">
                <span className="margin-meter" aria-hidden="true">
                  <i
                    style={{
                      width:
                        Math.max(
                          0,
                          (100 * row.margin) /
                            Math.max(...rows.map((r) => r.margin)),
                        ) + "%",
                    }}
                  />
                </span>
                <span className="margin-status">
                  {below ? "Below" : "Above"} {usd(threshold)}
                </span>
              </div>
            </article>
            {[
              ["Estimated exit P&L", usd(row.pnl), "After modeled costs"],
              ["Hold JitoSOL P&L", usd(row.spotPnl), "Same spot allocation"],
              ["Short price P&L", usd(row.shortPnl), "SOL perpetual"],
              ["Net funding", usd(row.funding), "Hourly settlements"],
            ].map(([name, value, note]) => (
              <article key={name} className="panel metric-tile">
                <h2>{name}</h2>
                <strong>{value}</strong>
                <small>{note}</small>
              </article>
            ))}
          </section>
          <div className="replay-grid">
            <section className="panel replay-panel">
              <div className="chart-heading">
                <div>
                  <h2>
                    {mode === "margin"
                      ? "Free margin · USD"
                      : "Hedged exit P&L · USD"}
                  </h2>
                  <strong className="replay-value">
                    {usd(mode === "margin" ? row.margin : row.pnl)}
                  </strong>
                </div>
                <div
                  className="chart-mode"
                  role="group"
                  aria-label="Chart metric"
                >
                  {(["margin", "pnl"] as const).map((m) => (
                    <button
                      key={m}
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                    >
                      {m === "margin" ? "Margin" : "P&L"}
                    </button>
                  ))}
                </div>
              </div>
              <ReplayChart
                rows={rows}
                hour={hour}
                mode={mode}
                threshold={threshold}
              />
              <div className="chart-key">
                {mode === "margin" ? (
                  <>
                    <span>Daily closes · selected bar shows hour {hour}</span>
                    <span className="threshold-key">
                      {usd(threshold)} alert
                    </span>
                  </>
                ) : (
                  <>
                    <span className="hedged-key">Hedged exit</span>
                    <span className="hold-key">Hold JitoSOL</span>
                  </>
                )}
              </div>
              <label className="scrub">
                <span>
                  Hour {hour} of {end}
                </span>
                <span>{stamp(hour)} UTC</span>
                <input
                  ref={timeline}
                  className="form-range"
                  type="range"
                  min="0"
                  max={end}
                  value={hour}
                  aria-label="Replay hour"
                  aria-valuetext={"Hour " + hour + ", " + date(row.time)}
                  onChange={(e) => setHour(Number(e.target.value))}
                />
              </label>
            </section>
            <section className="panel replay-panel exit-summary">
              <h2>Exit calculation</h2>
              <strong className="replay-value">{usd(row.pnl)}</strong>
              <dl className="exit-parts">
                <Row label="Spot after costs">{usd(row.spotPnl)}</Row>
                <Row label="Short price P&L">{usd(row.shortPnl)}</Row>
                <Row label="Funding">{usd(row.funding, true)}</Row>
                <Row label="Perp fees">{usd(-row.fees, true)}</Row>
              </dl>
              <div className="comparison">
                Hedge vs. holding{" "}
                <strong className={delta >= 0 ? "long" : "short"}>
                  {delta > 0 ? "+" : ""}
                  {usd(delta)}
                </strong>
              </div>
              <p className="accountnote">
                Both start with {usd(capital * 0.8)} in spot and{" "}
                {usd(capital * 0.2)} in cash.
              </p>
            </section>
          </div>
          <section className="replay-events" aria-labelledby="events-heading">
            <header className="events-heading">
              <h2 id="events-heading">Replay events</h2>
              <span className="events-market">JitoSOL <span>/</span> SOL</span>
            </header>
            <table className="events-ledger" aria-labelledby="events-heading">
              <thead>
                <tr>
                  <th scope="col">Event</th>
                  <th scope="col" className="event-time">Time (UTC)</th>
                  <th scope="col" className="event-margin">Free margin</th>
                  <th scope="col" className="event-condition">Threshold</th>
                  <th scope="col" aria-label="Inspect event" />
                </tr>
              </thead>
              <tbody>
                {events
                  .filter((e) => e.hour >= 0)
                  .sort((a, b) => a.hour - b.hour)
                  .map((e) => {
                    const margin = rows[e.hour].margin;
                    const status = margin < threshold ? "Below" : margin === threshold ? "At" : "Above";
                    const timestamp = stamp(e.hour);
                    const condition = (
                      <span className="event-status" data-low={margin < threshold}>
                        {status} {usd(threshold)}
                      </span>
                    );
                    return (
                      <tr key={e.name} data-selected={hour === e.hour}>
                        <th scope="row">
                          <div className="event-name">
                            <span className="event-icon" data-kind={e.icon}><Icon name={e.icon} /></span>
                            <span>{e.name}<small className="event-compact">{timestamp} UTC</small></span>
                          </div>
                        </th>
                        <td className="event-time">{timestamp}</td>
                        <td className="event-margin">
                          {usd(margin)}
                          <div className="event-compact">{condition}</div>
                        </td>
                        <td className="event-condition">{condition}</td>
                        <td className="event-action">
                          <button
                            className="event-jump"
                            aria-label={"Inspect " + e.name.toLowerCase()}
                            aria-current={hour === e.hour ? "step" : undefined}
                            onClick={() => inspect(e.hour)}
                          >
                            <Icon name="forward" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </section>
          <section className="panel replay-live">
            <div>
              <h2>Quote this position live</h2>
              <p className="accountnote">
                Replay marks at hour {hour} · JitoSOL {usd(row.spot)} · SOL perp{" "}
                {usd(row.perp)}
              </p>
            </div>
            <LiveExit key={capital} row={row} />
            <Link className="all accent-action" href="/carry">
              Open carry ticket <Icon name="next" />
            </Link>
          </section>
        </>
      )}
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
        <a href={replaySources.spot}>Kraken spot candles <Icon name="external" /></a> ·{" "}
        <a href={replaySources.perp}>Phoenix settlements <Icon name="external" /></a>
      </details>
    </main>
  );
}
