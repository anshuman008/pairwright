"use client";
import { openingLiquidation } from "./carry-liquidation";
import { CarrySpotLogo } from "./carry-spot-logo";
import { Icon } from "./icon";
import { TicketEstimate } from "./ticket-estimate";
import { useEffect, useState, type ReactNode } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import type { CarryAsset } from "@/hooks/use-carry";
import { USDC_MINT, type JupQuote } from "@/lib/jupiter";
import type { MarketInfo } from "@/lib/phoenix/markets";
import { openingBudget, floorTo } from "@/lib/phoenix/pair";
import {
  accountIssue,
  afterHours,
  AtomicJoin,
  Logo,
  PhoenixLink,
  Row,
  SideLabel,
  usd,
  usePhoenixAccount,
  useQuotes,
} from "./shared";
import { CarryReview, quantity, spotUnits } from "./carry-review";
import { percent } from "./carry-history";

function useWalletUsdc(authority: string | null) {
  const { connection } = useConnection();
  const [balance, setBalance] = useState<number | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!authority) return;
    const owner = new PublicKey(authority);
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const { value } = await connection.getParsedTokenAccountsByOwner(
          owner,
          { mint: new PublicKey(USDC_MINT) },
        );
        const raw = value.reduce(
          (sum, row) =>
            sum + BigInt(row.account.data.parsed.info.tokenAmount.amount),
          BigInt(0),
        );
        if (active) {
          setBalance(Number(raw) / 1e6);
          setError(false);
        }
      } catch {
        if (active) {
          setBalance(null);
          setError(true);
        }
      }
      if (active) timer = setTimeout(read, 5000);
    }
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [authority, connection]);
  return { balance, error };
}

// An unsigned, indicative swap quote also works before a wallet is connected.
function useSpotEstimate(asset: CarryAsset, size: number) {
  const [result, setResult] = useState<{
    key: string;
    quote: JupQuote | null;
  }>();
  const raw = Math.round(size * 1e6);
  const key = asset.spotMint + "/" + raw;
  useEffect(() => {
    if (!Number.isSafeInteger(raw) || raw <= 0) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      const params = new URLSearchParams({
        inputMint: USDC_MINT,
        outputMint: asset.spotMint,
        amount: String(raw),
      });
      try {
        const res = await fetch(
          "https://lite-api.jup.ag/swap/v1/quote?" + params,
          { signal: abort.signal },
        );
        const q: JupQuote = await res.json();
        if (!abort.signal.aborted)
          setResult({
            key,
            quote:
              res.ok && q.outAmount && Number.isFinite(Number(q.priceImpactPct))
                ? q
                : null,
          });
      } catch {
        if (!abort.signal.aborted) setResult({ key, quote: null });
      }
      if (!abort.signal.aborted) timer = setTimeout(read, 15000);
    }
    timer = setTimeout(read, 350);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [asset.spotMint, raw, key]);
  return result?.key === key ? result.quote : undefined;
}

export function CarryTicket({
  asset,
  amount,
  setAmount,
  market,
  spotMarket,
  modeControl,
}: {
  asset: CarryAsset;
  amount: string;
  setAmount: (s: string) => void;
  market?: MarketInfo;
  spotMarket?: MarketInfo;
  modeControl?: ReactNode;
}) {
  const user = usePhoenixAccount();
  const { account, authority } = user;
  const { setVisible } = useWalletModal();
  const { marks, fresh } = useQuotes([asset.perp, ...(account?.positions.map(p => p.symbol) ?? [])]);
  const { balance, error } = useWalletUsdc(authority);
  const [review, setReview] = useState(false);
  const size = Number(amount) > 0 ? Number(amount) : NaN;
  const spot = useSpotEstimate(asset, size);
  const impact = spot ? Number(spot.priceImpactPct) : null;
  const units =
    market && marks[asset.perp]
      ? floorTo(
          (size * (1 - (impact ?? 0))) / marks[asset.perp],
          market.baseLotsDecimals,
        )
      : NaN;
  const notional = units * marks[asset.perp];
  const fee = market ? notional * market.takerFee : NaN;
  const margin = market ? notional / market.maxLeverage : NaN;
  const risk = fresh && !user.error ? openingLiquidation(account, market, units, marks) : null;
  let issue = accountIssue(user);
  if (!issue) {
    if (
      !Number.isSafeInteger(Math.round(size * 1e6)) ||
      Math.round(size * 1e6) < 1
    )
      issue = "Enter a positive USDC amount.";
    else if (balance == null)
      issue = error
        ? "Wallet USDC unavailable. Retrying…"
        : "Checking wallet USDC…";
    else if (balance < size)
      issue = "Insufficient wallet USDC for the spot purchase.";
    else if (!market || !fresh) issue = "Waiting for a fresh Phoenix mark.";
    else if (market.status !== "active")
      issue = asset.perp + " is unavailable for trading.";
    else if (account?.positions.some((p) => p.symbol === asset.perp))
      issue =
        "Close your existing " +
        asset.perp +
        " position before opening this carry.";
    else if (!(units > 0))
      issue = "Increase the amount to cover one hedge lot.";
    else if (!risk) issue = "Waiting for the liquidation estimate.";
    else if (risk.blocked) issue = risk.message;
    else if (account && margin + fee > openingBudget(account.withdrawableUsd))
      issue = "Margin and the opening fee exceed your budget after reserving 10% of free Phoenix collateral.";
  }
  return (
    <section className="panel ticket carry-ticket">
      <div className="ticket-heading"><h2 className="sectiontitle">Open carry</h2></div>
      {modeControl}
      <div className="carry-size-field">
        <label htmlFor="carry-size" className="k">
          Spot purchase amount
        </label>
        <div className="notion carry-amount">
          <input
            id="carry-size"
            inputMode="decimal"
            value={amount}
            onChange={(e) => {
              if (/^\d*\.?\d{0,6}$/.test(e.target.value))
                setAmount(e.target.value);
            }}
          />
          <small>USDC</small>
        </div>
      </div>
      <dl className="details">
        <Row label={<SideLabel side="long">Buy spot</SideLabel>}>
          <span className="carry-unit"><CarrySpotLogo mint={asset.spotMint} symbol={spotMarket?.symbol ?? asset.label} market={spotMarket} />{spot ? spotUnits(spot.outAmount, asset) : "—"} {asset.label}</span>
        </Row>
        <Row label={<SideLabel side="short">Short perp</SideLabel>}>
          <span className="carry-unit"><Logo symbol={asset.perp} market={market} />{quantity(units)} {asset.perp}</span>
        </Row>
      </dl>
      <dl className="ticket-estimates" aria-label="Order estimates">
        <TicketEstimate label="Phoenix taker fee" description="Estimated Phoenix fee for opening the short hedge.">{usd(fee, true)}</TicketEstimate>
        <TicketEstimate label="Swap price impact" description="Estimated price impact of the quoted spot purchase.">{percent(impact)}</TicketEstimate>
        <TicketEstimate label="Est. entry cost" description="Estimated swap price impact in dollars plus the Phoenix taker fee.">
          {usd(impact == null ? null : fee + size * impact, true)}
        </TicketEstimate>
        <TicketEstimate label="Est. short margin" description="Estimated Phoenix collateral required to open the short hedge, before fees.">{usd(margin)}</TicketEstimate>
        <TicketEstimate label="Liquidation distance" description="Estimated price rise from the mark to short liquidation, after the opening fee and with other markets held fixed.">{risk?.label ?? "—"}</TicketEstimate>
      </dl>
      {risk?.message && issue !== risk.message && <p className="notice">{risk.message}</p>}
      {spot === null && (
        <p className="accountnote">
          Indicative swap quote unavailable. Review requests a fresh quote.
        </p>
      )}
      <dl className="details funds">
        <Row label="Wallet USDC needed">{usd(size)}</Row>
        <Row label="Wallet USDC available">{usd(balance)}</Row>
        <Row label="Free Phoenix collateral">
          {usd(account?.withdrawableUsd)}
        </Row>
      </dl>
      <p className="accountnote">
        Wallet USDC pays for the spot. Phoenix collateral covers the short’s
        margin and fee.
      </p>
      <AtomicJoin legs={[{ side: "long" }, { side: "short" }]} />
      {afterHours(market) && <p className="notice">{afterHours(market)}</p>}
      {authority && issue && <p className="accountnote">
        {issue}{" "}
        {account?.state === "uninitialized" && <PhoenixLink />}
      </p>}
      <button
        className="cta"
        disabled={!!authority && !!issue}
        onClick={() => (authority ? setReview(true) : setVisible(true))}
      >
        {authority ? "Review carry" : "Connect wallet"} <Icon name="next" />
      </button>
      {review && (
        <CarryReview
          asset={asset}
          amount={size}
          issue={issue}
          market={market}
          marks={marks}
          onDismiss={() => setReview(false)}
        />
      )}
    </section>
  );
}
