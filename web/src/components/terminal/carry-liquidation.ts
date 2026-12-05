import type { AccountState } from "@/lib/phoenix/account";
import { assessHedge, LIQ_DANGER, LIQ_SAFE } from "@/lib/phoenix/hedge-health";
import type { MarketInfo } from "@/lib/phoenix/markets";

export function openingLiquidation(
  account: AccountState | null,
  market: MarketInfo | undefined,
  units: number,
  marks: Record<string, number>,
) {
  if (!market || !account || !(units > 0) || !Number.isFinite(units))
    return null;
  const mark = marks[market.symbol];
  if (!(mark > 0)) return null;

  const notional = units * mark;
  const existingNotional = account.positions.reduce(
    (sum, p) => sum + Math.abs(p.units) * (marks[p.symbol] ?? p.entryPrice),
    0,
  );
  const observed = existingNotional > 0 && account.maintenanceMarginUsd > 0;
  // assessHedge expects a post-open account. Reserve the other positions'
  // maintenance and charge the opening fee before measuring the buffer.
  const maintenance = account.maintenanceMarginUsd;
  const health = assessHedge({
    spotUnits: units,
    shortUnits: units,
    mark,
    market,
    effectiveCollateralUsd:
      account.effectiveCollateralUsd -
      notional * market.takerFee -
      (observed ? 0 : maintenance),
    maintenanceMarginUsd: observed
      ? maintenance * (1 + notional / existingNotional)
      : 0,
    accountNotionalUsd: existingNotional + notional,
    fundingDailyRate: null,
  });
  const distance = health.liquidationDistance;
  if (distance == null || !Number.isFinite(distance)) return null;
  // Compare price multiples to avoid cancellation at an exact threshold
  // (1.15 - 1 can round just below 0.15).
  const multiple = 1 + distance;
  const blocked = multiple < 1 + LIQ_DANGER;
  return {
    label:
      (health.maintenanceRatioSource === "assumed" ? "approx. " : "") +
      (distance * 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) +
      "%",
    blocked,
    message: blocked
      ? "Liquidation distance is below 15%. Reduce the short size or add Phoenix collateral before opening."
      : multiple < 1 + LIQ_SAFE
        ? "Liquidation distance is below the 30% buffer."
        : "",
  };
}
