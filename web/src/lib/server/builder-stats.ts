// Pairwright usage from the chain: every order routed through Phoenix Flight
// touches the builder's state account, and Flight logs each fill as
// "Found trade amount <micro-USD>, collected fee: <micro-USD>". Reading those
// transactions gives trades, volume, unique wallets and builder fees with no
// database. Server-only (uses SOLANA_RPC_URL).
import { flight } from "@ellipsis-labs/rise";
import { timingSafeEqual } from "node:crypto";
import { Connection, PublicKey } from "@solana/web3.js";
import { PHOENIX_BUILDER } from "@/lib/phoenix/client";

/** Builder wallets to count: the live one plus any listed in STATS_BUILDERS (e.g. a newly registered builder). */
export function statsBuilders(): string[] {
  const extra = (process.env.STATS_BUILDERS ?? "").split(",").map((s) => s.trim());
  return [...new Set([PHOENIX_BUILDER, "5azki7YCzNnmUj9sot6yEgS5qD6WtS8TDN8BB8J5uGoc", ...extra].filter(Boolean))];
}

export interface RoutedTrade {
  signature: string;
  /** Unix seconds. */
  time: number;
  /** Fee payer: the trader's wallet. */
  wallet: string;
  builder: string;
  /** Fills Flight recorded in this transaction (one per filled leg). */
  legs: number;
  volumeUsd: number;
  feesUsd: number;
}

export interface BuilderStats {
  updatedAt: number;
  builders: { authority: string; registered: boolean }[];
  totals: {
    traders: number;
    returningTraders: number;
    trades: number;
    legs: number;
    volumeUsd: number;
    feesUsd: number;
    firstTrade: number | null;
  };
  daily: { date: string; trades: number; traders: number; volumeUsd: number; feesUsd: number }[];
  recent: RoutedTrade[];
}

const FILL = /Found trade amount (\d+), collected fee: (\d+)/;
/** Parsed transactions by signature; null = not a routed fill (e.g. builder registration). */
const parsed = new Map<string, RoutedTrade | null>();
let cached: { at: number; stats: BuilderStats } | null = null;
let inflight: Promise<BuilderStats> | null = null;
const TTL_MS = 5 * 60_000;

async function allSignatures(conn: Connection, address: PublicKey) {
  const out: { signature: string; err: unknown }[] = [];
  let before: string | undefined;
  for (;;) {
    const page = await conn.getSignaturesForAddress(address, { before, limit: 1000 });
    out.push(...page);
    if (page.length < 1000) return out;
    before = page.at(-1)!.signature;
  }
}

async function load(): Promise<BuilderStats> {
  const rpc = process.env.SOLANA_RPC_URL;
  if (!rpc) throw new Error("SOLANA_RPC_URL not configured");
  const conn = new Connection(rpc, "confirmed");
  const builders: BuilderStats["builders"] = [];
  const trades: RoutedTrade[] = [];

  for (const authority of statsBuilders()) {
    const state = new PublicKey(await flight.getFlightBuilderStateAddress(authority as never));
    const registered = !!(await conn.getAccountInfo(state));
    builders.push({ authority, registered });
    if (!registered) continue;
    const sigs = (await allSignatures(conn, state)).filter((s) => !s.err).map((s) => s.signature);
    const fresh = sigs.filter((s) => !parsed.has(s));
    for (let i = 0; i < fresh.length; i += 50) {
      const batch = fresh.slice(i, i + 50);
      const txs = await conn.getTransactions(batch, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      txs.forEach((tx, j) => {
        let legs = 0;
        let volume = 0;
        let fees = 0;
        for (const line of tx?.meta?.logMessages ?? []) {
          const m = FILL.exec(line);
          if (!m) continue;
          legs++;
          volume += Number(m[1]);
          fees += Number(m[2]);
        }
        parsed.set(
          batch[j],
          tx && legs
            ? {
                signature: batch[j],
                time: tx.blockTime ?? 0,
                wallet: tx.transaction.message.staticAccountKeys[0].toBase58(),
                builder: authority,
                legs,
                volumeUsd: volume / 1e6,
                feesUsd: fees / 1e6,
              }
            : null,
        );
      });
    }
    for (const s of sigs) {
      const t = parsed.get(s);
      if (t) trades.push(t);
    }
  }

  trades.sort((a, b) => b.time - a.time);
  const perWallet = new Map<string, number>();
  for (const t of trades) perWallet.set(t.wallet, (perWallet.get(t.wallet) ?? 0) + 1);
  const days = new Map<string, { trades: number; wallets: Set<string>; volumeUsd: number; feesUsd: number }>();
  for (const t of trades) {
    const date = new Date(t.time * 1000).toISOString().slice(0, 10);
    const d = days.get(date) ?? { trades: 0, wallets: new Set<string>(), volumeUsd: 0, feesUsd: 0 };
    d.trades++;
    d.wallets.add(t.wallet);
    d.volumeUsd += t.volumeUsd;
    d.feesUsd += t.feesUsd;
    days.set(date, d);
  }
  const sum = (f: (t: RoutedTrade) => number) => trades.reduce((s, t) => s + f(t), 0);
  return {
    updatedAt: Date.now(),
    builders,
    totals: {
      traders: perWallet.size,
      returningTraders: [...perWallet.values()].filter((n) => n > 1).length,
      trades: trades.length,
      legs: sum((t) => t.legs),
      volumeUsd: sum((t) => t.volumeUsd),
      feesUsd: sum((t) => t.feesUsd),
      firstTrade: trades.at(-1)?.time ?? null,
    },
    daily: [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, d]) => ({ date, trades: d.trades, traders: d.wallets.size, volumeUsd: d.volumeUsd, feesUsd: d.feesUsd })),
    recent: trades.slice(0, 25),
  };
}

/** Cached for 5 minutes; concurrent callers share one refresh. Serves the last good result if a refresh fails. */
export async function builderStats(): Promise<BuilderStats> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.stats;
  inflight ??= load().finally(() => (inflight = null));
  try {
    const stats = await inflight;
    cached = { at: Date.now(), stats };
    return stats;
  } catch (e) {
    if (cached) return cached.stats;
    throw e;
  }
}

/** Public stats are off until STATS_PUBLIC=true; the admin key always works. */
export const statsPublic = () => process.env.STATS_PUBLIC === "true";

/** True when `key` matches STATS_ADMIN_KEY. Without that variable set, the detailed view is off for everyone. */
export function isStatsAdmin(key: string | null | undefined): boolean {
  const secret = process.env.STATS_ADMIN_KEY;
  if (!secret || !key) return false;
  const a = Buffer.from(key);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** What anyone can see: totals and the daily series, no wallets or individual trades. */
export function publicStats(s: BuilderStats): Omit<BuilderStats, "recent"> {
  const { recent: _recent, ...rest } = s; // eslint-disable-line @typescript-eslint/no-unused-vars
  return rest;
}
