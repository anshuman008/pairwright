"use client";
// Phoenix account actions outside a trade: create the trading account, and move
// USDC between the wallet and Phoenix. Each one is its own transaction.
import { useCallback, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { phoenixLookupTables } from "@/lib/phoenix/carry";
import { buildRegisterTx, sendRegisterTx } from "@/lib/phoenix/onboard";
import { buildTx, confirm, depositIxs, simulate, withdrawIxs } from "@/lib/phoenix/pair";

export type FundsStage = "idle" | "building" | "simulating" | "signing" | "confirming" | "done" | "failed";
export interface FundsState {
  stage: FundsStage;
  signature?: string;
  error?: string;
}

const message = (e: unknown) => String((e as Error)?.message ?? e);

export function usePhoenixFunds() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, signTransaction } = useWallet();
  const [state, setState] = useState<FundsState>({ stage: "idle" });
  const reset = useCallback(() => setState({ stage: "idle" }), []);

  /** Move `usd` USDC from the wallet into Phoenix, or back out. */
  const transfer = useCallback(
    async (mode: "deposit" | "withdraw", usd: number) => {
      if (!publicKey) return false;
      const authority = publicKey.toBase58();
      try {
        setState({ stage: "building" });
        const raw = BigInt(Math.round(usd * 1e6));
        const ixs = mode === "deposit" ? await depositIxs(authority, raw) : await withdrawIxs(authority, raw);
        const { tx, lastValidBlockHeight } = await buildTx(connection, publicKey, [], {
          lookupTables: await phoenixLookupTables(connection),
          pre: ixs,
          computeUnits: 200_000,
        });
        setState({ stage: "simulating" });
        const sim = await simulate(connection, tx, mode === "deposit" ? ixs.length : 0);
        if (!sim.ok) {
          setState({ stage: "failed", error: sim.reason });
          return false;
        }
        setState({ stage: "signing" });
        const signature = await sendTransaction(tx, connection, { skipPreflight: false, maxRetries: 3 });
        setState({ stage: "confirming", signature });
        await confirm(connection, signature, lastValidBlockHeight);
        setState({ stage: "done", signature });
        return true;
      } catch (e) {
        setState((s) => ({ ...s, stage: "failed", error: message(e) }));
        return false;
      }
    },
    [connection, publicKey, sendTransaction],
  );

  /** Create this wallet's Phoenix trading account. Phoenix co-signs as onboarder and submits. */
  const createAccount = useCallback(async () => {
    if (!publicKey) return false;
    if (!signTransaction) {
      setState({ stage: "failed", error: "This wallet can't sign a transaction for Phoenix to co-sign. Create the account on phoenix.trade instead." });
      return false;
    }
    const authority = publicKey.toBase58();
    try {
      setState({ stage: "building" });
      const { tx, lastValidBlockHeight } = await buildRegisterTx(connection, authority);
      setState({ stage: "simulating" });
      // Phoenix's onboarder signature is added after we send, so simulate without signature checks.
      const sim = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
      if (sim.value.err) {
        const lowSol = /insufficient (funds|lamports)|AccountNotFound|0x1\b/i.test(JSON.stringify(sim.value) + (sim.value.logs ?? []).join("\n"));
        setState({
          stage: "failed",
          error: lowSol
            ? "Not enough SOL in the wallet. Creating the account needs about 0.015 SOL for rent and fees."
            : "Phoenix rejected the account setup in simulation. Try again, or create the account on phoenix.trade.",
        });
        return false;
      }
      setState({ stage: "signing" });
      const signed = await signTransaction(tx);
      setState({ stage: "confirming" });
      const signature = await sendRegisterTx(signed, authority);
      setState({ stage: "confirming", signature });
      await confirm(connection, signature, lastValidBlockHeight);
      setState({ stage: "done", signature });
      return true;
    } catch (e) {
      setState((s) => ({ ...s, stage: "failed", error: message(e) }));
      return false;
    }
  }, [connection, publicKey, signTransaction]);

  return { state, reset, transfer, createAccount };
}
