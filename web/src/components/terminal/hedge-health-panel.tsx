"use client";
import { useState } from "react";
import { useHedgeHealth } from "@/hooks/use-hedge-health";
import type { CarryAsset, CarryRecord } from "@/hooks/use-carry";
import { LIQ_DANGER, LIQ_SAFE } from "@/lib/phoenix/hedge-health";
import { percent } from "./carry-history";
import { HedgeAdjustReview } from "./hedge-adjust-review";
import { MarginRebalanceReview } from "./margin-rebalance-review";
import { Row, usd, usePhoenixAccount, useQuotes } from "./shared";
import { Icon } from "./icon";

const labels = { ok: "OK", watch: "Watch", act: "Act" };

function DistanceGauge({ distance }: { distance: number }) {
  const end = LIQ_SAFE + LIQ_DANGER;
  return (
    <div className="hedge-gauge" aria-hidden="true">
      <div className="hedge-track">
        <i
          style={{ left: percent(Math.max(0, Math.min(1, distance / end))) }}
        />
      </div>
      <div className="hedge-scale">
        <span>Mark</span>
        <span>{percent(LIQ_DANGER)}</span>
        <span>{percent(LIQ_SAFE)}</span>
        <span>{percent(end)}+</span>
      </div>
    </div>
  );
}

export function HedgeHealthPanel({
  record,
  asset,
  issue,
}: {
  record: CarryRecord;
  asset: CarryAsset;
  issue: string;
}) {
  const user = usePhoenixAccount();
  const { health, input, spot, error, refresh } = useHedgeHealth(
    record,
    asset,
    user.account,
  );
  const { fresh } = useQuotes([asset.perp]);
  const [reviewUnits, setReviewUnits] = useState<number | null>(null);
  const [rebalancing, setRebalancing] = useState(false);
  const unavailable =
    error ||
    user.error ||
    (!fresh && health ? "Waiting for a fresh Phoenix mark." : "");
  const positionUnits =
    user.account?.positions.find((p) => p.symbol === asset.perp)?.units ?? 0;
  const blocker =
    (positionUnits > 0
      ? "Review the existing Phoenix long before re-hedging."
      : "") ||
    issue ||
    unavailable ||
    (record.pending ? "A position update is awaiting confirmation." : "");
  const approx = health?.maintenanceRatioSource === "assumed" ? "approx. " : "";
  return (
    <section className="hedge-health" aria-label="Hedge Health">
      <div className="between">
        <h3>Hedge Health</h3>
        {health && !unavailable && (
          <span className={"hedge-chip " + health.level}>
            {labels[health.level]}
          </span>
        )}
      </div>
      {unavailable || !health ? (
        <p className="accountnote" role="status">
          {unavailable || issue || "Reading wallet spot and Phoenix margin…"}
        </p>
      ) : (
        <>
          {health.reasons.length > 0 && (
            <ul className="hedge-reasons">
              {health.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
          <div className="hedge-columns">
            <div>
              <h4 className="k">Wallet and hedge</h4>
              <dl className="details">
                <Row label="Hedge ratio">
                  {spot?.units ? percent(health.hedgeRatio) : "—"}
                </Row>
                <Row label="Drift · short minus spot">
                  {usd(health.driftUsd, true)} ·{" "}
                  {spot?.units ? percent(health.drift) : "—"}
                </Row>
                <Row label="Wallet spot basis">{spot?.basis}</Row>
                <Row label="Short funding / day">
                  <span
                    className={
                      (health.fundingUsdPerDay ?? 0) < 0 ? "short" : ""
                    }
                  >
                    {usd(health.fundingUsdPerDay, true)}
                  </span>
                </Row>
              </dl>
              {health.adjustUnits !== 0 && (
                <button
                  className="accent-action"
                  disabled={!!blocker}
                  onClick={() => setReviewUnits(health.adjustUnits)}
                >
                  Re-hedge
                </button>
              )}
              {health.adjustUnits !== 0 && positionUnits > 0 && (
                <p className="accountnote">{blocker}</p>
              )}
            </div>
            <div>
              <h4 className="k">Phoenix margin</h4>
              <dl className="details">
                <Row label="Maintenance ratio">
                  {approx}
                  {percent(health.maintenanceRatio)}
                </Row>
                <Row label="Liquidation price">
                  {health.liquidationPrice != null && approx}
                  {usd(health.liquidationPrice)}
                </Row>
                <Row label="Distance from mark">
                  {health.liquidationDistance != null && approx}
                  {percent(health.liquidationDistance)}
                </Row>
              </dl>
              {health.liquidationDistance != null && (
                <DistanceGauge distance={health.liquidationDistance} />
              )}
              <p className="accountnote">
                Spot gains stay in your wallet. Phoenix only sees the short, so
                a price rise can still trigger liquidation.
              </p>
              <dl className="details">
                <Row label="Top-up for 30% buffer">
                  {usd(health.topUpUsd, true)}
                  {health.topUpUsd > 0 && (
                    <a
                      className="all hedge-topup"
                      href="https://phoenix.trade"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Add collateral on Phoenix <Icon name="external" />
                    </a>
                  )}
                </Row>
              </dl>
              {health.topUpUsd > 0 && spot?.raw && spot.raw > BigInt(0) && (
                <>
                  <button
                    className="accent-action"
                    disabled={!!blocker}
                    onClick={() => setRebalancing(true)}
                  >
                    Rebalance margin
                  </button>
                  <p className="accountnote">
                    Or fund it from the spot: sell part of the {asset.label} and buy back the same share of the
                    short, depositing the USDC on Phoenix in one transaction.
                  </p>
                </>
              )}
            </div>
          </div>
        </>
      )}
      {rebalancing && input && spot && (
        <MarginRebalanceReview
          asset={asset}
          record={{ ...record, shortUnits: Math.max(0, -positionUnits) }}
          input={input}
          walletSpot={spot.raw}
          issue={blocker}
          onConfirmed={() => {
            user.refresh();
            refresh();
          }}
          onDismiss={() => setRebalancing(false)}
        />
      )}
      {reviewUnits != null && (
        <HedgeAdjustReview
          asset={asset}
          record={{ ...record, shortUnits: Math.max(0, -positionUnits) }}
          units={reviewUnits}
          issue={
            blocker ||
            (reviewUnits !== health?.adjustUnits
              ? "Hedge size changed. Reopen Re-hedge to review the new size."
              : "")
          }
          onConfirmed={() => {
            user.refresh();
            refresh();
          }}
          onDismiss={() => setReviewUnits(null)}
        />
      )}
    </section>
  );
}
