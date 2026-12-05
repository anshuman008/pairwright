"use client";
import { useCarryPositions } from "@/hooks/use-carry";
import { CarryPositions } from "./carry-positions";
import Link from "next/link";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useMarkets, usePairs } from "@/hooks/use-phoenix";
import { basketRatio, pairPnl, type PairRecord } from "@/lib/pairs-store";
import {
  DEFAULT_SLIPPAGE,
  solscanTx,
  type ResolvedLeg,
} from "@/lib/phoenix/pair";
import {
  accountIssue,
  pairName,
  PhoenixLink,
  ratio,
  Row,
  SideLabel,
  usd,
  usePhoenixAccount,
  useQuotes,
} from "./shared";
import { changed, useReview } from "./execution";

export function Positions() {
  const user = usePhoenixAccount();
  const { authority, account, refresh } = user;
  const pairs = usePairs(authority).filter((p) => p.status === "open");
  const { marks, fresh } = useQuotes(
    pairs.flatMap((p) => p.legs.map((l) => l.symbol)),
  );
  const { bySymbol } = useMarkets();
  const { review, locked, pendingSymbols } = useReview();
  const { setVisible } = useWalletModal();
  const grouped = new Set(pairs.flatMap((p) => p.legs.map((l) => l.symbol)));
  const carries = useCarryPositions(authority);
  for (const carry of carries) if (carry.status === "open") grouped.add(carry.shortSymbol);
  const other =
    account?.positions.filter((p) => p.units !== 0 && !grouped.has(p.symbol)) ??
    [];
  function closeQuote(pair: PairRecord): ResolvedLeg[] {
    return pair.legs.map((l) => {
      const m = bySymbol[l.symbol],
        mark = marks[l.symbol],
        notional = l.units * mark;
      return {
        ...l,
        mark,
        notional,
        usd: notional,
        feeUsd: notional * m.takerFee,
        decimals: m.baseLotsDecimals,
        limitPrice:
          mark * (1 + (l.side === "long" ? -1 : 1) * DEFAULT_SLIPPAGE),
      };
    });
  }
  return (
    <main className="wrap workspace">
      <div className="top">
        <h1>Positions</h1>
        <span className="feed">PHOENIX PERPS</span>
      </div>
      <div className="summary">
        {[
          ["Account collateral", usd(account?.collateralUsd)],
          ["Free collateral", usd(account?.withdrawableUsd)],
          ["Open pairs on this device", authority ? pairs.length : "—"],
        ].map(([label, value]) => (
          <div className="panel" key={label}>
            <span className="k">{label}</span>
            <strong className="value">{value}</strong>
          </div>
        ))}
      </div>
      {authority && accountIssue(user) && (
        <div className="notice">
          {accountIssue(user)}{" "}
          {account?.state === "uninitialized" && <PhoenixLink />}{" "}
          <button className="all" onClick={refresh}>
            Check account
          </button>
        </div>
      )}
      <section className="position-section">
        <div className="between">
          <h2 className="sectiontitle">Open pairs</h2>
          <span className="count">Saved on this device</span>
        </div>
        {!pairs.length ? (
          <div className="panel emptyposition">
            <svg
              viewBox="0 0 60 44"
              width="60"
              height="44"
              fill="none"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M2 8h12l14 14h10" stroke="var(--long)" />
              <path d="M2 36h12l14-14h10" stroke="var(--short)" />
              <rect
                x="38"
                y="15"
                width="14"
                height="14"
                rx="3"
                stroke="var(--blue)"
              />
            </svg>
            <h3>No open pairs on this device.</h3>
            <p>
              {authority
                ? "Build a pair to track its legs and mark PnL here."
                : "Connect your wallet to view Phoenix balances and saved pairs."}
            </p>
            <div className="emptyactions">
              <Link className="cta" href="/">
                Build a pair →
              </Link>
              {!authority && (
                <button className="outline" onClick={() => setVisible(true)}>
                  Connect wallet
                </button>
              )}
            </div>
          </div>
        ) : (
          pairs.map((pair) => {
            const altered = !!account && changed(pair, account);
            const priced = pair.legs.every((l) => marks[l.symbol] > 0);
            const executable =
              account &&
              !accountIssue(user) &&
              !altered &&
              fresh &&
              priced &&
              !locked &&
              !pair.legs.some((l) => pendingSymbols.has(l.symbol)) &&
              pair.legs.every((l) => bySymbol[l.symbol]?.status === "active");
            const pnl = priced && !altered ? pairPnl(pair.legs, marks) : NaN;
            const two = pair.legs.length === 2;
            const weights = two
              ? pair.legs.map((l) => ({ ...l, units: 1 }))
              : pair.legs;
            const entry = basketRatio(
              weights,
              Object.fromEntries(
                pair.legs.map((l) => [l.symbol, l.entryPrice]),
              ),
            );
            const current = priced ? basketRatio(weights, marks) : NaN;
            return (
              <article className="panel positioncard" key={pair.id}>
                <div className="between">
                  <h3>{pairName(pair.legs)}</h3>
                  <button
                    className="outline"
                    disabled={!executable}
                    onClick={() =>
                      authority &&
                      executable &&
                      review({ authority, pair, legs: closeQuote(pair) })
                    }
                  >
                    Review close →
                  </button>
                </div>
                <dl className="positionmetrics">
                  <Row label="Mark PnL">
                    <span className={pnl >= 0 ? "long" : "short"}>
                      {pnl > 0 ? "+" : ""}
                      {usd(pnl)}
                    </span>
                  </Row>
                  <Row label="Funding since entry">Unavailable</Row>
                  <Row label="Entry → current">
                    {ratio(two ? entry : 100)} →{" "}
                    {ratio(two ? current : (100 * current) / entry)}
                  </Row>
                </dl>
                {altered && (
                  <p className="notice">
                    Position changed on Phoenix. Review leg sizes before
                    closing. <PhoenixLink />
                  </p>
                )}
                {!fresh && (
                  <p className="legnote">Waiting for fresh market quotes.</p>
                )}
                <details>
                  <summary>Leg details</summary>
                  {pair.legs.map((l) => (
                    <div className="reviewleg" key={l.symbol}>
                      <div className="between">
                        <strong>{l.symbol}</strong>
                        <SideLabel side={l.side} />
                      </div>
                      <dl className="positionmetrics">
                        <Row label="Grouped size">{l.units}</Row>
                        <Row label="Phoenix signed size">
                          {account
                            ? (account.positions.find(
                                (p) => p.symbol === l.symbol,
                              )?.units ?? 0)
                            : "—"}
                        </Row>
                        <Row label="Entry price">{usd(l.entryPrice, true)}</Row>
                        <Row label="Mark price">
                          {usd(marks[l.symbol], true)}
                        </Row>
                        <Row label="Mark PnL">
                          {usd(
                            !altered && marks[l.symbol] > 0
                              ? pairPnl([l], marks)
                              : NaN,
                          )}
                        </Row>
                      </dl>
                    </div>
                  ))}
                  <a
                    className="all"
                    target="_blank"
                    rel="noreferrer"
                    href={solscanTx(pair.openSig)}
                  >
                    Opening transaction ↗
                  </a>
                </details>
              </article>
            );
          })
        )}
      </section>
      <CarryPositions key={authority ?? "disconnected"} />
      <section className="position-section">
        <h2 className="sectiontitle">Other Phoenix positions</h2>
        <div className="panel other">
          {other.length ? (
            <>
              <p>These positions have no saved pair on this device.</p>
              {other.map((p) => (
                <div className="between otherrow" key={p.symbol}>
                  <strong>{p.symbol}</strong>
                  <span className="mono">
                    {p.units > 0 ? "+" : ""}
                    {p.units} units
                  </span>
                  <PhoenixLink />
                </div>
              ))}
            </>
          ) : (
            <p>
              {!authority
                ? "Connect your wallet to see ungrouped exposure."
                : user.loading
                  ? "Checking your Phoenix account…"
                  : !account || user.error
                    ? "Phoenix positions unavailable."
                    : "No ungrouped exposure."}
            </p>
          )}
        </div>
      </section>
      <footer>Phoenix perpetuals · Solana mainnet</footer>
    </main>
  );
}
