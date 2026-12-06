"use client";
import { useEffect, useState } from "react";
import {
  useCarryPositions,
  type CarryRecord,
  type CarryAsset,
} from "@/hooks/use-carry";
import { resolveCarryAsset } from "@/lib/phoenix/carry-scanner";
import { HeldHedgeReview } from "./held-hedge";
import { solscanTx } from "@/lib/phoenix/pair";
import { MarginAlert } from "./margin-alert";
import { HedgeHealthPanel } from "./hedge-health-panel";
import { CarryMonitor } from "./carry-monitor";
import { CarryReview } from "./carry-review";
import { CarrySpotLogo } from "./carry-spot-logo";
import type { MarketInfo } from "@/lib/phoenix/markets";
import { Logo, accountIssue, usePhoenixAccount } from "./shared";

function PositionCard({
  record,
  market,
  asset,
  onClose,
  issue,
}: {
  record: CarryRecord;
  market?: MarketInfo;
  asset: CarryAsset;
  onClose: () => void;
  issue: string;
}) {
  const { authority } = usePhoenixAccount();
  const existing = record.mode === "existing";
  useEffect(() => {
    const el = document.getElementById("carry-" + record.id);
    if (el && location.hash === "#" + el.id) {
      el.scrollIntoView({ block: "center" });
      el.querySelector("button")?.focus({ preventScroll: true });
    }
  }, [record.id]);
  useEffect(() => {
    if (issue || record.pending || location.hash !== "#review-" + record.id)
      return;
    history.replaceState(history.state, "", "#carry-" + record.id);
    onClose();
  }, [issue, record.id, record.pending, onClose]);
  return (
    <article id={"carry-" + record.id} className="panel positioncard">
      <div className="between">
        <div>
          <h3 className="carry-position-name">
            <span className="carry-position-logos">
              <CarrySpotLogo mint={asset.spotMint} symbol={asset.label} />
              <Logo symbol={asset.perp} market={market} />
            </span>
            {existing ? (
              "JitoSOL hedge"
            ) : (
              <>
                {asset.label} <span className="slash">/</span> {asset.perp}
              </>
            )}
          </h3>
          <p className="muted">
            {record.status === "pending"
              ? "Opening short"
              : "Opened " + new Date(record.createdAt).toLocaleDateString()}
          </p>
        </div>
        {record.pending ? (
          <a
            className="accent-action"
            href={solscanTx(record.pending.signature)}
            target="_blank"
            rel="noreferrer"
          >
            Confirmation pending
          </a>
        ) : (
          <button
            className="accent-action"
            disabled={!!issue}
            onClick={onClose}
          >
            {existing ? "Remove hedge" : "Review close"}
          </button>
        )}
      </div>
      {record.status === "open" && (
        <>
          <HedgeHealthPanel key={authority} record={record} asset={asset} issue={issue} />
          <CarryMonitor record={record} asset={asset} />
        </>
      )}
      {authority && record.status === "open" && !record.pending && (
        <MarginAlert authority={authority} record={record} onReview={onClose} />
      )}
      {issue && <p className="notice">{issue}</p>}
    </article>
  );
}

export function CarryPositions({ markets }: { markets: Record<string, MarketInfo> }) {
  const user = usePhoenixAccount();
  const allRecords = useCarryPositions(user.authority);
  const records = allRecords.filter((r) => r.status !== "closed");
  const [review, setReview] = useState<CarryRecord | null>(null);
  const selectedAsset = review && resolveCarryAsset(review.assetId);
  const issue = accountIssue(user);
  return (
    <section className="position-section">
      <div className="between">
        <h2 className="sectiontitle">Open carry positions</h2>
        <span className="count">This device · {records.length} open</span>
      </div>
      {records.length ? (
        records.map((r) => {
          const asset = resolveCarryAsset(r.assetId);
          return (
            asset && (
              <PositionCard
                key={r.id}
                record={r}
                market={markets[asset.perp]}
                asset={asset}
                issue={issue}
                onClose={() => setReview(r)}
              />
            )
          );
        })
      ) : (
        <div className="panel carry-empty">
          <strong>No open carry positions</strong>
          <p className="muted">
            {user.authority
              ? "Your confirmed carry trades on this device appear here."
              : "Connect your wallet to see its tracked spot and hedge positions."}
          </p>
        </div>
      )}
      {review &&
        selectedAsset &&
        (review.mode === "existing" ? (
          <HeldHedgeReview
            raw={BigInt(review.spotAmount)}
            record={review}
            onDismiss={() => setReview(null)}
          />
        ) : (
          <CarryReview
            asset={selectedAsset}
            amount={review.usd}
            record={review}
            issue={
              issue ||
              (!records.some((r) => r.id === review.id)
                ? "This carry has already closed."
                : "")
            }
            onDismiss={() => setReview(null)}
          />
        ))}
    </section>
  );
}
