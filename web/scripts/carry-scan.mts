// Read-only: rank carry opportunities and cost the top ones at a size with live Jupiter quotes.
//   APP_ORIGIN=http://localhost:3100 npx tsx scripts/carry-scan.mts [usd] [top]
import { costCarry, rankCarry, SPOT_MARKETS } from "../src/lib/phoenix/carry-scanner";
import { loadMarkets, loadMarketStats } from "../src/lib/phoenix/markets";
const usd = Number(process.argv[2] ?? 1000), top = Number(process.argv[3] ?? 10);
const [stats, markets] = await Promise.all([loadMarketStats(), loadMarkets()]);
const fee = Object.fromEntries(markets.map((m) => [m.symbol, m.takerFee]));
const rows = rankCarry(stats, { tradable: fee });
console.log(`${SPOT_MARKETS.length} spot-mapped markets, ${rows.length} with positive funding and >= $50k spot liquidity; costing top ${top} at $${usd}\n`);
for (const r of rows.slice(0, top)) {
  try {
    const c = await costCarry(r, usd, fee[r.market.perp]);
    console.log(`${r.market.spotSymbol.padEnd(8)}/${r.market.perp.padEnd(6)} funding ${(r.fundingApr * 100).toFixed(1).padStart(6)}%  round-trip $${c.roundTripUsd.toFixed(2).padStart(7)} (swap $${c.swapCostUsd.toFixed(2)})  break-even ${c.breakEvenDays.toFixed(1).padStart(5)}d  net ${(c.netApr * 100).toFixed(1).padStart(6)}% (30d)`);
  } catch (e) {
    console.log(`${r.market.spotSymbol}/${r.market.perp}: ${(e as Error).message}`);
  }
  await new Promise((res) => setTimeout(res, 600));
}
process.exit(0);
