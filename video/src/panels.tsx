import React from "react";
import {
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
} from "remotion";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const ramp = (n: number, a: number, b: number) =>
  interpolate(n, [a, b], [0, 1], clamp);
const ease = (n: number, start: number) =>
  spring({
    frame: Math.max(n - start, 0),
    fps: 30,
    config: { damping: 22, stiffness: 95 },
  });
const Pill = ({ short = false }: { short?: boolean }) => (
  <span className={"pill " + (short ? "red" : "green")}>
    {short ? "↘ Short" : "↗ Long"}
  </span>
);
function Header({ label, title }: { label: string; title: string }) {
  return (
    <>
      <div className="tag">{label}</div>
      <div className="panelTitle">{title}</div>
    </>
  );
}
function Leg({ name, short = false }: { name: string; short?: boolean }) {
  return (
    <div className="line well">
      <span>{name}</span>
      <Pill short={short} />
    </div>
  );
}
const rows = (items: [string, string][]) =>
  items.map(([a, b]) => (
    <div className="row line" key={a}>
      <span>{a}</span>
      <span className="sub">{b}</span>
    </div>
  ));
function Mark() {
  const f = useCurrentFrame();
  return (
    <div
      className="markfield"
      style={{
        height: 705,
        display: "grid",
        placeItems: "center",
        overflow: "hidden",
      }}
    >
      <svg
        viewBox="110 50 670 505"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
        }}
      >
        <defs>
          <linearGradient
            id="metal"
            x1="0"
            y1="0"
            x2="1"
            y2=".8"
            gradientUnits="objectBoundingBox"
          >
            <stop stopColor="#eff3f8" />
            <stop offset=".48" stopColor="#c6affb" />
            <stop offset="1" stopColor="#7398db" />
          </linearGradient>
        </defs>
        {[190, 236].map((r) => (
          <circle
            key={r}
            cx="445"
            cy="305"
            r={r}
            fill="none"
            stroke="#94abd344"
            strokeDasharray={r === 236 ? "2 11" : undefined}
          />
        ))}
        <g
          transform={"rotate(" + f * 0.08 + " 445 305)"}
          stroke="#bfa7f8"
          fill="none"
        >
          <circle
            cx="445"
            cy="305"
            r="219"
            strokeWidth="1.3"
            strokeDasharray="105 583"
          />
          <circle
            cx="445"
            cy="305"
            r="237"
            strokeWidth="4"
            strokeDasharray="3 369"
          />
        </g>
        <g stroke="#8399af55" strokeDasharray="6 9">
          <path d="M35 305h820M445 18v575" />
        </g>
        <g fill="url(#metal)" transform="translate(220 104) scale(12)">
          <path
            transform={"translate(" + (1 - ease(f, -1)) * -6 + " 0)"}
            d="M6 22 15.2 9.5h6.6L12.6 22z"
          />
          <path
            transform={"translate(" + (1 - ease(f, 3)) * 6 + " 0)"}
            d="m14 26 9.2-12.5h6.6L20.6 26z"
          />
        </g>
      </svg>
      <div
        className="micro"
        style={{ position: "absolute", bottom: 8, left: 50 }}
      >
        PHOENIX PERPS × JUPITER
      </div>
    </div>
  );
}
function Risk({ manual = false }: { manual?: boolean }) {
  const f = useCurrentFrame();
  const ready = f > 38,
    missed = f > 72;
  return (
    <>
      <Header
        label="Separate orders"
        title={manual ? "Manual execution" : "Execution status"}
      />
      {["SOL perp", "BTC perp"].map((name, i) => (
        <div
          key={name}
          className="row line"
          style={{
            background:
              !manual && !i && f >= 72 && f < 120
                ? "rgba(255,157,159," +
                  0.1 * (1 + Math.cos((f - 72) * 0.14)) +
                  ")"
                : undefined,
          }}
        >
          <div>
            <Pill short={!!i} />
            <div style={{ marginTop: 12 }}>{name}</div>
          </div>
          <span className={manual ? "sub" : i ? "red" : "green"}>
            {manual
              ? "Size in USD"
              : i
                ? missed
                  ? "×  Missed"
                  : "Pending"
                : ready
                  ? "✓  Filled"
                  : "Submitted"}
          </span>
        </div>
      ))}
      <div
        className="well"
        style={{
          color: manual ? "var(--sub)" : "var(--red)",
          background: !manual && missed ? "#322024" : "var(--inset)",
          marginTop: 22,
          opacity: manual ? 1 : ramp(f, 70, 80),
        }}
      >
        {manual
          ? "Size and submit each ticket separately."
          : "Leg risk  /  Unhedged long exposure"}
      </div>
    </>
  );
}
function Atomic({ insight = false }: { insight?: boolean }) {
  const f = useCurrentFrame();
  const names = insight
    ? ["Jupiter spot swap", "Phoenix perp orders"]
    : ["NVDA", "AMD", "TSM", "QQQ"];
  return (
    <>
      <Header
        label="Wallet transaction"
        title={insight ? "Atomic Solana transaction" : "AI chips vs Nasdaq"}
      />
      <div
        className="flow"
        style={{
          border: "1px dashed #98bdff88",
          padding: 16,
          borderRadius: 18,
        }}
      >
        {names.map((x, i) => (
          <div
            key={x}
            style={{
              transform:
                "translateX(" +
                (1 - ease(f, 8 + i * 10)) * -(42 + i * 3) +
                "px)",
              opacity: 0.24 + 0.76 * ease(f, 8 + i * 10),
            }}
          >
            <Leg name={x} short={insight ? i === 1 : i === 3} />
          </div>
        ))}
      </div>
      <div
        className="status"
        style={{ opacity: 0.35 + 0.65 * ramp(f, 50, 72) }}
      >
        {insight
          ? "One signature  ·  All-or-nothing execution"
          : "4 legs  ·  796 bytes  ·  1 signature"}
      </div>
      {insight && (
        <div className="note" style={{ marginTop: 18 }}>
          Phoenix IOC orders require the full size to fill.
        </div>
      )}
    </>
  );
}
function Pairs() {
  const f = useCurrentFrame();
  const p = ramp(f, 8, 117);
  return (
    <>
      <Header label="Basket ticket  /  USD sizing" title="AI chips vs Nasdaq" />
      <div className="line row">
        <Pill />
        <span>NVDA　 AMD　 TSM</span>
      </div>
      <div className="line row">
        <Pill short />
        <span>QQQ</span>
      </div>
      <div className="well gridbg" style={{ marginTop: 23 }}>
        <div className="micro">BASKET / QQQ　·　ILLUSTRATIVE RATIO</div>
        <svg viewBox="0 0 680 148" width="100%" height="158">
          <path
            d="M0 119 L22 115 36 122 53 100 64 106 91 84 116 91 138 64 157 76 186 65 201 84 222 81 241 99 262 92 286 98 306 71 319 79 341 63 361 68 385 50 401 53 424 37 442 46 468 36 489 57 509 52 523 63 549 46 566 48 582 29 601 38 625 22 643 28 661 13 680 17"
            pathLength="1"
            strokeDasharray="1"
            strokeDashoffset={1 - p}
            fill="none"
            stroke="#98BDFF"
            strokeWidth="4"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </>
  );
}
function Carry({ cross = false }: { cross?: boolean }) {
  const f = useCurrentFrame();
  const more = cross && f > 240;
  return (
    <>
      <Header
        label={cross ? "Spot with any hedge" : "Cash & carry"}
        title={cross ? "Cross-asset hedge" : "Matched exposure"}
      />
      {[
        [more ? "AAPLx" : cross ? "COINx" : "NVDAx", "Jupiter spot"],
        [more ? "SPY" : cross ? "BTC" : "NVDA", "Phoenix perp"],
      ].map(([x, y], i) => (
        <div
          key={y}
          className="row line"
          style={{
            transform:
              "translateY(" +
              (i ? 1 : -1) * (1 - ease(f, 6 + i * 12)) * 22 +
              "px)",
          }}
        >
          <div>
            <div className="micro">{y.toUpperCase()}</div>
            <div className="symbol">{x}</div>
          </div>
          <Pill short={!!i} />
        </div>
      ))}
      <div
        className="status"
        style={{
          opacity: ramp(f, 28, 55),
          transform: "translateY(" + (1 - ease(f, 30)) * 12 + "px)",
        }}
      >
        {cross
          ? "Spot leg  ·  No long perp funding"
          : "One transaction  ·  Swap + short"}
      </div>
    </>
  );
}
function Scanner() {
  const f = useCurrentFrame();
  const progress = ease(f, 19);
  return (
    <>
      <Header
        label="Carry scanner  /  Live · Dec 7 · $1,000"
        title="Net APR at quoted size"
      />
      <div className="line micro" style={{ marginBottom: 10 }}>
        <span>SPOT / PERP</span>
        <span>NET APR ↓</span>
      </div>
      <div style={{ height: 246, position: "relative" }}>
        {[
          ["VVV", "39.65%"],
          ["CRCLx", "12.2%"],
          ["NVDAx", "11.1%"],
        ].map(([x, y], i) => (
          <div
            className="line well"
            key={x}
            style={{
              position: "absolute",
              width: "100%",
              height: 72,
              top: (i + (2 - i * 2) * (1 - progress)) * 82,
              opacity:
                i === 1
                  ? 1
                  : Math.min(1, Math.max(0, Math.abs(progress - 0.5) * 4 - 1)),
              background: "#151f2a",
            }}
          >
            <span>{x}</span>
            <span style={{ color: "var(--blue)" }}>{y}</span>
          </div>
        ))}
      </div>
      <div className="note">
        Net of round-trip costs · 30-day hold · 7-day settled funding
      </div>
    </>
  );
}
function Health({ split = false }: { split?: boolean }) {
  const f = useCurrentFrame();
  const p = split ? 0 : ramp(f, 67, 150);
  const pct = Math.round(9 + p * 26);
  return (
    <>
      <Header
        label="Hedge Health"
        title={split ? "Separate collateral" : "Rebalance margin"}
      />
      {split ? (
        <>
          <div className="row line">
            <span>Wallet spot</span>
            <Pill />
          </div>
          <div className="row line">
            <span>Phoenix collateral account</span>
            <Pill short />
          </div>
          <div
            className="well"
            style={{ marginTop: 20, background: "#2B241B", color: "#F4C477" }}
          >
            Warn below 30% distance
          </div>
          <div className="note" style={{ marginTop: 12 }}>
            Block below 15% distance
          </div>
        </>
      ) : (
        <>
          <div className="line" style={{ alignItems: "end" }}>
            <div
              className="number"
              style={{
                color:
                  pct < 15
                    ? "var(--red)"
                    : pct < 30
                      ? "var(--amber)"
                      : "var(--green)",
              }}
            >
              {pct}%
            </div>
            <div className="micro">LIQUIDATION BUFFER</div>
          </div>
          <div
            style={{
              height: 16,
              borderRadius: 8,
              margin: "18px 0 28px",
              background:
                "linear-gradient(to right,#ff9d9f 0 37.5%,#f4c477 37.5% 75%,#79dfb0 75%)",
              position: "relative",
            }}
          >
            <i
              style={{
                position: "absolute",
                left: pct * 2.5 + "%",
                height: 32,
                top: -8,
                width: 6,
                background: "white",
                outline: "3px solid #11171e",
              }}
            />
          </div>
          {[
            "Sell a fraction of spot",
            "Buy back the same fraction of the short",
            "Deposit USDC into Phoenix",
          ].map((x, i) => (
            <div
              key={x}
              className="row"
              style={{
                fontSize: 28,
                opacity: 0.18 + 0.82 * ease(f, 35 + i * 24),
                transform:
                  "translateX(" + (1 - ease(f, 35 + i * 24)) * 18 + "px)",
                color: f > 35 + i * 24 ? "var(--text)" : "var(--sub)",
              }}
            >
              <span className="blue">{f > 35 + i * 24 ? "✓" : "·"}</span>　{x}
            </div>
          ))}
          <div
            className="status"
            style={{ opacity: 0.25 + 0.75 * ramp(f, 105, 135) }}
          >
            One transaction · Hedge stays neutral
          </div>
        </>
      )}
    </>
  );
}
function Ledger() {
  return (
    <>
      <Header label="Mainnet execution" title="Transaction record" />
      {rows([
        ["NVDAx carry open", "$5  ·  684 B"],
        ["NVDAx carry close", "Completed"],
        ["Round-trip cost", "$0.0056"],
        ["Network fees", "0.0016 SOL"],
      ])}
      <div className="well" style={{ marginTop: 19 }}>
        <div className="line">
          <span>JitoSOL / SOL rebalance</span>
          <span className="blue">994 B</span>
        </div>
        <div className="note" style={{ marginTop: 10 }}>
          Sold 40% of spot · Bought back 0.04 SOL
          <br />
          Deposited $2.47 into Phoenix
        </div>
      </div>
    </>
  );
}
function Funding() {
  const f = useCurrentFrame();
  return (
    <>
      <Header label="MSTR  /  Funding APR" title="Estimate vs settled" />
      {[
        ["Next-hour estimate", "161%", 1],
        ["Realized week", "2.5%", 2.5 / 161],
      ].map(([a, b, n], i) => (
        <div className="row" key={a}>
          <div className="line">
            <span>{a}</span>
            <span className={i ? "blue" : "amber"} style={{ fontSize: 55 }}>
              {b}
            </span>
          </div>
          <div style={{ height: 14, background: "#25303d", marginTop: 14 }}>
            <div
              style={{
                height: "100%",
                background: i ? "var(--blue)" : "var(--amber)",
                width: 100 * Number(n) * ease(f, 9 + i * 20) + "%",
              }}
            />
          </div>
        </div>
      ))}
    </>
  );
}
export function Panel({ view }: { view: string }) {
  const f = useCurrentFrame();
  if (view === "hook" || view === "end") return <Mark />;
  if (view === "business")
    return (
      <div className="business">
        <div className="tag">Phoenix Flight builder</div>
        <div
          style={{
            font: "500 184px/1.16 Geist",
            letterSpacing: -13,
            color: "var(--blue)",
          }}
        >
          2 bps
        </div>
        <div className="rule" />
        <div>On each routed fill</div>
      </div>
    );
  const content = (() => {
    switch (view) {
      case "risk":
      case "manual":
        return <Risk manual={view === "manual"} />;
      case "insight":
      case "atomic":
        return <Atomic insight={view === "insight"} />;
      case "pairs":
        return <Pairs />;
      case "cross":
      case "carry":
        return <Carry cross={view === "cross"} />;
      case "scanner":
        return <Scanner />;
      case "health":
      case "split":
        return <Health split={view === "split"} />;
      case "funding":
        return <Funding />;
      case "proof":
        return <Ledger />;
      case "endproof":
        return (
          <>
            <Header label="Mainnet receipt" title="$5 NVDAx carry" />
            <div className="rule" />
            <div className="micro">ROUND-TRIP COST</div>
            <div className="number" style={{ margin: "18px 0" }}>
              $0.0056
            </div>
            <div className="note">+ 0.0016 SOL in network fees</div>
            <div className="rule" />
            <div>Built on Phoenix · Jupiter</div>
          </>
        );

      case "road":
        return (
          <>
            <Header label="Development roadmap" title="Margin management" />
            {[
              ["Built", "Web Push margin alerts"],
              ["Planned", "Auto-rebalancing keeper"],
              ["Planned", "Turnkey / Privy policy wallets"],
              ["Planned", "More venues"],
            ].map(([s, x], i) => (
              <div
                key={x}
                className="row line"
                style={{ opacity: 0.5 + 0.5 * ease(f, 5 + i * 18) }}
              >
                <span>{x}</span>
                <span className={i ? "micro" : "green"}>{s}</span>
              </div>
            ))}
          </>
        );
      default:
        throw Error("Unknown view " + view);
    }
  })();
  return <div className="card">{content}</div>;
}
export function Capture() {
  const f = useCurrentFrame();
  return (
    <div style={{ position: "absolute", inset: "150px 90px 140px" }}>
      <div className="tag">Product　/　Carry scanner</div>
      <h1 style={{ fontSize: 66, margin: "10px 0" }}>
        See the cost before you open.
      </h1>
      <p style={{ maxWidth: "none" }}>
        The scanner shows round-trip cost and days to break even.
      </p>
      <div
        style={{
          marginTop: 27,
          height: 532,
          border: "2px solid #435163",
          borderRadius: 20,
          overflow: "hidden",
          background: "#101115",
        }}
      >
        <Img
          src={staticFile("scanner.png")}
          style={{
            width: 2170,
            maxWidth: "none",
            transformOrigin: "30% 0%",
            transform:
              "translate(-383px,-305px) scale(" +
              (1 + 0.035 * ramp(f, 0, 120)) +
              ")",
          }}
        />
      </div>
    </div>
  );
}
