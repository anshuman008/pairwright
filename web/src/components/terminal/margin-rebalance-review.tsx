"use client";
import { useEffect, useRef, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { useMarginRebalance } from "@/hooks/use-hedge-health";
import type { CarryAsset, CarryRecord } from "@/hooks/use-carry";
import { solscanTx } from "@/lib/phoenix/pair";
import { RebalanceNotNeeded, type RebalanceInput, type RebalancePlan } from "@/lib/phoenix/rebalance";
import { percent } from "./carry-history";
import { quantity } from "./carry-review";
import { Dialog, Row, usd } from "./shared";
import { Icon } from "./icon";

const stages = {
  idle: "",
  quoting: "Preparing quote…",
  simulating: "Simulating the swap, buyback and deposit…",
  signing: "Approve the transaction in your wallet.",
  confirming: "Waiting for confirmation…",
  confirmed: "Margin rebalanced.",
  failed: "Rebalance failed.",
};

export function MarginRebalanceReview({
  asset,
  record,
  input,
  walletSpot,
  issue,
  onConfirmed,
  onDismiss,
}: {
  asset: CarryAsset;
  record: CarryRecord;
  input: RebalanceInput;
  /** Raw spot units in the wallet now. */
  walletSpot: bigint;
  issue: string;
  onConfirmed: () => void;
  onDismiss: () => void;
}) {
  const { connection } = useConnection();
  const { quote, rebalance, state } = useMarginRebalance();
  const [plan, setPlan] = useState<RebalancePlan>();
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const submitted = useRef(false);
  // Quote once per opening; the inputs keep ticking while the dialog is open.
  const initial = useRef({ input, walletSpot });
  useEffect(() => {
    let active = true;
    quote(asset, record, initial.current.input, initial.current.walletSpot).then(
      (p) => active && setPlan(p),
      (e) =>
        active &&
        setError(
          e instanceof RebalanceNotNeeded
            ? "The liquidation buffer is already healthy. Nothing to rebalance."
            : String(e?.message ?? e),
        ),
    );
    return () => {
      active = false;
    };
  }, [quote, asset, record]);

  const idle = state.stage === "idle";
  const busy = checking || (!idle && state.stage !== "confirmed" && state.stage !== "failed");
  async function sign() {
    if (!plan || issue || error || !idle || submitted.current) return;
    submitted.current = true;
    setChecking(true);
    try {
      if ((await connection.getBlockHeight("confirmed")) >= plan.lastValidBlockHeight)
        throw new Error("Quote expired. Reopen Rebalance margin for a fresh quote.");
      if (await rebalance(record, plan)) onConfirmed();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  }
  const spot = (raw: bigint) => quantity(Number(raw) / 10 ** asset.spotDecimals);
  return (
    <Dialog title="Review margin rebalance" onDismiss={() => !busy && onDismiss()}>
      <h3>Unwind {plan ? percent(plan.fraction) : "part"} of both legs into Phoenix margin</h3>
      <p className="accountnote">
        One transaction sells part of the {asset.label} in your wallet, buys back the same share of the{" "}
        {asset.perp} short (reduce-only) and deposits the USDC into your Phoenix account. The hedge stays
        neutral; the position gets smaller and safer.
      </p>
      {plan && (
        <dl className="details">
          <Row label={`Sell ${asset.label}`}>
            {spot(plan.sellAmount)} via {plan.route}
          </Row>
          <Row label={`Buy back ${asset.perp}`}>
            {quantity(plan.buyUnits)} · limit {usd(plan.limitPrice, true)}
          </Row>
          <Row label="Deposit to Phoenix">
            {usd(Number(plan.depositAmount) / 1e6, true)} guaranteed minimum
          </Row>
          <Row label="Liquidation distance">
            {percent(plan.before.liquidationDistance)} → {percent(plan.after.liquidationDistance)}
          </Row>
          <Row label="Liquidation price">
            {usd(plan.before.liquidationPrice)} → {usd(plan.after.liquidationPrice)}
          </Row>
          <Row label="Hedge drift after">{percent(plan.after.drift)}</Row>
          <Row label="Phoenix taker fee">{usd(plan.feeUsd, true)}</Row>
          <Row label="Swap price impact">{percent(plan.priceImpact)}</Row>
        </dl>
      )}
      <p className="receiptcopy" role="status">
        {stages[state.stage] ||
          (checking ? "Checking quote expiry…" : !plan && !error ? "Quoting Jupiter and Phoenix…" : "")}
      </p>
      {(error || state.error || (idle && issue)) && (
        <p className="notice carry-error" role="alert">
          {error || state.error || issue}
        </p>
      )}
      {state.signature && (
        <a className="all" href={solscanTx(state.signature)} target="_blank" rel="noreferrer">
          View transaction on Solscan <Icon name="external" />
        </a>
      )}
      {idle && !error ? (
        <button className="cta" disabled={!plan || !!issue || busy} onClick={sign}>
          Sign rebalance <Icon name="next" />
        </button>
      ) : (
        !busy && (
          <button className="cta" onClick={onDismiss}>
            {state.stage === "confirmed" ? "Done" : "Back to Carry"}
          </button>
        )
      )}
    </Dialog>
  );
}
