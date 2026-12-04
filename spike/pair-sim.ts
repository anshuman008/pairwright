// Spike: can two Phoenix market orders (long A + short B) live in ONE Solana
// transaction, and does an unfilled leg revert the whole thing?
// Simulation only (sigVerify:false) — nothing is signed or sent.
//
//   MAINNET_RPC_URL=... npx tsx pair-sim.ts <AUTHORITY_PUBKEY>
import { createPhoenixClient, Side } from "@ellipsis-labs/rise";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

const API = "https://perp-api.phoenix.trade";
const rpcUrl = process.env.MAINNET_RPC_URL!;
const authority = process.argv[2];
if (!rpcUrl || !authority) throw new Error("need MAINNET_RPC_URL and AUTHORITY arg");

const client = createPhoenixClient({ apiUrl: API, rpcUrl, exchangeMetadata: { stream: false } });
const conn = new Connection(rpcUrl, "confirmed");
await client.exchange.ready();

type Leg = { symbol: string; side: "long" | "short"; usd: number; limitMult?: number; minFill?: boolean };

async function mark(symbol: string): Promise<number> {
  const r = await fetch(`${API}/v1/market/${symbol}/mark-price`).then((r) => r.json());
  return r.markPrice.price;
}

// @solana/kit AccountRole: 0 RO, 1 W, 2 RO_SIGNER, 3 W_SIGNER
function toWeb3(ix: any): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programAddress),
    keys: ix.accounts.map((a: any) => ({
      pubkey: new PublicKey(a.address),
      isSigner: a.role >= 2,
      isWritable: a.role === 1 || a.role === 3,
    })),
    data: Buffer.from(ix.data),
  });
}

async function legIx(leg: Leg) {
  const m: any = client.exchange.market(leg.symbol);
  const px = await mark(leg.symbol);
  const step = 10 ** m.baseLotsDecimals;
  const units = Math.floor((leg.usd / px) * step) / step;
  const isBuy = leg.side === "long";
  // default: 1% slippage cap; limitMult lets us force a no-fill leg
  const limit = px * (leg.limitMult ?? (isBuy ? 1.01 : 0.99));
  const packet = await client.orderPackets.buildMarketOrderPacket({
    symbol: leg.symbol,
    side: isBuy ? Side.Bid : Side.Ask,
    baseUnits: units.toFixed(m.baseLotsDecimals),
    priceLimitUsd: limit.toFixed(4),
    ...(leg.minFill === false ? {} : { minBaseUnitsToFill: units.toFixed(m.baseLotsDecimals) }),
  });
  const ix = await client.ixs.buildPlaceMarketOrder({
    authority: authority as any,
    symbol: leg.symbol as any,
    orderPacket: packet,
    traderPdaIndex: 0,
    traderSubaccountIndex: 0,
  } as any);
  return { ix: toWeb3(ix), desc: `${leg.side} ${units} ${leg.symbol} @~${px} lim ${limit.toFixed(2)}` };
}

async function simulate(name: string, legs: Leg[]) {
  const built = await Promise.all(legs.map(legIx));
  const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }), ...built.map((b) => b.ix)];
  const { blockhash } = await conn.getLatestBlockhash();
  const msg = new TransactionMessage({ payerKey: new PublicKey(authority), recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  const size = tx.serialize().length;
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true, innerInstructions: true });
  const v = sim.value;
  const innerCount = (v.innerInstructions ?? []).map((g) => `ix${g.index}:${g.instructions.length}`).join(" ");
  console.log(`\n=== ${name} ===`);
  built.forEach((b) => console.log("  leg:", b.desc));
  console.log(`  tx bytes: ${size}/1232   CU: ${v.unitsConsumed}   inner CPIs: ${innerCount || "none"}`);
  console.log(`  RESULT: ${v.err ? "FAILED -> " + JSON.stringify(v.err) : "OK"}`);
  const logs = (v.logs ?? []).filter((l) => !l.includes("ComputeBudget") && !/consumed|success$/.test(l));
  logs.slice(-8).forEach((l) => console.log("   |", l.slice(0, 160)));
}

await simulate("1. baseline: single leg long SOL $15", [{ symbol: "SOL", side: "long", usd: 15 }]);
await simulate("2. crypto pair: long SOL / short ETH, $15 each", [
  { symbol: "SOL", side: "long", usd: 15 },
  { symbol: "ETH", side: "short", usd: 15 },
]);
await simulate("3. stock pair: long NVDA / short AMD, $15 each", [
  { symbol: "NVDA", side: "long", usd: 15 },
  { symbol: "AMD", side: "short", usd: 15 },
]);
await simulate("4a. ATOMIC test: SOL ok, ETH leg can't fill (min-fill = full)", [
  { symbol: "SOL", side: "long", usd: 15 },
  { symbol: "ETH", side: "short", usd: 15, limitMult: 2 }, // sell only above 2x mark -> no fill
]);
await simulate("4b. control: same but ETH leg WITHOUT min-fill", [
  { symbol: "SOL", side: "long", usd: 15 },
  { symbol: "ETH", side: "short", usd: 15, limitMult: 2, minFill: false },
]);
await simulate("5. basket: long NVDA+MSFT / short AMD+INTC, $10 each", [
  { symbol: "NVDA", side: "long", usd: 10 },
  { symbol: "MSFT", side: "long", usd: 10 },
  { symbol: "AMD", side: "short", usd: 10 },
  { symbol: "INTC", side: "short", usd: 10 },
]);
process.exit(0);
