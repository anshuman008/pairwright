"use client";
import Link from "next/link";
import { CarrySpotLogo } from "./carry-spot-logo";
import { Icon } from "./icon";
import { useEffect, useState } from "react";
import { CARRY_ASSETS, useCarryYield, useJitoApy } from "@/hooks/use-carry";
import { useMarketStats, useMarkets } from "@/hooks/use-phoenix";
import { CarryHistory, percent } from "./carry-history";
import { CarryPositions } from "./carry-positions";
import { HeldHedgeTicket } from "./held-hedge";
import {
  carryAssetFor,
  hedgedAsset,
  HEDGE_PERPS,
  SPOT_MARKETS,
  spotMarketFor,
  resolveCarryAsset,
} from "@/lib/phoenix/carry-scanner";
import { CarryScanner } from "./carry-scanner";
import { CarryTicket } from "./carry-ticket";
import { Logo, usd, usePhoenixAccount, useQuotes } from "./shared";

export function Carry() {
  const [scannerOpen, setScannerOpen] = useState(false);
  // The base asset identifies the spot holding even when its hedge changes.
  const [base, setBase] = useState(CARRY_ASSETS[0]);
  const [hedge, setHedge] = useState<string | null>(null);
  const [hedgeExisting, setHedgeExisting] = useState(false);
  const [amount, setAmount] = useState("500");
  const { bySymbol } = useMarkets();
  const stats = useMarketStats();
  const { authority } = usePhoenixAccount();
  // Deep link from the pair ticket: /carry?spot=COIN&hedge=BTC&usd=500
  // Shared carry link: /carry?asset=jitosol&usd=10 (asset ids as in resolveCarryAsset).
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const size = Number(query.get("usd"));
    const shared = query.get("asset") ? resolveCarryAsset(query.get("asset")!) : undefined;
    const sharedSpot = shared && SPOT_MARKETS.find((m) => m.spotMint === shared.spotMint);
    const preset = shared && CARRY_ASSETS.find((a) => a.id === shared.id);
    const spotMarket = sharedSpot ?? spotMarketFor(query.get("spot") ?? "");
    if (!preset && !spotMarket) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL after hydration
    setBase(preset ?? carryAssetFor(spotMarket!));
    setHedge(preset ? null : shared ? (shared.perp !== spotMarket!.perp ? shared.perp : null) : query.get("hedge"));
    if (size > 0) setAmount(String(size));
    if (shared) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const spot =
    base.id === "jitosol"
      ? undefined
      : SPOT_MARKETS.find(
          (m) => m.perp === base.perp && m.spotMint === base.spotMint,
        );
  const asset =
    spot && hedge && hedge !== base.perp ? hedgedAsset(spot, hedge) : base;
  const crossHedge = asset !== base;
  const hedgeChoices = spot
    ? [
        ...new Set([spot.perp, ...HEDGE_PERPS, ...(hedge ? [hedge] : [])]),
      ].filter((p) => p === spot.perp || bySymbol[p])
    : [];
  // What the matching perp long would pay in funding, avoided by holding spot.
  const spotStats = stats[base.perp];
  const avoidedApr = spotStats
    ? Math.max(0, spotStats.fundingDailyRate * 365)
    : null;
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
        <p className="carry-subtitle">
          Solana spot paired with a Phoenix perpetual.
        </p>
      </div>
      <section className="panel carry-browser" aria-label="Market discovery">
        <button
          className="carry-browse"
          aria-expanded={scannerOpen}
          aria-controls="scanner-body"
          onClick={() => setScannerOpen(!scannerOpen)}
        >
          <span className="browse-icon">
            <Icon name="search" />
          </span>
          <span>
            <strong>Carry scanner</strong>
            <small>Compare net APR at your size</small>
          </span>
          <span className="browse-action">
            {scannerOpen ? "Close" : "Browse markets"} <Icon name="down" />
          </span>
        </button>
        <div id="scanner-body" hidden={!scannerOpen}>
          <CarryScanner
            selectedMarket={asset}
            onTrade={(market, size) => {
              setBase(carryAssetFor(market));
              setHedge(null);
              setHedgeExisting(false);
              setAmount(size);
              setScannerOpen(false);
              requestAnimationFrame(() =>
                document.getElementById("carry-market")?.focus(),
              );
            }}
          />
        </div>
      </section>
      <div className="layout">
        <section
          className="panel carry-overview"
          aria-labelledby="carry-market"
        >
          <div className="carry-market">
            <p className="carry-kind">
              <Icon name="layers" />
              {crossHedge
                ? "Cross hedge"
                : heldHedge
                  ? "Existing holding"
                  : "Classic carry"}
            </p>
            <h2 id="carry-market" tabIndex={-1}>
              <span className="carry-leg">
                <CarrySpotLogo
                  mint={base.spotMint}
                  symbol={base.perp}
                  market={bySymbol[base.perp]}
                />
                <span>
                  <small>{heldHedge ? "Held spot" : "Long spot"}</small>
                  {asset.label}
                </span>
              </span>
              <span className="carry-divider" aria-hidden="true">
                /
              </span>
              <span className="carry-leg">
                <Logo symbol={asset.perp} market={bySymbol[asset.perp]} />
                <span>
                  <small>Short perp</small>
                  {asset.perp}
                </span>
              </span>
            </h2>
            <p className="carry-intro">
              {crossHedge
                ? `Gain when ${base.label} outperforms ${asset.perp}. Holding spot avoids funding on the long leg.`
                : heldHedge
                  ? "Keep your staked JitoSOL in your wallet. Short SOL against its underlying exposure."
                  : `Buy ${asset.label} and short ${asset.perp} in one atomic transaction.`}
            </p>
            {hedgeChoices.length > 1 && (
              <div className="carry-hedges">
                <p>
                  Hedge with <small>Short funding APR · 7d avg</small>
                </p>
                <div
                  className="hedge-options"
                  role="group"
                  aria-label="Hedge with"
                >
                  {hedgeChoices.map((p) => (
                    <button
                      key={p}
                      aria-pressed={asset.perp === p}
                      onClick={() => setHedge(p)}
                    >
                      <Logo symbol={p} market={bySymbol[p]} />
                      <span>
                        <strong>
                          {p}
                          {p === base.perp && <em>Own</em>}
                        </strong>
                        <small>
                          {percent(
                            stats[p] ? stats[p].fundingDailyRate * 365 : null,
                          )}
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="carry-returns">
            <dl className="carry-readout">
              <div>
                <dt>Estimated total APR</dt>
                <dd
                  className={total == null ? "" : total < 0 ? "short" : "long"}
                >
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
                  <dt>
                    {asset.perp} short funding <small>7-day average</small>
                  </dt>
                  <dd>{percent(fresh ? rates.fundingApr : null)}</dd>
                </div>
              )}
              {stats[asset.perp] && (
                <div className="carry-now">
                  <dt>
                    Next hour estimate <small>Not used in the yield</small>
                  </dt>
                  <dd>{percent(stats[asset.perp].fundingDailyRateNow * 365)}</dd>
                </div>
              )}
              {asset.holdYield && (
                <div>
                  <dt>Jito staking APY</dt>
                  <dd>{percent(staking)}</dd>
                </div>
              )}
              {crossHedge && (
                <div className="carry-avoided">
                  <dt>
                    {base.perp} long funding avoided{" "}
                    <small>7-day average · excluded from yield</small>
                  </dt>
                  <dd>{percent(avoidedApr)}</dd>
                </div>
              )}
            </dl>
          </div>
          <p className="carry-note">
            <Icon name="activity" />
            Before fees. Funding APRs are the 7-day average of settled hourly payments; the rate changes every hour and can turn negative.
          </p>
          <div
            className="carry-presets"
            role="group"
            aria-label="Quick presets"
          >
            <span>Quick presets</span>
            {CARRY_ASSETS.map((a) => (
              <button
                key={a.id}
                aria-pressed={!crossHedge && a.spotMint === base.spotMint}
                onClick={() => {
                  setBase(a);
                  setHedge(null);
                }}
              >
                <CarrySpotLogo mint={a.spotMint} symbol={a.perp} />
                {a.label}
              </button>
            ))}
          </div>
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
            spotMarket={bySymbol[base.perp]}
            amount={amount}
            setAmount={setAmount}
            market={bySymbol[asset.perp]}
            modeControl={modeControl}
          />
        )}
        <div className="carry-history">
          <CarryHistory symbol={asset.perp} market={bySymbol[asset.perp]} />
        </div>
      </div>
      <CarryPositions markets={bySymbol} key={authority ?? "disconnected"} />
    </main>
  );
}
