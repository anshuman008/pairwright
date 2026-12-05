// Same-origin proxy for the public Phoenix perps API (avoids browser CORS
// issues). Only the /v1 namespace is forwarded.
//
// Phoenix rate-limits per IP (about a 10-request burst, then ~1-2 req/s), and
// every visitor shares this server's IP. GETs are cached briefly and identical
// in-flight requests are merged, so upstream traffic stays bounded no matter
// how many tabs poll. Upstream 429s are retried with backoff.
const PHOENIX_API = "https://perp-api.phoenix.trade";

const SLOW_PATHS = /^\/v1\/(view\/exchange|exchange\/snapshot|candles_v2\/)/;
const SLOW_TTL_MS = 30_000;
const DEFAULT_TTL_MS = 1_000;
const MAX_ENTRIES = 500;
const MAX_ATTEMPTS = 3;

interface Cached {
  at: number;
  ttl: number;
  status: number;
  body: string;
  type: string;
  retryAfter: string | null;
}

const cache = new Map<string, Cached>();
const inflight = new Map<string, Promise<Cached>>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function upstream(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { ...init, cache: "no-store" });
    if (res.status !== 429 || attempt === MAX_ATTEMPTS) return res;
    const after = Number(res.headers.get("retry-after"));
    await sleep(after > 0 ? Math.min(after, 5) * 1000 : 300 * 2 ** attempt);
  }
}

async function read(res: Response, ttl: number): Promise<Cached> {
  return {
    at: Date.now(),
    ttl,
    status: res.status,
    body: await res.text(),
    type: res.headers.get("content-type") ?? "application/json",
    retryAfter: res.headers.get("retry-after"),
  };
}

function cachedGet(url: string, ttl: number): Promise<Cached> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < hit.ttl) return Promise.resolve(hit);
  let pending = inflight.get(url);
  if (!pending) {
    pending = upstream(url, { headers: { accept: "application/json" } })
      .then((res) => read(res, ttl))
      .then((entry) => {
        if (entry.status === 200) {
          cache.delete(url);
          if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
          cache.set(url, entry);
        }
        return entry;
      })
      .finally(() => inflight.delete(url));
    inflight.set(url, pending);
  }
  return pending;
}

function respond({ status, body, type, retryAfter }: Cached) {
  const headers: Record<string, string> = { "content-type": type };
  if (retryAfter) headers["retry-after"] = retryAfter;
  return new Response(body, { status, headers });
}

async function forward(request: Request, path: string[]) {
  if (path[0] !== "v1") return Response.json({ error: "not found" }, { status: 404 });
  const { search } = new URL(request.url);
  const pathname = `/${path.map(encodeURIComponent).join("/")}`;
  const url = `${PHOENIX_API}${pathname}${search}`;
  if (request.method === "GET") {
    return respond(await cachedGet(url, SLOW_PATHS.test(pathname) ? SLOW_TTL_MS : DEFAULT_TTL_MS));
  }
  const res = await upstream(url, {
    method: request.method,
    headers: { accept: "application/json", "content-type": "application/json" },
    body: await request.text(),
  });
  return respond(await read(res, 0));
}

export async function GET(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(request, (await ctx.params).path);
}

export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(request, (await ctx.params).path);
}
