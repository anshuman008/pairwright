"use client";
import { openingLiquidation } from "./carry-liquidation";
import type { MarketInfo } from "@/lib/phoenix/markets";
import { Icon } from "./icon";
import { useEffect, useRef, useState } from "react";
import {
  useCarryTrade,
  type CarryAsset,
  type CarryRecord,
} from "@/hooks/use-carry";
import { openingBudget } from "@/lib/phoenix/pair";
import type { CarryPlan } from "@/lib/phoenix/carry";
import {
  AtomicJoin,
  Dialog,
  Row,
  slippage,
  usd,
  usePhoenixAccount,
} from "./shared";
import { percent } from "./carry-history";
import { ShareCarry } from "./share-trade";

export const quantity = (n: number) =>
  Number.isFinite(n)
    ? n.toLocaleString("en-US", { maximumFractionDigits: 8 })
    : "—";
export const spotUnits = (raw: bigint | string, asset: CarryAsset) =>
  quantity(Number(raw) / 10 ** asset.spotDecimals);
const stages = {
  idle: "",
  quoting: "Refreshing execution quote…",
  simulating: "Simulating both legs…",
  signing: "Approve the transaction in your wallet.",
  confirming: "Waiting for Solana confirmation…",
  confirmed: "Transaction confirmed.",
  failed: "Transaction failed.",
};

export function CarryReview({
  asset,
  amount,
  record,
  issue,
  market,
  marks,
  onDismiss,
}: {
  asset: CarryAsset;
  amount: number;
  record?: CarryRecord;
  issue: string;
  market?: MarketInfo;
  marks?: Record<string, number>;
  onDismiss: () => void;
}) {
  const { account, refresh } = usePhoenixAccount();
  const { state, quote, quoteClose, open, close } = useCarryTrade();
  const [preview, setPreview] = useState<CarryPlan>();
  const [error, setError] = useState("");
  const sent = useRef(false);
  useEffect(() => {
    let active = true;
    (record ? quoteClose(record) : quote(asset, amount))
      .then((p) => {
        if (active) setPreview(p);
      })
      .catch((e) => {
        if (active) setError(String(e?.message ?? e));
      });
    return () => {
      active = false;
    };
  }, [asset, amount, quote, quoteClose, record]);
  const plan = state.plan ?? preview;
  const busy = ["quoting", "simulating", "signing", "confirming"].includes(
    state.stage,
  );
  const margin = plan && market ? plan.short.notional / market.maxLeverage : null;
  const livePosition = account?.positions.find(
    (position) => position.symbol === asset.perp,
  );
  const closeUnits =
    record && livePosition
      ? Math.min(record.shortUnits, Math.max(0, -livePosition.units))
      : 0;
  const risk = !record && plan && marks ? openingLiquidation(account, market, plan.short.units, marks) : null;
  const blocker =
    issue ||
    (!record && plan && !risk ? "Waiting for the liquidation estimate." : "") ||
    (risk?.blocked ? risk.message : "") ||
    (record && account && !closeUnits
      ? "There is no remaining Phoenix short to close with this spot position."
      : "") ||
    (!record &&
    plan &&
    account &&
    margin != null &&
    margin + plan.short.feeUsd > openingBudget(account.withdrawableUsd)
      ? "The hedge and fee exceed your budget after reserving 10% of free Phoenix collateral."
      : "");
  const ready = !blocker && !error && !!account && !!preview;
  async function sign() {
    if (!ready || sent.current || !account) return;
    sent.current = true;
    try {
      if (record && preview) await close(record, preview);
      else if (preview) await open(asset, amount, preview);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Dialog
      title={(record ? "Close " : "Open ") + asset.label + " carry"}
      onDismiss={() => {
        if (!busy) onDismiss();
      }}
    >
      <AtomicJoin
        legs={[{ side: "long" }, { side: "short" }]}
        close={!!record}
        stage={state.stage}
      />
      {record && !plan && (
        <>
          <dl className="details">
            <Row label="Sell up to">
              {spotUnits(record.spotAmount, asset)} {asset.label}
            </Row>
            <Row label="Reduce-only buy up to">
              {quantity(closeUnits)} {asset.perp}
            </Row>
            <Row label="Slippage limit">{slippage}</Row>
          </dl>
          <p className="accountnote">
            The closing trade sells available spot for USDC and buys back the
            remaining short, capped at these recorded sizes.
          </p>
        </>
      )}
      {plan && (
        <>
          <dl className="details">
            <Row label="Pay">
              {record
                ? spotUnits(plan.swap.inAmount, asset) + " " + asset.label
                : usd(Number(plan.swap.inAmount) / 1e6) + " USDC"}
            </Row>
            <Row label="Estimated receive">
              {record
                ? quantity(Number(plan.swap.outAmount) / 1e6) + " USDC"
                : spotUnits(plan.swap.outAmount, asset) + " " + asset.label}
            </Row>
            <Row label="Minimum receive">
              {record
                ? quantity(Number(plan.swap.minOut) / 1e6) + " USDC"
                : spotUnits(plan.swap.minOut, asset) + " " + asset.label}
            </Row>
            <Row label="Jupiter route">{plan.swap.route}</Row>
            <Row label="Swap price impact">
              {percent(plan.swap.priceImpact)}
            </Row>
            <Row label={record ? "Reduce-only buy" : "Sell short"}>
              {quantity(plan.short.units)} {plan.short.symbol}
            </Row>
            <Row label="Perp limit price">
              {usd(plan.short.limitPrice, true)}
            </Row>
            <Row label="Phoenix taker fee">{usd(plan.short.feeUsd, true)}</Row>
            {!record && <Row label="Estimated margin">{usd(margin)}</Row>}
            {risk && <Row label="Liquidation distance">{risk.label}</Row>}
            <Row label="Slippage limit">{slippage}</Row>
          </dl>
          {state.stage === "idle" && risk?.message && risk.message !== blocker && <p className="notice">{risk.message}</p>}
          {state.stage === "idle" && (
            <p className="accountnote">
              Your wallet signs both reviewed legs together. An expired
              quote requires a new review.
            </p>
          )}
        </>
      )}
      <div aria-live="polite" className="receiptcopy">
        {(state.stage === "failed" && state.signature
          ? "Check the transaction status on Solscan."
          : stages[state.stage]) ||
          (!preview && !error ? "Quoting the swap and hedge…" : "")}
      </div>
      {(state.error || error) && (
        <pre className="notice carry-error" role="alert">
          {state.error || error}
        </pre>
      )}
      {blocker && state.stage === "idle" && <p className="notice">{blocker}</p>}
      {state.signature && (
        <a
          className="all"
          href={"https://solscan.io/tx/" + state.signature}
          target="_blank"
          rel="noreferrer"
        >
          View transaction on Solscan <Icon name="external" />
        </a>
      )}
      {state.stage === "confirmed" && !record && (
        <ShareCarry
          carry={{ asset: asset.id, usd: amount, short: plan?.short.units }}
          label={asset.label}
          perp={asset.perp}
          signature={state.signature}
        />
      )}
      {state.stage === "idle" && !error ? (
        <button className="cta" disabled={!ready} onClick={sign}>
          Sign to {record ? "close" : "open"} carry <Icon name="next" />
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
