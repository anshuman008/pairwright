"use client";
// Live Hedge Health for an open carry, plus a one-transaction re-hedge.
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useEffect, useState } from "react";
import { setCarryShortUnits, setCarrySize, type CarryRecord } from "@/lib/carry-store";
import { quoteSwap, USDC_MINT } from "@/lib/jupiter";
import type { AccountState } from "@/lib/phoenix/account";
import type { CarryAsset } from "@/lib/phoenix/carry";
import { jitoSolRate } from "@/lib/phoenix/held-hedge";
import { assessHedge, planHedgeAdjust, type HedgeAdjustPlan, type HedgeHealth } from "@/lib/phoenix/hedge-health";
import { getMark } from "@/lib/phoenix/markets";
import { planMarginRebalance, type RebalanceInput, type RebalancePlan } from "@/lib/phoenix/rebalance";
import { marketsBySymbol, spotBalance, useCarryExecution } from "./use-carry";
import { useMarketStats } from "./use-phoenix";

const POLL_MS = 15_000;

interface SpotReading {
  raw: bigint;
  /** Spot expressed in the perp's base units. */
  units: number;
  /** How units were derived, for display. */
  basis: string;
  at: number;
}

/** Spot held in the wallet, converted to hedge units (JitoSOL via the stake-pool rate, others via a Jupiter sell quote). */
async function readSpot(
  connection: ReturnType<typeof useConnection>["connection"],
  owner: string,
  asset: CarryAsset,
): Promise<SpotReading> {
  const raw = await spotBalance(connection, owner, asset.spotMint);
  if (raw <= BigInt(0)) return { raw, units: 0, basis: "no spot held", at: Date.now() };
  if (asset.id === "jitosol") {
    const rate = await jitoSolRate(connection);
    return { raw, units: (Number(raw) / 10 ** asset.spotDecimals) * rate, basis: `stake-pool rate ${rate.toFixed(4)} SOL`, at: Date.now() };
  }
  const [quote, mark] = await Promise.all([
    quoteSwap({ inputMint: asset.spotMint, outputMint: USDC_MINT, amount: raw, slippageBps: 50, maxAccounts: 64 }),
    getMark(asset.perp),
  ]);
  const usd = Number(quote.outAmount) / 1e6;
  return { raw, units: usd / mark, basis: `Jupiter sell value $${usd.toFixed(2)}`, at: Date.now() };
}

export function useHedgeHealth(record: CarryRecord | null, asset: CarryAsset | null, account: AccountState | null) {
  const { connection } = useConnection();
  const stats = useMarketStats();
  const [spot, setSpot] = useState<SpotReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  const owner = account?.authority ?? null;

  useEffect(() => {
    if (!owner || !asset || record?.status !== "open") return;
    let alive = true;
    const tick = () =>
      readSpot(connection, owner, asset)
        .then((s) => alive && (setSpot(s), setError(null)))
        .catch((e) => alive && setError(String(e?.message ?? e)));
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [connection, owner, asset, record?.status, nonce]);

  const [market, setMarket] = useState<Awaited<ReturnType<typeof marketsBySymbol>>[string] | null>(null);
  useEffect(() => {
    if (!asset) return;
    let alive = true;
    marketsBySymbol()
      .then((m) => alive && setMarket(m[asset.perp] ?? null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [asset]);

  let health: HedgeHealth | null = null;
  let input: RebalanceInput | null = null;
  const st = asset ? stats[asset.perp] : undefined;
  if (asset && account && spot && market && st) {
    const pos = account.positions.find((p) => p.symbol === asset.perp);
    const accountNotionalUsd = account.positions.reduce((s, p) => s + Math.abs(p.units) * (stats[p.symbol]?.mark ?? p.entryPrice), 0);
    input = {
      spotUnits: spot.units,
      shortUnits: pos && pos.units < 0 ? -pos.units : 0,
      mark: st.mark,
      market,
      effectiveCollateralUsd: account.effectiveCollateralUsd,
      maintenanceMarginUsd: account.maintenanceMarginUsd,
      accountNotionalUsd,
      fundingDailyRate: st.fundingDailyRate,
      // Value of the spot at the mark; the plan deposits the swap's guaranteed output.
      spotSaleUsd: spot.units * st.mark,
    };
    health = assessHedge(input);
  }
  return { health, input, spot, mark: st?.mark ?? null, loading: !health && !error, error, refresh };
}

/**
 * Margin rebalance: sell part of the spot, buy back the same share of the
 * short and deposit the USDC on Phoenix, in one transaction.
 */
export function useMarginRebalance() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { state, setState, reset, execute } = useCarryExecution<RebalancePlan>();

  const quote = useCallback(
    async (asset: CarryAsset, record: CarryRecord, input: RebalanceInput, walletSpot: bigint) => {
      if (!publicKey) throw new Error("Connect a wallet first");
      const recorded = BigInt(record.spotAmount);
      // Only this carry's spot: never sell tokens the wallet held before it.
      const spotAmount = walletSpot < recorded ? walletSpot : recorded;
      const share = walletSpot > BigInt(0) ? Number(spotAmount) / Number(walletSpot) : 0;
      return planMarginRebalance(connection, asset, {
        authority: publicKey.toBase58(),
        health: { ...input, spotUnits: input.spotUnits * share, spotSaleUsd: input.spotSaleUsd * share },
        spotAmount,
      });
    },
    [connection, publicKey],
  );

  const rebalance = useCallback(
    async (record: CarryRecord, plan: RebalancePlan) => {
      if (!publicKey) throw new Error("Connect a wallet first");
      try {
        const signature = await execute(plan);
        if (!signature) return null;
        const spotLeft = BigInt(record.spotAmount) - plan.sellAmount;
        setCarrySize(publicKey.toBase58(), record.id, {
          spotAmount: spotLeft > BigInt(0) ? spotLeft : BigInt(0),
          shortUnits: Math.max(0, record.shortUnits - plan.buyUnits),
        });
        setState({ stage: "confirmed", plan, signature });
        return signature;
      } catch (e) {
        setState((s) => ({ ...s, stage: "failed", error: String((e as Error)?.message ?? e) }));
        return null;
      }
    },
    [execute, publicKey, setState],
  );

  return { state, quote, rebalance, reset };
}

/** Re-size the short to the spot in one Phoenix order (buy-backs are reduce-only). */
export function useHedgeAdjust() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { state, setState, reset, execute } = useCarryExecution<HedgeAdjustPlan>();

  const quote = useCallback(
    async (asset: CarryAsset, units: number) => {
      if (!publicKey) throw new Error("Connect a wallet first");
      const [markets, mark] = await Promise.all([marketsBySymbol(), getMark(asset.perp)]);
      return planHedgeAdjust(connection, { authority: publicKey.toBase58(), symbol: asset.perp, units, mark, market: markets[asset.perp] });
    },
    [connection, publicKey],
  );

  const adjust = useCallback(
    async (record: CarryRecord, plan: HedgeAdjustPlan) => {
      if (!publicKey) throw new Error("Connect a wallet first");
      try {
        const signature = await execute(plan);
        if (!signature) return null;
        setCarryShortUnits(publicKey.toBase58(), record.id, Math.max(0, record.shortUnits + plan.units));
        setState({ stage: "confirmed", plan, signature });
        return signature;
      } catch (e) {
        setState((s) => ({ ...s, stage: "failed", error: String((e as Error)?.message ?? e) }));
        return null;
      }
    },
    [execute, publicKey, setState],
  );

  return { state, quote, adjust, reset };
}
