// Read-only wallet check: derives pubkey from PHOENIX_PRIVATE_KEY (never prints
// the secret), then shows SOL/USDC balances and Phoenix trader state.
import { createPhoenixClient } from "@ellipsis-labs/rise";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";

const kp = Keypair.fromSecretKey(bs58.decode(process.env.PHOENIX_PRIVATE_KEY!));
const authority = kp.publicKey.toBase58();
const conn = new Connection(process.env.MAINNET_RPC_URL!, "confirmed");
const USDC = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

console.log("authority:", authority);
console.log("SOL:", (await conn.getBalance(kp.publicKey)) / 1e9);
const toks = await conn.getParsedTokenAccountsByOwner(kp.publicKey, { mint: USDC });
console.log("wallet USDC:", toks.value.reduce((s, t) => s + (t.account.data.parsed.info.tokenAmount.uiAmount ?? 0), 0));

const client = createPhoenixClient({
  apiUrl: "https://perp-api.phoenix.trade",
  rpcUrl: process.env.MAINNET_RPC_URL!,
  exchangeMetadata: { stream: false },
});
for (const pdaIndex of [0, 1]) {
  const snap: any = await client.api.traders().getTraderStateSnapshot(authority, { traderPdaIndex: pdaIndex });
  const s = snap.snapshot;
  console.log(`\nphoenix portfolio ${pdaIndex}: state=${s.capabilities.state} marketOrders=${s.capabilities.capabilities.placeMarketOrder.immediate} takerFeeMult=${s.takerFeeOverrideMultiplier}`);
  for (const sub of s.subaccounts ?? []) {
    const pos = (sub.positions ?? []).map((p: any) => `${p.symbol ?? p.assetId}:${p.baseLots ?? p.size ?? JSON.stringify(p).slice(0, 80)}`);
    console.log(`  sub ${sub.subaccountIndex}: collateral=$${Number(sub.collateral) / 1e6} effective=$${sub.margin?.effectiveCollateral?.ui} positions=${pos.length ? pos.join(", ") : "none"}`);
  }
}
process.exit(0);
