"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useMarkets, useMarketStats } from "@/hooks/use-phoenix";
import { useWalletHedge } from "@/hooks/use-wallet-hedge";
import { quoteHedge, sellAllCost } from "@/lib/hedge/plan";
import type { WalletHedgeAnalysis } from "@/lib/hedge/types";
import { Icon } from "./icon";
import { Logo, Row, usd, usePhoenixAccount } from "./shared";
import { HedgeChart, dateRange, percent, riskChange, riskPercent } from "./wallet-hedge-chart";
import { Holdings } from "./wallet-hedge-holdings";
import { FundingRow, HedgeTicket, OpenHedges } from "./wallet-hedge-trading";

function AddressForm({ owner, loading, refresh }: {
  owner: string | null;
  loading: boolean;
  refresh: () => void;
}) {
  const [address, setAddress] = useState(owner ?? "");
  const next = address.trim();
  return (
    <form className="wh-form" onSubmit={(event) => {
      event.preventDefault();
      if (!next) return;
      if (next === owner) refresh();
      if (next !== new URLSearchParams(window.location.search).get("owner")) {
        window.history.pushState(null, "", "/hedge?owner=" + encodeURIComponent(next));
      }
    }}>
      <label className="wh-address">
        <Icon name="wallet" />
        <input className="mono" aria-label="Solana wallet address" autoComplete="off"
          spellCheck={false} placeholder="Solana wallet address" value={address}
          onChange={(event) => setAddress(event.target.value)} />
      </label>
      <button className="cta" disabled={!next || (next === owner && loading)}>
        Analyze <Icon name="next" />
      </button>
    </form>
  );
}

function Summary({ data }: { data: WalletHedgeAnalysis }) {
  const counts = (status: string) => data.holdings.filter((h) => h.status === status).length;
  const reasons = ["illiquid", "new", "small", "unpriced"].flatMap((status) => {
    const n = counts(status);
    return n ? [n + " " + status] : [];
  });
  // Below-cutoff balances can be included in the total but omitted from holdings.
  const dust = data.totalUsd - data.holdings.reduce((sum, h) => sum + h.valueUsd, 0);
  if (dust >= 0.005) reasons.push(usd(dust) + " below cutoff");
  return (
    <div className="summary">
      <div className="panel metric-feature">
        <span className="k">Total value</span>
        <strong className="value">{usd(data.totalUsd)}</strong>
        <span className="k">Priced holdings</span>
      </div>
      <div className="panel">
        <span className="k">Hedgeable basket</span>
        <strong className="value">{usd(data.measuredUsd)}</strong>
        <span className="k">{counts("measured")} measured{data.totalUsd > 0 && " · " + percent(data.measuredUsd / data.totalUsd) + " of value"}</span>
      </div>
      <div className="panel">
        <span className="k">Stablecoins</span>
        <strong className="value">{usd(data.stableUsd)}</strong>
        <span className="k">Outside the hedge</span>
      </div>
      <div className="panel">
        <span className="k">Not measured</span>
        <strong className="value">{usd(Math.max(0, data.excludedUsd))}</strong>
        <span className="k">{reasons.join(" · ") || "No exclusions"}</span>
      </div>
    </div>
  );
}

function Recommendation({ data, own }: { data: WalletHedgeAnalysis; own: boolean }) {
  const { recommendation: rec, folds, measuredUsd } = data;
  const latest = folds[0];
  const { bySymbol } = useMarkets();
  const { authority } = usePhoenixAccount();
  const { setVisible } = useWalletModal();
  return (
    <section className="panel wh-panel wh-result">
      <div className="between">
        <h2 className="sectiontitle">Recommendation</h2>
        {rec?.reliable ? (
          <span className="wh-chip long"><Icon name="settled" /> Reliable in tests</span>
        ) : (
          <span className="wh-chip short"><Icon name="alert" /> Not recommended</span>
        )}
      </div>
      {rec && (
        <>
          <h3 className="wh-short">
            <Logo symbol={rec.symbol} market={bySymbol[rec.symbol]} />
            <span>{rec.reliable
              ? <>Short {usd(rec.notionalUsd, true)} of {rec.symbol} on Phoenix</>
              : <>{usd(rec.notionalUsd, true)} {rec.symbol} short on Phoenix</>}
            </span>
          </h3>
          <p className="muted wh-fit">Last {data.fitDays} days <span>Beta {rec.beta.toFixed(2)}</span> <span>R² {rec.r2.toFixed(2)}</span></p>
        </>
      )}
      {data.warnings.map((warning) => <p key={warning} className="notice">{warning}</p>)}
      {latest && (
        <>
          <p className="wh-test">
            {rec && rec.symbol !== latest.hedge && <>Today’s fit favors {rec.symbol}. </>}
            In {latest.days} days of unseen data ({dateRange(latest)}), the {latest.hedge} short{" "}
            <strong className={latest.reduction < 0 ? "short" : "long"}>
              {latest.reduction < 0 ? "increased daily swings by " : "reduced daily swings by "}
              {riskPercent(Math.abs(latest.reduction))}
            </strong>.
            {rec?.heldOutMedian != null && folds.length > 1 && (
              <> Across {folds.length} held-out months, the median was {riskChange(rec.heldOutMedian)}.</>
            )}
          </p>
          <dl className="details">
            <Row label="SOL alone · same period">{riskChange(latest.solReduction)}</Row>
            <Row label="Worst day · before → after">
              {usd(latest.worstUnhedged * measuredUsd)} → {usd(latest.worstHedged * measuredUsd)}
            </Row>
          </dl>
        </>
      )}
      {!own && rec && (
        <div className="wh-connect">
          {authority ? <p>Connect this wallet to open the hedge</p> : (
            <button className="accent-action" onClick={() => setVisible(true)}>
              <Icon name="wallet" /> Connect this wallet to open the hedge
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Comparison({ data }: { data: WalletHedgeAnalysis }) {
  const rec = data.recommendation;
  const { bySymbol } = useMarkets();
  const stats = useMarketStats();
  const sale = sellAllCost(data.holdings);
  const latest = data.folds[0];
  const stat = rec && stats[rec.symbol];
  const quote = rec && bySymbol[rec.symbol] && quoteHedge(rec.notionalUsd, bySymbol[rec.symbol], stat?.fundingDailyRate ?? NaN);
  const hasSale = sale.quotedUsd > 0;
  return (
    <section className="panel wh-compare" aria-label="Compare holding, hedging and selling">
      <div>
        <h2 className="sectiontitle">Hold</h2>
        <dl className="details">
          <Row label="Risk remaining">100%</Row>
          <Row label="Worst day in latest test">{usd(latest && latest.worstUnhedged * data.measuredUsd)}</Row>
        </dl>
        <p className="k">Keep the full upside and downside.</p>
      </div>
      <div>
        <h2 className="sectiontitle">Hedge {rec && <span className="k">· Full {rec.symbol} short</span>}</h2>
        <dl className="details">
          <Row label="Median risk left in tests">{rec?.heldOutMedian == null ? "—" : riskPercent(1 - rec.heldOutMedian)}</Row>
          <Row label="Round-trip fee">{usd(quote?.roundTripFeeUsd, true)}</Row>
          <FundingRow amount={quote?.fundingUsd} />
          <Row label="Initial margin">{usd(quote?.marginUsd, true)}</Row>
        </dl>
        <p className="k">{!quote ? "No market quote available."
          : !stat ? "Funding estimate unavailable."
          : stat.fundingBasis === "7d" ? "Funding assumes the 7-day average rate holds."
          : "Funding assumes the current rate holds."}</p>
      </div>
      <div>
        <h2 className="sectiontitle">Sell</h2>
        <dl className="details">
          <Row label="Quoted value">{usd(hasSale ? sale.quotedUsd : null)}</Row>
          <Row label="Price impact and fees">{usd(hasSale ? sale.lostUsd : null, true)}</Row>
        </dl>
        <p className="k">{hasSale ? "Jupiter quotes cover only the largest holdings. Selling gives up their upside." : "No Jupiter quotes available for the largest holdings."}</p>
      </div>
    </section>
  );
}

export function WalletHedge() {
  const { authority } = usePhoenixAccount();
  const { setVisible } = useWalletModal();
  const owner = useSearchParams().get("owner")?.trim() || authority;
  const { data, error, loading, refresh } = useWalletHedge(owner);
  const own = !!authority && authority === data?.owner;
  return (
    <main className="wrap workspace wh-page">
      <div className="top">
        <div>
          <h1>Wallet Hedge</h1>
          <p className="muted">Cut your bag&apos;s market risk without selling it.</p>
        </div>
        <AddressForm key={owner} owner={owner} loading={loading} refresh={refresh} />
      </div>
      <div className="wh-stack">
        {authority && <OpenHedges key={authority} authority={authority} />}
        {!owner && (
          <section className="panel emptyposition">
            <span className="position-empty-icon"><Icon name="wallet" /></span>
            <h2 className="sectiontitle">Analyze a Solana wallet</h2>
            <p>Enter a public address above or connect your wallet to test a Phoenix short against your holdings.</p>
            <button className="accent-action" onClick={() => setVisible(true)}>Connect wallet <Icon name="next" /></button>
          </section>
        )}
        {loading && (
          <div role="status" className="panel wh-panel wh-loading">
            <span className="wh-spinner" /> Checking balances and testing hedges against 180 days of prices. This can take 5–20 seconds.
          </div>
        )}
        {error && <p role="alert" className="notice">{error} <button onClick={refresh}>Retry</button></p>}
        {data && !loading && !error && (
          <>
            <Summary data={data} />
            <div className="between wh-source k">
              <span>Analyzed {new Date(data.asOf).toLocaleString("en-US", {
                month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
              })}</span>
              <a href="https://www.coingecko.com?utm_source=pairwright&utm_medium=referral" target="_blank" rel="noreferrer">
                Data provided by CoinGecko <Icon name="external" />
              </a>
            </div>
            <div className={data.chart.length ? "wh-overview" : ""}>
              <Recommendation data={data} own={own} />
              {data.chart.length > 0 && <HedgeChart data={data} />}
            </div>
            {own && data.candidates.length > 0 && <HedgeTicket key={data.asOf} data={data} />}
            <Comparison data={data} />
            <Holdings key={data.owner} data={data} />
          </>
        )}
        <footer className="wh-method">
          <p>Using daily CoinGecko closes, Pairwright selects a Phoenix short and fits beta over 90 days,
            then tests it on the next 30 days across three rolling months. Each test selects its own market.
            Risk is the variance of daily returns.
            Tests exclude funding, fees and slippage. Cost estimates are shown separately. Past correlation can break.</p>
        </footer>
      </div>
    </main>
  );
}
