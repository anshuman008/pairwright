"use client";
import { useState } from "react";
import { useMarks } from "@/hooks/use-phoenix";
import type { MarketInfo } from "@/lib/phoenix/markets";
import type { Side } from "@/lib/phoenix/pair";
import { Dialog, Logo, SideLabel, usd, type DraftLeg } from "./shared";

const ideas = [
  [
    "Network activity",
    "SOL",
    "ETH",
    "Solana activity vs. Ethereum.",
    "Solana activity could support SOL more than Ethereum activity supports ETH.",
  ],
  [
    "Industrial metals",
    "COPPER",
    "GOLD",
    "Industrial demand vs. gold demand.",
    "Copper could lead gold if industrial demand strengthens relative to demand for reserves.",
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
    "Precious metals",
    "SILVER",
    "GOLD",
    "",
    "Silver’s industrial exposure could give it an edge over gold in a manufacturing recovery.",
  ],
  [
    "AI infrastructure",
    "NVDA MSFT",
    "AMD INTC",
    "",
    "Pair NVIDIA and Microsoft’s accelerator and cloud exposure against a competing chipmaker portfolio.",
  ],
];
export function Ideas({
  markets,
  onLoad,
}: {
  markets: Record<string, MarketInfo>;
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
        amount: String(500 / symbols.length),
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
        <h2 className="sectiontitle">Pair ideas</h2>
        <button className="all" onClick={() => setGallery(true)}>
          View all 10 →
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
            <span className="ident">
              {[idea[1], idea[2]].map((s) => (
                <Logo key={s} market={markets[s]} symbol={s} />
              ))}
            </span>
            <strong>
              {idea[1]} / {idea[2]}
            </strong>
            <span className="cardcopy">{idea[3] || idea[4]}</span>
            <span className="ideafoot">
              <span>Load pair</span> ↗
            </span>
          </button>
        ))}
      </div>
      {gallery && (
        <Dialog title="Pair ideas" onDismiss={() => setGallery(false)}>
          <div className="gallery">
            {ideas.map((idea) => (
              <button
                className="galleryrow"
                key={idea[0]}
                disabled={!available(idea)}
                onClick={() => load(idea)}
              >
                <strong>{idea[0]}</strong>
                <span className="idea-sides">
                  {(["long", "short"] as const).map((side, i) => (
                    <span key={side}>
                      <SideLabel side={side} />{" "}
                      {idea[i + 1].replaceAll(" ", " + ")}
                    </span>
                  ))}
                </span>
                <span className="muted">{idea[4]}</span>
                <span className="all">
                  {available(idea) ? "Load pair ↗" : "Market unavailable"}
                </span>
              </button>
            ))}
          </div>
        </Dialog>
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
  // Only subscribe to tradable markets on the visible page.
  const marks = useMarks(
    visible
      .filter(
        (m) =>
          m.status === "active" &&
          !blocked.has(m.symbol) &&
          !legs.some((l) => l.symbol === m.symbol),
      )
      .map((m) => m.symbol),
    30000,
  );
  return (
    <Dialog
      title={target.replace ? "Choose a market" : "Add a leg"}
      onDismiss={onDismiss}
    >
      {!target.replace && (
        <div className="switcher">
          {(["long", "short"] as const).map((s) => (
            <button
              aria-pressed={side === s}
              key={s}
              onClick={() => setSide(s)}
            >
              <SideLabel side={s} />
            </button>
          ))}
        </div>
      )}
      <label className="search">
        <span aria-hidden="true">⌕</span>
        <input
          autoFocus
          aria-label="Search markets"
          placeholder="Search symbol or market name"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
      </label>
      <div className="filters">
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
      {loading ? (
        <p>Loading Phoenix markets…</p>
      ) : error ? (
        <p>Market catalog unavailable. Reload to try again.</p>
      ) : !visible.length ? (
        <p>No markets match your search.</p>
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
              <Logo market={m} symbol={m.symbol} />
              <span>
                <strong>{m.symbol}</strong>
                <small>{m.name}</small>
              </span>
              <span className="marketquote">
                {reason || usd(marks[m.symbol], true)}
                <small>{m.maxLeverage}× max</small>
              </span>
            </button>
          );
        })
      )}
      {matches.length > 8 && (
        <div className="pagination between">
          <button disabled={!page} onClick={() => setPage((p) => p - 1)}>
            ← Previous
          </button>
          <span>
            {page + 1} / {Math.ceil(matches.length / 8)}
          </span>
          <button
            disabled={(page + 1) * 8 >= matches.length}
            onClick={() => setPage((p) => p + 1)}
          >
            Next →
          </button>
        </div>
      )}
    </Dialog>
  );
}
