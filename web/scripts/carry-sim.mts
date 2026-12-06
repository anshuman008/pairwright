// Read-only: plan and simulate carry open/close for a public authority (no key, sigVerify off).
//   APP_ORIGIN=http://localhost:3100 npx tsx scripts/carry-sim.mts <authority> [usd] [--pay-sol] [--rv COIN:BTC,AAPL:SPY]
// --pay-sol pays the spot leg with SOL instead of USDC (for wallets holding no USDC).
// --rv simulates spot held against a different hedge perp instead of the presets.
import { Connection, PublicKey } from "@solana/web3.js";
import { SOL_MINT } from "../src/lib/jupiter";
import { rpcEndpoint } from "../src/lib/phoenix/client";
import { CARRY_ASSETS, planCarryClose, planCarryOpen, type CarryAsset } from "../src/lib/phoenix/carry";
import { hedgedAsset, spotMarketFor } from "../src/lib/phoenix/carry-scanner";
import { getMarks, loadMarkets } from "../src/lib/phoenix/markets";
import { simulate } from "../src/lib/phoenix/pair";

const [authority, usdArg] = process.argv.slice(2);
const usd = Number(usdArg ?? 5);
const paySol = process.argv.includes("--pay-sol");
const conn = new Connection(rpcEndpoint(), "confirmed");
const markets = Object.fromEntries((await loadMarkets()).map((m) => [m.symbol, m]));
const rvArg = process.argv[process.argv.indexOf("--rv") + 1];
const assets: CarryAsset[] = process.argv.includes("--rv")
  ? rvArg.split(",").map((pair) => {
      const [spot, hedge] = pair.split(":");
      const market = spotMarketFor(spot);
      if (!market) throw new Error(`${spot}: no spot token with enough liquidity`);
      return hedgedAsset(market, hedge);
    })
  : CARRY_ASSETS;
const marks = await getMarks(["SOL", ...assets.map((a) => a.perp)]);

for (const asset of assets) {
  const supply = await conn.getTokenSupply(new PublicKey(asset.spotMint));
  if (supply.value.decimals !== asset.spotDecimals)
    console.log(`  !! ${asset.label} decimals: config ${asset.spotDecimals}, chain ${supply.value.decimals}`);
  const base = { authority, market: markets[asset.perp], perpMark: marks[asset.perp] };
  try {
    const open = await planCarryOpen(conn, asset, {
      ...base,
      usd,
      ...(paySol ? { payMint: SOL_MINT, payAmount: BigInt(Math.round((usd / marks.SOL) * 1e9)) } : {}),
    });
    const sim = await simulate(conn, open.tx);
    console.log(
      `${asset.label} OPEN: ${sim.ok ? "OK" : "FAIL " + sim.reason} | ${open.bytes} bytes, try ${open.attempts}, CU ${sim.unitsConsumed}` +
        ` | buy ${Number(open.swap.outAmount) / 10 ** asset.spotDecimals} ${asset.label} via ${open.swap.route}` +
        ` (impact ${(open.swap.priceImpact * 100).toFixed(3)}%) | short ${open.short.units} ${open.short.symbol} @${open.short.mark}`,
    );
    // Close can only be planned here (the wallet holds no spot yet, so its simulation would fail on the swap).
    const close = await planCarryClose(conn, asset, { ...base, spotAmount: open.swap.minOut, shortUnits: open.short.units });
    console.log(`${asset.label} CLOSE planned: ${close.bytes} bytes, try ${close.attempts}, sell via ${close.swap.route}`);
  } catch (e) {
    console.log(`${asset.label}: ERROR ${(e as Error).message}`);
  }
}
process.exit(0);
