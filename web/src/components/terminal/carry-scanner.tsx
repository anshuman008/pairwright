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
type Props = { onTrade: (market: SpotMarket, amount: string) => void };

export function CarryScanner({ onTrade }: Props) {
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
  const ranked = rankCarry(stats);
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
    <section className="panel carry-scanner" aria-labelledby="scanner-title">
      <header className="scan-head">
        <div>
          <h2 id="scanner-title">Carry scanner</h2>
          <p>Buy Solana spot and short the matching Phoenix perp.</p>
        </div>
        <div className="scan-controls">
          <label>
            Spot size{" "}
            <span className="scan-input">
              <span>$</span>
              <input
                aria-label="Scanner spot size in USD"
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  if (/^\d*\.?\d{0,6}$/.test(e.target.value))
                    setAmount(e.target.value);
                }}
              />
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
      <div
        className="scan-scroll"
        tabIndex={0}
        role="region"
        aria-label="Carry opportunities"
      >
        <table className="scan-table">
          <thead>
            <tr>
              {[
                "Spot / perp",
                "Net APR · " + days + "d",
                "Funding APR",
                "Round trip",
                "Break-even",
                "Class",
                "24h volume",
                "Spot liquidity",
                "Action",
              ].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, info, roundTrip, net }) => {
              const m = row.market;
              const waiting = valid && roundTrip === undefined ? pending : "—";
              return (
                <tr key={m.perp}>
                  <th scope="row">
                    <span className="scan-pair">
                      <Logo symbol={m.perp} market={info} />
                      <span>
                        {m.spotSymbol} <small>/ {m.perp}</small>
                      </span>
                    </span>
                  </th>
                  <td className={net == null ? "" : net < 0 ? "short" : "long"}>
                    {net == null ? waiting : percent(net)}
                  </td>
                  <td>{percent(row.fundingApr)}</td>
                  <td>
                    {roundTrip === null
                      ? "No route"
                      : roundTrip === undefined
                        ? waiting
                        : usd(roundTrip)}
                  </td>
                  <td>
                    {roundTrip == null
                      ? waiting
                      : ((roundTrip * 365) / (size * row.fundingApr)).toFixed(
                          1,
                        ) + " d"}
                  </td>
                  <td className="scan-class">{m.assetClass}</td>
                  <td>{compactUsd.format(row.volume24hUsd)}</td>
                  <td>{compactUsd.format(m.listedLiquidityUsd)}</td>
                  <td>
                    <button
                      className="accent-action"
                      disabled={!valid || roundTrip === null || !info}
                      aria-label={`Trade ${m.spotSymbol} / ${m.perp}`}
                      onClick={() => onTrade(m, amount)}
                    >
                      Trade
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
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
        <div className="scan-summary">
          <strong>
            {ranked.length
              ? `${start + 1}–${start + rows.length} of ${ranked.length} paying shorts`
              : `${SCANNER_MARKETS.length} mapped markets`}
          </strong>
          {lastPage > 0 && (
            <nav aria-label="Scanner pages">
              <button
                disabled={!currentPage}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous
              </button>
              <button
                disabled={currentPage === lastPage}
                onClick={() => setPage(currentPage + 1)}
              >
                Next
              </button>
            </nav>
          )}
        </div>
        <p>
          Funding APR annualizes the current hourly rate and can flip. Equity
          perps have no funding history in Pairwright.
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
      </div>
    </section>
  );
}
