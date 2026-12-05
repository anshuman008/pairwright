"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useEffect, useState } from "react";
import {
  addCarry,
  listCarry,
  settleHeldHedge,
  trackHedgeClose,
  type CarryRecord,
} from "@/lib/carry-store";
import { loadAccount, type AccountState } from "@/lib/phoenix/account";
import {
  JITOSOL,
  hedgeSize,
  jitoSolRate,
  planHeldHedge,
  type HeldHedgePlan,
} from "@/lib/phoenix/held-hedge";
import { getMark } from "@/lib/phoenix/markets";
import { openingBudget } from "@/lib/phoenix/pair";
import { marketsBySymbol, spotBalance, useCarryExecution } from "./use-carry";

export function useHeldJitoSol(authority: string | null) {
  const { connection } = useConnection();
  const [result, setResult] = useState<
    | { authority: string; held: bigint; rate: number }
    | { authority: string; error: string }
  >();
  useEffect(() => {
    if (!authority) return;
    const owner = authority;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const [held, rate] = await Promise.all([
          spotBalance(connection, owner, JITOSOL.spotMint),
          jitoSolRate(connection),
        ]);
        if (active) setResult({ authority: owner, held, rate });
      } catch {
        if (active)
          setResult({
            authority: owner,
            error:
              "Wallet balance or JitoSOL exchange rate unavailable. Retrying…",
          });
      }
      if (active) timer = setTimeout(refresh, 15000);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [authority, connection]);
  return result?.authority === authority ? result : undefined;
}

/** Resume tracking a submitted transaction even after the review is closed or reloaded. */
export function useReconcileHedges(
  authority: string | null,
  records: CarryRecord[],
) {
  const { connection } = useConnection();
  useEffect(() => {
    const pending = records.flatMap((r) => (r.pending ? [r.pending] : []));
    if (!authority || !pending.length) return;
    const owner = authority;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const { value } = await connection.getSignatureStatuses(
          pending.map((r) => r.signature),
          { searchTransactionHistory: true },
        );
        const height = value.some((status) => !status)
          ? await connection.getBlockHeight("finalized")
          : 0;
        if (active)
          pending.forEach(({ signature, lastValidBlockHeight }, i) => {
            const status = value[i];
            if (status?.err || (!status && height > lastValidBlockHeight))
              settleHeldHedge(owner, signature, false);
            else if (
              status?.confirmationStatus === "confirmed" ||
              status?.confirmationStatus === "finalized"
            )
              settleHeldHedge(owner, signature, true);
          });
      } catch {
        // An unavailable RPC does not determine whether a transaction landed.
      }
      if (active) timer = setTimeout(check, 4000);
    }
    timer = setTimeout(check, 4000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [authority, connection, records]);
}

function remainingShort(account: AccountState, record: CarryRecord) {
  const position = account.positions.find(
    (p) => p.symbol === record.shortSymbol,
  );
  const units = -(position?.units ?? 0);
  if (!(units > 0) || units > record.shortUnits + 1e-9)
    throw new Error(
      "The tracked short changed. Review the SOL position on Phoenix.",
    );
  return units;
}

function checkAccount(account: AccountState, record?: CarryRecord) {
  if (!account.canTrade)
    throw new Error("This Phoenix account cannot place market orders.");
  const records = listCarry(account.authority);
  if (records.some((r) => r.shortSymbol === JITOSOL.perp && r.pending))
    throw new Error("A previous SOL transaction is awaiting confirmation.");
  if (record) {
    if (!records.some((r) => r.id === record.id && r.status === "open"))
      throw new Error("This hedge is already closed.");
  } else if (
    records.some(
      (r) => r.shortSymbol === JITOSOL.perp && r.status === "open",
    ) ||
    account.positions.some((p) => p.symbol === JITOSOL.perp && p.units !== 0)
  ) {
    throw new Error(
      "Close your existing SOL position before opening another hedge.",
    );
  }
}

export function useHeldHedge() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { state, setState, execute } = useCarryExecution<HeldHedgePlan>();
  const quote = useCallback(
    async (raw: bigint, record?: CarryRecord) => {
      if (!publicKey) throw new Error("Connect a wallet first.");
      const owner = publicKey.toBase58();
      const [markets, mark, account] = await Promise.all([
        marketsBySymbol(),
        getMark(JITOSOL.perp),
        loadAccount(owner),
      ]);
      checkAccount(account, record);
      const market = markets[JITOSOL.perp];
      if (!market) throw new Error("Phoenix SOL market unavailable.");
      let units: number;
      if (record) {
        units = remainingShort(account, record);
      } else {
        const [held, rate] = await Promise.all([
          spotBalance(connection, owner, JITOSOL.spotMint),
          jitoSolRate(connection),
        ]);
        if (raw <= BigInt(0) || raw > held)
          throw new Error(
            "Enter an amount within your wallet’s JitoSOL balance.",
          );
        units = hedgeSize(raw, rate, market.baseLotsDecimals);
      }
      const plan = await planHeldHedge(
        connection,
        publicKey,
        market,
        mark,
        units,
        !!record,
      );
      return {
        ...plan,
        margin: record ? null : plan.short.notional / market.maxLeverage,
      };
    },
    [connection, publicKey],
  );

  async function submit(
    raw: bigint,
    plan: Awaited<ReturnType<typeof quote>>,
    record?: CarryRecord,
  ) {
    if (!publicKey) return;
    const owner = publicKey.toBase58();
    async function submitReviewed() {
      setState({ stage: "quoting", plan });
      const account = await loadAccount(owner);
      checkAccount(account, record);
      if (
        !plan.tx.message.staticAccountKeys[0].equals(accountKey) ||
        plan.close !== !!record ||
        (await connection.getBlockHeight("confirmed")) >=
          plan.lastValidBlockHeight
      )
        throw new Error(
          "This quote expired or the wallet changed. Review again.",
        );
      if (record) {
        if (Math.abs(remainingShort(account, record) - plan.short.units) > 1e-9)
          throw new Error("The short size changed. Review a fresh quote.");
      } else {
        if ((await spotBalance(connection, owner, JITOSOL.spotMint)) < raw)
          throw new Error(
            "Your JitoSOL balance changed. Review a fresh quote.",
          );
        if (
          (plan.margin ?? 0) + plan.short.feeUsd >
          openingBudget(account.withdrawableUsd)
        )
          throw new Error("The short requires more Phoenix collateral.");
      }
      const signature = await execute(plan, (signature) => {
        const pending = {
          signature,
          lastValidBlockHeight: plan.lastValidBlockHeight,
        };
        if (record) {
          trackHedgeClose(owner, record.id, pending);
        } else {
          addCarry(owner, {
            id: signature.slice(0, 16),
            assetId: JITOSOL.id,
            mode: "existing",
            createdAt: Date.now(),
            openSig: signature,
            usd: plan.short.notional,
            spotAmount: raw.toString(),
            spotConfirmed: false,
            shortSymbol: JITOSOL.perp,
            shortUnits: plan.short.units,
            entryPerpMark: plan.short.mark,
            status: "pending",
            pending,
          });
        }
      });
      if (!signature) return;
      settleHeldHedge(owner, signature, true);
      setState({ stage: "confirmed", plan, signature });
    }
    const accountKey = publicKey;
    try {
      if (navigator.locks) {
        await navigator.locks.request(
          "pairwright:held-hedge:" + owner,
          { ifAvailable: true },
          async (lock) => {
            if (!lock)
              throw new Error(
                "This wallet has a hedge transaction in progress.",
              );
            await submitReviewed();
          },
        );
      } else {
        await submitReviewed();
      }
    } catch (e) {
      setState((s) => ({
        ...s,
        stage: "failed",
        error: e instanceof Error ? e.message : String(e),
      }));
    }
  }
  return { quote, state, submit };
}
