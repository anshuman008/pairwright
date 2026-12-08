// Share links for an opened pair: /?legs=NVDA:long:500,AMD:short:500&tx=<signature>.
// The link opens the same ticket; the preview card shows the trade as opened
// only after the server confirms the signature on Solana.
import { encodeLegs, type StatLeg } from "./pair-stats";

/** X has to fetch the preview card, so shared links always point at the public app. */
export const APP_URL = "https://app.pairwright.xyz";
export const PHOENIX_PROGRAM = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";

const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
export const isSignature = (value: unknown): value is string =>
  typeof value === "string" && SIGNATURE.test(value);

export function shareQuery(legs: StatLeg[], tx?: string | null) {
  return `legs=${encodeLegs(legs)}` + (isSignature(tx) ? `&tx=${tx}` : "");
}

export const shareUrl = (legs: StatLeg[], tx?: string | null) => `${APP_URL}/?${shareQuery(legs, tx)}`;

export function postOnXUrl(legs: StatLeg[], tx?: string | null) {
  const names = (side: "long" | "short") =>
    legs.filter((l) => l.side === side).map((l) => "$" + l.symbol).join(" + ");
  const text = `Opened Long ${names("long")} / Short ${names("short")} on @pairwright. Every leg filled in one Solana transaction.`;
  return `https://x.com/intent/post?${new URLSearchParams({ text, url: shareUrl(legs, tx) })}`;
}

// ---------- cash-and-carry: /carry?asset=jitosol&usd=10&short=0.16&tx=<signature> ----------

export interface CarryShare {
  /** Carry asset id: jitosol, spyx, scan-<perp> or rv-<spot>-<hedge>. */
  asset: string;
  /** Spot purchase in USDC; omitted when hedging a held spot. */
  usd?: number;
  /** Short size in perp units. */
  short?: number;
}

const ASSET_ID = /^[a-z]+(-[A-Za-z0-9]+)*$|^rv-[A-Za-z0-9]+-[A-Za-z0-9]+$/;

export function carryShareQuery(c: CarryShare, tx?: string | null) {
  const q = new URLSearchParams({ asset: ASSET_ID.test(c.asset) ? c.asset : "jitosol" });
  if (c.usd && c.usd > 0) q.set("usd", String(+c.usd.toFixed(2)));
  if (c.short && c.short > 0) q.set("short", String(+c.short.toFixed(6)));
  if (isSignature(tx)) q.set("tx", tx);
  return q.toString();
}

export const carryShareUrl = (c: CarryShare, tx?: string | null) => `${APP_URL}/carry?${carryShareQuery(c, tx)}`;

export function postCarryOnXUrl(c: CarryShare & { label: string; perp: string; held?: boolean }, tx?: string | null) {
  const text = c.held
    ? `Hedged my $${c.label} on @pairwright: a ${c.perp} short on Phoenix, so I keep the yield without the price risk.`
    : `Opened a $${c.label} carry on @pairwright: spot in my wallet, ${c.perp} short on Phoenix, both legs in one Solana transaction.`;
  return `https://x.com/intent/post?${new URLSearchParams({ text, url: carryShareUrl(c, tx) })}`;
}

/**
 * True when `signature` is a successful, confirmed mainnet transaction that
 * touched the Phoenix program. Server-only: uses SOLANA_RPC_URL.
 */
export async function confirmedPhoenixTx(signature: string): Promise<boolean> {
  const rpc = process.env.SOLANA_RPC_URL;
  if (!rpc || !isSignature(signature)) return false;
  try {
    const res = await fetch(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransaction",
        params: [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }],
      }),
      signal: AbortSignal.timeout(5000),
    });
    const tx = (await res.json())?.result;
    if (!tx || tx.meta?.err !== null) return false;
    const loaded = tx.meta?.loadedAddresses ?? {};
    const keys: string[] = [
      ...(tx.transaction?.message?.accountKeys ?? []),
      ...(loaded.writable ?? []),
      ...(loaded.readonly ?? []),
    ];
    return keys.includes(PHOENIX_PROGRAM);
  } catch {
    return false;
  }
}
