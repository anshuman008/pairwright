import { createPhoenixClient } from "@ellipsis-labs/rise";

/** Browser origin; falls back to localhost during SSR (no requests are made there). */
export function appOrigin(): string {
  return typeof window === "undefined" ? (process.env.APP_ORIGIN ?? "http://localhost:3000") : window.location.origin;
}

/** Same-origin proxies (see app/api/*). */
export function rpcEndpoint() {
  // Wallet Standard infers the chain from the RPC URL. The local proxy
  // forwards mainnet requests even though its hostname is localhost.
  return `${appOrigin()}/api/rpc?cluster=https://api.mainnet-beta.solana.com`;
}
// Server code without APP_ORIGIN (e.g. the share-card route on Vercel) calls Phoenix directly; there is no CORS there.
export const phoenixApi = (path: string) =>
  typeof window === "undefined" && !process.env.APP_ORIGIN
    ? `https://perp-api.phoenix.trade${path}`
    : `${appOrigin()}/api/phoenix${path}`;

/**
 * Phoenix Flight builder: orders are wrapped so the builder earns its
 * registered fee (2 bps) on fills. Set NEXT_PUBLIC_PHOENIX_BUILDER="" to disable.
 */
export const PHOENIX_BUILDER =
  process.env.NEXT_PUBLIC_PHOENIX_BUILDER ?? "3rfdTMbT31U3b9bq1zwJZ4Jbg7feEJHRC7UtHnEAypX5";

type PhoenixClient = ReturnType<typeof createPhoenixClient>;
const clients = new Map<string, { client: PhoenixClient; ready: Promise<unknown> }>();

function cached(key: string, builder: string | null): Promise<PhoenixClient> {
  let entry = clients.get(key);
  if (!entry) {
    const client = createPhoenixClient({
      apiUrl: `${appOrigin()}/api/phoenix`,
      rpcUrl: rpcEndpoint(),
      exchangeMetadata: { stream: false },
      ...(builder ? { flight: { builderAuthority: builder as never } } : {}),
    });
    entry = { client, ready: client.exchange.ready() };
    clients.set(key, entry);
  }
  const { client, ready } = entry;
  return ready.then(() => client);
}

/** Lazily created Rise client for reads and unrouted orders. */
export function phoenix(): Promise<PhoenixClient> {
  return cached("direct", null);
}

/**
 * Client for building `authority`'s orders: routed through the Flight builder,
 * except for the builder's own wallet (Flight rejects self-routing with AccountDuplicate).
 */
export function phoenixForOrders(authority: string): Promise<PhoenixClient> {
  return PHOENIX_BUILDER && authority !== PHOENIX_BUILDER ? cached("flight", PHOENIX_BUILDER) : phoenix();
}

export async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(phoenixApi(path), { cache: "no-store" });
  if (!res.ok) throw new Error(`Phoenix API ${res.status} on ${path}`);
  return res.json() as Promise<T>;
}
