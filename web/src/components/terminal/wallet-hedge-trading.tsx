"use client";

import { useState } from "react";
import { useMarkets, useMarketStats, usePairs } from "@/hooks/use-phoenix";
import { useHedgeBasket, useHedgeRecords } from "@/hooks/use-wallet-hedge";
import { useWalletUsdc } from "@/hooks/use-wallet-usdc";
import { hedgeHealth, HOLD_DAYS, quoteHedge, type HedgeRecord } from "@/lib/hedge/plan";
import type { WalletHedgeAnalysis } from "@/lib/hedge/types";
import type { PairRecord } from "@/lib/pairs-store";
import { DEFAULT_SLIPPAGE, depositNeeded } from "@/lib/phoenix/pair";
import { changed, occupied, openQuote, useReview } from "./execution";
import { Icon } from "./icon";
import { PhoenixFundsActions } from "./phoenix-funds";
import { accountIssue, Logo, Row, SideLabel, usd, usePhoenixAccount, useQuotes } from "./shared";
import { percent } from "./wallet-hedge-chart";

export function FundingRow({ amount }: { amount?: number | null }) {
  const direction = amount ? (amount > 0 ? " received" : " paid") : "";
  return (
    <Row label={HOLD_DAYS + "d funding" + direction}>
      <span className={amount ? (amount > 0 ? "long" : "short") : ""}>
        {usd(Math.abs(amount ?? NaN), true)}
      </span>
    </Row>
  );
}

export function HedgeTicket({ data }: { data: WalletHedgeAnalysis }) {
  const [symbol, setSymbol] = useState(data.recommendation?.symbol ?? data.candidates[0].symbol);
  const [size, setSize] = useState(100);
  const [accepted, setAccepted] = useState(false);
  const user = usePhoenixAccount();
  const { authority, account, refresh } = user;
  const pairs = usePairs(authority);
  const wallet = useWalletUsdc(authority);
  const { bySymbol, error, loading } = useMarkets();
  const { marks, fresh } = useQuotes([symbol]);
  const stats = useMarketStats();
  const { review, locked, pendingSymbols } = useReview();
  const candidate = data.candidates.find((c) => c.symbol === symbol)!;
  const market = bySymbol[symbol];
  const hedgeRatio = size / 100;
  const basketUsdAtOpen = data.measuredUsd * hedgeRatio;
  const target = candidate.beta * basketUsdAtOpen;
  const blocked = occupied(account, pairs);
  const { leg, issue } = openQuote(symbol, "short", String(target), marks, bySymbol, blocked, fresh);
  const estimate = leg && quoteHedge(leg.notional, market, stats[symbol]?.fundingDailyRate ?? NaN);
  const depositUsd = account && leg && estimate
    ? depositNeeded(estimate.marginUsd + leg.feeUsd, account.withdrawableUsd)
    : 0;

  let blocker = accountIssue(user);
  if (!blocker) {
    if (error) blocker = "Phoenix markets unavailable. Retrying…";
    else if (pendingSymbols.has(symbol)) blocker = "A previous transaction for " + symbol + " is pending.";
    else if (!market && !loading) blocker = symbol + " is unavailable. Choose another market.";
    else if (!size) blocker = "Choose a hedge size above 0%.";
    else if (blocked.has(symbol)) blocker = "You already have a " + symbol + " position. Choose another market for this hedge.";
    else if (issue) blocker = issue;
    else if (depositUsd > 0 && wallet.balance == null)
      blocker = wallet.error ? "Couldn’t read your wallet’s USDC balance." : "Checking your wallet’s USDC…";
    else if (depositUsd > (wallet.balance ?? 0))
      blocker = "Your wallet has " + usd(wallet.balance) + ". Add USDC or reduce the hedge size.";
  }
  const reliable = data.recommendation?.reliable;
  const ready = !blocker && !locked && (reliable || accepted) && !!leg && authority === data.owner;

  function reviewOpen() {
    if (!ready || !authority || !leg) return;
    const basket = data.holdings
      .filter((h) => h.status === "measured")
      .map(({ mint, symbol, amount }) => ({ mint, symbol, amount }));
    review({
      authority,
      legs: [leg],
      depositUsd,
      hedge: { beta: candidate.beta, hedgeRatio, basket, basketUsdAtOpen },
    });
  }

  return (
    <section className="panel wh-panel wh-ticket">
      <div>
        <div className="between">
          <h2 className="sectiontitle">Hedge ticket</h2>
          <SideLabel side="short">{symbol} short</SideLabel>
        </div>
        <label className="wh-picker">
          Phoenix market
          <select value={symbol} onChange={(event) => {
            setSymbol(event.target.value);
            setAccepted(false);
          }}>
            {data.candidates.map((c) => {
              const active = bySymbol[c.symbol]?.status === "active";
              return (
                <option key={c.symbol} value={c.symbol} disabled={!active}>
                  {c.symbol} · Beta {c.beta.toFixed(2)} · R² {c.r2.toFixed(2)}{!loading && !active && " · Unavailable"}
                </option>
              );
            })}
          </select>
        </label>
        <label className="wh-picker">
          <span className="between">Share of full beta hedge <strong>{size}%</strong></span>
          <input type="range" min={0} max={100} value={size} onChange={(event) => setSize(Number(event.target.value))} />
        </label>
        <p className="accountnote">Target short of {usd(target, true)} against {usd(basketUsdAtOpen)} of the basket.</p>
        {(size !== 100 || symbol !== data.recommendation?.symbol) && (
          <p className="notice">The test results above don’t measure this custom hedge.</p>
        )}
      </div>
      <dl className="details">
        <Row label="Short units">{leg ? leg.units.toFixed(leg.decimals) + " " + symbol : "—"}</Row>
        <Row label="Notional">{usd(leg?.notional, true)}</Row>
        <Row label="Opening fee">{usd(leg?.feeUsd, true)}</Row>
        <Row label="Initial margin">{usd(estimate?.marginUsd, true)}</Row>
        <FundingRow amount={estimate?.fundingUsd} />
        <Row label="Free collateral">{usd(account?.withdrawableUsd)}</Row>
        {depositUsd > 0 && <Row label="Deposit from wallet">{usd(depositUsd)} USDC</Row>}
      </dl>
      <div>
        {account && <PhoenixFundsActions className={account.state === "uninitialized" ? "funds-create" : "funds-actions"} />}
        {depositUsd > 0 && <p className="accountnote">The deposit and short use one transaction and one signature.</p>}
        <p className="accountnote">Funding can change. A rising market can liquidate the short if Phoenix collateral runs low.</p>
        {blocker && <p className="accountnote" role="status">{blocker}</p>}
        {account?.state === "uninitialized" || user.error ? (
          <button className="secondary" onClick={refresh}>Check account again</button>
        ) : (
          <>
            {!reliable && (
              <label className="notice wh-ack">
                <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
                I understand this hedge failed to pass held-out tests and may increase my risk.
              </label>
            )}
            <button className="cta" disabled={!ready} onClick={reviewOpen}>Review hedge <Icon name="next" /></button>
          </>
        )}
      </div>
    </section>
  );
}

export function OpenHedges({ authority }: { authority: string }) {
  const records = useHedgeRecords(authority);
  const pairs = usePairs(authority);
  const open = records.flatMap((record) => {
    const pair = pairs.find((p) => p.id === record.id && p.status === "open");
    return pair && record.status === "open" ? [{ record, pair }] : [];
  });
  if (!open.length) return null;
  return (
    <section>
      <div className="between">
        <h2 className="sectiontitle">Open hedges</h2>
        <span className="count">Connected wallet · This device</span>
      </div>
      {open.map(({ pair, record }) => (
        <OpenHedge key={record.id} authority={authority} record={record} pair={pair} />
      ))}
    </section>
  );
}

function OpenHedge({ authority, record, pair }: { authority: string; record: HedgeRecord; pair: PairRecord }) {
  const user = usePhoenixAccount();
  const { symbol, beta, hedgeRatio, basket, basketUsdAtOpen } = record;
  const { data, error } = useHedgeBasket(authority, basket.map((h) => h.mint));
  const { marks, fresh } = useQuotes([symbol]);
  const { bySymbol } = useMarkets();
  const { review, locked, pendingSymbols } = useReview();
  const market = bySymbol[symbol];
  const mark = marks[symbol];
  const altered = !!user.account && changed(pair, user.account);
  const unpriced = data && Object.values(data).some((h) => h.amount > 0 && h.priceUsd == null);
  const health = data && !error && fresh && !altered ? hedgeHealth(record, data, mark) : null;
  const net = health ? health.basketPnlUsd + health.shortPnlUsd : NaN;
  const blocker = accountIssue(user) ||
    (altered ? "Position changed on Phoenix. Check the short before closing." :
    pendingSymbols.has(symbol) ? "A transaction is pending for this market." :
    market?.status !== "active" ? "Market unavailable." :
    !fresh ? "Waiting for a fresh quote." : "");

  function reviewClose() {
    if (blocker || locked || user.authority !== authority) return;
    const legs = pair.legs.map((leg) => {
      const notional = leg.units * mark;
      return {
        ...leg, mark, notional, usd: notional,
        feeUsd: notional * market.takerFee,
        decimals: market.baseLotsDecimals,
        limitPrice: mark * (1 + DEFAULT_SLIPPAGE),
      };
    });
    review({ authority, pair, legs, hedge: { beta, hedgeRatio, basket, basketUsdAtOpen } });
  }

  return (
    <article className="panel positioncard">
      <div className="between">
        <h3 className="position-market-name">
          <Logo symbol={symbol} market={market} /> {symbol} short · {percent(hedgeRatio)}
        </h3>
        <button className="accent-action" disabled={!!blocker || locked} onClick={reviewClose}>
          Close <Icon name="next" />
        </button>
      </div>
      {blocker && <p className="accountnote">{blocker}</p>}
      {error || unpriced ? (
        <p className="notice">Basket prices unavailable. Retrying…</p>
      ) : health ? (
        <>
          <dl className="positionmetrics">
            <Row label="Covered basket · open → now">{usd(basketUsdAtOpen)} → {usd(health.coveredUsd)}</Row>
            <Row label="Short · actual / target">{usd(health.actualNotionalUsd)} / {usd(health.targetNotionalUsd)}</Row>
            <Row label="Drift">{health.targetNotionalUsd ? (health.drift > 0 ? "+" : "") + percent(health.drift, 1) : "No target"}</Row>
            <Row label="Basket P&L">{usd(health.basketPnlUsd)}</Row>
            <Row label="Short P&L">{usd(health.shortPnlUsd)}</Row>
            <Row label="Net P&L"><span className={net < 0 ? "short" : "long"}>{usd(net)}</span></Row>
          </dl>
          {(!health.targetNotionalUsd || Math.abs(health.drift) > 0.15) && (
            <p className="notice">{health.targetNotionalUsd ? "Short size is more than 15% off target." : "The short has no remaining basket to hedge."}</p>
          )}
          <p className="accountnote">Basket P&L includes balance changes. Net excludes fees and funding.</p>
        </>
      ) : !blocker && <p className="accountnote">Checking basket…</p>}
      {!!health?.missing.length && <p className="notice">No longer held · {health.missing.join(", ")}</p>}
    </article>
  );
}
