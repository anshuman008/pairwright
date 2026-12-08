// SENDS REAL TRANSACTIONS signed by PHOENIX_PRIVATE_KEY (never printed).
// Exercises the same builders the app's Phoenix account dialogs use.
//   APP_ORIGIN=https://app.pairwright.xyz npx tsx --env-file=../.env scripts/funds-live.mts status
//   … funds-live.mts deposit <usd ≤ 5>     wallet USDC → Phoenix
//   … funds-live.mts withdraw <usd ≤ 5>    Phoenix → wallet USDC
//   … funds-live.mts onboard               new throwaway wallet: fund 0.02 SOL, create its
//                                          Phoenix account via builder onboarding, sweep SOL back
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { USDC_MINT } from "../src/lib/jupiter";
import { loadAccount } from "../src/lib/phoenix/account";
import { phoenixLookupTables } from "../src/lib/phoenix/carry";
import { rpcEndpoint } from "../src/lib/phoenix/client";
import { buildRegisterTx, sendRegisterTx } from "../src/lib/phoenix/onboard";
import { buildTx, confirm, depositIxs, simulate, solscanTx, withdrawIxs } from "../src/lib/phoenix/pair";

const conn = new Connection(rpcEndpoint(), "confirmed");
const kp = Keypair.fromSecretKey(bs58.decode(process.env.PHOENIX_PRIVATE_KEY!));
const me = kp.publicKey.toBase58();
const [action, arg] = process.argv.slice(2);

async function status(owner: PublicKey) {
  const sol = (await conn.getBalance(owner)) / LAMPORTS_PER_SOL;
  const { value } = await conn.getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(USDC_MINT) });
  const usdc = value.reduce((s, r) => s + Number(r.account.data.parsed.info.tokenAmount.uiAmount ?? 0), 0);
  const acct = await loadAccount(owner.toBase58());
  console.log(
    `${owner.toBase58().slice(0, 4)}…: SOL ${sol.toFixed(5)} · wallet USDC ${usdc.toFixed(2)} · Phoenix ${acct.state}` +
      ` collateral $${acct.collateralUsd.toFixed(2)} withdrawable $${acct.withdrawableUsd.toFixed(2)}`,
  );
}

if (action === "status") {
  await status(kp.publicKey);
} else if (action === "deposit" || action === "withdraw") {
  const usd = Number(arg);
  if (!(usd > 0 && usd <= 5)) throw new Error("usd must be in (0, 5]");
  await status(kp.publicKey);
  const raw = BigInt(Math.round(usd * 1e6));
  const ixs = action === "deposit" ? await depositIxs(me, raw) : await withdrawIxs(me, raw);
  const { tx, lastValidBlockHeight } = await buildTx(conn, kp.publicKey, [], {
    lookupTables: await phoenixLookupTables(conn),
    pre: ixs,
    computeUnits: 200_000,
  });
  const sim = await simulate(conn, tx, action === "deposit" ? ixs.length : 0);
  if (!sim.ok) throw new Error(`simulation failed: ${sim.reason}`);
  tx.sign([kp]);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await confirm(conn, sig, lastValidBlockHeight);
  console.log(`${action} $${usd} confirmed: ${solscanTx(sig)}`);
  await new Promise((r) => setTimeout(r, 4000));
  await status(kp.publicKey);
} else if (action === "onboard") {
  const fresh = Keypair.generate();
  const authority = fresh.publicKey.toBase58();
  console.log(`throwaway wallet ${authority}`);
  const fund = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: fresh.publicKey, lamports: 0.02 * LAMPORTS_PER_SOL }),
  );
  const fundSig = await conn.sendTransaction(fund, [kp]);
  const fundBh = await conn.getLatestBlockhash("confirmed");
  await confirm(conn, fundSig, fundBh.lastValidBlockHeight);
  console.log(`funded 0.02 SOL: ${solscanTx(fundSig)}`);
  await status(fresh.publicKey);

  try {
    const { tx, lastValidBlockHeight } = await buildRegisterTx(conn, authority);
    const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
    if (sim.value.err) throw new Error(`register simulation failed: ${JSON.stringify(sim.value.err)}`);
    tx.sign([fresh]); // trader + fee payer; Phoenix adds the onboarder signature
    const sig = await sendRegisterTx(tx, authority);
    await confirm(conn, sig, lastValidBlockHeight);
    console.log(`account created: ${solscanTx(sig)}`);
    await new Promise((r) => setTimeout(r, 5000));
    await status(fresh.publicKey);
  } finally {
    // Sweep what's left back to the test wallet (the trader account's rent stays with Phoenix).
    const left = await conn.getBalance(fresh.publicKey);
    const fee = 5000;
    if (left > fee) {
      const sweep = new Transaction().add(
        SystemProgram.transfer({ fromPubkey: fresh.publicKey, toPubkey: kp.publicKey, lamports: left - fee }),
      );
      const sweepSig = await conn.sendTransaction(sweep, [fresh]);
      console.log(`swept ${((left - fee) / LAMPORTS_PER_SOL).toFixed(5)} SOL back: ${solscanTx(sweepSig)}`);
    }
  }
} else {
  console.log("usage: funds-live.mts status | deposit <usd> | withdraw <usd> | onboard");
}
process.exit(0);
