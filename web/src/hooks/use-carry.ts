"use client";
// Data + action hooks for cash-and-carry (spot in wallet + Phoenix short).
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Connection, PublicKey } from "@solana/web3.js";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { addCarry, CARRY_EVENT, carryStorageKey, listCarry, markCarryClosed, type CarryRecord } from "@/lib/carry-store";
import { loadAccount } from "@/lib/phoenix/account";
import { CARRY_ASSETS, carryApr, planCarryClose, planCarryOpen, type CarryAsset, type CarryPlan } from "@/lib/phoenix/carry";
import { getMarks, loadMarkets, type MarketInfo } from "@/lib/phoenix/markets";
import { confirm, DEFAULT_SLIPPAGE, simulate } from "@/lib/phoenix/pair";
import { useMarketStats } from "./use-phoenix";

export { CARRY_ASSETS, type CarryAsset, type CarryRecord };

const ZERO = BigInt(0);

// ---------- yield inputs ----------
let jitoApy: Promise<number | null> | null = null;

/** JitoSOL staking APY as a fraction (0.054 = 5.4%), from Jito's public stats API. */
export function useJitoApy(): number | null {
  const [apy, setApy] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    jitoApy ??= fetch("https://kobe.mainnet.jito.network/api/v1/stake_pool_stats")
      .then((r) => r.json())
      .then((d) => (d.apy?.length ? Number(d.apy[d.apy.length - 1].data) : null))
      .catch(() => {
        jitoApy = null;
        return null;
      });
    jitoApy.then((v) => alive && setApy(v));
    return () => {
      alive = false;
    };
  }, []);
  return apy;
}

export interface CarryYield {
  /** Short's funding, annualized, fraction. Positive = the short earns. */
  fundingApr: number | null;
  /** Holding yield of the spot (staking), fraction. */
  holdApr: number;
  totalApr: number | null;
  /** Funding $/day on `usd` notional at the current rate. */
  dailyUsd: (usd: number) => number | null;
}

/** Current carry for an asset: Phoenix funding on the short + staking yield (JitoSOL). */
export function useCarryYield(asset: CarryAsset): CarryYield {
  const stats = useMarketStats();
  const jito = useJitoApy();
  const st = stats[asset.perp];
  // Convert effective staking APY to a simple annual rate on the same daily basis as funding.
  const holdApr = asset.holdYield === "staking" && jito != null
    ? 365 * Math.expm1(Math.log1p(jito) / 365)
    : 0;
  if (!st) return { fundingApr: null, holdApr, totalApr: null, dailyUsd: () => null };
  const { fundingApr, totalApr } = carryApr(st.fundingDailyRate, holdApr);
  return { fundingApr, holdApr, totalApr, dailyUsd: (usd) => (usd * totalApr) / 365 };
}

export interface FundingHistory {
  source: string;
  range: [string, string];
  /** [day, avg APR %, observations]; positive = longs pay shorts. */
  series: Record<string, [string, number, number][]>;
}
let historyPromise: Promise<FundingHistory | null> | null = null;

/** Daily Phoenix funding history (exported snapshot; covers limited days, see `range`). */
export function useFundingHistory(symbol: string) {
  const [data, setData] = useState<FundingHistory | null>(null);
  useEffect(() => {
    let alive = true;
    historyPromise ??= fetch("/data/phoenix-funding-daily.json")
      .then((r) => r.json() as Promise<FundingHistory>)
      .catch(() => {
        historyPromise = null;
        return null;
      });
    historyPromise.then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, []);
  const days = data?.series[symbol] ?? [];
  const avgApr = days.length ? days.reduce((s, d) => s + d[1], 0) / days.length / 100 : null;
  const positiveShare = days.length ? days.filter((d) => d[1] > 0).length / days.length : null;
  return { days, avgApr, positiveShare, source: data?.source ?? null, loaded: data !== null };
}

// ---------- locally tracked carry positions ----------
const subscribeCarry = (cb: () => void) => {
  window.addEventListener(CARRY_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CARRY_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};

export function useCarryPositions(authority: string | null) {
  const snapshot = useSyncExternalStore(
    subscribeCarry,
    () => (authority ? (localStorage.getItem(carryStorageKey(authority)) ?? "[]") : "[]"),
    () => "[]",
  );
  return useMemo(() => (authority ? listCarry(authority) : []), [authority, snapshot]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---------- open / close ----------
export type CarryStage = "idle" | "quoting" | "simulating" | "signing" | "confirming" | "confirmed" | "failed";

export interface CarryTradeState<Plan = CarryPlan> {
  stage: CarryStage;
  plan?: Plan;
  signature?: string;
  error?: string;
}

let marketsCache: Promise<Record<string, MarketInfo>> | null = null;
export const marketsBySymbol = () =>
  (marketsCache ??= loadMarkets()
    .then((ms) => Object.fromEntries(ms.map((m) => [m.symbol, m])))
    .catch((e) => {
      marketsCache = null;
      throw e;
    }));

/** Raw spot amount the owner gained in a confirmed transaction (post - pre token balance). */
export async function spotReceived(connection: Connection, signature: string, owner: string, mint: string): Promise<bigint | null> {
  const tx = await connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const meta = tx?.meta;
  if (!meta) return null;
  const sum = (list: typeof meta.postTokenBalances) =>
    (list ?? [])
      .filter((b) => b.owner === owner && b.mint === mint)
      .reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), ZERO);
  return sum(meta.postTokenBalances) - sum(meta.preTokenBalances);
}

/** Raw spot balance held by the owner for a mint. */
export async function spotBalance(connection: Connection, owner: string, mint: string): Promise<bigint> {
  const { value } = await connection.getParsedTokenAccountsByOwner(new PublicKey(owner), { mint: new PublicKey(mint) });
  return value.reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount as string), ZERO);
}

export function useCarryExecution<Plan extends Pick<CarryPlan, "tx" | "lastValidBlockHeight">>() {
  const { connection } = useConnection();
  const { sendTransaction } = useWallet();
  const [state, setState] = useState<CarryTradeState<Plan>>({ stage: "idle" });
  const reset = useCallback(() => setState({ stage: "idle" }), []);

  const execute = useCallback(
    async (plan: Plan, onSubmitted?: (signature: string) => void) => {
      setState({ stage: "simulating", plan });
      const sim = await simulate(connection, plan.tx);
      if (!sim.ok) {
        setState({ stage: "failed", plan, error: sim.reason });
        return null;
      }
      setState({ stage: "signing", plan });
      const signature = await sendTransaction(plan.tx, connection, { skipPreflight: false, maxRetries: 3 });
      setState({ stage: "confirming", plan, signature });
      onSubmitted?.(signature);
      await confirm(connection, signature, plan.lastValidBlockHeight);
      return signature;
    },
    [connection, sendTransaction],
  );

  return { state, setState, reset, execute };
}

export function useCarryTrade() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { state, setState, reset, execute } = useCarryExecution<CarryPlan>();

  /** Preview only: build the exact transaction that `open` would send. */
  const quote = useCallback(
    async (asset: CarryAsset, usd: number, slippage = DEFAULT_SLIPPAGE) => {
      if (!publicKey) throw new Error("Connect a wallet first");
      const [markets, marks] = await Promise.all([marketsBySymbol(), getMarks([asset.perp])]);
      return planCarryOpen(connection, asset, {
        authority: publicKey.toBase58(),
        market: markets[asset.perp],
        perpMark: marks[asset.perp],
        usd,
        slippage,
      });
    },
    [connection, publicKey],
  );

  const open = useCallback(
    async (asset: CarryAsset, usd: number, plan: CarryPlan): Promise<CarryRecord | null> => {
      if (!publicKey) throw new Error("Connect a wallet first");
      const authority = publicKey.toBase58();
      try {
        setState({ stage: "quoting" });
        const account = await loadAccount(authority);
        if (account.positions.some((p) => p.symbol === asset.perp) ||
            listCarry(authority).some((r) => r.shortSymbol === asset.perp && r.pending)) {
          setState({
            stage: "failed",
            error: `Your Phoenix account already has a ${asset.perp} position. Close it first so this carry can be tracked on its own.`,
          });
          return null;
        }
        if (!plan.tx.message.staticAccountKeys[0].equals(publicKey) ||
            plan.short.symbol !== asset.perp ||
            plan.swap.inAmount !== BigInt(Math.round(usd * 1e6))) {
          throw new Error("The ticket changed. Review a new carry quote.");
        }
        if (await connection.getBlockHeight("confirmed") >= plan.lastValidBlockHeight) {
          throw new Error("The reviewed quote expired. Return to Carry for a new quote.");
        }
        const signature = await execute(plan);
        if (!signature) return null;
        const received = await spotReceived(connection, signature, authority, asset.spotMint).catch(() => null);
        const record: CarryRecord = {
          id: signature.slice(0, 16),
          assetId: asset.id,
          createdAt: Date.now(),
          openSig: signature,
          usd,
          spotAmount: (received && received > ZERO ? received : plan.swap.outAmount).toString(),
          spotConfirmed: Boolean(received && received > ZERO),
          shortSymbol: asset.perp,
          shortUnits: plan.short.units,
          entryPerpMark: plan.short.mark,
          status: "open",
        };
        addCarry(authority, record);
        setState({ stage: "confirmed", plan, signature });
        return record;
      } catch (e) {
        setState((s) => ({ ...s, stage: "failed", error: String((e as Error)?.message ?? e) }));
        return null;
      }
    },
    [connection, execute, publicKey, setState],
  );

  /**
   * Close: sell min(recorded, held) spot and buy back min(recorded, current) short,
   * so manual changes elsewhere can't flip a position or oversell.
   */
  const quoteClose = useCallback(async (record: CarryRecord, slippage = DEFAULT_SLIPPAGE) => {
    if (!publicKey) throw new Error("Connect a wallet first");
    const authority = publicKey.toBase58();
    const asset = CARRY_ASSETS.find(a => a.id === record.assetId);
    if (!asset) throw new Error("Unknown carry asset.");
    const [markets, marks, held, account] = await Promise.all([
      marketsBySymbol(),
      getMarks([asset.perp]),
      spotBalance(connection, authority, asset.spotMint),
      loadAccount(authority),
    ]);
    const pos = account.positions.find((p) => p.symbol === asset.perp);
    const shortUnits = pos && pos.units < 0 ? Math.min(record.shortUnits, -pos.units) : 0;
    const purchased = record.spotConfirmed
      ? BigInt(record.spotAmount)
      : await spotReceived(connection, record.openSig, authority, asset.spotMint);
    if (purchased == null || purchased <= ZERO) {
      throw new Error("Could not verify the original spot purchase. Retry when its confirmed transaction is available.");
    }
    // The exact verified amount is displayed in the close preview before signing.
    const spotAmount = purchased < held ? purchased : held;
    if (shortUnits <= 0 || spotAmount <= ZERO) {
      throw new Error("One leg is empty. Manage the remaining leg directly.");
    }
    return planCarryClose(connection, asset, {
      authority,
      market: markets[asset.perp],
      perpMark: marks[asset.perp],
      spotAmount,
      shortUnits,
      slippage,
    });
  }, [connection, publicKey]);

  const close = useCallback(async (record: CarryRecord, plan: CarryPlan) => {
    if (!publicKey) throw new Error("Connect a wallet first");
    const authority = publicKey.toBase58();
    try {
      const fresh = await loadAccount(authority);
      const pos = fresh.positions.find(p => p.symbol === record.shortSymbol);
      if (!plan.tx.message.staticAccountKeys[0].equals(publicKey) || plan.short.symbol !== record.shortSymbol ||
          !pos || -pos.units + 1e-9 < plan.short.units ||
          await connection.getBlockHeight("confirmed") >= plan.lastValidBlockHeight) {
        throw new Error("The reviewed close expired or the hedge changed. Review a fresh quote.");
      }
      const signature = await execute(plan);
      if (!signature) return;
      markCarryClosed(authority, record.id, signature);
      setState({stage: "confirmed", plan, signature});
    } catch (e) {
      setState(s => ({...s, stage: "failed", error: e instanceof Error ? e.message : String(e)}));
    }
  }, [connection, publicKey, execute, setState]);

  return { state, quote, quoteClose, open, close, reset };
}
