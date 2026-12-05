"use client";
import { useEffect, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { jitoSolRate } from "@/lib/phoenix/held-hedge";
import { estimatedPerpFeeLamports } from "@/lib/phoenix/pair";
import { estimatedCarryFeeLamports } from "@/lib/phoenix/carry";
import { quoteSwap, USDC_MINT } from "@/lib/jupiter";
import {
  spotBalance,
  spotReceived,
  type CarryAsset,
  type CarryRecord,
} from "@/hooks/use-carry";
import { useMarkets } from "@/hooks/use-phoenix";
import { getJson } from "@/lib/phoenix/client";
import { getMark } from "@/lib/phoenix/markets";
import { accountFunding, openingExecution } from "@/lib/phoenix/carry-metrics";
import { buybackCost } from "@/lib/carry-risk";
import { DEFAULT_SLIPPAGE } from "@/lib/phoenix/pair";
import { Row, usd, usePhoenixAccount } from "./shared";

interface Metrics {
  units: number;
  pnl?: number;
  residual?: number;
  spot?: number;
  cover?: number;
  networkFees?: number;
  funding?: number;
  count?: number;
  error?: string;
  at: number;
}

export function CarryMonitor({
  record,
  asset,
}: {
  record: CarryRecord;
  asset: CarryAsset;
}) {
  const { account, authority, error } = usePhoenixAccount();
  const { connection } = useConnection();
  const { bySymbol } = useMarkets();
  const existing = record.mode === "existing";
  const fee = bySymbol[asset.perp]?.takerFee;
  const current =
    account?.positions.find((p) => p.symbol === asset.perp)?.units ?? 0;
  const [metrics, setMetrics] = useState<Metrics>();
  const [expired, setExpired] = useState(0);
  useEffect(() => {
    if (!metrics) return;
    const timer = setTimeout(
      () => setExpired(metrics.at),
      Math.max(0, metrics.at + 30000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [metrics]);
  const fresh =
    !error && metrics && expired !== metrics.at && metrics.units === current;
  useEffect(() => {
    if (!authority || fee == null || error) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let openFeeLamports: number | undefined;
    const refresh = async () => {
      const data: Metrics = { at: Date.now(), units: current };
      try {
        const [held, purchased, mark, book] = await Promise.all([
          spotBalance(connection, authority, asset.spotMint),
          existing || record.spotConfirmed
            ? BigInt(record.spotAmount)
            : spotReceived(
                connection,
                record.openSig,
                authority,
                asset.spotMint,
              ),
          getMark(asset.perp),
          getJson<{ asks: [number, number][] }>(
            "/v1/view/orderbook/" + asset.perp,
          ),
        ]);
        if (!purchased || purchased <= BigInt(0))
          throw new Error("Awaiting the confirmed spot amount.");
        const available = held < purchased ? held : purchased;
        const sale =
          !existing && available > BigInt(0)
            ? await quoteSwap({
                inputMint: asset.spotMint,
                outputMint: USDC_MINT,
                amount: available,
                maxAccounts: 64,
                slippageBps: Math.round(DEFAULT_SLIPPAGE * 10000),
              })
            : null;
        if (existing) {
          data.residual =
            ((Number(available) / 10 ** asset.spotDecimals) *
              (await jitoSolRate(connection)) +
              current) *
            mark;
        } else {
          data.spot = sale ? Number(sale.outAmount) / 1e6 : 0;
          data.residual = data.spot + current * mark;
        }
        if (
          (!existing && held < purchased) ||
          Math.abs(current + record.shortUnits) > 1e-9
        )
          throw new Error(
            "The wallet or hedge size changed. A full-position exit P&L cannot be attributed.",
          );
        data.cover = buybackCost(
          book.asks,
          record.shortUnits,
          mark * (1 + DEFAULT_SLIPPAGE),
        );
        const entry = await openingExecution(authority, record);
        const funding = await accountFunding(
          authority,
          record,
          entry.time,
          data.at,
        );
        data.funding = funding.total;
        data.count = funding.count;
        if (openFeeLamports == null) {
          const tx = await connection.getTransaction(record.openSig, {
            commitment: "confirmed",
            maxSupportedTransactionVersion: 0,
          });
          if (tx?.meta == null)
            throw new Error("Opening network fee unavailable.");
          openFeeLamports = tx.meta.fee;
        }
        const solMark = asset.perp === "SOL" ? mark : await getMark("SOL");
        data.networkFees =
          ((openFeeLamports +
            (existing ? estimatedPerpFeeLamports : estimatedCarryFeeLamports)) /
            1e9) *
          solMark;
        data.pnl =
          (existing ? 0 : (data.spot ?? 0) - record.usd) +
          entry.shortProceeds -
          data.cover +
          funding.total -
          entry.fees -
          data.cover * fee -
          data.networkFees;
      } catch (e) {
        data.error =
          e instanceof Error ? e.message : "Exit estimate unavailable.";
      }
      if (active) {
        setMetrics(data);
        timer = setTimeout(refresh, 15000);
      }
    };
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [asset, record, connection, authority, current, fee, error, existing]);
  return (
    <>
      <dl className="positionmetrics">
        <Row
          label={existing ? "Estimated short exit P&L" : "Estimated exit P&L"}
        >
          {usd(fresh ? metrics?.pnl : null, true)}
        </Row>
        <Row label="Residual exposure · USD">
          {usd(fresh ? metrics?.residual : null, true)}
        </Row>
        <Row label="Phoenix free margin">
          {usd(!error ? account?.freeMarginUsd : null)}
        </Row>
      </dl>
      <details>
        <summary>Exit calculation</summary>
        <dl className="details">
          <Row
            label={
              existing
                ? "JitoSOL selected at open"
                : record.spotConfirmed
                  ? "Spot bought"
                  : "Spot at opening quote"
            }
          >
            {Number(record.spotAmount) / 10 ** asset.spotDecimals} {asset.label}
          </Row>
          <Row label="Short opened">
            {record.shortUnits} {asset.perp}
          </Row>
          <Row label="Entry perp mark">{usd(record.entryPerpMark)}</Row>
          {!existing && (
            <Row label="Jupiter sale quote">{usd(metrics?.spot, true)}</Row>
          )}
          <Row label="Phoenix buyback at ask depth">
            {usd(metrics?.cover, true)}
          </Row>
          <Row label="Network fees · estimated USD">
            {usd(metrics?.networkFees, true)}
          </Row>
          <Row
            label={
              "Posted funding" +
              (metrics?.count == null
                ? ""
                : " · " + metrics.count + " payments")
            }
          >
            {usd(metrics?.funding, true)}
          </Row>
        </dl>
        <p className="accountnote">
          Includes the opening fill, posted funding and Phoenix trading fees.
          Network costs use the confirmed opening fee and estimated closing fee
          at the current SOL mark.{" "}
          {existing
            ? "P&L covers the short. Residual exposure uses the stake-pool value of the selected JitoSOL still in the wallet."
            : "Residual exposure compares the spot sale value with the marked hedge."}{" "}
          Free margin is account-wide.
        </p>
      </details>
      <p className="accountnote" role="status">
        {error ||
          metrics?.error ||
          (metrics && !fresh
            ? "Exit quote is stale. Refreshing prices…"
            : "") ||
          (metrics
            ? "Quoted at " + new Date(metrics.at).toLocaleTimeString()
            : "Loading position and exit quotes…")}
      </p>
    </>
  );
}
