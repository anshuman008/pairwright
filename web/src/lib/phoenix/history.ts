import { getJson } from "./client";

export type HistoryWindow = "7D" | "30D" | "90D";

export interface HistoryPoint {
  /** Unix seconds (UTC), aligned across symbols. */
  time: number;
  /** Mark close per symbol; only timestamps where every symbol has a price. */
  close: Record<string, number>;
}

const WINDOWS: Record<HistoryWindow, { days: number; timeframe: string; bucketMs: number }> = {
  "7D": { days: 7, timeframe: "1h", bucketMs: 3_600_000 },
  "30D": { days: 30, timeframe: "4h", bucketMs: 4 * 3_600_000 },
  "90D": { days: 90, timeframe: "1d", bucketMs: 86_400_000 },
};

interface Bar {
  time: number; // ms
  markClose: number;
  isFinal: boolean;
}

/** Final mark closes for one symbol, keyed by bar open time (ms). Follows pagination. */
async function closes(symbol: string, from: number, to: number, timeframe: string): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  let qs = new URLSearchParams({ from: String(from), to: String(to), timeframe, limit: "10000", includePartial: "false" });
  for (let page = 0; page < 20; page++) {
    const { bars, page: p } = await getJson<{ bars: Bar[]; page: { hasMore: boolean; nextCursor?: string } }>(
      `/v1/candles_v2/${encodeURIComponent(symbol)}?${qs}`,
    );
    for (const b of bars) if (b.isFinal && b.markClose > 0) out.set(b.time, b.markClose);
    if (!p.hasMore || !p.nextCursor) break;
    qs = new URLSearchParams({ cursor: p.nextCursor });
  }
  return out;
}

const cache = new Map<string, { at: number; points: HistoryPoint[] }>();
const CACHE_MS = 60_000;

/** Aligned history for 1-4 symbols over a window; gaps (missing in any symbol) are dropped. */
export async function loadHistory(symbols: string[], window: HistoryWindow): Promise<HistoryPoint[]> {
  const unique = [...new Set(symbols)].sort();
  const key = `${unique.join(",")}|${window}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.points;

  const { days, timeframe, bucketMs } = WINDOWS[window];
  const to = Math.floor(Date.now() / bucketMs) * bucketMs;
  const from = to - days * 86_400_000;
  const series = await Promise.all(unique.map((s) => closes(s, from, to, timeframe)));
  const times = [...series[0].keys()].filter((t) => series.every((m) => m.has(t))).sort((a, b) => a - b);
  const points = times.map((t) => ({
    time: Math.floor(t / 1000),
    close: Object.fromEntries(unique.map((s, i) => [s, series[i].get(t)!])),
  }));
  cache.set(key, { at: Date.now(), points });
  return points;
}
