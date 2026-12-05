// Minimal Jupiter swap client: quote + raw swap instructions, so a swap can be
// composed with other instructions (e.g. a Phoenix order) in one transaction.
import { AddressLookupTableAccount, Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { Buffer } from "buffer";

const JUP = "https://lite-api.jup.ag/swap/v1";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";

export interface JupQuote {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  /** Minimum out after slippage. */
  otherAmountThreshold: string;
  priceImpactPct: string;
  routePlan: { swapInfo: { label: string } }[];
}

interface JupIx {
  programId: string;
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
}

export interface SwapPlan {
  quote: JupQuote;
  ixs: TransactionInstruction[];
  lookupTables: AddressLookupTableAccount[];
  route: string;
  /** Price impact as a fraction (0.001 = 0.1%). */
  priceImpact: number;
}

const toIx = (ix: JupIx) =>
  new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(ix.data, "base64"),
  });

export async function quoteSwap(args: { inputMint: string; outputMint: string; amount: bigint; slippageBps: number; maxAccounts: number }): Promise<JupQuote> {
  const q = new URLSearchParams({
    inputMint: args.inputMint,
    outputMint: args.outputMint,
    amount: args.amount.toString(),
    slippageBps: String(args.slippageBps),
    maxAccounts: String(Math.abs(args.maxAccounts)),
    ...(args.maxAccounts < 0 ? { onlyDirectRoutes: "true" } : {}),
  });
  const quote = (await fetch(`${JUP}/quote?${q}`, {cache: "no-store", signal: AbortSignal.timeout(10000)}).then((r) => r.json())) as JupQuote & { error?: string };
  if (!quote.routePlan) throw new Error(`No Jupiter route: ${quote.error ?? "unknown"}`);
  if (quote.inputMint !== args.inputMint || quote.outputMint !== args.outputMint ||
      BigInt(quote.inAmount) !== args.amount || BigInt(quote.outAmount) <= BigInt(0)) {
    throw new Error("Jupiter returned an incomplete quote.");
  }
  return quote;
}

/**
 * Quote and build an ExactIn swap. `maxAccounts` caps route complexity so the
 * swap leaves room for other instructions; a negative value also forces a
 * direct (single-hop) route.
 */
export async function planSwap(
  connection: Connection,
  args: { inputMint: string; outputMint: string; amount: bigint; user: string; slippageBps: number; maxAccounts: number },
): Promise<SwapPlan> {
  const quote = await quoteSwap(args);
  const res = await fetch(`${JUP}/swap-instructions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: args.user, wrapAndUnwrapSol: true }),
  }).then((r) => r.json());
  if (!res.swapInstruction) throw new Error(`Jupiter swap-instructions failed: ${res.error ?? "unknown"}`);
  const ixs: TransactionInstruction[] = [
    ...((res.setupInstructions ?? []) as JupIx[]).map(toIx),
    toIx(res.swapInstruction as JupIx),
    ...(res.cleanupInstruction ? [toIx(res.cleanupInstruction as JupIx)] : []),
  ];
  const tables = await Promise.all(
    ((res.addressLookupTableAddresses ?? []) as string[]).map((a) => connection.getAddressLookupTable(new PublicKey(a))),
  );
  return {
    quote,
    ixs,
    lookupTables: tables.map((t) => t.value).filter((t): t is AddressLookupTableAccount => t !== null),
    route: quote.routePlan.map((r) => r.swapInfo.label).join(" > "),
    priceImpact: Number(quote.priceImpactPct) || 0,
  };
}
