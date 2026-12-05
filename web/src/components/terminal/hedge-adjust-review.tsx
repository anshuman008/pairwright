"use client";
import { useEffect, useRef, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { useHedgeAdjust } from "@/hooks/use-hedge-health";
import type { CarryAsset, CarryRecord } from "@/hooks/use-carry";
import type { HedgeAdjustPlan } from "@/lib/phoenix/hedge-health";
import { solscanTx } from "@/lib/phoenix/pair";
import { Dialog, Row, usd } from "./shared";
import { quantity } from "./carry-review";
import { Icon } from "./icon";

const stages = {
  idle: "",
  quoting: "Preparing quote…",
  simulating: "Simulating Phoenix order…",
  signing: "Approve the order in your wallet.",
  confirming: "Waiting for confirmation…",
  confirmed: "Re-hedge confirmed.",
  failed: "Re-hedge failed.",
};

export function HedgeAdjustReview({
  asset,
  record,
  units,
  issue,
  onConfirmed,
  onDismiss,
}: {
  asset: CarryAsset;
  record: CarryRecord;
  units: number;
  issue: string;
  onConfirmed: () => void;
  onDismiss: () => void;
}) {
  const { connection } = useConnection();
  const { quote, adjust, state } = useHedgeAdjust();
  const [plan, setPlan] = useState<HedgeAdjustPlan>();
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const submitted = useRef(false);
  useEffect(() => {
    let active = true;
    quote(asset, units).then(
      (p) => {
        if (active) setPlan(p);
      },
      (e) => {
        if (active) setError(String(e?.message ?? e));
      },
    );
    return () => {
      active = false;
    };
  }, [quote, asset, units]);

  const idle = state.stage === "idle";
  const busy =
    checking ||
    (!idle && state.stage !== "confirmed" && state.stage !== "failed");
  async function sign() {
    if (!plan || issue || error || !idle || submitted.current) return;
    submitted.current = true;
    setChecking(true);
    try {
      if (
        (await connection.getBlockHeight("confirmed")) >=
        plan.lastValidBlockHeight
      )
        throw new Error("Quote expired. Reopen Re-hedge for a fresh quote.");
      if (await adjust(record, plan)) onConfirmed();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  }
  const size = quantity(Math.abs(units)) + " " + asset.perp;
  return (
    <Dialog
      title="Review re-hedge"
      onDismiss={() => {
        if (!busy) onDismiss();
      }}
    >
      <h3>
        {units > 0
          ? "Add " + size + " to short"
          : "Buy back " + size + " (reduce-only)"}
      </h3>
      {plan && (
        <dl className="details">
          <Row label="Limit price">{usd(plan.limitPrice, true)}</Row>
          <Row label="Phoenix taker fee">{usd(plan.feeUsd, true)}</Row>
        </dl>
      )}
      <p className="receiptcopy" role="status">
        {stages[state.stage] ||
          (checking
            ? "Checking quote expiry…"
            : !plan && !error
              ? "Quoting Phoenix order…"
              : "")}
      </p>
      {(error || state.error || (idle && issue)) && (
        <p className="notice carry-error" role="alert">
          {error || state.error || issue}
        </p>
      )}
      {state.signature && (
        <a
          className="all"
          href={solscanTx(state.signature)}
          target="_blank"
          rel="noreferrer"
        >
          View transaction on Solscan <Icon name="external" />
        </a>
      )}
      {idle && !error ? (
        <button
          className="cta"
          disabled={!plan || !!issue || busy}
          onClick={sign}
        >
          Sign re-hedge <Icon name="next" />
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
