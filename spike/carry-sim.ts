// Spike: can a Jupiter spot buy and a Phoenix perp short live in ONE Solana
// transaction (cash-and-carry entry), within the 1232-byte / 1.4M CU limits?
// Simulation only (sigVerify:false) — nothing is signed or sent.
// Swap input is SOL because the test wallet holds SOL, not USDC; a USDC input
// skips the wSOL wrap/unwrap instructions, so this is the larger case.
//
//   MAINNET_RPC_URL=... npx tsx carry-sim.ts <AUTHORITY_PUBKEY> [usd]
import { createPhoenixClient, Side } from "@ellipsis-labs/rise";
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

const API = "https://perp-api.phoenix.trade";
const JUP = "https://lite-api.jup.ag/swap/v1";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const rpcUrl = process.env.MAINNET_RPC_URL!;
const authority = process.argv[2];
const usd = Number(process.argv[3] ?? 5);
if (!rpcUrl || !authority) throw new Error("need MAINNET_RPC_URL and AUTHORITY arg");

const CASES = [
  { name: "JitoSOL + SOL short", mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", perp: "SOL" },
  { name: "BNB (Portal) + BNB short", mint: "9gP2kCy3wA1ctvYWQk75guqXuHfrEomqydHLtcTCqiLa", perp: "BNB" },
  { name: "SPYx + SPY short", mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", perp: "SPY" },
];
const MAX_ACCOUNTS = [64, 40, 30, 20, -20]; // negative = onlyDirectRoutes

const client = createPhoenixClient({ apiUrl: API, rpcUrl, exchangeMetadata: { stream: false } });
const conn = new Connection(rpcUrl, "confirmed");
const payer = new PublicKey(authority);
await client.exchange.ready();

const mark = async (symbol: string): Promise<number> =>
  (await fetch(`${API}/v1/market/${symbol}/mark-price`).then((r) => r.json())).markPrice.price;

// @solana/kit AccountRole: 0 RO, 1 W, 2 RO_SIGNER, 3 W_SIGNER
function kitToWeb3(ix: any): TransactionInstruction {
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

function jupToWeb3(ix: any): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.accounts.map((a: any) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(ix.data, "base64"),
  });
}

async function shortIx(symbol: string, notionalUsd: number) {
  const m: any = client.exchange.market(symbol);
  const px = await mark(symbol);
  const step = 10 ** m.baseLotsDecimals;
  const units = Math.floor((notionalUsd / px) * step) / step;
  const packet = await client.orderPackets.buildMarketOrderPacket({
    symbol,
    side: Side.Ask,
    baseUnits: units.toFixed(m.baseLotsDecimals),
    priceLimitUsd: (px * 0.99).toFixed(4),
    minBaseUnitsToFill: units.toFixed(m.baseLotsDecimals),
  });
  const ix = await client.ixs.buildPlaceMarketOrder({
    authority: authority as any,
    symbol: symbol as any,
    orderPacket: packet,
    traderPdaIndex: 0,
    traderSubaccountIndex: 0,
  } as any);
  return { ix: kitToWeb3(ix), desc: `short ${units} ${symbol} @~${px}` };
}

async function swapIxs(outputMint: string, lamports: number, maxAccounts: number) {
  const q = new URLSearchParams({
    inputMint: SOL_MINT,
    outputMint,
    amount: String(lamports),
    slippageBps: "100",
    maxAccounts: String(Math.abs(maxAccounts)),
    ...(maxAccounts < 0 ? { onlyDirectRoutes: "true" } : {}),
  });
  const quote = await fetch(`${JUP}/quote?${q}`).then((r) => r.json());
  if (!quote.routePlan) throw new Error(`no route: ${JSON.stringify(quote).slice(0, 200)}`);
  const res = await fetch(`${JUP}/swap-instructions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: authority, wrapAndUnwrapSol: true }),
  }).then((r) => r.json());
  if (!res.swapInstruction) throw new Error(`swap-instructions failed: ${JSON.stringify(res).slice(0, 200)}`);
  const ixs = [
    ...(res.setupInstructions ?? []).map(jupToWeb3),
    jupToWeb3(res.swapInstruction),
    ...(res.cleanupInstruction ? [jupToWeb3(res.cleanupInstruction)] : []),
  ];
  const alts = (
    await Promise.all(
      (res.addressLookupTableAddresses ?? []).map((a: string) => conn.getAddressLookupTable(new PublicKey(a))),
    )
  )
    .map((r) => r.value)
    .filter((v): v is AddressLookupTableAccount => Boolean(v));
  const route = quote.routePlan.map((r: any) => r.swapInfo.label).join(" > ");
  return { ixs, alts, route, priceImpactPct: Number(quote.priceImpactPct) * 100 };
}

const solPx = await mark("SOL");
const lamports = Math.round((usd / solPx) * 1e9);
console.log(`authority ${authority}  size $${usd} (${lamports / 1e9} SOL in)\n`);

for (const c of CASES) {
  const short = await shortIx(c.perp, usd);
  let done = false;
  for (const maxAccounts of MAX_ACCOUNTS) {
    let swap;
    try {
      swap = await swapIxs(c.mint, lamports, maxAccounts);
    } catch (e) {
      console.log(`${c.name} [maxAccounts ${maxAccounts}]: ${(e as Error).message}`);
      continue;
    }
    const { blockhash } = await conn.getLatestBlockhash();
    const ixs = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
      ...swap.ixs,
      short.ix,
    ];
    const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(swap.alts);
    let bytes: number;
    try {
      bytes = msg.serialize().length + 1 + 64; // + sig count + one signature
    } catch {
      bytes = Infinity; // web3.js throws when the message exceeds its 1232-byte buffer
    }
    const tag = `${c.name} [maxAccounts ${maxAccounts}] route=${swap.route} impact=${swap.priceImpactPct.toFixed(3)}%`;
    if (bytes > 1232) {
      console.log(`${tag}: TOO BIG ${bytes} bytes`);
      continue;
    }
    const sim = await conn.simulateTransaction(new VersionedTransaction(msg), { sigVerify: false, replaceRecentBlockhash: true });
    const err = sim.value.err ? JSON.stringify(sim.value.err) : null;
    console.log(`${tag}: ${bytes} bytes, ${ixs.length} ixs, CU ${sim.value.unitsConsumed}, ${err ? "FAIL " + err : "OK"} | ${short.desc}`);
    if (err) console.log("   " + (sim.value.logs ?? []).filter((l) => /error|failed|Error/i.test(l)).slice(-4).join("\n   "));
    done = !err;
    break;
  }
  if (!done) console.log(`${c.name}: no passing variant`);
}
process.exit(0);
