// Read-only: simulate a standalone wallet ↔ Phoenix USDC transfer for a public authority (no key, sigVerify off).
//   APP_ORIGIN=http://localhost:3100 npx tsx scripts/sim-funds.mts <authority> deposit|withdraw <usd>
import { Connection, PublicKey } from "@solana/web3.js";
import { loadAccount } from "../src/lib/phoenix/account";
import { phoenixLookupTables } from "../src/lib/phoenix/carry";
import { rpcEndpoint } from "../src/lib/phoenix/client";
import { buildTx, depositIxs, simulate, txBytes, withdrawIxs } from "../src/lib/phoenix/pair";

const [authority, action, usd] = process.argv.slice(2);
if (!authority || !["deposit", "withdraw"].includes(action) || !(Number(usd) > 0)) {
  console.log("usage: sim-funds.mts <authority> deposit|withdraw <usd>");
  process.exit(1);
}
const conn = new Connection(rpcEndpoint(), "confirmed");
const acct = await loadAccount(authority);
console.log(`account ${acct.state} collateral=$${acct.collateralUsd.toFixed(2)} withdrawable=$${acct.withdrawableUsd.toFixed(2)}`);
const raw = BigInt(Math.round(Number(usd) * 1e6));
const ixs = action === "deposit" ? await depositIxs(authority, raw) : await withdrawIxs(authority, raw);
const { tx } = await buildTx(conn, new PublicKey(authority), [], {
  lookupTables: await phoenixLookupTables(conn),
  pre: ixs,
  computeUnits: 200_000,
});
const sim = await simulate(conn, tx, action === "deposit" ? ixs.length : 0);
console.log(`${action} $${usd}: ${ixs.length} ixs, bytes=${txBytes(tx)}, ok=${sim.ok} CU=${sim.unitsConsumed} ${sim.reason ?? ""}`);
if (!sim.ok) console.log(sim.logs.filter((l) => !/invoke \[|success$|consumed/.test(l)).slice(-15).join("\n"));
process.exit(0);
