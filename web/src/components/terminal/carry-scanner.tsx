"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useMarketStats, useMarkets } from "@/hooks/use-phoenix";
import {
  costCarry,
  rankCarry,
  SCANNER_MARKETS,
  SPOT_MAP_BUILT_AT,
  type SpotMarket,
} from "@/lib/phoenix/carry-scanner";
import { percent } from "./carry-history";
import { CarrySpotLogo } from "./carry-spot-logo";
import { Icon } from "./icon";
import { Logo, usd } from "./shared";

const PAGE_SIZE = 10;
const QUOTE_TTL = 120_000;
const compactUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

type Quote = { roundTrip: number | null; at: number };
type Props = {
  selectedMarket: Pick<SpotMarket, "perp" | "spotMint">;
  onTrade: (market: SpotMarket, amount: string) => void;
};

export function CarryScanner({ selectedMarket, onTrade }: Props) {
  const stats = useMarketStats();
  const { bySymbol, error } = useMarkets();
  const [amount, setAmount] = useState("1000");
  const [days, setDays] = useState(30);
  const [page, setPage] = useState(0);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const size = Number(amount);
  const valid =
    size > 0 &&
    Math.round(size * 1e6) > 0 &&
    Number.isSafeInteger(Math.round(size * 1e6));
  // Default floor ($50k listed spot liquidity) keeps untradeable pools off the board.
  const ranked = rankCarry(stats, { tradable: bySymbol });
  const lastPage = Math.max(0, Math.ceil(ranked.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  const start = currentPage * PAGE_SIZE;
  const rows = ranked.slice(start, start + PAGE_SIZE).map((row) => {
    const info = bySymbol[row.market.perp];
    const key = [row.market.perp, size, info?.takerFee].join("/");
    const quote = quotes[key];
    const roundTrip = quote?.roundTrip;
    const net =
      roundTrip != null
        ? row.fundingApr - ((roundTrip / size) * 365) / days
        : null;
    return { row, info, key, quote, roundTrip, net };
  });

  // Sample the latest page and size between requests. Stats ticks and edits
  // never start a second worker while a two-leg quote is still in flight.
  const quoteNext = useEffectEvent(async (active: () => boolean) => {
    if (!valid || document.visibilityState !== "visible") return;
    const now = Date.now();
    const next = rows.find(
      ({ quote, info }) => info && (!quote || now - quote.at >= QUOTE_TTL),
    );
    if (!next?.info) return;
    let roundTrip: number | null = null;
    try {
      roundTrip = (await costCarry(next.row, size, next.info.takerFee, days))
        .roundTripUsd;
    } catch {
      // Cache failures too so illiquid pairs do not monopolize the queue.
    }
    if (active()) {
      const at = Date.now();
      setQuotes((previous) => ({
        ...Object.fromEntries(
          Object.entries(previous).filter(([, q]) => at - q.at < QUOTE_TTL),
        ),
        [next.key]: { roundTrip, at },
      }));
    }
  });

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      await quoteNext(() => active);
      if (active) timer = setTimeout(tick, 650);
    }
    timer = setTimeout(tick, 650);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  rows.sort((a, b) => (b.net ?? -Infinity) - (a.net ?? -Infinity));
  const pending = (
    <span className="scan-skeleton" role="img" aria-label="Fetching quote" />
  );
  return (
    <section className="carry-scanner" aria-labelledby="scanner-title">
      <header className="scan-head">
        <div>
          <h2 id="scanner-title">Market opportunities</h2>
          <p>Select a pair to load it into the ticket.</p>
        </div>
        <div className="scan-controls">
          <label>
            Spot size{" "}
            <span className="scan-input">
              <input
                aria-label="Scanner spot size in USDC"
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  if (/^\d*\.?\d{0,6}$/.test(e.target.value))
                    setAmount(e.target.value);
                }}
              />
              <span>USDC</span>
            </span>
          </label>
          <fieldset>
            <legend>Hold period</legend>
            <div className="scan-period">
              {[7, 30, 90].map((n) => (
                <button
                  key={n}
                  aria-pressed={days === n}
                  onClick={() => setDays(n)}
                >
                  {n}d
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      </header>
      <table className="scan-table" aria-label="Carry opportunities">
        <thead>
          <tr>
            <th scope="col">Market</th>
            <th scope="col" aria-sort="descending">Net APR · {days}d <span aria-hidden="true">↓</span></th>
            <th scope="col">Round-trip cost</th>
            <th scope="col">Spot liquidity</th>
            <th scope="col">24h volume</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ row, info, roundTrip, net }) => {
            const m = row.market;
            const waiting = valid && roundTrip === undefined ? pending : "—";
            const disabled = !valid || roundTrip === null || !info;
            const selected = selectedMarket.perp === m.perp && selectedMarket.spotMint === m.spotMint;
            return (
              <tr key={m.perp} data-selected={selected} data-disabled={disabled}>
                <th scope="row">
                  <button
                    type="button"
                    className="scan-pair"
                    disabled={disabled}
                    aria-current={selected || undefined}
                    aria-label={`Open ${m.spotSymbol} / ${m.perp} carry in ticket`}
                    onClick={() => onTrade(m, amount)}
                  >
                    <span className="scan-mark" aria-hidden="true">
                      <CarrySpotLogo mint={m.spotMint} symbol={m.perp} market={info} />
                      <Logo symbol={m.perp} market={info} />
                    </span>
                    <span className="scan-name">
                      <strong>{m.spotSymbol}</strong>{" "}
                      <small>/ {m.perp} PERP</small>
                      <span className="scan-class">{m.assetClass}</span>
                    </span>
                  </button>
                </th>
                <td className="scan-apr">
                  <span className="scan-mobile-label">Net APR</span>
                  <strong className={net == null || net === 0 ? "" : net > 0 ? "long" : "short"}>
                    {net == null ? waiting : percent(net)}
                  </strong>
                  <small>Funding {percent(row.fundingApr)} · 7d</small>
                </td>
                <td className="scan-cost">
                  <span className="scan-mobile-label">Round-trip cost</span>
                  {roundTrip === null ? "No route" : roundTrip === undefined ? waiting : usd(roundTrip)}
                  {roundTrip != null && (
                    <small>{((roundTrip * 365) / (size * row.fundingApr)).toFixed(1)} d to break even</small>
                  )}
                </td>
                <td className="scan-liquidity">
                  <span className="scan-mobile-label">Spot liquidity</span>
                  {compactUsd.format(m.listedLiquidityUsd)}
                </td>
                <td className="scan-volume">
                  <span className="scan-mobile-label">24h volume</span>
                  {compactUsd.format(row.volume24hUsd)}
                  <span className="scan-arrow"><Icon name="forward" /></span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!ranked.length && (
        <p className="scan-empty" role="status">
          {Object.keys(stats).length
            ? "No mapped markets currently pay shorts."
            : "Waiting for Phoenix funding rates…"}
        </p>
      )}
      {error && (
        <p className="scan-empty" role="status">
          Phoenix market details unavailable. Retrying…
        </p>
      )}
      {!valid && (
        <p className="scan-empty" role="status">
          Enter a positive USDC size to quote these markets.
        </p>
      )}
      <div className="scan-foot">
        <details className="scan-method">
          <summary>7-day realized funding · can flip · quotes at your size <Icon name="down" /></summary>
          <p>
            Funding APR is the average of the last seven days of settled hourly
            funding, annualized. The next-hour estimate is ignored because it
            swings widely, especially on equity perps outside market hours.
            Funding changes every hour and can flip.
          </p>
          <p>
            Pages follow funding rank. Each page sorts by estimated net APR after
            live Jupiter quotes at your size and Phoenix taker fees. Spot pairs
            were price-verified and liquidity recorded on{" "}
            <time dateTime={SPOT_MAP_BUILT_AT}>
              {SPOT_MAP_BUILT_AT.slice(0, 10)}
            </time>
            .
          </p>
        </details>
        <div className="scan-summary">
          <span>{ranked.length
            ? `${start + 1}–${start + rows.length} of ${ranked.length}`
            : `${SCANNER_MARKETS.length} mapped markets`}</span>
          {lastPage > 0 && (
            <nav aria-label="Scanner pages">
              <button aria-label="Previous page" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>
                <Icon name="previous" />
              </button>
              <button aria-label="Next page" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>
                <Icon name="forward" />
              </button>
            </nav>
          )}
        </div>
      </div>
    </section>
  );
}
