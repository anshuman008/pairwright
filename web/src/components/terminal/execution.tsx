"use client";
import { useCarryPositions } from "@/hooks/use-carry";
import { useReconcileHedges } from "@/hooks/use-held-hedge";
import { Icon } from "./icon";
import { ShareTrade } from "./share-trade";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { useMarkets, usePairs, usePairTrade } from "@/hooks/use-phoenix";
import type { AccountState } from "@/lib/phoenix/account";
import type { PairRecord } from "@/lib/pairs-store";
import { addHedge, listHedges, type HedgeRecord } from "@/lib/hedge/plan";
import type { MarketInfo } from "@/lib/phoenix/markets";
import {
  DEFAULT_SLIPPAGE,
  openingBudget,
  LegTooSmallError,
  resolveLegs,
  solscanTx,
  type ResolvedLeg,
  type Side,
} from "@/lib/phoenix/pair";
import {
  accountIssue,
  afterHours,
  AtomicJoin,
  SideLabel,
  Dialog,
  pairName,
  Row,
  slippage,
  usd,
  usePhoenixAccount,
  useQuotes,
} from "./shared";

export function openQuote(
  symbol: string,
  side: Side,
  amount: string,
  marks: Record<string, number>,
  markets: Record<string, MarketInfo>,
  blocked: Set<string>,
  fresh: boolean,
) {
  let issue = "";
  let minimumUsd: number | undefined;
  let leg: ResolvedLeg | undefined;
  const market = markets[symbol],
    value = Number(amount);
  if (!Number.isFinite(value) || value <= 0)
    issue = "Enter a positive USD amount.";
  else if (blocked.has(symbol))
    issue = `Your Phoenix account already has a position in ${symbol}. Choose another market to track this pair separately.`;
  else if (market && market.status !== "active")
    issue = `${symbol} is unavailable for trading. Choose another market.`;
  else if (!market || !fresh || !(marks[symbol] > 0))
    issue = `Waiting for a fresh ${symbol} quote.`;
  else
    try {
      [leg] = resolveLegs([{ symbol, side, usd: value }], marks, markets);
    } catch (e) {
      if (e instanceof LegTooSmallError) {
        minimumUsd = Math.ceil(e.minUsd * 1.02 * 100) / 100;
        issue = `Enter at least ${usd(Math.ceil(e.minUsd * 100) / 100)} for one ${symbol} lot at the current mark.`;
      } else {
        issue = "Quote unavailable.";
      }
    }
  return { leg, issue, minimumUsd };
}
export function changed(pair: PairRecord, account: AccountState) {
  return pair.legs.some(
    (l) =>
      account.positions.find((p) => p.symbol === l.symbol)?.units !==
      (l.side === "long" ? l.units : -l.units),
  );
}
export function occupied(account: AccountState | null, pairs: PairRecord[]) {
  return new Set([
    ...(account?.positions ?? [])
      .filter((p) => p.units !== 0)
      .map((p) => p.symbol),
    ...pairs
      .filter((p) => p.status === "open")
      .flatMap((p) => p.legs.map((l) => l.symbol)),
  ]);
}
export type Intent = {
  authority: string;
  legs: ResolvedLeg[];
  pair?: PairRecord;
  /** USDC moved from the wallet into Phoenix ahead of the legs, in the same transaction. */
  depositUsd?: number;
  /** Wallet Hedge: the basket this short covers, saved once the open confirms. */
  hedge?: Pick<HedgeRecord, "beta" | "hedgeRatio" | "basket" | "basketUsdAtOpen">;
};
type Pending = { signature: string; symbols: string[] };
const pendingEvent = "pairwright:pending-changed";
const pendingKey = (authority: string) =>
  "pairwright:mainnet:0:pending:" + authority;
function subscribePending(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(pendingEvent, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(pendingEvent, notify);
  };
}
function parsePending(json: string): Pending[] {
  try {
    const records = JSON.parse(json);
    return Array.isArray(records)
      ? records.filter(
          (p) =>
            p && typeof p.signature === "string" && Array.isArray(p.symbols),
        )
      : [];
  } catch {
    return [];
  }
}
function updatePending(authority: string, record: Pending, keep: boolean) {
  const key = pendingKey(authority);
  const raw = localStorage.getItem(key) ?? "[]";
  const next = parsePending(raw).filter(
    (p) => p.signature !== record.signature,
  );
  if (keep) next.push(record);
  const json = JSON.stringify(next);
  if (raw !== json) {
    localStorage.setItem(key, json);
    window.dispatchEvent(new Event(pendingEvent));
  }
}
type ReviewContext = {
  review: (intent: Intent) => void;
  locked: boolean;
  pendingSymbols: Set<string>;
};
const Context = createContext<ReviewContext | null>(null);
export const useReview = () => useContext(Context)!;
export function ExecutionProvider({ children }: { children: ReactNode }) {
  const [intent, setIntent] = useState<Intent | null>(null),
    [visible, setVisible] = useState(false);
  const trade = usePairTrade();
  const state = trade.state;
  const user = usePhoenixAccount();
  const { account, authority, refresh } = user;
  const pairs = usePairs(authority);
  const carries = useCarryPositions(authority);
  useReconcileHedges(authority, carries);
  const { bySymbol } = useMarkets();
  const { wallet } = useWallet();
  const quotes = useQuotes(intent?.legs.map((l) => l.symbol) ?? []);
  const latch = useRef(false);
  const closing = !!intent?.pair;
  const uncertain =
    state.stage === "failed" &&
    !!state.signature &&
    !/failed on-chain|expired before landing/i.test(state.error ?? "");
  const busy = !["idle", "failed", "confirmed"].includes(state.stage);
  const rawPending = useSyncExternalStore(
    subscribePending,
    () =>
      authority ? (localStorage.getItem(pendingKey(authority)) ?? "[]") : "[]",
    () => "[]",
  );
  const pending = parsePending(rawPending).filter(
    (record) =>
      !pairs.some(
        (p) =>
          p.openSig === record.signature || p.closeSig === record.signature,
      ),
  );
  const pendingSymbols = new Set(pending.flatMap((p) => p.symbols));
  for (const carry of carries) if (carry.pending) pendingSymbols.add(carry.shortSymbol);
  useEffect(() => {
    if (!intent || !state.signature) return;
    const keep = state.stage === "confirming" || uncertain;
    updatePending(
      intent.authority,
      { signature: state.signature, symbols: intent.legs.map((l) => l.symbol) },
      keep,
    );
  }, [intent, state.signature, state.stage, uncertain]);
  useEffect(() => {
    if (state.stage !== "confirmed" || !state.signature || !intent?.hedge || intent.pair) return;
    const pair = pairs.find((p) => p.openSig === state.signature);
    const leg = pair?.legs[0];
    if (!pair || !leg || listHedges(intent.authority).some((r) => r.id === pair.id)) return;
    addHedge(intent.authority, {
      ...intent.hedge,
      id: pair.id,
      createdAt: pair.createdAt,
      openSig: pair.openSig,
      symbol: leg.symbol,
      units: leg.units,
      entryPrice: leg.entryPrice,
      status: "open",
    });
  }, [intent, pairs, state.signature, state.stage]);
  const locked = busy;
  const review = (next: Intent) => {
    if (
      locked ||
      latch.current ||
      next.legs.some((l) => pendingSymbols.has(l.symbol))
    )
      return;
    trade.reset();
    setIntent(next);
    setVisible(true);
    refresh();
  };
  let issue = accountIssue(user);
  if (intent) {
    const taken = occupied(account, pairs);
    if (intent.authority !== authority)
      issue = "Reconnect the wallet that reviewed this pair.";
    if (
      closing &&
      account &&
      intent.pair &&
      (changed(intent.pair, account) ||
        !pairs.some((p) => p.id === intent.pair!.id && p.status === "open"))
    )
      issue = "Position changed on Phoenix. Review leg sizes before closing.";
    for (const l of intent.legs) {
      if (pendingSymbols.has(l.symbol))
        issue =
          "A previous transaction for " +
          l.symbol +
          " is awaiting reconciliation.";
      if (!closing && taken.has(l.symbol))
        issue = `Your Phoenix account already has a position in ${l.symbol}.`;
      const m = bySymbol[l.symbol],
        mark = quotes.marks[l.symbol];
      if (!m || m.status !== "active")
        issue = `${l.symbol} is unavailable for trading.`;
      if (!quotes.fresh || !(mark > 0))
        issue = `Waiting for a fresh ${l.symbol} quote.`;
      else if (Math.abs(mark / l.mark - 1) > DEFAULT_SLIPPAGE)
        issue =
          "The market moved outside your reviewed limits. Return to the ticket for a fresh quote.";
    }
  }
  const legs = intent?.legs ?? [];
  const margin = legs.reduce(
    (s, l) => s + l.notional / (bySymbol[l.symbol]?.maxLeverage ?? 1),
    0,
  );
  const fees = legs.reduce((s, l) => s + l.feeUsd, 0);
  const deposit = closing ? 0 : (intent?.depositUsd ?? 0);
  if (!closing && account && margin + fees > openingBudget(account.withdrawableUsd + deposit))
    issue = deposit
      ? "Margin and fees exceed the opening budget even with the deposit. Return to the ticket for a new size."
      : "Margin and fees exceed the opening budget after reserving 10% of free collateral.";
  const submit = async () => {
    if (!intent || issue || latch.current || !account || state.stage !== "idle")
      return;
    latch.current = true;
    try {
      if (intent.pair) await trade.close(intent.pair, account);
      else
        await trade.open(
          intent.legs.map(({ symbol, side, usd }) => ({ symbol, side, usd })),
          undefined,
          intent.legs,
          deposit,
        );
      refresh();
    } finally {
      latch.current = false;
    }
  };
  const dismiss = () => {
    setVisible(false);
    if (!locked) {
      setIntent(null);
      trade.reset();
    }
  };
  const rejected = /reject|declin|cancel/i.test(state.error ?? "");
  const protectedFill =
    state.stage === "failed" &&
    !state.signature &&
    /liquidity|fill|OrderIocMinimumNotMet/i.test(state.error ?? "");
  const verb = closing ? "Close" : "Open";
  const transactionStages = {
    building: ["Building transaction", "Preparing all legs together."],
    simulating: [
      "Checking every leg",
      "Simulating the entire transaction against Phoenix.",
    ],
    signing: [
      "Awaiting wallet approval",
      "Review the transaction in your wallet.",
    ],
    confirming: [
      "Confirming on Solana",
      "Waiting for the network to confirm the signature.",
    ],
    confirmed: [
      closing ? (intent?.hedge ? "Hedge closed" : "Pair closed") : intent?.hedge ? "Hedge opened" : "Pair opened",
      closing
        ? legs.length === 1
          ? `The ${legs[0].symbol} ${legs[0].side} is closed.`
          : "Both sides settled together."
        : deposit
          ? `Deposited ${usd(deposit)} USDC and filled ${legs.length === 1 ? "the order" : "all legs"} in one transaction.`
          : legs.length === 1
            ? "The order filled in one transaction."
            : "All legs filled in one transaction.",
    ],
  };
  let title = intent?.hedge ? `${verb} wallet hedge: short ${legs[0]?.symbol}?` : `${verb} ${pairName(legs)}?`;
  let message = "";
  if (state.stage === "failed") {
    if (uncertain) {
      title = "Confirmation pending";
      message =
        "Confirmation is taking longer. Check the transaction before retrying.";
    } else if (protectedFill) {
      title = intent?.hedge ? "Hedge protected" : "Pair protected";
      const failed =
        state.failedLeg != null ? legs[state.failedLeg]?.symbol : undefined;
      message =
        "This quote can’t fill every leg within your limits." +
        (failed ? " Affected market: " + failed + "." : "") +
        " Nothing was submitted.";
    } else if (rejected) {
      title = "Signature declined";
      message = "Your draft is ready to review again.";
    } else {
      title = "Transaction failed";
      message = state.error ?? "Refresh the account and review the quote.";
    }
  } else if (state.stage !== "idle") {
    [title, message] = transactionStages[state.stage];
  }
  return (
    <Context.Provider value={{ review, locked, pendingSymbols }}>
      {children}
      {pending.some((p) => p.signature !== state.signature) && (
        <aside className="pendingbar">
          {pending
            .filter((p) => p.signature !== state.signature)
            .map((p) => (
              <div key={p.signature}>
                {p.symbols.join(" / ")} · Awaiting reconciliation ·{" "}
                <a
                  href={solscanTx(p.signature)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Check status <Icon name="external" />
                </a>
              </div>
            ))}
        </aside>
      )}
      {intent && !visible && (
        <button className="pendingbar" onClick={() => setVisible(true)}>
          {title} · View transaction <Icon name="next" />
        </button>
      )}
      {intent && visible && (
        <Dialog title={title} onDismiss={dismiss}>
          <div aria-live="polite">
            {legs.length > 1 && <AtomicJoin legs={legs} close={closing} stage={state.stage} />}
            {state.stage === "idle" ? (
              <>
                {deposit > 0 && (
                  <div className="reviewleg">
                    <div className="between">
                      <strong>Deposit to Phoenix</strong>
                      <span>{usd(deposit)} USDC</span>
                    </div>
                    <p className="accountnote">
                      Moves USDC from your wallet into your Phoenix account as margin, first in this
                      transaction. If any leg can’t fill, the deposit is reverted too.
                    </p>
                  </div>
                )}
                {legs.map((l) => (
                  <div key={l.symbol} className="reviewleg">
                    <div className="between">
                      <strong>{l.symbol}</strong>
                      {closing ? <span className={l.side}>{l.side === "long" ? "Sell to close" : "Buy to close"}</span>
                        : <SideLabel side={l.side}>{l.side === "long" ? "Buy long" : "Sell short"}</SideLabel>}
                    </div>
                    <dl className="details">
                      <Row label="Base size">
                        {l.units} {l.symbol}
                      </Row>
                      <Row label="Est. notional">{usd(l.notional)}</Row>
                      <Row label="Est. worst fill price">
                        {usd(l.limitPrice, true)}
                      </Row>
                    </dl>
                    {afterHours(bySymbol[l.symbol]) && (
                      <p className="notice">{afterHours(bySymbol[l.symbol])}</p>
                    )}
                  </div>
                ))}
                <dl className="details">
                  <Row
                    label={closing ? "Est. closing fees" : "Est. opening fees"}
                  >
                    {usd(fees)}
                  </Row>
                  {!closing && (
                    <Row label="Est. initial margin">{usd(margin)}</Row>
                  )}
                  <Row label="Slippage / leg">{slippage}</Row>
                  <Row label="Network cost (SOL)">See wallet estimate</Row>
                </dl>
                <p className="accountnote">
                  Phoenix refreshes marks before simulation. The per-leg limit
                  applies to that quote.
                </p>
                {issue && <p className="notice">{issue}</p>}
                <button className="cta" disabled={!!issue} onClick={submit}>
                  {verb} {intent?.hedge ? "hedge" : "pair"} in {wallet?.adapter.name ?? "wallet"}{" "}
                  <Icon name="next" />
                </button>
                <button className="secondary" onClick={dismiss}>
                  Back to {closing ? "positions" : "edit"}
                </button>
              </>
            ) : (
              <>
                <p className="receiptcopy">{message}</p>
                {state.legs &&
                  ["signing", "confirming", "confirmed"].includes(
                    state.stage,
                  ) && (
                    <dl className="details">
                      {state.legs.map((l) => (
                        <Row
                          key={l.symbol}
                          label={
                            l.side === "long"
                              ? "Buy " + l.symbol
                              : "Sell " + l.symbol
                          }
                        >
                          {l.units} @ limit {usd(l.limitPrice, true)}
                        </Row>
                      ))}
                    </dl>
                  )}
                {state.signature && (
                  <a
                    className="all"
                    href={solscanTx(state.signature)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View on Solscan <Icon name="external" />
                  </a>
                )}
                {state.stage === "confirmed" && !closing && !intent?.hedge && (
                  <ShareTrade legs={state.legs ?? legs} signature={state.signature} />
                )}
                {state.stage === "confirmed" && (
                  <Link className="cta" href={intent?.hedge ? "/hedge" : "/positions"} onClick={dismiss}>
                    {intent?.hedge ? "View hedge" : "View positions"} <Icon name="next" />
                  </Link>
                )}
                {state.stage === "failed" && !uncertain && (
                  <button
                    className="cta"
                    onClick={() => {
                      refresh();
                      dismiss();
                    }}
                  >
                    {protectedFill ? "Refresh quote" : "Review again"} <Icon name="next" />
                  </button>
                )}
              </>
            )}
          </div>
        </Dialog>
      )}
    </Context.Provider>
  );
}
