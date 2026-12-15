// Wallet Hedge analysis: which Phoenix perp offsets the most of a wallet's
// token risk, how big the short should be, and how well that held up on data
// the fit never saw. Prices, liquidity, history and token risk come from
// CoinGecko; holdings from the wallet's token accounts on Solana.
import { PublicKey } from "@solana/web3.js";
import spotMap from "@/lib/phoenix/spot-map.json";
import { quoteSwap, SOL_MINT, USDC_MINT } from "@/lib/jupiter";
import {
  basketIndex,
  DAY,
  fitBeta,
  median,
  pairedReturns,
  residualShares,
  toPrices,
  varianceReduction,
  walkForward,
  cumulative,
  type Prices,
} from "@/lib/hedge/math";
import type { HedgeCandidate, HedgeHolding, Verdict, WalletHedgeAnalysis } from "@/lib/hedge/types";
import { coinDailyBars, tokenDailyBars, tokenRisk, tokensMulti, type DayBar } from "./coingecko";

const FIT_DAYS = 90;
const TEST_DAYS = 30;
const FOLDS = 3;
/** One CoinGecko call covers 180 days; three 30-day folds need 90 + 90. */
const HISTORY_DAYS = FIT_DAYS + TEST_DAYS * FOLDS;
const MIN_HISTORY_DAYS = FIT_DAYS + TEST_DAYS + 1;
const MAX_ANALYSED = 25;
const MIN_VALUE_USD = 1;
const MAX_MINTS = 250;
const MIN_LIQUIDITY_USD = 10_000;
const MIN_MEDIAN_VOLUME_USD = 5_000;
const MAX_STALE_SHARE = 0.25;
const SELL_QUOTES = 10;
/** A hedge is recommended only if it removed at least this much variance (median held-out month) and never added risk. */
const MIN_RELIABLE_REDUCTION = 0.25;

/** Phoenix perps tried as hedges, priced from CoinGecko. */
const HEDGES: { symbol: string; coin?: string; mint?: string }[] = [
  { symbol: "SOL", coin: "solana" },
  { symbol: "BTC", coin: "bitcoin" },
  { symbol: "ETH", coin: "ethereum" },
  { symbol: "kBONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { symbol: "FARTCOIN", mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump" },
  { symbol: "PUMP", mint: "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn" },
  { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "JTO", mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL" },
  { symbol: "RAY", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
];

const STABLES = new Set([
  USDC_MINT,
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", // USD1
  "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr", // EURC
]);

const TOKEN_PROGRAMS = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
];

/** Phoenix crypto perp for an exact spot mint (SOL included). */
const DIRECT_PERP = new Map<string, string>(
  (spotMap.markets as { perp: string; assetClass: string; spotMint: string }[])
    .filter((m) => m.assetClass === "crypto")
    .map((m) => [m.spotMint, m.perp]),
);

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const url = process.env.SOLANA_RPC_URL;
  if (!url) throw new Error("SOLANA_RPC_URL is not configured on the server.");
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json()) as { result?: T; error?: { message?: string } };
  if (!res.ok || body.error || body.result === undefined)
    throw new Error(`Solana RPC ${method} failed: ${body.error?.message ?? `HTTP ${res.status}`}`);
  return body.result;
}

interface RawHolding {
  mint: string;
  raw: bigint;
  decimals: number;
}

interface ParsedTokenAccount {
  account: {
    data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } };
  };
}

/** Native SOL plus every SPL and Token-2022 balance, summed per mint. */
async function walletHoldings(owner: string): Promise<RawHolding[]> {
  const [lamports, ...programs] = await Promise.all([
    rpc<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }]),
    ...TOKEN_PROGRAMS.map((programId) =>
      rpc<{ value: ParsedTokenAccount[] }>("getTokenAccountsByOwner", [
        owner,
        { programId },
        { encoding: "jsonParsed", commitment: "confirmed" },
      ]),
    ),
  ]);
  const byMint = new Map<string, RawHolding>();
  const add = (mint: string, raw: bigint, decimals: number) => {
    if (raw <= BigInt(0)) return;
    const prev = byMint.get(mint);
    byMint.set(mint, { mint, raw: (prev?.raw ?? BigInt(0)) + raw, decimals });
  };
  // Native SOL counts as wrapped SOL; keep ~0.01 SOL out for fees and rent.
  add(SOL_MINT, BigInt(Math.max(0, lamports.value - 10_000_000)), 9);
  for (const { value } of programs)
    for (const { account } of value) {
      const info = account.data.parsed.info;
      add(info.mint, BigInt(info.tokenAmount.amount), info.tokenAmount.decimals);
    }
  return [...byMint.values()];
}

async function dailyBars(mint: string): Promise<DayBar[]> {
  // Wrapped SOL's "most liquid pool" series is sparse; the coin series is complete.
  return mint === SOL_MINT ? coinDailyBars("solana", HISTORY_DAYS) : tokenDailyBars(mint, HISTORY_DAYS);
}

function verdict(reduction: number | null | undefined): Verdict | undefined {
  if (reduction == null) return undefined;
  return reduction >= 0.4 ? "hedges-well" : reduction >= 0.15 ? "partial" : "wont-help";
}

/** Settle promises with a concurrency limit, mapping failures to null. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<(R | null)[]> {
  const out: (R | null)[] = new Array(items.length).fill(null);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]).catch(() => null);
      }
    }),
  );
  return out;
}

/** Current amounts and CoinGecko prices of `mints` in a wallet, for re-sizing an open hedge. */
export async function basketNow(owner: string, mints: string[]) {
  const wanted = new Set(mints);
  const [holdings, market] = await Promise.all([walletHoldings(owner), tokensMulti(mints)]);
  const out: Record<string, { amount: number; priceUsd: number | null }> = {};
  for (const mint of wanted) out[mint] = { amount: 0, priceUsd: market.get(mint)?.priceUsd ?? null };
  for (const h of holdings)
    if (wanted.has(h.mint)) out[h.mint].amount = Number(h.raw) / 10 ** h.decimals;
  return out;
}

export function validOwner(owner: string): boolean {
  try {
    return new PublicKey(owner).toBase58() === owner;
  } catch {
    return false;
  }
}

export async function analyzeWallet(owner: string): Promise<WalletHedgeAnalysis> {
  const warnings: string[] = [];
  let raw = await walletHoldings(owner);
  if (raw.length > MAX_MINTS) {
    warnings.push(`The wallet holds ${raw.length} tokens; the ${MAX_MINTS} largest balances by amount were priced.`);
    raw = raw.sort((a, b) => (b.raw > a.raw ? 1 : -1)).slice(0, MAX_MINTS);
  }
  const market = await tokensMulti(raw.map((h) => h.mint));

  const holdings: HedgeHolding[] = raw.map((h) => {
    const t = market.get(h.mint);
    const amount = Number(h.raw) / 10 ** h.decimals;
    // CoinGecko leaves USDC unpriced when it is the quote side of every pool.
    const price = t?.priceUsd ?? (h.mint === USDC_MINT ? 1 : null);
    return {
      mint: h.mint,
      symbol: h.mint === SOL_MINT ? "SOL" : (t?.symbol ?? h.mint.slice(0, 4) + "…"),
      name: h.mint === SOL_MINT ? "Solana" : (t?.name ?? "Unknown token"),
      imageUrl: t?.imageUrl ?? null,
      amount,
      rawAmount: h.raw.toString(),
      decimals: h.decimals,
      priceUsd: price,
      valueUsd: price ? amount * price : 0,
      status: price ? "small" : "unpriced",
      liquidityUsd: t?.reserveUsd ?? null,
      medianVolumeUsd: null,
      historyDays: 0,
      directPerp: DIRECT_PERP.get(h.mint),
      ...(price ? {} : { note: "CoinGecko lists no market for this token." }),
    };
  });
  holdings.sort((a, b) => b.valueUsd - a.valueUsd);
  const visible = holdings.filter((h) => h.status === "unpriced" || h.valueUsd >= MIN_VALUE_USD);
  const dust = holdings.filter((h) => h.status !== "unpriced" && h.valueUsd < MIN_VALUE_USD);

  // Stablecoins first; then the largest balances get a full analysis.
  for (const h of visible) if (STABLES.has(h.mint)) h.status = "stable";
  const analysed = visible.filter((h) => h.status === "small").slice(0, MAX_ANALYSED);
  for (const h of visible.filter((h) => h.status === "small" && !analysed.includes(h)))
    h.note = `Only the ${MAX_ANALYSED} largest holdings are analysed.`;

  const [hedgeBars, tokenBars, risks] = await Promise.all([
    Promise.all(HEDGES.map((c) => (c.coin ? coinDailyBars(c.coin, HISTORY_DAYS) : tokenDailyBars(c.mint!, HISTORY_DAYS)).catch(() => null))),
    mapLimit(analysed, 6, (h) => dailyBars(h.mint)),
    mapLimit(analysed, 6, (h) => (h.mint === SOL_MINT ? Promise.resolve(null) : tokenRisk(h.mint))),
  ]);
  const hedges: Record<string, Prices> = {};
  HEDGES.forEach((c, i) => {
    const bars = hedgeBars[i];
    if (bars && bars.length > MIN_HISTORY_DAYS) hedges[c.symbol] = toPrices(bars);
  });
  if (!hedges.SOL) throw new Error("CoinGecko SOL history is unavailable right now.");

  const prices = new Map<string, Prices>();
  analysed.forEach((h, i) => {
    h.risk = risks[i];
    const bars = tokenBars[i];
    if (!bars?.length) {
      h.status = "illiquid";
      h.note = "CoinGecko has no daily price history for this token.";
      return;
    }
    const recent = bars.slice(-TEST_DAYS);
    const quarter = bars.slice(-FIT_DAYS);
    h.historyDays = bars.length;
    h.medianVolumeUsd = median(recent.map((b) => b.volumeUsd));
    const staleShare = quarter.filter((b) => b.volumeUsd === 0).length / Math.max(1, quarter.length);
    const pegged = quarter.length > 10 && quarter.every((b) => Math.abs(b.close - 1) < 0.02);
    if (h.mint !== SOL_MINT && (h.liquidityUsd ?? 0) < MIN_LIQUIDITY_USD) {
      h.status = "illiquid";
      h.note = `Under $${(MIN_LIQUIDITY_USD / 1000).toFixed(0)}k of DEX liquidity: the price history can't be trusted and selling would move it.`;
    } else if (pegged) {
      h.status = "stable";
      h.note = "Held within 2% of $1 for 90 days: treated as a stablecoin.";
    } else if (h.mint !== SOL_MINT && ((h.medianVolumeUsd ?? 0) < MIN_MEDIAN_VOLUME_USD || staleShare > MAX_STALE_SHARE)) {
      h.status = "illiquid";
      h.note = "Too few trades: on many days the price didn't update, which would fake a hedge.";
    } else if (bars.length < MIN_HISTORY_DAYS) {
      h.status = "new";
      h.note = `${bars.length} days of history; a held-out test needs ${MIN_HISTORY_DAYS}.`;
    } else {
      h.status = "measured";
      prices.set(h.mint, toPrices(bars));
    }
  });

  const measured = visible.filter((h) => h.status === "measured");
  const sum = (hs: HedgeHolding[]) => hs.reduce((s, h) => s + h.valueUsd, 0);
  const measuredUsd = sum(measured);
  const stableUsd = sum(visible.filter((h) => h.status === "stable"));
  const totalUsd = sum(visible) + sum(dust);

  const base: WalletHedgeAnalysis = {
    owner,
    asOf: Date.now(),
    fitDays: FIT_DAYS,
    testDays: TEST_DAYS,
    totalUsd,
    measuredUsd,
    stableUsd,
    excludedUsd: totalUsd - measuredUsd - stableUsd,
    holdings: visible,
    candidates: [],
    recommendation: null,
    folds: [],
    chart: [],
    warnings,
  };
  if (!measured.length) {
    warnings.push("No holding has enough liquid price history to measure a hedge.");
    return base;
  }

  for (const h of measured) h.weight = h.valueUsd / measuredUsd;
  const basket = basketIndex(measured.map((h) => ({ prices: prices.get(h.mint)!, weight: h.weight! })));
  const end = Math.min(...[basket, ...Object.values(hedges)].map((p) => Math.max(...p.keys())));
  const fitFrom = end - FIT_DAYS * DAY;

  const candidates: HedgeCandidate[] = Object.entries(hedges)
    .map(([symbol, h]) => ({ symbol, ...fitBeta(pairedReturns(basket, h, fitFrom, end)) }))
    .filter((c) => c.beta > 0 && c.n >= FIT_DAYS * 0.8)
    .sort((a, b) => b.r2 - a.r2)
    .map(({ symbol, beta, r2, n }) => ({ symbol, beta, r2, days: n }));
  const folds = walkForward(basket, hedges, end, { fitDays: FIT_DAYS, testDays: TEST_DAYS }, FOLDS);
  const best = candidates[0];
  base.candidates = candidates;
  base.folds = folds;
  if (!best) {
    warnings.push("None of the Phoenix hedge candidates moved with this basket over the last 90 days.");
    return base;
  }
  const heldOutMedian = median(folds.map((f) => f.reduction));
  const worse = folds.filter((f) => f.reduction < 0).length;
  base.recommendation = {
    symbol: best.symbol,
    beta: best.beta,
    r2: best.r2,
    notionalUsd: best.beta * measuredUsd,
    heldOutMedian,
    reliable: heldOutMedian !== null && heldOutMedian >= MIN_RELIABLE_REDUCTION && worse === 0,
  };
  if (!folds.length) warnings.push("Not enough shared history across these holdings for a held-out test.");
  else if (worse) warnings.push(`In ${worse} of ${folds.length} held-out months the hedge made this basket riskier, so Pairwright does not recommend it.`);
  else if (heldOutMedian! < MIN_RELIABLE_REDUCTION)
    warnings.push(`On held-out months the hedge removed only ${(heldOutMedian! * 100).toFixed(0)}% of daily swings, so Pairwright does not recommend it.`);
  if (folds[0]) {
    const f = folds[0];
    base.chart = cumulative(pairedReturns(basket, hedges[f.hedge], f.testFrom, f.testTo), f.beta);
  }

  // Per holding: beta to the recommended hedge, its own held-out result, and its share of what's left.
  const hedge = hedges[best.symbol];
  const testFrom = end - TEST_DAYS * DAY;
  for (const h of measured) {
    const p = prices.get(h.mint)!;
    const recent = fitBeta(pairedReturns(p, hedge, fitFrom, end));
    h.beta = recent.beta;
    h.r2 = recent.r2;
    const prior = fitBeta(pairedReturns(p, hedge, testFrom - FIT_DAYS * DAY, testFrom));
    h.heldOutReduction = prior.beta > 0 ? varianceReduction(pairedReturns(p, hedge, testFrom, end), prior.beta) : 0;
    h.verdict = verdict(h.heldOutReduction);
  }
  const shares = residualShares(
    measured.map((h) => ({ prices: prices.get(h.mint)!, weight: h.weight!, beta: Math.max(0, h.beta ?? 0) })),
    hedge,
    fitFrom,
    end,
  );
  measured.forEach((h, i) => (h.residualShare = shares[i]));

  // What selling would cost instead, for the largest non-stable holdings.
  const sellable = visible.filter((h) => h.status !== "stable" && h.status !== "unpriced").slice(0, SELL_QUOTES);
  const quotes = await mapLimit(sellable, 2, async (h) => {
    const q = await quoteSwap({
      inputMint: h.mint,
      outputMint: USDC_MINT,
      amount: BigInt(h.rawAmount),
      slippageBps: 100,
      maxAccounts: 64,
    });
    const outUsd = Number(q.outAmount) / 1e6;
    return {
      outUsd,
      costPct: h.valueUsd > 0 ? Math.max(0, 1 - outUsd / h.valueUsd) : 0,
      priceImpactPct: Number(q.priceImpactPct) || 0,
      route: q.routePlan.map((r) => r.swapInfo.label).join(" > "),
    };
  });
  sellable.forEach((h, i) => (h.sell = quotes[i]));
  return base;
}
