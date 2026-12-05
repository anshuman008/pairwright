"use client";
import Link from "next/link";
import Image from "next/image";
import { Icon } from "./icon";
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
import { HeldHedgeTicket } from "./held-hedge";
import { carryAssetFor } from "@/lib/phoenix/carry-scanner";
import { CarryScanner } from "./carry-scanner";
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
      <Image
        className="carry-symbol"
        src={`/assets/${asset.id}.webp`}
        width={32}
        height={32}
        alt=""
        unoptimized
      />
      <span className="choice-name">
        <strong>{asset.label}</strong>
        <small>{asset.perp} perp hedge</small>
      </span>
      <span className="choice-yield">
        {percent(fresh && (!asset.holdYield || apy != null) ? totalApr : null)}
        <small>Est. APR</small>
      </span>
    </button>
  );
}

export function Carry() {
  const [asset, setAsset] = useState(CARRY_ASSETS[0]);
  const [hedgeExisting, setHedgeExisting] = useState(false);
  const [amount, setAmount] = useState("500");
  const { bySymbol } = useMarkets();
  const { authority } = usePhoenixAccount();
  const rates = useCarryYield(asset);
  const staking = useJitoApy();
  const { fresh } = useQuotes([asset.perp]);
  const total =
    fresh && (!asset.holdYield || staking != null) ? rates.totalApr : null;
  const heldHedge = asset.id === "jitosol" && hedgeExisting;
  const modeControl = asset.id === "jitosol" && (
    <div className="carry-mode" role="group" aria-label="Carry strategy">
      <button aria-pressed={!heldHedge} onClick={() => setHedgeExisting(false)}>
        Buy &amp; hedge
      </button>
      <button aria-pressed={heldHedge} onClick={() => setHedgeExisting(true)}>
        Hedge existing JitoSOL
      </button>
    </div>
  );
  const daily =
    total != null && Number(amount) > 0 ? rates.dailyUsd(Number(amount)) : null;
  return (
    <main className="wrap workspace carry-page">
      <div className="top">
        <h1>Cash &amp; carry</h1>
        <Link
          className="accent-action replay-shortcut"
          href="/replay"
          aria-label="Explore the seven-day JitoSOL replay without a wallet"
        >
          <Icon name="history" />
          7-day replay
        </Link>
      </div>
      <CarryScanner selectedMarket={asset} onTrade={(market, size) => {
        setAsset(carryAssetFor(market));
        setHedgeExisting(false);
        setAmount(size);
        requestAnimationFrame(() => document.getElementById("carry-size")?.focus());
      }} />
      <div className="layout">
        <section
          className="panel carry-overview"
          aria-labelledby="carry-market"
        >
          <p className="carry-presets-note">Featured presets · For SOL carry, use JitoSOL to earn staking yield.</p>
          <div className="carry-picker" role="group" aria-label="Carry market">
            {CARRY_ASSETS.map((a) => (
              <AssetChoice
                key={a.id}
                asset={a}
                selected={a.id === asset.id}
                onSelect={() => setAsset(a)}
              />
            ))}
          </div>
          <div className="carry-market">
            <h2 id="carry-market">
              {asset.label} <span className="slash">/</span> {asset.perp}
            </h2>
            <p className="carry-intro">
              {asset.holdYield
                ? "Hold JitoSOL for staking yield"
                : asset.id === "spyx" ? "Hold tokenized S&P 500 exposure" : "Hold " + asset.label}{" "}
              and hedge the spot value with a {asset.perp} short on Phoenix.
            </p>
          </div>
          <dl className="carry-readout">
            <div>
              <dt>Estimated total APR</dt>
              <dd className={total == null ? "" : total < 0 ? "short" : "long"}>
                {percent(total)}
              </dd>
            </div>
            <div>
              <dt>{heldHedge ? "Short funding APR" : "Estimated per day"}</dt>
              <dd>
                {heldHedge
                  ? percent(fresh ? rates.fundingApr : null)
                  : usd(daily, true)}
              </dd>
            </div>
          </dl>
          <dl className="carry-sources">
            {!heldHedge && (
              <div>
                <dt>Short funding APR</dt>
                <dd>{percent(fresh ? rates.fundingApr : null)}</dd>
              </div>
            )}
            {asset.holdYield && (
              <div>
                <dt>Jito staking APY</dt>
                <dd>{percent(staking)}</dd>
              </div>
            )}
          </dl>
          <p className="carry-note">
            {heldHedge
              ? "The total includes JitoSOL staking. The hedge ticket shows the additional funding and fees for the short."
              : "Based on the spot purchase amount, before trading costs. Funding updates hourly and can turn negative."}
          </p>
        </section>
        {heldHedge ? (
          <HeldHedgeTicket
            key={authority ?? "disconnected"}
            market={bySymbol.SOL}
            modeControl={modeControl}
          />
        ) : (
          <CarryTicket
            key={(authority ?? "disconnected") + asset.id}
            asset={asset}
            amount={amount}
            setAmount={setAmount}
            market={bySymbol[asset.perp]}
            modeControl={modeControl}
          />
        )}
        <div className="carry-history">
          <CarryHistory symbol={asset.perp} />
        </div>
      </div>
      <CarryPositions key={authority ?? "disconnected"} />
    </main>
  );
}
