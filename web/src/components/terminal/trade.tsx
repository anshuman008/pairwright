"use client";
import Link from "next/link";
import { Icon } from "./icon";
import { PhoenixFundsActions } from "./phoenix-funds";
import { TicketEstimate } from "./ticket-estimate";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useFunding, useMarkets, usePairs, usePriceHistory } from "@/hooks/use-phoenix";
import { depositNeeded, MAX_LEGS, type ResolvedLeg, type Side } from "@/lib/phoenix/pair";
import { useWalletUsdc } from "@/hooks/use-wallet-usdc";
import {
  accountIssue,
  afterHours,
  AtomicJoin,
  group,
  Row,
  SideLabel,
  slippage,
  usd,
  usePhoenixAccount,
  useQuotes,
  type DraftLeg,
} from "./shared";
import { Ideas, MarketPicker, type PickerTarget } from "./catalog";
import { occupied, openQuote, useReview } from "./execution";
import { RatioPanel } from "./ratio-panel";
import { spotMarketFor } from "@/lib/phoenix/carry-scanner";
import {
  betaNeutral,
  decodeLegs,
  dollarNeutral,
  hedgeBeta,
  hedgeRatio,
  observations,
} from "@/lib/phoenix/pair-stats";

const initial: DraftLeg[] = [
  { symbol: "NVDA", side: "long", amount: "500" },
  { symbol: "AMD", side: "short", amount: "500" },
];
function validDraft(value: unknown): value is DraftLeg[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= MAX_LEGS &&
    value.every(
      (l) =>
        l &&
        typeof l.symbol === "string" &&
        typeof l.amount === "string" &&
        ["long", "short"].includes(l.side),
    ) &&
    new Set(value.map((l) => l.symbol)).size === value.length &&
    new Set(value.map((l) => l.side)).size === 2
  );
}
const draftEvent = "pairwright:draft-changed";
function saveDraft(next: DraftLeg[]) {
  const sorted = [...group(next, "long"), ...group(next, "short")];
  sessionStorage.setItem("pairwright:draft", JSON.stringify(sorted));
  window.dispatchEvent(new Event(draftEvent));
}
/** Beta outside this range is more likely a data artifact than a hedge ratio worth trading. */
const BETA_RANGE = [0.2, 5] as const;
const near = (a: number, b: number) => Math.abs(a - b) <= 0.01 * Math.max(1, b);
function subscribeDraft(notify: () => void) {
  window.addEventListener(draftEvent, notify);
  return () => window.removeEventListener(draftEvent, notify);
}
export function Trade() {
  const snapshot = useSyncExternalStore(
    subscribeDraft,
    () => sessionStorage.getItem("pairwright:draft"),
    () => null,
  );
  const legs = useMemo(() => {
    try {
      const draft = JSON.parse(snapshot ?? "null");
      if (validDraft(draft)) return draft;
    } catch {}
    return initial;
  }, [snapshot]);
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const ticket = useRef<HTMLElement>(null);
  const update = saveDraft;
  // Shared link: /?legs=NVDA:long:500,AMD:short:500 loads the ticket once, then the URL is cleaned.
  useEffect(() => {
    const shared = decodeLegs(new URLSearchParams(window.location.search).get("legs"));
    if (!shared) return;
    saveDraft(shared);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const setAmount = (index: number, amount: string) => {
    update(legs.map((leg, i) => i === index ? { ...leg, amount } : leg));
  };
  const catalog = useMarkets();
  const user = usePhoenixAccount();
  const { authority, account, refresh } = user;
  const wallet = useWalletUsdc(authority);
  const pairs = usePairs(authority);
  const blocked = occupied(account, pairs);
  const { setVisible } = useWalletModal();
  const { review, locked, pendingSymbols } = useReview();
  const unavailableSymbols = new Set([...blocked, ...pendingSymbols]);
  const symbols = legs.map((l) => l.symbol);
  const { marks, fresh, asOf } = useQuotes(symbols);
  const funding = useFunding(symbols);
  const betaHistory = usePriceHistory(symbols, "30D");
  const hedge = useMemo(
    () => hedgeBeta(observations(legs, betaHistory.points)),
    [legs, betaHistory.points],
  );
  const beta =
    hedge.beta != null && !hedge.issue && hedge.beta >= BETA_RANGE[0] && hedge.beta <= BETA_RANGE[1]
      ? hedge.beta
      : null;
  const currentRatio = hedgeRatio(legs);
  const sizing = !Number.isFinite(currentRatio)
    ? null
    : near(currentRatio, 1)
      ? "dollar"
      : beta != null && near(currentRatio, beta)
        ? "beta"
        : null;
  const sizingNote = betaHistory.loading
    ? "Estimating beta from 30 days of Phoenix marks…"
    : beta != null
      ? `Beta ${beta.toFixed(2)}, correlation ${hedge.correlation!.toFixed(2)}, from ${hedge.count} four-hour returns over 30 days. Beta-neutral sets the short side to ${beta.toFixed(2)}× the long dollars, so a market-wide move roughly nets out.`
      : hedge.issue ??
        `Beta ${hedge.beta?.toFixed(2)} is outside ${BETA_RANGE[0]}–${BETA_RANGE[1]}, so beta-neutral sizing is off for this pair.`;
  const quotes = legs.map((l) =>
    openQuote(
      l.symbol,
      l.side,
      l.amount,
      marks,
      catalog.bySymbol,
      blocked,
      fresh,
    ),
  );
  for (const [i, l] of legs.entries()) {
    if (pendingSymbols.has(l.symbol)) {
      quotes[i] = {
        leg: undefined,
        minimumUsd: undefined,
        issue:
          "A previous transaction for " +
          l.symbol +
          " is awaiting reconciliation.",
      };
    }
  }
  const resolved = quotes.flatMap((q) => (q.leg ? [q.leg] : []));
  const complete = resolved.length === legs.length;
  const blockedLegs = legs.filter((_, i) => quotes[i].issue).map((leg) => leg.symbol);
  const legBlocker = blockedLegs.length
    ? `Review is blocked. Check ${blockedLegs.join(", ")} above.`
    : null;
  const sum = (f: (leg: ResolvedLeg) => number) =>
    complete ? resolved.reduce((s, l) => s + f(l), 0) : NaN;
  const gross = legs.every((l) => Number(l.amount) > 0)
    ? legs.reduce((s, l) => s + Number(l.amount), 0)
    : NaN;
  const fees = sum((l) => l.feeUsd);
  const margin = sum(
    (l) => l.notional / catalog.bySymbol[l.symbol].maxLeverage,
  );
  const carry = sum((l) => {
    const rate = funding[l.symbol];
    if (!rate) return NaN;
    const fundingNotional =
      "oracle" in rate && typeof rate.oracle === "number" && rate.oracle > 0
        ? l.units * rate.oracle
        : l.notional;
    return (l.side === "long" ? -1 : 1) * fundingNotional * rate.dailyRate;
  });
  // Long perps usually pay funding; a liquid spot token for the same asset pays none.
  const spotLongs = complete
    ? resolved.flatMap((l) => {
        const spot = l.side === "long" ? spotMarketFor(l.symbol) : undefined;
        const rate = funding[l.symbol];
        return spot && rate && rate.dailyRate > 0 ? [{ spot, dailyUsd: l.notional * rate.dailyRate }] : [];
      })
    : [];
  const avoidableFunding = spotLongs.reduce((s, x) => s + x.dailyUsd, 0);
  const longLeg = legs.find((l) => l.side === "long");
  const shortLeg = legs.find((l) => l.side === "short");
  const spotRoute = spotLongs.length === 1 && legs.length === 2 && longLeg && shortLeg
    ? `/carry?spot=${encodeURIComponent(longLeg.symbol)}&hedge=${encodeURIComponent(shortLeg.symbol)}&usd=${encodeURIComponent(longLeg.amount)}`
    : null;
  let issue = accountIssue(user);
  // Short on Phoenix collateral: top it up from the wallet in the same transaction.
  const deposit = account && complete ? depositNeeded(margin + fees, account.withdrawableUsd) : 0;
  if (!issue && deposit > 0) {
    if (wallet.balance == null)
      issue = wallet.error ? "Couldn’t read your wallet’s USDC balance. Try again." : "Checking your wallet’s USDC…";
    else if (wallet.balance < deposit)
      issue = `This pair needs about ${usd(margin + fees)} of margin and fees. Phoenix has ${usd(account!.withdrawableUsd)} free, so it needs a ${usd(deposit)} USDC deposit, and your wallet has ${usd(wallet.balance)}. Add USDC to your wallet or reduce the size.`;
  }
  const pick = (side: Side, symbol: string) => {
    if (!picker) return;
    update(
      picker.replace
        ? legs.map((l) => (l.symbol === picker.replace ? { ...l, symbol } : l))
        : [...legs, { symbol, side, amount: "500" }],
    );
    setPicker(null);
  };
  return (
    <main className="wrap workspace pair-workspace">
      <div className="top">
        <h1>Pair terminal</h1>
        <span className="venue-label">Phoenix perps <span className="feed-status" data-live={fresh}>{fresh ? "Live marks" : "Awaiting marks"}</span></span>
      </div>
      <div className="layout">
        <RatioPanel
          legs={legs}
          markets={catalog.bySymbol}
          marks={marks}
          fresh={fresh}
        />
        <aside className="ticket panel pair-ticket" ref={ticket} tabIndex={-1}>
          <div className="between ticket-heading">
            <h2 className="sectiontitle">Order ticket</h2>
            <span className="count">
              {legs.length} / {MAX_LEGS} legs
            </span>
          </div>
          {legs.map((l, i) => {
            const m = catalog.bySymbol[l.symbol];
            const quote = quotes[i];
            const minimumUsd = quote.minimumUsd?.toFixed(2);
            const noteId = `leg-note-${l.symbol}`;
            return (
              <div key={l.symbol} className="leg">
                <div className="between">
                  <SideLabel side={l.side} />
                  <span className="mark">
                    Mark {usd(marks[l.symbol], true)}
                    {!fresh && asOf && marks[l.symbol] > 0
                      ? " · " +
                        new Date(asOf).toISOString().slice(11, 19) +
                        " UTC"
                      : ""}
                  </span>
                </div>
                <div className="legbody">
                  <button
                    className="sym"
                    aria-label={`Change ${l.side} market ${l.symbol}`}
                    onClick={() =>
                      setPicker({ side: l.side, replace: l.symbol })
                    }
                  >
                    {l.symbol} <Icon name="down" />
                  </button>
                  <label className="notion">
                    <input
                      aria-label={`${l.symbol} ${l.side} amount in USD`}
                      aria-describedby={quote.issue ? noteId : undefined}
                      aria-invalid={quote.minimumUsd !== undefined || undefined}
                      inputMode="decimal"
                      value={l.amount}
                      onChange={(e) => {
                        if (/^\d*\.?\d*$/.test(e.target.value))
                          setAmount(i, e.target.value);
                      }}
                    />
                    <small>USD</small>
                  </label>
                </div>
                {quote.issue && (
                  <div className="legnote">
                    <p id={noteId}>{quote.issue}</p>
                    {minimumUsd !== undefined && (
                      <button
                        className="remove"
                        onClick={() => setAmount(i, minimumUsd)}
                      >
                        Use {usd(quote.minimumUsd)} with 2% headroom
                      </button>
                    )}
                  </div>
                )}
                {afterHours(m) && <p className="notice">{afterHours(m)}</p>}
                {group(legs, l.side).length > 1 && (
                  <button
                    className="remove"
                    onClick={() => update(legs.filter((leg) => leg !== l))}
                  >
                    Remove {l.symbol}
                  </button>
                )}
              </div>
            );
          })}
          <div className="controls between">
            <button
              disabled={legs.length >= MAX_LEGS}
              onClick={() => setPicker({ side: "long" })}
            >
              {legs.length >= MAX_LEGS ? "4-leg limit" : <><Icon name="add" /> Add leg</>}
            </button>
            <span className="slip">Slippage / leg &nbsp;{slippage}</span>
          </div>
          <div className="sizing">
            <div className="between">
              <span className="k">Sizing</span>
              <div className="ranges" role="group" aria-label="Pair sizing">
                <button
                  className={"period " + (sizing === "dollar" ? "sel" : "")}
                  aria-pressed={sizing === "dollar"}
                  onClick={() => update(dollarNeutral(legs))}
                >
                  Dollar-neutral
                </button>
                <button
                  className={"period " + (sizing === "beta" ? "sel" : "")}
                  aria-pressed={sizing === "beta"}
                  disabled={beta == null}
                  onClick={() => beta != null && update(betaNeutral(legs, beta))}
                >
                  Beta-neutral
                </button>
              </div>
            </div>
            <p className="sizing-note">{sizingNote}</p>
          </div>
          <AtomicJoin legs={legs} />
          <dl className="ticket-estimates" aria-label="Order estimates">
            <TicketEstimate label="Gross notional" description="The sum of the entered dollar amounts across all legs.">
              {usd(gross)}
            </TicketEstimate>
            <TicketEstimate label="Est. opening fees" description="The combined Phoenix taker fees for opening all legs at their quoted sizes.">
              {usd(fees)}
            </TicketEstimate>
            <TicketEstimate label="Est. initial margin" description="The collateral required to open all legs at their quoted sizes, before fees.">
              {usd(margin)}
            </TicketEstimate>
            <TicketEstimate label="Est. net funding / day" description="Estimated daily funding across the pair at each market’s 7-day average funding rate. Positive means you receive funding. Negative means you pay it.">
              {Number.isFinite(carry) ? (
                <span className={carry > 0 ? "funding-credit" : carry < 0 ? "funding-debit" : undefined}>
                  {carry > 0 ? "+" : ""}{usd(carry, Math.abs(carry) < 0.01)}
                </span>
              ) : <span className="estimate-unavailable">Unavailable</span>}
            </TicketEstimate>
          </dl>
          {avoidableFunding >= 0.01 && (
            <p className="accountnote spot-alternative">
              The long {spotLongs.length > 1 ? "legs pay" : "leg pays"} about {usd(avoidableFunding)}/day in funding.
              Holding {spotLongs.map((x) => x.spot.spotSymbol).join(", ")} as spot pays none.{" "}
              {spotRoute && (
                <Link href={spotRoute}>
                  Open as {spotLongs[0].spot.spotSymbol} spot + {shortLeg?.symbol} short <Icon name="next" />
                </Link>
              )}
            </p>
          )}
          <dl className="ticket-collateral">
            <Row label="Free collateral">{usd(account?.withdrawableUsd)}</Row>
            {deposit > 0 && <Row label="Deposit from wallet">{usd(deposit)} USDC</Row>}
          </dl>
          {account && account.state !== "uninitialized" && <PhoenixFundsActions />}
          {deposit > 0 && !issue && (
            <p className="accountnote">
              Phoenix needs more margin for this size. {usd(deposit)} USDC moves from your wallet into
              Phoenix first, in the same transaction as the legs. You still sign once.
            </p>
          )}
          {catalog.error && (
            <p className="notice">
              Phoenix market catalog unavailable.{" "}
              <button onClick={() => location.reload()}>Retry</button>
            </p>
          )}
          {issue && <p className="accountnote">{issue}</p>}
          {legBlocker && <p className="accountnote" role="status">{legBlocker}</p>}
          {account?.state === "uninitialized" ? (
            <>
              <PhoenixFundsActions className="funds-create" />
              <button className="secondary" onClick={refresh}>
                Check account again
              </button>
            </>
          ) : user.error && authority ? (
            <button className="cta" onClick={refresh}>
              Retry account lookup <Icon name="next" />
            </button>
          ) : (
            <button
              className="cta"
              disabled={!!authority && (!!issue || !complete || locked)}
              onClick={() => {
                if (!authority) setVisible(true);
                else if (!issue && complete)
                  review({ authority, legs: resolved, depositUsd: deposit });
              }}
            >
              {authority ? "Review pair" : "Connect wallet"} <Icon name="next" />
            </button>
          )}
        </aside>
        <Ideas
          markets={catalog.bySymbol}
          loading={catalog.loading}
          onLoad={(next) => {
            update(next);
            requestAnimationFrame(() => {
              ticket.current?.focus();
              ticket.current?.scrollIntoView({ block: "nearest" });
            });
          }}
        />
      </div>
      {picker && (
        <MarketPicker
          target={picker}
          markets={catalog.markets}
          loading={catalog.loading}
          error={catalog.error}
          legs={legs}
          blocked={unavailableSymbols}
          onPick={pick}
          onDismiss={() => setPicker(null)}
        />
      )}
    </main>
  );
}
