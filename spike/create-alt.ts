// Creates (or extends) an address lookup table with Phoenix accounts shared by
// all traders for the given markets. SENDS a real transaction signed by
// PHOENIX_PRIVATE_KEY (never printed). Rent is refundable by closing the table.
//   MAINNET_RPC_URL=... PHOENIX_PRIVATE_KEY=... npx tsx create-alt.ts [--extend <ALT>] SYM [SYM...]
import { createPhoenixClient, Side } from "@ellipsis-labs/rise";
import { AddressLookupTableProgram, ComputeBudgetProgram, Connection, Keypair, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";

const kp = Keypair.fromSecretKey(bs58.decode(process.env.PHOENIX_PRIVATE_KEY!));
// Two traders that are not the builder, to find accounts shared by everyone.
const TRADER_A = "CUJAyyFJrngLFHRcrqihND21gVNj926XDaJskT47T1e3";
const TRADER_B = "9RSa7rTvFob5Hidd6EMQ5G5PeAEX9B1R5uE2uyTwPmn2";
// --flight <builder>: measure Flight-wrapped orders, so the table also holds Flight's shared accounts.
const args = process.argv.slice(2);
const extendIdx = args.indexOf("--extend");
const existing = extendIdx >= 0 ? new PublicKey(args.splice(extendIdx, 2)[1]) : null;
const flightIdx = args.indexOf("--flight");
const builder = flightIdx >= 0 ? args.splice(flightIdx, 2)[1] : null;
const symbols = args;
const conn = new Connection(process.env.MAINNET_RPC_URL!, "confirmed");
const client = createPhoenixClient({
  apiUrl: "https://perp-api.phoenix.trade", rpcUrl: process.env.MAINNET_RPC_URL!, exchangeMetadata: { stream: false },
  ...(builder ? { flight: { builderAuthority: builder as any } } : {}),
});
await client.exchange.ready();

async function accounts(authority: string, symbol: string) {
  const orderPacket = await client.orderPackets.buildMarketOrderPacket({ symbol, side: Side.Ask, baseUnits: "0.01", priceLimitUsd: "1" });
  const ix: any = await client.ixs.buildPlaceMarketOrder({ authority, symbol, orderPacket, traderPdaIndex: 0, traderSubaccountIndex: 0 } as any);
  return { program: ix.programAddress as string, accts: ix.accounts as { address: string; role: number }[] };
}
const shared = new Set<string>();
for (const symbol of symbols) {
  const [a, b] = await Promise.all([accounts(TRADER_A, symbol), accounts(TRADER_B, symbol)]);
  const bSet = new Set(b.accts.map((x) => x.address));
  a.accts.filter((x) => x.role < 2 && bSet.has(x.address) && x.address !== a.program).forEach((x) => shared.add(x.address));
}
let addresses = [...shared].map((a) => new PublicKey(a));
if (existing) {
  const table = (await conn.getAddressLookupTable(existing)).value;
  const have = new Set(table?.state.addresses.map((a) => a.toBase58()));
  addresses = addresses.filter((a) => !have.has(a.toBase58()));
}
if (addresses.length === 0) { console.log("nothing to add"); process.exit(0); }
if (addresses.length > 20) throw new Error(`${addresses.length} addresses: split into smaller runs`);

const before = await conn.getBalance(kp.publicKey);
const slot = await conn.getSlot("finalized");
let table = existing;
const ixs = [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 })];
if (!table) {
  const [create, address] = AddressLookupTableProgram.createLookupTable({ authority: kp.publicKey, payer: kp.publicKey, recentSlot: slot });
  ixs.push(create);
  table = address;
}
ixs.push(AddressLookupTableProgram.extendLookupTable({ lookupTable: table, authority: kp.publicKey, payer: kp.publicKey, addresses }));
const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
const tx = new VersionedTransaction(new TransactionMessage({ payerKey: kp.publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message());
tx.sign([kp]);
const sim = await conn.simulateTransaction(tx);
if (sim.value.err) throw new Error(`simulation failed: ${JSON.stringify(sim.value.err)} ${sim.value.logs?.slice(-3).join(" | ")}`);
const sig = await conn.sendRawTransaction(tx.serialize());
await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
const after = await conn.getBalance(kp.publicKey);
console.log(`lookup table: ${table.toBase58()}`);
console.log(`added ${addresses.length} addresses for ${symbols.join(", ")}`);
console.log(`tx: https://solscan.io/tx/${sig}`);
console.log(`cost: ${(before - after) / 1e9} SOL (rent refundable by closing the table)`);
process.exit(0);
