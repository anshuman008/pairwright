// Cash-and-carry: hold the spot asset and short the matching Phoenix perp in
// ONE v0 transaction (Jupiter swap + Phoenix IOC market order). If either side
// fails, both revert. The position is dollar-neutral: the short's notional
// matches the USD value of the spot bought, so price moves roughly cancel and
// the position earns funding (plus staking yield for LSTs).
import { AddressLookupTableAccount, Connection, PublicKey, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import { planSwap, USDC_MINT, type SwapPlan } from "../jupiter";
import type { MarketInfo } from "./markets";
import { buildTx, DEFAULT_SLIPPAGE, floorTo, LegTooSmallError, PRIORITY_MICRO_LAMPORTS, marketOrderIx, txBytes } from "./pair";

export interface CarryAsset {
  id: string;
  label: string;
  spotMint: string;
  spotDecimals: number;
  /** Phoenix perp used as the hedge. */
  perp: string;
  /** Extra yield earned by just holding the spot (LST staking), as a source label. */
  holdYield: "staking" | null;
  note: string;
}

export const CARRY_ASSETS: CarryAsset[] = [
  {
    id: "jitosol",
    label: "JitoSOL",
    spotMint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
    spotDecimals: 9,
    perp: "SOL",
    holdYield: "staking",
    note: "Staked SOL hedged with a SOL short: staking yield plus SOL funding.",
  },
  {
    id: "spyx",
    label: "SPYx",
    spotMint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
    spotDecimals: 8,
    perp: "SPY",
    holdYield: null,
    note: "Tokenized S&P 500 hedged with the SPY perp: earns SPY funding.",
  },
];

/**
 * Our lookup table holding Phoenix accounts shared by every trader for the
 * carry markets: SOL, SPY and the top scanner markets (spike/create-alt.ts). Saves ~31 bytes per account.
 */
export const PHOENIX_LOOKUP_TABLE =
  process.env.NEXT_PUBLIC_PHOENIX_ALT ?? "F9fFDiK7mXCpvUreM3F6rorU7QbhFsrTWpKT26Sk3H1n";

let phoenixTable: Promise<AddressLookupTableAccount | null> | null = null;

/** Fetched once; [] if the table can't be loaded (transactions still work, just larger). */
export async function phoenixLookupTables(connection: Connection): Promise<AddressLookupTableAccount[]> {
  phoenixTable ??= connection
    .getAddressLookupTable(new PublicKey(PHOENIX_LOOKUP_TABLE))
    .then((r) => r.value)
    .catch(() => {
      phoenixTable = null;
      return null;
    });
  const table = await phoenixTable;
  return table ? [table] : [];
}

/** Max wire size of a v0 transaction. */
export const V0_TX_LIMIT = 1232;
/** Jupiter route caps tried in order until the whole transaction fits. Negative = direct route only. */
const ROUTE_LADDER = [64, 40, 30, 20, -20];
const CARRY_COMPUTE_UNITS = 600_000;
// One signature at the current 5,000-lamport base fee plus the requested CU budget.
export const estimatedCarryFeeLamports = 5000 + Math.ceil(CARRY_COMPUTE_UNITS * PRIORITY_MICRO_LAMPORTS / 1e6);
/** Instructions before the swap: CU limit + CU price. */
export const CARRY_IX_OFFSET = 2;

export interface CarryShort {
  symbol: string;
  /** Base units; positive. */
  units: number;
  mark: number;
  limitPrice: number;
  notional: number;
  feeUsd: number;
}

export interface CarryPlan {
  tx: VersionedTransaction;
  lastValidBlockHeight: number;
  swap: Pick<SwapPlan, "route" | "priceImpact"> & { inAmount: bigint; outAmount: bigint; minOut: bigint };
  short: CarryShort;
  bytes: number;
  /** Route caps tried before one fit. */
  attempts: number;
}

interface PlanArgs {
  authority: string;
  market: MarketInfo;
  perpMark: number;
  slippage?: number;
  /** Extra lookup tables; defaults to our Phoenix table. */
  lookupTables?: AddressLookupTableAccount[];
}

/**
 * Try route caps from the ladder until swap + `tail` instructions fit in one
 * v0 transaction. `tail` may depend on the swap (e.g. depositing its minimum output).
 */
export async function fitSwapTx(
  connection: Connection,
  authority: string,
  extraTables: AddressLookupTableAccount[],
  makeSwap: (maxAccounts: number) => Promise<SwapPlan>,
  tail: TransactionInstruction[] | ((swap: SwapPlan) => Promise<TransactionInstruction[]>),
) {
  let lastError = "";
  for (const [i, maxAccounts] of ROUTE_LADDER.entries()) {
    let swap: SwapPlan;
    try {
      swap = await makeSwap(maxAccounts);
    } catch (e) {
      lastError = String((e as Error).message ?? e);
      continue;
    }
    const tailIxs = typeof tail === "function" ? await tail(swap) : tail;
    const { tx, lastValidBlockHeight } = await buildTx(connection, new PublicKey(authority), [...swap.ixs, ...tailIxs], {
      lookupTables: [...swap.lookupTables, ...extraTables],
      computeUnits: CARRY_COMPUTE_UNITS,
    });
    const bytes = txBytes(tx);
    if (bytes <= V0_TX_LIMIT) return { swap, tx, lastValidBlockHeight, bytes, attempts: i + 1 };
    lastError = `transaction too large (${Number.isFinite(bytes) ? bytes : "> 1232"} bytes)`;
  }
  throw new Error(`Could not fit swap and hedge in one transaction: ${lastError}`);
}

/**
 * Open: swap `payAmount` of `payMint` (USDC by default) into the spot asset and
 * short `usd` worth of the perp, in one transaction.
 */
export async function planCarryOpen(
  connection: Connection,
  asset: CarryAsset,
  args: PlanArgs & { usd: number; payMint?: string; payAmount?: bigint },
): Promise<CarryPlan> {
  const slippage = args.slippage ?? DEFAULT_SLIPPAGE;
  const payMint = args.payMint ?? USDC_MINT;
  const payAmount = args.payAmount ?? BigInt(Math.round(args.usd * 1e6));
  const decimals = args.market.baseLotsDecimals;

  // Size the hedge from a first quote's impact, so the short matches the spot actually received.
  const probe = await planSwap(connection, {
    inputMint: payMint, outputMint: asset.spotMint, amount: payAmount, user: args.authority,
    slippageBps: Math.round(slippage * 10_000), maxAccounts: ROUTE_LADDER[0],
  });
  const units = floorTo((args.usd * (1 - probe.priceImpact)) / args.perpMark, decimals);
  if (units <= 0) throw new LegTooSmallError(asset.perp, args.perpMark / 10 ** decimals);
  const limitPrice = args.perpMark * (1 - slippage);
  const perpIx = await marketOrderIx(args.authority, asset.perp, false, units, decimals, limitPrice, false);

  const tables = args.lookupTables ?? (await phoenixLookupTables(connection));
  const fitted = await fitSwapTx(connection, args.authority, tables, (maxAccounts) =>
    maxAccounts === ROUTE_LADDER[0]
      ? Promise.resolve(probe)
      : planSwap(connection, {
          inputMint: payMint, outputMint: asset.spotMint, amount: payAmount, user: args.authority,
          slippageBps: Math.round(slippage * 10_000), maxAccounts,
        }), [perpIx]);

  const notional = units * args.perpMark;
  return {
    tx: fitted.tx,
    lastValidBlockHeight: fitted.lastValidBlockHeight,
    swap: {
      route: fitted.swap.route,
      priceImpact: fitted.swap.priceImpact,
      inAmount: BigInt(fitted.swap.quote.inAmount),
      outAmount: BigInt(fitted.swap.quote.outAmount),
      minOut: BigInt(fitted.swap.quote.otherAmountThreshold),
    },
    short: { symbol: asset.perp, units, mark: args.perpMark, limitPrice, notional, feeUsd: notional * args.market.takerFee },
    bytes: fitted.bytes,
    attempts: fitted.attempts,
  };
}

/**
 * Close: sell `spotAmount` (raw units) of the spot asset back to USDC and buy
 * back `shortUnits` of the perp with a reduce-only order, in one transaction.
 */
export async function planCarryClose(
  connection: Connection,
  asset: CarryAsset,
  args: PlanArgs & { spotAmount: bigint; shortUnits: number },
): Promise<CarryPlan> {
  const slippage = args.slippage ?? DEFAULT_SLIPPAGE;
  const decimals = args.market.baseLotsDecimals;
  const limitPrice = args.perpMark * (1 + slippage);
  const perpIx = await marketOrderIx(args.authority, asset.perp, true, args.shortUnits, decimals, limitPrice, true);
  const tables = args.lookupTables ?? (await phoenixLookupTables(connection));
  const fitted = await fitSwapTx(connection, args.authority, tables, (maxAccounts) =>
    planSwap(connection, {
      inputMint: asset.spotMint, outputMint: USDC_MINT, amount: args.spotAmount, user: args.authority,
      slippageBps: Math.round(slippage * 10_000), maxAccounts,
    }), [perpIx]);
  const notional = args.shortUnits * args.perpMark;
  return {
    tx: fitted.tx,
    lastValidBlockHeight: fitted.lastValidBlockHeight,
    swap: {
      route: fitted.swap.route,
      priceImpact: fitted.swap.priceImpact,
      inAmount: BigInt(fitted.swap.quote.inAmount),
      outAmount: BigInt(fitted.swap.quote.outAmount),
      minOut: BigInt(fitted.swap.quote.otherAmountThreshold),
    },
    short: { symbol: asset.perp, units: args.shortUnits, mark: args.perpMark, limitPrice, notional, feeUsd: notional * args.market.takerFee },
    bytes: fitted.bytes,
    attempts: fitted.attempts,
  };
}

/**
 * Annualized carry on the hedged notional, at current rates.
 * fundingDailyRate > 0 means longs pay shorts, so the short receives it.
 */
export function carryApr(fundingDailyRate: number, holdApr = 0): { fundingApr: number; holdApr: number; totalApr: number } {
  const fundingApr = fundingDailyRate * 365;
  return { fundingApr, holdApr, totalApr: fundingApr + holdApr };
}
