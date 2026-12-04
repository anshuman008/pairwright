// LIVE Phoenix pair trades — signs and sends real transactions.
//   npx tsx pair-live.ts open SOL:long:12 ETH:short:12   # all legs, one tx
//   npx tsx pair-live.ts status
//   npx tsx pair-live.ts close                          # reduce-only, one tx
// Env: PHOENIX_PRIVATE_KEY (base58), MAINNET_RPC_URL.
import { createPhoenixClient, OrderFlags, Side } from "@ellipsis-labs/rise";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";

const API = "https://perp-api.phoenix.trade";
const MAX_USD_PER_LEG = 15; // safety cap for the spike
const SLIPPAGE = 0.01;

const kp = Keypair.fromSecretKey(bs58.decode(process.env.PHOENIX_PRIVATE_KEY!));
const authority = kp.publicKey.toBase58();
const conn = new Connection(process.env.MAINNET_RPC_URL!, "confirmed");
const client = createPhoenixClient({ apiUrl: API, rpcUrl: process.env.MAINNET_RPC_URL!, exchangeMetadata: { stream: false } });
await client.exchange.ready();

const mark = async (s: string): Promise<number> =>
  (await fetch(`${API}/v1/market/${s}/mark-price`).then((r) => r.json())).markPrice.price;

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

async function orderIx(symbol: string, isBuy: boolean, units: number, reduceOnly: boolean) {
  const m: any = client.exchange.market(symbol);
  const px = await mark(symbol);
  const u = units.toFixed(m.baseLotsDecimals);
  const packet = await client.orderPackets.buildMarketOrderPacket({
    symbol,
    side: isBuy ? Side.Bid : Side.Ask,
    baseUnits: u,
    priceLimitUsd: (px * (isBuy ? 1 + SLIPPAGE : 1 - SLIPPAGE)).toFixed(4),
    minBaseUnitsToFill: u, // all-or-none per leg -> whole tx reverts if any leg can't fill
    ...(reduceOnly ? { orderFlags: OrderFlags.ReduceOnly } : {}),
  });
  const ix = await client.ixs.buildPlaceMarketOrder({
    authority: authority as any, symbol: symbol as any, orderPacket: packet, traderPdaIndex: 0, traderSubaccountIndex: 0,
  } as any);
  console.log(`  ${isBuy ? "BUY " : "SELL"} ${u} ${symbol} @~${px}${reduceOnly ? " (reduce-only)" : ""}`);
  return toWeb3(ix);
}

async function send(ixs: TransactionInstruction[]) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  const msg = new TransactionMessage({
    payerKey: kp.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 * ixs.length }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
      ...ixs,
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([kp]);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 5 });
  console.log(`  sent: https://solscan.io/tx/${sig}`);
  const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`tx failed: ${JSON.stringify(res.value.err)}`);
  console.log("  CONFIRMED");
}

// Signed position size in base units (snapshot gives lots; units field is optional).
function posUnits(p: any): number {
  if (p.basePositionUnits != null) return Number(p.basePositionUnits);
  const m: any = client.exchange.market(p.symbol);
  return Number(p.basePositionLots) / 10 ** m.baseLotsDecimals;
}

async function positions() {
  const snap: any = await client.api.traders().getTraderStateSnapshot(authority, { traderPdaIndex: 0 });
  const sub = snap.snapshot.subaccounts.find((s: any) => s.subaccountIndex === 0);
  return { sub, positions: (sub?.positions ?? []) as any[] };
}

async function status() {
  const { sub, positions: ps } = await positions();
  console.log(`collateral $${Number(sub.collateral) / 1e6}  effective $${sub.margin?.effectiveCollateral?.ui}`);
  let total = 0;
  for (const p of ps) {
    const units = posUnits(p);
    const entry = Number(p.entryPriceUsd);
    const px = await mark(p.symbol);
    const upnl = units * (px - entry);
    total += upnl;
    console.log(`  ${units > 0 ? "LONG " : "SHORT"} ${Math.abs(units)} ${p.symbol} entry ${entry} mark ${px} uPnL $${upnl.toFixed(4)}`);
  }
  if (!ps.length) console.log("  no open positions");
  else console.log(`  pair uPnL $${total.toFixed(4)}`);
}

const [mode, ...args] = process.argv.slice(2);
console.log(`authority ${authority}\n`);
if (mode === "open") {
  const ixs = [];
  for (const a of args) {
    const [symbol, side, usdS] = a.split(":");
    const usd = Number(usdS);
    if (!(usd > 0 && usd <= MAX_USD_PER_LEG)) throw new Error(`leg ${a}: usd must be (0, ${MAX_USD_PER_LEG}]`);
    const m: any = client.exchange.market(symbol);
    const step = 10 ** m.baseLotsDecimals;
    const units = Math.floor((usd / (await mark(symbol))) * step) / step;
    ixs.push(await orderIx(symbol, side === "long", units, false));
  }
  await send(ixs);
  await status();
} else if (mode === "close") {
  const { positions: ps } = await positions();
  if (!ps.length) { console.log("nothing to close"); process.exit(0); }
  const ixs = [];
  for (const p of ps) {
    const units = posUnits(p);
    ixs.push(await orderIx(p.symbol, units < 0, Math.abs(units), true));
  }
  await send(ixs);
  await status();
} else {
  await status();
}
process.exit(0);
