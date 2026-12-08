"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useCarryPositions } from "@/hooks/use-carry";
import { useReview } from "./execution";
import { useHeldHedge, useHeldJitoSol } from "@/hooks/use-held-hedge";
import { useFunding } from "@/hooks/use-phoenix";
import type { CarryRecord } from "@/lib/carry-store";
import {
  jitoAmount,
  jitoAmountText,
  hedgeSize,
} from "@/lib/phoenix/held-hedge";
import type { MarketInfo } from "@/lib/phoenix/markets";
import { CARRY_ASSETS } from "@/lib/phoenix/carry";
import { CarrySpotLogo } from "./carry-spot-logo";
import { openingBudget, solscanTx } from "@/lib/phoenix/pair";
import { Icon } from "./icon";
import { ShareCarry } from "./share-trade";
import { PhoenixFundsActions } from "./phoenix-funds";
import { quantity } from "./carry-review";
import {
  accountIssue,
  Dialog,
  Row,
  slippage,
  usd,
  usePhoenixAccount,
  useQuotes,
} from "./shared";
import { TicketEstimate } from "./ticket-estimate";

const percentages = [25, 50, 100];

export function HeldHedgeTicket({
  market,
  modeControl,
}: {
  market?: MarketInfo;
  modeControl: ReactNode;
}) {
  const user = usePhoenixAccount();
  const { authority, account } = user;
  const { setVisible } = useWalletModal();
  const positionRecords = useCarryPositions(authority);
  const { pendingSymbols, locked } = useReview();
  const wallet = useHeldJitoSol(authority);
  const { marks, fresh } = useQuotes(["SOL"]);
  const funding = useFunding(["SOL"]).SOL;
  const [amount, setAmount] = useState("");
  const [review, setReview] = useState<bigint>();
  const raw = jitoAmount(amount);
  const held = wallet && "held" in wallet ? wallet.held : null;
  const rate = wallet && "rate" in wallet ? wallet.rate : null;
  const mark = fresh ? marks.SOL : NaN;
  const exposure = rate == null ? NaN : (Number(raw) / 1e9) * rate;
  const units =
    rate != null && market
      ? hedgeSize(raw, rate, market.baseLotsDecimals)
      : NaN;
  const sized = units > 0;
  const notional = sized ? units * mark : NaN;
  const oneWayFee = market ? notional * market.takerFee : NaN;
  const margin = market ? notional / market.maxLeverage : NaN;
  const sevenDayFunding =
    funding && sized && fresh
      ? 7 *
        units *
        (funding.oracle > 0 ? funding.oracle : mark) *
        funding.dailyRate
      : NaN;
  let issue = accountIssue(user);
  if (!issue) {
    if (pendingSymbols.has("SOL") || locked)
      issue = "A previous SOL transaction is awaiting confirmation.";
    else if (
      account?.positions.some((p) => p.symbol === "SOL" && p.units !== 0) ||
      positionRecords.some(
        (r) => r.shortSymbol === "SOL" && r.status === "open",
      )
    )
      issue = "Close your existing SOL position before opening another hedge.";
    else if (wallet && "error" in wallet) issue = wallet.error;
    else if (held == null)
      issue = "Checking your JitoSOL balance and exchange rate…";
    else if (held === BigInt(0)) issue = "This wallet has no JitoSOL to hedge.";
    else if (raw > held)
      issue = "Enter an amount within your wallet’s JitoSOL balance.";
    else if (market && market.status !== "active")
      issue = "The Phoenix SOL market is unavailable.";
    else if (!fresh || !market) issue = "Waiting for a fresh Phoenix mark.";
    else if (!sized)
      issue =
        raw > BigInt(0)
          ? "Increase the amount to cover one Phoenix lot."
          : "Choose how much JitoSOL to hedge.";
    else if (
      account &&
      margin + oneWayFee > openingBudget(account.withdrawableUsd)
    )
      issue =
        "Margin and the opening fee exceed your budget after reserving 10% of free Phoenix collateral.";
  }
  return (
    <section className="panel ticket carry-ticket">
      <div className="ticket-heading">
        <h2 className="sectiontitle">Hedge JitoSOL</h2>
      </div>
      {modeControl}
      <div className="carry-size-field">
        <label htmlFor="held-jito-amount">JitoSOL to hedge</label>
        <div className="notion carry-amount">
          <input
            id="held-jito-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => {
              if (/^\d*\.?\d{0,9}$/.test(e.target.value))
                setAmount(e.target.value);
            }}
          />
          <small className="carry-unit"><CarrySpotLogo mint={CARRY_ASSETS[0].spotMint} symbol="SOL" />JitoSOL</small>
        </div>
      </div>
      <div className="hedge-amount-actions">
        <span>Balance {held == null ? "—" : jitoAmountText(held)}</span>
        <div role="group" aria-label="Percent of wallet balance">
          {percentages.map((percent) => (
            <button
              key={percent}
              className="accent-action"
              disabled={!held}
              onClick={() => {
                if (held != null)
                  setAmount(
                    jitoAmountText((held * BigInt(percent)) / BigInt(100)),
                  );
              }}
            >
              {percent}%
            </button>
          ))}
        </div>
      </div>
      <dl className="details">
        <Row label="SOL exposure at stake-pool rate">
          {quantity(exposure)} SOL
        </Row>
        <Row label="Phoenix short">
          {sized ? quantity(units) + " SOL" : "—"}
        </Row>
        <Row label="SOL left exposed">
          {sized ? quantity(Math.max(0, exposure - units)) + " SOL" : "—"}
        </Row>
        <Row label="Free Phoenix collateral">
          {usd(account?.withdrawableUsd)}
        </Row>
      </dl>
      <dl className="ticket-estimates" aria-label="Hedge estimates">
        <TicketEstimate
          label="Est. initial margin"
          description="Indicative Phoenix margin at the current SOL mark. Solana simulation checks the actual collateral requirement."
        >
          {usd(margin)}
        </TicketEstimate>
        <TicketEstimate
          label="Est. Phoenix fees"
          description="Opening and closing taker fees, each estimated at the current mark. Excludes network fees and bid-ask spread."
        >
          {usd(oneWayFee, true)} each
        </TicketEstimate>
        <TicketEstimate
          label="Short funding per day"
          description="Estimated daily funding on the sized SOL short at the 7-day average rate."
        >
          {usd(sevenDayFunding / 7, true)}
        </TicketEstimate>
        <TicketEstimate
          label="7-day funding"
          description="Funding on the SOL short if the 7-day average rate and current price persist for seven days. Rates can reverse."
        >
          {usd(sevenDayFunding, true)}
        </TicketEstimate>
        <TicketEstimate
          label="7-day net funding"
          description="Projected short funding less both estimated Phoenix taker fees. Excludes price changes, spread and network fees."
        >
          {usd(sevenDayFunding - 2 * oneWayFee, true)}
        </TicketEstimate>
      </dl>
      <p className="accountnote">
        JitoSOL stays in your wallet and keeps earning staking rewards. The
        stake-pool rate sizes the hedge. JitoSOL’s market price can trade away
        from that rate.
      </p>
      {authority && issue && (
        <p className="accountnote">
          {issue}
        </p>
      )}
      {account?.state === "uninitialized" ? (
        <PhoenixFundsActions className="funds-create" />
      ) : (
        <button
          className="cta"
          disabled={!!authority && !!issue}
          onClick={() => (authority ? setReview(raw) : setVisible(true))}
        >
          {authority ? "Review hedge" : "Connect wallet"} <Icon name="next" />
        </button>
      )}
      {review != null && (
        <HeldHedgeReview raw={review} onDismiss={() => setReview(undefined)} />
      )}
    </section>
  );
}

const stages = {
  idle: "",
  quoting: "Checking the Phoenix account…",
  simulating: "Simulating the Phoenix order…",
  signing: "Approve the transaction in your wallet.",
  confirming: "Waiting for Solana confirmation…",
  confirmed: "Transaction confirmed.",
  failed: "Transaction failed.",
};

export function HeldHedgeReview({
  raw,
  record,
  onDismiss,
}: {
  raw: bigint;
  record?: CarryRecord;
  onDismiss: () => void;
}) {
  const user = usePhoenixAccount();
  const { refresh, account } = user;
  const { quote, state, submit } = useHeldHedge();
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof quote>>>();
  const [error, setError] = useState("");
  const sent = useRef(false);
  useEffect(() => {
    let active = true;
    quote(raw, record)
      .then((result) => {
        if (active) setPlan(result);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      active = false;
    };
  }, [quote, raw, record]);
  const busy = ["quoting", "simulating", "signing", "confirming"].includes(
    state.stage,
  );
  const blocker =
    accountIssue(user) ||
    (plan?.margin != null &&
    account &&
    plan.margin + plan.short.feeUsd > openingBudget(account.withdrawableUsd)
      ? "The short requires more Phoenix collateral."
      : "");
  async function sign() {
    if (!plan || blocker || sent.current) return;
    sent.current = true;
    await submit(raw, plan, record);
    refresh();
  }
  return (
    <Dialog
      title={record ? "Remove JitoSOL hedge" : "Open JitoSOL hedge"}
      onDismiss={() => {
        if (!busy) onDismiss();
      }}
    >
      <p className="accountnote">
        {record
          ? "Buy back the tracked SOL short on Phoenix. Your JitoSOL stays in your wallet."
          : "Open a SOL short on Phoenix against the JitoSOL in your wallet."}
      </p>
      {plan && (
        <dl className="details">
          {!record && (
            <Row label="JitoSOL covered">{jitoAmountText(raw)} JitoSOL</Row>
          )}
          <Row label={record ? "Reduce-only buy" : "Sell short"}>
            {quantity(plan.short.units)} SOL
          </Row>
          <Row label="Price limit">{usd(plan.short.limitPrice)}</Row>
          <Row label="Slippage limit">{slippage}</Row>
          <Row label="Est. Phoenix taker fee">
            {usd(plan.short.feeUsd, true)}
          </Row>
          {!record && <Row label="Est. initial margin">{usd(plan.margin)}</Row>}
        </dl>
      )}
      <div className="receiptcopy" aria-live="polite">
        {stages[state.stage] ||
          (!plan && !error ? "Quoting the SOL order…" : "")}
      </div>
      {(error || state.error) && (
        <p className="notice" role="alert">
          {error || state.error}
        </p>
      )}
      {blocker && state.stage === "idle" && <p className="notice">{blocker}</p>}
      {state.signature && (
        <a
          className="all"
          href={solscanTx(state.signature)}
          target="_blank"
          rel="noreferrer"
        >
          View on Solscan <Icon name="external" />
        </a>
      )}
      {state.stage === "confirmed" && !record && (
        <ShareCarry
          carry={{ asset: "jitosol", short: plan?.short.units }}
          label="JitoSOL"
          perp="SOL"
          held
          signature={state.signature}
        />
      )}
      {state.stage === "idle" && !error ? (
        <button className="cta" disabled={!plan || !!blocker} onClick={sign}>
          Sign to {record ? "remove" : "open"} hedge <Icon name="next" />
        </button>
      ) : (
        !busy && (
          <button className="cta" onClick={onDismiss}>
            Done <Icon name="next" />
          </button>
        )
      )}
    </Dialog>
  );
}
