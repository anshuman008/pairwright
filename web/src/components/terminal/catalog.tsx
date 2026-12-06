"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icon";
import { useMarks } from "@/hooks/use-phoenix";
import type { MarketInfo } from "@/lib/phoenix/markets";
import type { Side } from "@/lib/phoenix/pair";
import { Dialog, Logo, SideLabel, usd, type DraftLeg } from "./shared";

const ideas = [
  [
    "Crypto stocks vs bitcoin",
    "COIN MSTR HOOD",
    "BTC",
    "Crypto equities vs. the asset itself.",
    "Coinbase, Strategy and Robinhood are levered to crypto activity. Shorting bitcoin isolates how much more the stocks move than the coin.",
  ],
  [
    "AI chips vs Nasdaq",
    "NVDA AMD TSM",
    "QQQ",
    "Chipmakers vs. the tech index.",
    "Isolates AI chip demand from the broader Nasdaq 100 move, so a tech-wide selloff mostly cancels out.",
  ],
  [
    "Solana DeFi vs SOL",
    "JUP JTO",
    "SOL",
    "Ecosystem tokens vs. the base asset.",
    "Bets that Jupiter and Jito outperform SOL. Hedging with SOL removes most of the Solana market move.",
  ],
  [
    "Megacaps vs S&P 500",
    "AAPL MSFT GOOGL",
    "SPY",
    "Three megacaps vs. the broad index.",
    "Apple, Microsoft and Alphabet against the S&P 500: a bet on concentration continuing.",
  ],
  [
    "Bonds vs stocks",
    "TLT",
    "SPY",
    "Long Treasuries vs. equities.",
    "A risk-off trade: long-dated Treasuries tend to gain relative to stocks when markets de-risk.",
  ],
  [
    "SOL vs majors",
    "SOL",
    "BTC ETH",
    "Solana vs. bitcoin and ether.",
    "Long SOL against an equal mix of BTC and ETH: Solana's relative strength without crypto market direction.",
  ],
  [
    "Network activity",
    "SOL",
    "ETH",
    "Solana activity vs. Ethereum.",
    "Solana activity could support SOL more than Ethereum activity supports ETH.",
  ],
  [
    "Index leadership",
    "QQQ",
    "SPY",
    "Nasdaq leaders vs. the broad index.",
    "Nasdaq leaders could gain more than the broader US large-cap index.",
  ],
  [
    "Accelerator rivalry",
    "NVDA",
    "AMD",
    "",
    "NVIDIA could capture more incremental accelerator demand than AMD.",
  ],
  [
    "Chip transition",
    "NVDA",
    "INTC",
    "",
    "Demand for accelerated computing could favor NVIDIA over Intel.",
  ],
  [
    "Trading venues",
    "COIN",
    "HOOD",
    "",
    "A crypto-led trading cycle could lift Coinbase more than Robinhood’s broader brokerage business.",
  ],
  [
    "Euro vs sterling",
    "EURUSD",
    "GBPUSD",
    "",
    "A stronger euro versus sterling would lift the ratio of their dollar quotes.",
  ],
  [
    "Memory vs processors",
    "MU",
    "INTC",
    "",
    "Memory pricing could recover faster than demand for Intel processors.",
  ],
  [
    "AI infrastructure",
    "NVDA MSFT",
    "AMD INTC",
    "",
    "Pair NVIDIA and Microsoft’s accelerator and cloud exposure against a competing chipmaker portfolio.",
  ],
];
function IdeaGallery({
  markets,
  loading,
  available,
  onLoad,
  onDismiss,
}: {
  markets: Record<string, MarketInfo>;
  loading: boolean;
  available: (idea: string[]) => boolean;
  onLoad: (idea: string[]) => void;
  onDismiss: () => void;
}) {
  const [selected, setSelected] = useState(
    () => ideas.find(available) ?? ideas[0],
  );
  const [showDetail, setShowDetail] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const choice = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (!window.matchMedia("(max-width: 640px)").matches) return;
    if (showDetail) title.current?.focus();
    else if (returning.current) choice.current?.focus();
  }, [showDetail]);

  return (
    <Dialog title="Pair and basket ideas" className="ideas-dialog" onDismiss={onDismiss}>
      <div className="idea-browser" data-detail={showDetail}>
        <div className="idea-choices" role="group" aria-label="Trading ideas">
          {ideas.map((idea) => (
            <button
              key={idea[0]}
              className="idea-choice"
              ref={idea === selected ? choice : undefined}
              aria-pressed={idea === selected}
              onClick={() => {
                setSelected(idea);
                setShowDetail(true);
              }}
            >
              <span>
                {idea[0]}
                <small>
                  {idea[1].replaceAll(" ", " + ")} /{" "}
                  {idea[2].replaceAll(" ", " + ")}
                </small>
              </span>
              <Icon name="forward" />
            </button>
          ))}
        </div>
        <section className="idea-preview" aria-labelledby="idea-preview-title">
          <button
            className="idea-back"
            onClick={() => {
              returning.current = true;
              setShowDetail(false);
            }}
          >
            <Icon name="previous" /> All ideas
          </button>
          <div className="idea-preview-body">
            <h3 id="idea-preview-title" tabIndex={-1} ref={title}>
              {selected[0]}
            </h3>
            <p>{selected[4]}</p>
            <div className="idea-legs">
              {(["long", "short"] as const).map((side, i) => (
                <div className="idea-leg" key={side}>
                  <SideLabel side={side} />
                  {selected[i + 1].split(" ").map((symbol) => (
                    <span className="idea-asset" key={symbol}>
                      <Logo market={markets[symbol]} symbol={symbol} />
                      <strong>{symbol}</strong>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <footer className="idea-preview-foot">
            <button
              className="btn silver"
              disabled={!available(selected)}
              onClick={() => onLoad(selected)}
            >
              {available(selected) ? (
                <>
                  Load into ticket <Icon name="next" />
                </>
              ) : (
                loading ? "Loading markets…" : "Market unavailable"
              )}
            </button>
          </footer>
        </section>
      </div>
    </Dialog>
  );
}

export function Ideas({
  markets,
  loading,
  onLoad,
}: {
  markets: Record<string, MarketInfo>;
  loading: boolean;
  onLoad: (legs: DraftLeg[]) => void;
}) {
  const [gallery, setGallery] = useState(false);
  const available = (idea: string[]) =>
    [idea[1], idea[2]]
      .join(" ")
      .split(" ")
      .every((s) => markets[s]?.status === "active");
  const load = (idea: string[]) => {
    const legs = (["long", "short"] as const).flatMap((side, i) => {
      const symbols = idea[i + 1].split(" ");
      return symbols.map((symbol) => ({
        symbol,
        side,
        amount: (500 / symbols.length).toFixed(2),
      }));
    });
    setGallery(false);
    onLoad(legs);
  };
  const featured = Object.keys(markets).length
    ? ideas.filter(available).slice(0, 3)
    : ideas.slice(0, 3);
  return (
    <section className="ideas">
      <div className="between">
        <h2 className="sectiontitle">Pair and basket ideas</h2>
        <button className="all" onClick={() => setGallery(true)}>
          View all {ideas.length} <Icon name="next" />
        </button>
      </div>
      <div className="cards">
        {featured.map((idea) => (
          <button
            className="card"
            key={idea[0]}
            disabled={!available(idea)}
            onClick={() => load(idea)}
          >
            <span className="pair-emblems" aria-hidden="true">
              {[idea[1], idea[2]].flatMap(side => side.split(" ")).map(symbol => (
                <Logo key={symbol} market={markets[symbol]} symbol={symbol} />
              ))}
            </span>
            <span className="idea-name">
              <strong>{idea[0]}</strong>
              <span>{idea[3] || idea[4]}</span>
            </span>
            <span className="idea-pair">
              <span>{idea[1].replaceAll(" ", " + ")}</span>
              <span className="slash"> / </span>
              <span>{idea[2].replaceAll(" ", " + ")}</span>
            </span>
            <span className="ideafoot"><span>Load into ticket</span><Icon name="next" /></span>
          </button>
        ))}
      </div>
      {gallery && (
        <IdeaGallery
          markets={markets}
          loading={loading}
          available={available}
          onLoad={load}
          onDismiss={() => setGallery(false)}
        />
      )}
    </section>
  );
}
export type PickerTarget = { side: Side; replace?: string };
export function MarketPicker({
  target,
  markets,
  legs,
  blocked,
  loading,
  error,
  onPick,
  onDismiss,
}: {
  target: PickerTarget;
  markets: MarketInfo[];
  legs: DraftLeg[];
  blocked: Set<string>;
  loading: boolean;
  error: string | null;
  onPick: (side: Side, symbol: string) => void;
  onDismiss: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [side, setSide] = useState(target.side);
  const [page, setPage] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const matches = markets
    .filter(
      (m) =>
        (filter === "all" || m.assetClass === filter) &&
        (m.symbol + " " + m.name)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => Number(b.featured) - Number(a.featured));
  const visible = matches.slice(page * 8, page * 8 + 8);
  // Only show marks for tradable markets on the visible page.
  const marks = useMarks(
    visible
      .filter(
        (m) =>
          m.status === "active" &&
          !blocked.has(m.symbol) &&
          !legs.some((l) => l.symbol === m.symbol),
      )
      .map((m) => m.symbol),
  );
  return (
    <Dialog
      title={target.replace ? "Choose a market" : "Add a leg"}
      className="market-picker"
      onDismiss={onDismiss}
      tools={
        !target.replace && (
          <div className="market-sides" role="group" aria-label="Leg direction">
            {(["long", "short"] as const).map((s) => (
              <button
                aria-pressed={side === s}
                key={s}
                data-side={s}
                onClick={() => setSide(s)}
              >
                <SideLabel side={s} />
              </button>
            ))}
          </div>
        )
      }
    >
      <div className="picker-tools">
        <div className="market-search">
          <Icon name="search" />
          <input
            ref={search}
            autoFocus
            aria-label="Search markets"
            placeholder="Search symbol or market name"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          {query && (
            <button
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                setPage(0);
                search.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          )}
        </div>
        <div className="market-filters" role="group" aria-label="Asset class">
          {["all", "crypto", "equities", "commodities", "other"].map((c) => (
            <button
              key={c}
              aria-pressed={c === filter}
              onClick={() => {
                setFilter(c);
                setPage(0);
              }}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="market-columns" aria-hidden="true">
        <span>Market</span>
        <span>Mark price</span>
        <span>Max lev.</span>
      </div>
      <div className="market-results">
        {loading ? (
          <p className="picker-state" role="status">
            Loading Phoenix markets…
          </p>
        ) : error ? (
          <p className="picker-state" role="status">
            Market catalog unavailable. Reload to try again.
          </p>
        ) : !visible.length ? (
          <p className="picker-state" role="status">
            <Icon name="empty" />
            No markets match your search.
          </p>
        ) : (
          visible.map((m) => {
            const reason =
              m.status !== "active"
                ? "Unavailable"
                : blocked.has(m.symbol)
                  ? "Existing position"
                  : legs.some((l) => l.symbol === m.symbol)
                    ? "In this pair"
                    : "";
            return (
              <button
                className="marketrow"
                disabled={!!reason}
                key={m.symbol}
                onClick={() => onPick(side, m.symbol)}
              >
                <span className="market-identity">
                  <Logo market={m} symbol={m.symbol} />
                  <span>
                    <strong>{m.symbol}</strong>
                    <small>{m.name}</small>
                  </span>
                </span>
                <span className="marketquote">
                  {reason || usd(marks[m.symbol], true)}
                </span>
                <span
                  className="market-leverage"
                  aria-label={`Maximum leverage ${m.maxLeverage} times`}
                >
                  {m.maxLeverage}×
                </span>
              </button>
            );
          })
        )}
      </div>
      {!loading && !error && matches.length > 0 && (
        <div className="market-pages">
          <span>
            {page * 8 + 1}–{page * 8 + visible.length} of {matches.length}{" "}
            markets
          </span>
          {matches.length > 8 && (
            <div>
              <button
                aria-label="Previous page"
                disabled={!page}
                onClick={() => setPage((p) => p - 1)}
              >
                <Icon name="previous" />
              </button>
              <button
                aria-label="Next page"
                disabled={(page + 1) * 8 >= matches.length}
                onClick={() => setPage((p) => p + 1)}
              >
                <Icon name="forward" />
              </button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
