// Build, simulate and confirm all-or-nothing multi-leg Phoenix transactions.
// Every leg is an IOC market order with minBaseUnitsToFill = full size, so if
// any leg can't fully fill inside its price limit the program errors and the
// whole transaction (all legs) reverts.
import { OrderFlags, Side as PhoenixSide } from "@ellipsis-labs/rise";
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { Buffer } from "buffer";
import { phoenix, phoenixForOrders } from "./client";
import type { MarketInfo } from "./markets";

export type Side = "long" | "short";
export const MAX_LEGS = 4;
export const DEFAULT_SLIPPAGE = 0.01;
/** Reserve ten percent of free collateral when screening new positions. */
export function openingBudget(freeCollateral: number) {
  return freeCollateral * 0.9;
}

/**
 * USDC to move from the wallet into Phoenix so `needUsd` (margin + fees) fits
 * the opening budget: the shortfall plus 10% headroom, in whole dollars.
 * 0 when the free collateral already covers it.
 */
export function depositNeeded(needUsd: number, freeCollateral: number) {
  const short = needUsd / 0.9 - freeCollateral;
  return short > 0 ? Math.max(1, Math.ceil(short * 1.1)) : 0;
}

const COMPUTE_UNITS_PER_LEG = 300_000;
/** Headroom for a wallet → Phoenix USDC deposit (token account checks, Ember wrap, deposit). */
const DEPOSIT_COMPUTE_UNITS = 150_000;
export const PRIORITY_MICRO_LAMPORTS = 50_000;
export const estimatedPerpFeeLamports = 5000 + Math.ceil(COMPUTE_UNITS_PER_LEG * PRIORITY_MICRO_LAMPORTS / 1e6);
/** Instructions placed before the legs (CU limit + CU price). */
const LEG_IX_OFFSET = 2;

export interface LegInput {
  symbol: string;
  side: Side;
  /** Target notional in USD. */
  usd: number;
}

export interface ResolvedLeg extends LegInput {
  /** Base units after flooring to the market's lot size. */
  units: number;
  mark: number;
  /** Worst acceptable fill price (mark ± slippage). */
  limitPrice: number;
  notional: number;
  feeUsd: number;
  decimals: number;
}

export class LegTooSmallError extends Error {
  constructor(public symbol: string, public minUsd: number) {
    super(`${symbol}: size rounds to zero — minimum is about $${minUsd.toFixed(2)}`);
  }
}

export function floorTo(x: number, decimals: number): number {
  const step = 10 ** decimals;
  return Math.floor(x * step + 1e-9) / step;
}

/** Turn USD targets into lot-aligned sizes and price limits. */
export function resolveLegs(
  legs: LegInput[],
  marks: Record<string, number>,
  markets: Record<string, MarketInfo>,
  slippage = DEFAULT_SLIPPAGE,
): ResolvedLeg[] {
  if (legs.length === 0 || legs.length > MAX_LEGS) throw new Error(`1-${MAX_LEGS} legs required`);
  return legs.map((leg) => {
    const m = markets[leg.symbol];
    const mark = marks[leg.symbol];
    if (!m || !mark) throw new Error(`unknown market or price: ${leg.symbol}`);
    const units = floorTo(leg.usd / mark, m.baseLotsDecimals);
    if (units <= 0) throw new LegTooSmallError(leg.symbol, mark / 10 ** m.baseLotsDecimals);
    const notional = units * mark;
    return {
      ...leg,
      units,
      mark,
      limitPrice: leg.side === "long" ? mark * (1 + slippage) : mark * (1 - slippage),
      notional,
      feeUsd: notional * m.takerFee,
      decimals: m.baseLotsDecimals,
    };
  });
}

// @solana/kit AccountRole: 0 READONLY, 1 WRITABLE, 2 READONLY_SIGNER, 3 WRITABLE_SIGNER
interface KitInstruction {
  programAddress: string;
  accounts?: readonly { address: string; role: number }[];
  data?: Uint8Array | ArrayLike<number>;
}

function toWeb3(ix: KitInstruction): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programAddress),
    keys: (ix.accounts ?? []).map((a) => ({
      pubkey: new PublicKey(a.address),
      isSigner: a.role >= 2,
      isWritable: a.role === 1 || a.role === 3,
    })),
    data: Buffer.from(ix.data ?? []),
  });
}

export async function marketOrderIx(
  authority: string,
  symbol: string,
  isBuy: boolean,
  units: number,
  decimals: number,
  limitPrice: number,
  reduceOnly: boolean,
): Promise<TransactionInstruction> {
  const client = await phoenixForOrders(authority);
  const size = units.toFixed(decimals);
  const orderPacket = await client.orderPackets.buildMarketOrderPacket({
    symbol,
    side: isBuy ? PhoenixSide.Bid : PhoenixSide.Ask,
    baseUnits: size,
    priceLimitUsd: limitPrice.toFixed(6),
    minBaseUnitsToFill: size,
    ...(reduceOnly ? { orderFlags: OrderFlags.ReduceOnly } : {}),
  });
  const ix = await client.ixs.buildPlaceMarketOrder({
    // SDK uses branded string types for these.
    authority: authority as never,
    symbol: symbol as never,
    orderPacket,
    traderPdaIndex: 0,
    traderSubaccountIndex: 0,
  } as never);
  return toWeb3(ix as unknown as KitInstruction);
}

/**
 * Deposit `amount` raw USDC from the wallet into the Phoenix cross account:
 * create the Phoenix token account if needed, wrap via Ember, then deposit.
 */
export async function depositIxs(authority: string, amount: bigint): Promise<TransactionInstruction[]> {
  const client = await phoenix();
  const { instructions } = await client.ixs.buildDepositIxs({ authority: authority as never, amount });
  return instructions.map((ix) => toWeb3(ix as unknown as KitInstruction));
}

/**
 * Withdraw `amount` raw USDC from the Phoenix cross account back to the wallet:
 * Phoenix withdraw, unwrap via Ember, and create the wallet's USDC account if needed.
 */
export async function withdrawIxs(authority: string, amount: bigint): Promise<TransactionInstruction[]> {
  const client = await phoenix();
  const { instructions } = await client.ixs.buildWithdrawIxs({ authority: authority as never, amount });
  return instructions.map((ix) => toWeb3(ix as unknown as KitInstruction));
}

/** One market order per leg; all must fully fill or the tx reverts. */
export async function buildOpenIxs(authority: string, legs: ResolvedLeg[]) {
  return Promise.all(
    legs.map((l) => marketOrderIx(authority, l.symbol, l.side === "long", l.units, l.decimals, l.limitPrice, false)),
  );
}

export interface CloseLeg {
  symbol: string;
  /** Signed position size to remove: >0 closes a long (sell), <0 closes a short (buy). */
  units: number;
  mark: number;
  decimals: number;
}

/** Reduce-only orders: can only shrink existing positions, never flip or open. */
export async function buildCloseIxs(authority: string, legs: CloseLeg[], slippage = DEFAULT_SLIPPAGE) {
  return Promise.all(
    legs.map((l) => {
      const isBuy = l.units < 0;
      const limit = isBuy ? l.mark * (1 + slippage) : l.mark * (1 - slippage);
      return marketOrderIx(authority, l.symbol, isBuy, Math.abs(l.units), l.decimals, limit, true);
    }),
  );
}

export async function buildTx(
  connection: Connection,
  payer: PublicKey,
  legIxs: TransactionInstruction[],
  opts: {
    lookupTables?: AddressLookupTableAccount[];
    computeUnits?: number;
    /** Instructions placed before the legs, e.g. a wallet → Phoenix USDC deposit. */
    pre?: TransactionInstruction[];
  } = {},
): Promise<{ tx: VersionedTransaction; lastValidBlockHeight: number }> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const pre = opts.pre ?? [];
  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({
        units: opts.computeUnits ?? COMPUTE_UNITS_PER_LEG * legIxs.length + (pre.length ? DEPOSIT_COMPUTE_UNITS : 0),
      }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICRO_LAMPORTS }),
      ...pre,
      ...legIxs,
    ],
  }).compileToV0Message(opts.lookupTables);
  return { tx: new VersionedTransaction(message), lastValidBlockHeight };
}

/** Wire size of a single-signer transaction; Infinity if it exceeds what web3.js can encode. */
export function txBytes(tx: VersionedTransaction): number {
  try {
    return tx.serialize().length;
  } catch {
    return Infinity;
  }
}

export interface SimResult {
  ok: boolean;
  unitsConsumed?: number;
  /** Index into the legs array of the leg that failed, if known. */
  failedLeg?: number;
  reason?: string;
  logs: string[];
}

/** Human-readable reason from Phoenix program logs. */
export function explainFailure(logs: string[]): string {
  const text = logs.join("\n");
  const withdrawable = text.match(/insufficient withdrawable collateral: requested (\d+) quote lots, available (\d+)/i);
  if (withdrawable)
    return `Phoenix lets you withdraw up to $${(Number(withdrawable[2]) / 1e6).toFixed(2)} right now. The rest backs your open positions.`;
  if (text.includes("OrderIocMinimumNotMet"))
    return "Not enough liquidity inside the price limit. Nothing was executed: all legs were reverted together.";
  if (text.includes("MarginInsufficient")) {
    // Phoenix logs post-trade margin as micro-USD, e.g. post_initial_margin=59471506.
    const micro = (name: string) => {
      const m = text.match(new RegExp(`${name}=(\\d+)`, "g"))?.at(-1)?.split("=")[1];
      return m ? Number(m) / 1e6 : null;
    };
    const need = micro("post_initial_margin");
    const have = micro("post_effective_collateral");
    return need !== null && have !== null
      ? `Not enough collateral on Phoenix: this trade needs $${need.toFixed(2)} of margin and the account has $${have.toFixed(2)}. Nothing was executed.`
      : "Not enough collateral on Phoenix for this size. Nothing was executed.";
  }
  if (/ReduceOnly|reduce only/i.test(text)) return "Reduce-only order would increase the position.";
  if (/insufficient funds/i.test(text)) return "Not enough USDC in the wallet for the deposit. Nothing was executed.";
  const programErr = logs.findLast((l) => l.includes("Program log:"));
  return programErr?.replace("Program log: ", "") ?? "Transaction simulation failed.";
}

/** `before`: instructions placed ahead of the legs (e.g. a deposit), so failures map to the right leg. */
export async function simulate(connection: Connection, tx: VersionedTransaction, before = 0): Promise<SimResult> {
  const sim = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
  const logs = sim.value.logs ?? [];
  if (!sim.value.err) return { ok: true, unitsConsumed: sim.value.unitsConsumed, logs };
  const err = sim.value.err as { InstructionError?: [number, unknown] } | string;
  const ixIndex = typeof err === "object" && err.InstructionError ? err.InstructionError[0] : undefined;
  const inDeposit = ixIndex !== undefined && ixIndex >= LEG_IX_OFFSET && ixIndex < LEG_IX_OFFSET + before;
  return {
    ok: false,
    unitsConsumed: sim.value.unitsConsumed,
    failedLeg: ixIndex !== undefined && ixIndex >= LEG_IX_OFFSET + before ? ixIndex - LEG_IX_OFFSET - before : undefined,
    reason: inDeposit
      ? "The USDC deposit into Phoenix failed, usually because the wallet holds less USDC than the deposit. Nothing was executed."
      : explainFailure(logs),
    logs,
  };
}

/** Poll until confirmed (no websocket needed — works through the RPC proxy). */
export async function confirm(
  connection: Connection,
  signature: string,
  lastValidBlockHeight: number,
  timeoutMs = 60_000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { value } = await connection.getSignatureStatuses([signature]);
    const s = value[0];
    if (s?.err) throw new Error(`Transaction failed on-chain: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return;
    if ((await connection.getBlockHeight("confirmed")) > lastValidBlockHeight)
      throw new Error("Transaction expired before landing. Nothing was executed — safe to retry.");
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error("Timed out waiting for confirmation. Check Solscan before retrying.");
}

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;
