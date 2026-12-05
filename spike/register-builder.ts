// Registers the wallet in PHOENIX_PRIVATE_KEY as a Phoenix Flight builder.
// SENDS a real transaction (rent ~0.00175 SOL). Fees accrue to the wallet's
// Phoenix trader account. Simulates first; refuses if already registered.
//   MAINNET_RPC_URL=... PHOENIX_PRIVATE_KEY=... npx tsx register-builder.ts <feeBps>
import { flight } from "@ellipsis-labs/rise";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";

const feeBps = BigInt(process.argv[2] ?? "");
if (feeBps < 0n || feeBps > 10n) throw new Error("feeBps must be 0..10 (Flight cap)");
const kp = Keypair.fromSecretKey(bs58.decode(process.env.PHOENIX_PRIVATE_KEY!));
const authority = kp.publicKey.toBase58();
const conn = new Connection(process.env.MAINNET_RPC_URL!, "confirmed");

const stateAddr = await flight.getFlightBuilderStateAddress(authority as any);
const existing = await conn.getAccountInfo(new PublicKey(stateAddr));
if (existing) {
  const s = flight.decodeBuilderState(existing.data);
  console.log(`already registered: active=${s.isActive} feeBps=${s.feeBps} state=${stateAddr}`);
  process.exit(0);
}
const ix: any = await flight.buildRegisterBuilderIx({ traderAuthority: authority as any, traderPdaIndex: 0, traderSubaccountIndex: 0, feeBps });
const web3Ix = new TransactionInstruction({
  programId: new PublicKey(ix.programAddress),
  keys: ix.accounts.map((a: any) => ({ pubkey: new PublicKey(a.address), isSigner: a.role >= 2, isWritable: a.role === 1 || a.role === 3 })),
  data: Buffer.from(ix.data),
});
const before = await conn.getBalance(kp.publicKey);
const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
const tx = new VersionedTransaction(new TransactionMessage({
  payerKey: kp.publicKey, recentBlockhash: blockhash,
  instructions: [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }), web3Ix],
}).compileToV0Message());
tx.sign([kp]);
const sim = await conn.simulateTransaction(tx);
if (sim.value.err) throw new Error(`simulation failed: ${JSON.stringify(sim.value.err)} ${sim.value.logs?.slice(-4).join(" | ")}`);
const sig = await conn.sendRawTransaction(tx.serialize());
await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
const s = flight.decodeBuilderState((await conn.getAccountInfo(new PublicKey(stateAddr)))!.data);
console.log(`registered builder ${authority}: active=${s.isActive} feeBps=${s.feeBps} trader=${s.traderKey}`);
console.log(`tx: https://solscan.io/tx/${sig}`);
console.log(`cost: ${(before - (await conn.getBalance(kp.publicKey))) / 1e9} SOL`);
process.exit(0);
