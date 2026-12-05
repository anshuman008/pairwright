// Lists Phoenix market-order accounts shared by all traders (same for two
// different authorities), per market. Read-only.
//   MAINNET_RPC_URL=... npx tsx alt-accounts.ts SYM [SYM...]
import { createPhoenixClient, Side } from "@ellipsis-labs/rise";
const A = "3rfdTMbT31U3b9bq1zwJZ4Jbg7feEJHRC7UtHnEAypX5";
const B = "ExBBZzsJ2sYUDWMUDYwAHqJJKdT2XMa1mUDDHxv5HPK3";
const client = createPhoenixClient({ apiUrl: "https://perp-api.phoenix.trade", rpcUrl: process.env.MAINNET_RPC_URL!, exchangeMetadata: { stream: false } });
await client.exchange.ready();
async function accounts(authority: string, symbol: string) {
  const orderPacket = await client.orderPackets.buildMarketOrderPacket({ symbol, side: Side.Ask, baseUnits: "0.01", priceLimitUsd: "1" });
  const ix: any = await client.ixs.buildPlaceMarketOrder({ authority, symbol, orderPacket, traderPdaIndex: 0, traderSubaccountIndex: 0 } as any);
  return { program: ix.programAddress as string, accts: ix.accounts as { address: string; role: number }[] };
}
const shared = new Set<string>();
for (const symbol of process.argv.slice(2)) {
  const [a, b] = await Promise.all([accounts(A, symbol), accounts(B, symbol)]);
  const bSet = new Set(b.accts.map((x) => x.address));
  const common = a.accts.filter((x) => x.role < 2 && bSet.has(x.address) && x.address !== a.program).map((x) => x.address);
  common.forEach((x) => shared.add(x));
  console.error(`${symbol}: ${a.accts.length} accounts, ${common.length} shared`);
}
console.log(JSON.stringify([...shared]));
process.exit(0);
