// Server-only CoinGecko Pro API client. The key stays on the server: browser
// code calls /api/hedge, which calls this. Responses are cached in memory and
// requests are rate limited so repeated wallet scans share upstream calls.
const BASE = "https://pro-api.coingecko.com/api/v3";
const NETWORK = "solana";
const MAX_CONCURRENT = 8;
const MAX_CACHE_ENTRIES = 3000;
const DAY = 86_400;

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

let active = 0;
const waiting: (() => void)[] = [];

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

async function request<T>(path: string): Promise<T> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new CoinGeckoError("COINGECKO_API_KEY is not configured on the server.", 500);
  for (let attempt = 0; ; attempt++) {
    const res = await withSlot(() =>
      fetch(BASE + path, {
        headers: { "x-cg-pro-api-key": key, accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      }),
    );
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1_000 * 2 ** attempt));
      continue;
    }
    // The path never contains the key, so it is safe to surface.
    if (!res.ok) throw new CoinGeckoError(`CoinGecko HTTP ${res.status} on ${path.split("?")[0]}`, res.status);
    return (await res.json()) as T;
  }
}

const cache = new Map<string, { at: number; value: Promise<unknown> }>();

/** GET a CoinGecko path, sharing one in-flight or recent response per path for `ttlMs`. */
export function cg<T>(path: string, ttlMs: number): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = request<T>(path);
  cache.set(path, { at: Date.now(), value });
  value.catch(() => {
    if (cache.get(path)?.value === value) cache.delete(path);
  });
  if (cache.size > MAX_CACHE_ENTRIES) {
    // Map iteration is insertion order, so the first key is the oldest entry.
    cache.delete(cache.keys().next().value as string);
  }
  return value as Promise<T>;
}

const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

export interface OnchainToken {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  imageUrl: string | null;
  coingeckoId: string | null;
  priceUsd: number | null;
  /** This token's side of the liquidity across all its pools. */
  reserveUsd: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  /** False while the token is still on a launchpad bonding curve. */
  graduated: boolean | null;
  lastTradeAt: number | null;
}

interface RawToken {
  attributes: {
    address: string;
    name: string;
    symbol: string;
    decimals: number;
    image_url?: string | null;
    coingecko_coin_id?: string | null;
    price_usd?: string | null;
    total_reserve_in_usd?: string | null;
    volume_usd?: { h24?: string | null };
    market_cap_usd?: string | null;
    fdv_usd?: string | null;
    launchpad_details?: { completed?: boolean } | null;
    last_trade_timestamp?: string | null;
  };
}

/** Price, liquidity and metadata for up to any number of Solana mints (50 per request). */
export async function tokensMulti(mints: string[]): Promise<Map<string, OnchainToken>> {
  const unique = [...new Set(mints)];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 50) chunks.push(unique.slice(i, i + 50));
  const pages = await Promise.all(
    chunks.map((chunk) =>
      cg<{ data: RawToken[] }>(`/onchain/networks/${NETWORK}/tokens/multi/${chunk.join(",")}`, 60_000),
    ),
  );
  const out = new Map<string, OnchainToken>();
  for (const page of pages)
    for (const { attributes: a } of page.data ?? []) {
      const image = a.image_url && a.image_url !== "missing.png" ? a.image_url : null;
      out.set(a.address, {
        address: a.address,
        name: a.name,
        symbol: a.symbol,
        decimals: a.decimals,
        imageUrl: image,
        coingeckoId: a.coingecko_coin_id ?? null,
        priceUsd: num(a.price_usd),
        reserveUsd: num(a.total_reserve_in_usd),
        volume24hUsd: num(a.volume_usd?.h24),
        marketCapUsd: num(a.market_cap_usd),
        fdvUsd: num(a.fdv_usd),
        graduated: a.launchpad_details ? Boolean(a.launchpad_details.completed) : null,
        lastTradeAt: num(a.last_trade_timestamp),
      });
    }
  return out;
}

/** One UTC day: `t` is the day's closing midnight (unix seconds), `close` the USD price then. */
export interface DayBar {
  t: number;
  close: number;
  volumeUsd: number;
}

/**
 * Completed daily closes for a Solana token from its most liquid pool, oldest
 * first. Empty days are filled with the previous close and zero volume so
 * gaps are visible as stale prices instead of silently skipped.
 */
export async function tokenDailyBars(mint: string, days: number): Promise<DayBar[]> {
  const body = await cg<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(
    `/onchain/networks/${NETWORK}/tokens/${mint}/ohlcv/day?aggregate=1&limit=${days + 1}&currency=usd&include_empty_intervals=true`,
    30 * 60_000,
  );
  const now = Date.now() / 1000;
  return (body.data?.attributes?.ohlcv_list ?? [])
    // A candle is stamped with the start of its day; its close is the next midnight.
    .map(([start, , , , close, volume]) => ({ t: start + DAY, close, volumeUsd: volume }))
    .filter((b) => b.t <= now && b.close > 0)
    .sort((a, b) => a.t - b.t);
}

/** Daily midnight prices for a CoinGecko coin id (e.g. "solana"), keyed like tokenDailyBars. */
export async function coinDailyBars(id: string, days: number): Promise<DayBar[]> {
  const body = await cg<{ prices: [number, number][]; total_volumes: [number, number][] }>(
    `/coins/${id}/market_chart?vs_currency=usd&days=${days + 1}&interval=daily`,
    30 * 60_000,
  );
  const volumes = new Map(body.total_volumes.map(([ms, v]) => [Math.round(ms / 1000 / DAY) * DAY, v]));
  return body.prices
    // Daily points sit on 00:00 UTC; the last point is "now" and is dropped.
    .filter(([ms]) => (ms / 1000) % DAY < 600)
    .map(([ms, price]) => {
      const t = Math.floor(ms / 1000 / DAY) * DAY;
      return { t, close: price, volumeUsd: volumes.get(t) ?? 0 };
    })
    .sort((a, b) => a.t - b.t);
}

export interface TokenRisk {
  /** True when someone can still mint more of the token. */
  mintAuthority: boolean | null;
  /** True when someone can freeze holders' token accounts. */
  freezeAuthority: boolean | null;
  holders: number | null;
  /** Share of supply held by the ten largest holders, 0-100. */
  top10Pct: number | null;
  /** GeckoTerminal trust score, 0-100. */
  gtScore: number | null;
  honeypot: "yes" | "no" | "unknown";
}

const flag = (v: unknown) => (v === "yes" ? true : v === "no" ? false : null);

/** Security and holder data for a Solana token. */
export async function tokenRisk(mint: string): Promise<TokenRisk> {
  const { data } = await cg<{
    data: {
      attributes: {
        mint_authority?: string | null;
        freeze_authority?: string | null;
        gt_score?: number | null;
        is_honeypot?: string | null;
        holders?: { count?: number | null; distribution_percentage?: { top_10?: string | null } | null } | null;
      };
    };
  }>(`/onchain/networks/${NETWORK}/tokens/${mint}/info`, 6 * 60 * 60_000);
  const a = data.attributes;
  return {
    mintAuthority: flag(a.mint_authority),
    freezeAuthority: flag(a.freeze_authority),
    holders: num(a.holders?.count),
    top10Pct: num(a.holders?.distribution_percentage?.top_10),
    gtScore: num(a.gt_score),
    honeypot: a.is_honeypot === "yes" || a.is_honeypot === "no" ? a.is_honeypot : "unknown",
  };
}
