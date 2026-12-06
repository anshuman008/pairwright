// Seven-day realized funding for every Phoenix market in one small response.
// Upstream returns ~2.4 MB of hourly points for all markets; this reduces it to
// per-market averages and caches the result, so every visitor shares one
// upstream request every few minutes.
import { connection } from "next/server";
import { FUNDING_WINDOW_HOURS, summarizeFunding, type FundingSeries, type FundingSummary } from "@/lib/phoenix/funding-summary";

const UPSTREAM = `https://perp-api.phoenix.trade/v1/funding/overview?perMarketLimit=${FUNDING_WINDOW_HOURS}`;
const TTL_MS = 10 * 60_000;

interface Summary {
  at: number;
  body: { updatedAt: number; markets: Record<string, FundingSummary> };
}

let cached: Summary | null = null;
let inflight: Promise<Summary> | null = null;

async function refresh(): Promise<Summary> {
  const res = await fetch(UPSTREAM, { cache: "no-store" });
  if (!res.ok) throw new Error(`Phoenix funding overview: HTTP ${res.status}`);
  const { series } = (await res.json()) as { series: FundingSeries[] };
  const markets = summarizeFunding(series);
  if (!Object.keys(markets).length) throw new Error("Phoenix funding overview returned no markets");
  return { at: Date.now(), body: { updatedAt: Date.now(), markets } };
}

export async function GET() {
  await connection();
  if (!cached || Date.now() - cached.at > TTL_MS) {
    inflight ??= refresh().finally(() => (inflight = null));
    try {
      cached = await inflight;
    } catch (e) {
      // Serve the last good summary if upstream is briefly unavailable.
      if (!cached) return Response.json({ error: String((e as Error).message ?? e) }, { status: 502 });
    }
  }
  const { body } = cached as Summary;
  return Response.json(body, {
    headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=1800" },
  });
}
