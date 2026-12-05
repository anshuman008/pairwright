"use client";
import Link from "next/link";
import { useState } from "react";
import {
  CARRY_ASSETS,
  useCarryYield,
  useJitoApy,
  type CarryAsset,
} from "@/hooks/use-carry";
import { useMarkets } from "@/hooks/use-phoenix";
import { CarryHistory, percent } from "./carry-history";
import { CarryPositions } from "./carry-positions";
import { CarryTicket } from "./carry-ticket";
import { usd, usePhoenixAccount, useQuotes } from "./shared";

function AssetChoice({
  asset,
  selected,
  onSelect,
}: {
  asset: CarryAsset;
  selected: boolean;
  onSelect: () => void;
}) {
  const { totalApr } = useCarryYield(asset);
  const apy = useJitoApy();
  const { fresh } = useQuotes([asset.perp]);
  return (
    <button className="carry-choice" aria-pressed={selected} onClick={onSelect}>
      <span>
        <strong>{asset.label}</strong>
        <small>{asset.perp} perp hedge</small>
      </span>
      <span className="mono">
        {percent(fresh && (!asset.holdYield || apy != null) ? totalApr : null)}
        <small>Total APR</small>
      </span>
    </button>
  );
}

export function Carry() {
  const [asset, setAsset] = useState(CARRY_ASSETS[0]);
  const [amount, setAmount] = useState("500");
  const { bySymbol } = useMarkets();
  const { authority } = usePhoenixAccount();
  const rates = useCarryYield(asset);
  const staking = useJitoApy();
  const { fresh } = useQuotes([asset.perp]);
  const total =
    fresh && (!asset.holdYield || staking != null) ? rates.totalApr : null;
  const daily =
    total != null && Number(amount) > 0 ? rates.dailyUsd(Number(amount)) : null;
  return (
    <main className="wrap workspace carry-page">
      <div className="top">
        <h1>Cash &amp; carry</h1>
        <span className="feed">JUPITER × PHOENIX</span>
      </div>
      <p className="carry-replay-link"><Link className="all" href="/replay">Replay a week of JitoSOL carry without a wallet →</Link></p>
      <div className="layout">
        <section className="panel">
          <div className="carry-picker" aria-label="Carry asset">
            {CARRY_ASSETS.map((a) => (
              <AssetChoice
                key={a.id}
                asset={a}
                selected={a.id === asset.id}
                onSelect={() => setAsset(a)}
              />
            ))}
          </div>
          <div className="charthead">
            <div className="titleline">
              <h2>
                {asset.label} <span className="slash">/</span> {asset.perp}
              </h2>
            </div>
            <div className="marks">
              <span className="tag long">↗ Buy {asset.label} spot</span>
              <span className="tag short">↘ Short {asset.perp} perp</span>
            </div>
            <p className="carry-intro">
              {asset.holdYield
                ? "Hold staked SOL"
                : "Hold tokenized S&P 500 exposure"}{" "}
              and short a matching dollar amount on Phoenix so price moves
              roughly offset.
            </p>
          </div>
          <div className="chartmain between">
            <div>
              <p className="k">Current total APR</p>
              <b
                className={
                  "value " + (total == null ? "" : total < 0 ? "short" : "long")
                }
              >
                {percent(total)}
              </b>
            </div>
            <div className="carry-right">
              <p className="k">Estimated per day</p>
              <b className="sym">{usd(daily, true)}</b>
            </div>
          </div>
          <div className="carry-rates">
            <span>
              Short funding APR{" "}
              <b>{percent(fresh ? rates.fundingApr : null)}</b>
            </span>
            {asset.holdYield && (
              <span>
                Jito staking APY <b>{percent(staking)}</b>
              </span>
            )}
          </div>
          <p className="carry-note">
            Estimates use the spot purchase amount and current rates, before trading costs.
            Funding changes hourly and can turn carry negative.
          </p>
        </section>
        <CarryTicket
          key={authority ?? "disconnected"}
          asset={asset}
          amount={amount}
          setAmount={setAmount}
          market={bySymbol[asset.perp]}
        />
        <div className="carry-history">
          <CarryHistory symbol={asset.perp} />
        </div>
      </div>
      <CarryPositions key={authority ?? "disconnected"} />
    </main>
  );
}
