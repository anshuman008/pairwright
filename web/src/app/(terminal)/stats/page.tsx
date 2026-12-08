// Public usage stats, read from Solana: trades routed through Pairwright's Phoenix builder.
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { builderStats, isStatsAdmin, statsPublic, type BuilderStats } from "@/lib/server/builder-stats";
import "./stats.css";

export const metadata = {
  title: "Stats · Pairwright",
  description: "Traders, trades, volume and builder fees for Pairwright, read from Solana.",
  // The admin view lives at the same path with a key; keep it out of search results.
  robots: { index: false },
};

const usd = (n: number, small = false) =>
  "$" + (small && n < 1 ? n.toFixed(4) : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;
const when = (t: number) =>
  new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";

function DailyVolume({ daily }: { daily: BuilderStats["daily"] }) {
  const days = daily.slice(-30);
  const max = Math.max(...days.map((d) => d.volumeUsd), 1);
  const w = 960;
  const h = 180;
  const slot = w / Math.max(days.length, 1);
  const bar = Math.min(28, slot * 0.6);
  return (
    <svg className="stats-chart" viewBox={`0 0 ${w} ${h + 24}`} role="img" aria-label="Daily perp volume">
      <line x1="0" x2={w} y1={h} y2={h} className="stats-axis" />
      {days.map((d, i) => {
        const bh = Math.max(3, (d.volumeUsd / max) * (h - 12));
        const x = i * slot + (slot - bar) / 2;
        return (
          <g key={d.date}>
            <rect x={x} y={h - bh} width={bar} height={bh} rx="3" className="stats-bar">
              <title>{`${d.date}: ${usd(d.volumeUsd)} · ${d.trades} trades · ${d.traders} traders`}</title>
            </rect>
            {(days.length <= 10 || i % Math.ceil(days.length / 8) === 0) && (
              <text x={x + bar / 2} y={h + 18} textAnchor="middle">{d.date.slice(5)}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

async function Stats({ searchParams }: { searchParams: PageProps<"/stats">["searchParams"] }) {
  await connection();
  const key = (await searchParams).key;
  const admin = isStatsAdmin(typeof key === "string" ? key : null);
  // Private until STATS_PUBLIC=true; the admin key always sees everything.
  if (!admin && !statsPublic()) notFound();
  let s: BuilderStats;
  try {
    s = await builderStats();
  } catch {
    return <p className="notice">Couldn’t read Solana right now. Try again in a minute.</p>;
  }
  const t = s.totals;
  return (
    <>
      <div className="summary stats-summary">
        {[
          ["Traders", String(t.traders), t.returningTraders ? `${t.returningTraders} came back` : "Unique wallets"],
          ["Trades", String(t.trades), `${t.legs} legs filled`],
          ["Perp volume", usd(t.volumeUsd), "Filled on Phoenix"],
          ["Builder fees", usd(t.feesUsd, true), "2 bps on fills"],
        ].map(([label, value, note], i) => (
          <div className={i === 2 ? "panel metric-feature" : "panel"} key={label}>
            <span className="k">{label}</span>
            <strong className="value">{value}</strong>
            <span className="stats-note">{note}</span>
          </div>
        ))}
      </div>

      <section className="panel stats-panel">
        <div className="between">
          <h2 className="sectiontitle">Daily perp volume</h2>
          <span className="count">UTC days · last 30</span>
        </div>
        {s.daily.length ? <DailyVolume daily={s.daily} /> : <p className="stats-empty">No routed trades yet.</p>}
      </section>

      {admin && (
      <section className="panel stats-panel">
        <div className="between">
          <h2 className="sectiontitle">Recent trades · admin</h2>
          <span className="count">Every row links to Solscan</span>
        </div>
        {s.recent.length ? (
          <table className="stats-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Wallet</th>
                <th>Legs</th>
                <th>Volume</th>
                <th>Fee</th>
                <th>Transaction</th>
              </tr>
            </thead>
            <tbody>
              {s.recent.map((r) => (
                <tr key={r.signature}>
                  <td>{when(r.time)}</td>
                  <td>
                    <a href={`https://solscan.io/account/${r.wallet}`} target="_blank" rel="noreferrer">{short(r.wallet)}</a>
                  </td>
                  <td>{r.legs}</td>
                  <td>{usd(r.volumeUsd)}</td>
                  <td>{usd(r.feesUsd, true)}</td>
                  <td>
                    <a href={`https://solscan.io/tx/${r.signature}`} target="_blank" rel="noreferrer">{short(r.signature)}</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="stats-empty">No routed trades yet.</p>
        )}
      </section>
      )}

      <p className="accountnote stats-method">
        Counted from Solana: every Pairwright order is routed through Phoenix Flight under builder{" "}
        {s.builders
          .filter((b) => b.registered)
          .map((b) => (
            <a key={b.authority} href={`https://solscan.io/account/${b.authority}`} target="_blank" rel="noreferrer">
              {short(b.authority)}
            </a>
          ))}
        , and Flight logs each fill’s size and fee. Volume is Phoenix perp volume; the spot swap in a carry isn’t counted.
        Updated {new Date(s.updatedAt).toUTCString().slice(17, 22)} UTC, refreshed every 5 minutes.
      </p>
    </>
  );
}

export default function StatsPage({ searchParams }: PageProps<"/stats">) {
  return (
    <main className="wrap workspace">
      <div className="top">
        <h1>Stats</h1>
        <span className="venue-label">Live from Solana</span>
      </div>
      <Suspense fallback={<p className="stats-empty">Reading Solana…</p>}>
        <Stats searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
