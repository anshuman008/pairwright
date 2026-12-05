"use client";
import { useState } from "react";
import {
  CARRY_ASSETS,
  useCarryPositions,
  useCarryYield,
  type CarryRecord,
  type CarryAsset,
} from "@/hooks/use-carry";
import { CarryReview, quantity, spotUnits } from "./carry-review";
import { accountIssue, Row, usd, usePhoenixAccount, useQuotes } from "./shared";

function PositionCard({
  record,
  asset,
  onClose,
  issue,
}: {
  record: CarryRecord;
  asset: CarryAsset;
  onClose: () => void;
  issue: string;
}) {
  const { fundingApr } = useCarryYield(asset);
  const { marks, fresh, asOf } = useQuotes([asset.perp]);
  const elapsedYears = Math.max(0, asOf - record.createdAt) / (365 * 86400000);
  const estimate =
    fresh && fundingApr != null
      ? record.shortUnits * marks[asset.perp] * fundingApr * elapsedYears
      : null;
  return (
    <article className="panel positioncard">
      <div className="between">
        <div>
          <h3>
            {asset.label} <span className="slash">/</span> {asset.perp}
          </h3>
          <p className="muted">
            Opened {new Date(record.createdAt).toLocaleDateString()}
          </p>
        </div>
        <button className="outline" disabled={!!issue} onClick={onClose}>
          Close carry
        </button>
      </div>
      <dl className="positionmetrics">
        <Row
          label={
            record.spotConfirmed ? "Spot bought" : "Spot bought (estimated)"
          }
        >
          {spotUnits(record.spotAmount, asset)} {asset.label}
        </Row>
        <Row label="Short opened">
          {quantity(record.shortUnits)} {asset.perp}
        </Row>
        <Row label="Entry perp mark">{usd(record.entryPerpMark)}</Row>
        <Row label="Estimated funding since open">{usd(estimate, true)}</Row>
      </dl>
      <p className="accountnote">
        Estimate applies the current funding rate and mark to the recorded short
        over its time open.
      </p>
      {issue && <p className="notice">{issue}</p>}
    </article>
  );
}

export function CarryPositions() {
  const user = usePhoenixAccount();
  const records = useCarryPositions(user.authority).filter(
    (r) => r.status === "open",
  );
  const [review, setReview] = useState<CarryRecord | null>(null);
  const selectedAsset = CARRY_ASSETS.find((a) => a.id === review?.assetId);
  const issue = accountIssue(user);
  return (
    <section className="position-section">
      <div className="between">
        <h2 className="sectiontitle">Open carry positions</h2>
        <span className="count">This device · {records.length} open</span>
      </div>
      {records.length ? (
        records.map((r) => {
          const asset = CARRY_ASSETS.find((a) => a.id === r.assetId);
          return (
            asset && (
              <PositionCard
                key={r.id}
                record={r}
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
      {review && selectedAsset && (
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
      )}
    </section>
  );
}
