import { createPhoenixClient } from "@ellipsis-labs/rise";
const client = createPhoenixClient({
  apiUrl: "https://perp-api.phoenix.trade",
  rpcUrl: process.env.MAINNET_RPC_URL!,
  exchangeMetadata: { stream: false },
});
await client.exchange.ready();
for (const s of ["SOL", "NVDA"]) {
  const m: any = client.exchange.market(s);
  console.log(s, JSON.stringify(m, (_k, v) => typeof v === "bigint" ? v.toString() : v).slice(0, 900));
}
for (const a of process.argv.slice(2)) {
  try {
    const snap: any = await client.api.traders().getTraderStateSnapshot(a, { traderPdaIndex: 0 });
    console.log("\nTRADER", a, JSON.stringify(snap, (_k, v) => typeof v === "bigint" ? v.toString() : v).slice(0, 1500));
  } catch (e: any) { console.log("TRADER", a, "ERR", e.message?.slice(0, 200)); }
}
process.exit(0);
