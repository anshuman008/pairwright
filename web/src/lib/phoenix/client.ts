import { createPhoenixClient } from "@ellipsis-labs/rise";

/** Browser origin; falls back to localhost during SSR (no requests are made there). */
export function appOrigin(): string {
  return typeof window === "undefined" ? (process.env.APP_ORIGIN ?? "http://localhost:3000") : window.location.origin;
}

/** Same-origin proxies (see app/api/*). */
export const rpcEndpoint = () => `${appOrigin()}/api/rpc`;
export const phoenixApi = (path: string) => `${appOrigin()}/api/phoenix${path}`;

type PhoenixClient = ReturnType<typeof createPhoenixClient>;
let client: PhoenixClient | null = null;
let ready: Promise<unknown> | null = null;

/** Lazily created Rise client; resolves once exchange metadata is loaded. */
export async function phoenix(): Promise<PhoenixClient> {
  if (!client) {
    client = createPhoenixClient({
      apiUrl: `${appOrigin()}/api/phoenix`,
      rpcUrl: rpcEndpoint(),
      exchangeMetadata: { stream: false },
    });
    ready = client.exchange.ready();
  }
  await ready;
  return client;
}

export async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(phoenixApi(path), { cache: "no-store" });
  if (!res.ok) throw new Error(`Phoenix API ${res.status} on ${path}`);
  return res.json() as Promise<T>;
}
