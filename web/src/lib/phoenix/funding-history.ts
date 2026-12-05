import { getJson } from "./client";

const daySeconds = 86400;
const hourSeconds = 3600;
export const fundingHistoryDays = 30;

type FundingRate = { timestamp: number; fundingRatePercentage: string };
export type FundingDay = [
  date: string,
  aprPercent: number,
  observations: number,
];

export async function loadFundingHistory(symbol: string, now = Date.now()) {
  const end = Math.floor(now / (daySeconds * 1000)) * daySeconds;
  const start = end - fundingHistoryDays * daySeconds;
  const query = new URLSearchParams({
    startTime: String(start * 1000),
    endTime: String(end * 1000 - 1),
    limit: "1000",
  });
  const { rates } = await getJson<{ rates: FundingRate[] }>(
    "/v1/funding/" + encodeURIComponent(symbol) + "/rates?" + query,
  );
  const hours = new Map<number, { timestamp: number; rate: number }>();
  for (const { timestamp, fundingRatePercentage } of rates) {
    const rate =
      typeof fundingRatePercentage === "string" && fundingRatePercentage.trim()
        ? Number(fundingRatePercentage)
        : NaN;
    if (
      !Number.isInteger(timestamp) ||
      timestamp < start ||
      timestamp >= end ||
      !Number.isFinite(rate)
    )
      continue;
    const hour = Math.floor(timestamp / hourSeconds);
    if (timestamp >= (hours.get(hour)?.timestamp ?? 0))
      hours.set(hour, { timestamp, rate });
  }
  const totals = new Map<number, { sum: number; observations: number }>();
  for (const { timestamp, rate } of hours.values()) {
    const day = Math.floor(timestamp / daySeconds) * daySeconds;
    const total = totals.get(day) ?? { sum: 0, observations: 0 };
    total.sum += rate;
    total.observations++;
    totals.set(day, total);
  }
  const days = Array.from(totals.entries())
    .sort(([a], [b]) => a - b)
    .map(([day, { sum, observations }]): FundingDay => [
      new Date(day * 1000).toISOString().slice(0, 10),
      (sum / observations) * 24 * 365,
      observations,
    ]);
  return { start, end, days };
}
