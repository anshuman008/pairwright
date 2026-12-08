"use client";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Image from "next/image";
import { Icon } from "./icon";
import { useAccount, useMarketStats } from "@/hooks/use-phoenix";
import type { MarketInfo } from "@/lib/phoenix/markets";
import type { Side } from "@/lib/phoenix/pair";
import { DEFAULT_SLIPPAGE } from "@/lib/phoenix/pair";

export const usd = (n?: number | null, precise = false) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits:
          precise && Math.abs(n) < 1 && n !== 0
            ? Math.min(10, Math.max(4, 1 - Math.floor(Math.log10(Math.abs(n)))))
            : 2,
      });
export const ratio = (n?: number | null) =>
  n != null && n > 0 && Number.isFinite(n)
    ? n.toFixed(Math.min(12, Math.max(4, 3 - Math.floor(Math.log10(n)))))
    : "—";
export const slippage = (DEFAULT_SLIPPAGE * 100).toFixed(2) + "%";
export type DraftLeg = { symbol: string; side: Side; amount: string };
export const group = <T extends { side: Side }>(legs: T[], side: Side) =>
  legs.filter((l) => l.side === side);
export const pairName = (legs: { symbol: string; side: Side }[]) =>
  ["long", "short"]
    .map((side) =>
      legs
        .filter((l) => l.side === side)
        .map((l) => l.symbol)
        .join(" + "),
    )
    .join(" / ");
export const afterHours = (m?: MarketInfo) =>
  m?.isAfterHours
    ? `${m.symbol} is trading after hours. Phoenix bounds its price ${m.afterHoursBand > 0 ? "to ±" + (m.afterHoursBand * 100).toFixed(1) + "% of" : "around"} the session reference. Your ${slippage} slippage limit still applies.`
    : "";
const AccountContext = createContext<ReturnType<typeof useAccount> | null>(
  null,
);
export function AccountProvider({ children }: { children: ReactNode }) {
  const state = useAccount();
  const account =
    state.account?.authority === state.authority ? state.account : null;
  return (
    <AccountContext.Provider
      value={{
        ...state,
        account,
        loading: !!state.authority && !account && !state.error,
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}
export function usePhoenixAccount() {
  return useContext(AccountContext)!;
}
// Time and tab visibility can invalidate an otherwise unchanged quote.
function subscribeQuoteClock(notify: () => void) {
  const timer = window.setInterval(notify, 1000);
  document.addEventListener("visibilitychange", notify);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", notify);
  };
}
export function useQuotes(symbols: string[]) {
  const stats = useMarketStats();
  const requested = [...new Set(symbols.filter(Boolean))];
  const marks = Object.fromEntries(
    requested.flatMap((symbol) => {
      const mark = stats[symbol]?.mark;
      return Number.isFinite(mark) && mark > 0 ? [[symbol, mark]] : [];
    }),
  );
  const asOf =
    requested.length > 0
      ? Math.min(
          ...requested.map((symbol) =>
            marks[symbol] ? stats[symbol].timestampMs || 0 : 0,
          ),
        )
      : 0;
  const fresh = useSyncExternalStore(
    subscribeQuoteClock,
    () => {
      const age = Date.now() - asOf;
      return asOf > 0 && age >= -5000 && age < 15000 && document.visibilityState === "visible";
    },
    () => false,
  );
  return { marks, fresh, asOf };
}
export function Dialog({
  title,
  className,
  tools,
  children,
  onDismiss,
}: {
  title: string;
  className?: string;
  tools?: ReactNode;
  children: ReactNode;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    el.showModal();
    return () => {
      el.close();
      opener?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onDismiss();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = ref.current!.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onDismiss();
        }
      }}
    >
      <div className="dialoghead between">
        <h2 className="sectiontitle" id={id}>
          {title}
        </h2>
        {tools}
        <button
          aria-label="Dismiss dialog"
          className="iconbtn"
          onClick={onDismiss}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="dialogbody">{children}</div>
    </dialog>
  );
}
export function SideLabel({
  side,
  children,
}: {
  side: Side;
  children?: ReactNode;
}) {
  return (
    <span className={`tag ${side}`}>
      <Icon name={side} />
      {children ?? (side === "long" ? "Long" : "Short")}
    </span>
  );
}
const localMarks = new Set(
  "AAPL AAVE ADA AERO AMZN ANT ARB AVAX BNB BTC CRV DOGE ETH FET FIL GOOGL HYPE JUP LINK LTC META MSFT NEAR NFLX RAY SOL SUI TAO TRX UNI XLM XRP ZEC".split(
    " ",
  ),
);

export function Logo({
  market,
  symbol,
}: {
  market?: MarketInfo;
  symbol: string;
}) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const uri = market?.logoUri;
  return (
    <span className="coin" data-symbol={symbol} aria-hidden="true">
      {localMarks.has(symbol) ? (
        <svg className="brand-mark" focusable="false">
          <use href={`/icons/markets.svg#${symbol}`} />
        </svg>
      ) : uri ? (
        <>
          {loaded !== uri && <span>{symbol.slice(0, 2)}</span>}
          <Image
            unoptimized
            src={uri}
            alt=""
            width={32}
            height={32}
            data-loaded={loaded === uri}
            onLoad={() => setLoaded(uri)}
            onError={() => setLoaded(null)}
          />
        </>
      ) : (
        <span>{symbol.slice(0, 2)}</span>
      )}
    </span>
  );
}
export function AtomicJoin({
  legs,
  close = false,
  stage = "",
}: {
  legs: { side: Side }[];
  close?: boolean;
  stage?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const settled = stage === "confirmed";
  const confirming = stage === "confirming";
  const action = close ? "close" : "open";
  return (
    <div className="join">
      <svg viewBox="0 0 60 38" fill="none" aria-hidden="true" className="join-svg">
        {legs.map((l, i) => {
          const y = 7 + (i * 24) / Math.max(1, legs.length - 1);
          const pid = `aj-${uid}-${i}`;
          const color = l.side === "long" ? "var(--long)" : "var(--short)";
          return (
            <g key={pid}>
              <path
                id={pid}
                d={`M 3 ${y} C 16 ${y}, 19 19, 36 19`}
                stroke={settled ? "var(--long)" : color}
                strokeOpacity={settled ? 0.8 : 0.65}
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              {!settled && (
                <circle r={confirming ? "2.1" : "1.6"} fill="#F4F4F5" opacity={confirming ? "0.95" : "0.78"}>
                  <animateMotion
                    dur={confirming ? "0.65s" : "2.4s"}
                    begin={`${i * 0.45}s`}
                    repeatCount="indefinite"
                  >
                    <mpath href={`#${pid}`} />
                  </animateMotion>
                </circle>
              )}
            </g>
          );
        })}
        <circle
          cx="46"
          cy="19"
          r="9.5"
          fill="#07080a"
          stroke={settled ? "var(--long)" : "rgba(255,255,255,0.22)"}
          strokeWidth="1.2"
        />
        {confirming && (
          <circle
            cx="46"
            cy="19"
            r="12"
            fill="none"
            stroke="#F4F4F5"
            strokeWidth="1.2"
            strokeDasharray="16 14"
            strokeLinecap="round"
            className="join-spin"
          />
        )}
        {settled ? (
          <path
            d="M42.2 19.2 44.8 21.8 50.2 16.2"
            stroke="var(--long)"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <g>
            <rect
              x="42.5"
              y="15.5"
              width="7"
              height="7"
              rx="1.8"
              stroke="#F4F4F5"
              strokeWidth="1.15"
            />
            <circle cx="46" cy="19" r="1.4" fill="#F4F4F5" />
          </g>
        )}
      </svg>
      <div>
        <strong>One atomic transaction</strong>
        <p>
          {settled
            ? `All ${legs.length} legs settled together.`
            : legs.length === 2
              ? `Both legs fill in full, or neither ${action}s.`
              : `All ${legs.length} legs fill in full, or none ${action}.`}
        </p>
      </div>
    </div>
  );
}
export function Row({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
export function PhoenixLink() {
  return (
    <a
      className="all"
      target="_blank"
      rel="noreferrer"
      href="https://phoenix.trade"
    >
      Open in Phoenix <Icon name="external" />
    </a>
  );
}
export function accountIssue({
  authority,
  account,
  error,
  loading,
}: ReturnType<typeof useAccount>) {
  if (!authority) return "Connect a wallet to open this pair.";
  if (error) return "Phoenix account unavailable. Try again.";
  if (loading || !account) return "Checking your Phoenix account…";
  if (account.state === "uninitialized")
    return "This wallet has no Phoenix account yet. Create one here to trade: no invite or referral code needed. Not available to US persons or in restricted regions.";
  if (!account.canTrade)
    return "This Phoenix account cannot place market orders.";
  return "";
}
