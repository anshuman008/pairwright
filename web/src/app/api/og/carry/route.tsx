// Share card for a cash-and-carry: /api/og/carry?asset=jitosol&usd=10[&short=0.16][&tx=<signature>]
// 1200×630 PNG for X / Telegram / Discord previews. Shows the carry's estimated
// APR (spot holding yield + 7-day short funding), 30 days of settled funding,
// and the position. With a `tx` that confirms on Solana and touched Phoenix,
// the card marks the carry as opened.
/* eslint-disable @next/next/no-img-element -- ImageResponse renders plain <img>, not next/image */
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { resolveCarryAsset, SPOT_MARKETS } from "@/lib/phoenix/carry-scanner";
import { loadFundingHistory, type FundingDay } from "@/lib/phoenix/funding-history";
import { confirmedPhoenixTx, isSignature } from "@/lib/phoenix/share";
import { JITOSOL_ICON, SPYX_ICON } from "./icons";
import { loadMarkets } from "@/lib/phoenix/markets";

const size = { width: 1200, height: 630 };
const c = {
  canvas: "#040405",
  panel: "#0a0b0d",
  border: "rgba(255,255,255,0.09)",
  text: "#f4f4f5",
  muted: "#a1a1aa",
  long: "#4ade80",
  short: "#f87171",
  mint: "#6ee7b7",
  pearl: "#e4e8e5",
};

const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
const money = (n: number) =>
  "$" + (n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : n >= 1 ? n.toFixed(2) : n.toPrecision(2));

function Logo({ size = 46 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64">
      <defs>
        <linearGradient id="bg" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#171A1D" />
          <stop offset="0.52" stopColor="#0B0C0E" />
          <stop offset="1" stopColor="#050608" />
        </linearGradient>
        <linearGradient id="a" x1="16" y1="15" x2="34" y2="43" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#D4D8D6" />
        </linearGradient>
        <linearGradient id="b" x1="30" y1="21" x2="48" y2="49" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#B8C2BC" />
          <stop offset="1" stopColor="#71777A" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#bg)" />
      <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.25" fill="none" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1.5" />
      <path d="M25.5 16H36.5L24.5 41H13.5L25.5 16Z" fill="url(#a)" />
      <path d="M39.5 23H50.5L38.5 48H27.5L39.5 23Z" fill="url(#b)" />
      <circle cx="32" cy="32" r="2.7" fill="#6EE7B7" />
    </svg>
  );
}

/** Daily settled funding, annualized: bars above zero pay the short. */
function FundingBars({ days, width, height }: { days: FundingDay[]; width: number; height: number }) {
  const values = days.map((d) => d[1]);
  const top = Math.max(...values, 0);
  const bottom = Math.min(...values, 0);
  const span = top - bottom || 1;
  const zero = (top / span) * height;
  const slot = width / Math.max(days.length, 1);
  const bar = Math.max(3, slot * 0.62);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <path d={`M0 ${zero.toFixed(1)} H${width}`} stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1.5" />
      {days.map((d, i) => {
        const h = Math.max(2, (Math.abs(d[1]) / span) * height);
        const x = i * slot + (slot - bar) / 2;
        const y = d[1] >= 0 ? zero - h : zero;
        return (
          <rect
            key={d[0]}
            x={x.toFixed(1)}
            y={y.toFixed(1)}
            width={bar.toFixed(1)}
            height={h.toFixed(1)}
            rx="2"
            fill={d[1] >= 0 ? c.long : c.short}
            fillOpacity={i >= days.length - 7 ? 1 : 0.55}
          />
        );
      })}
    </svg>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
      <span style={{ fontSize: 18, color: c.muted }}>{label}</span>
      <span style={{ fontSize: 30, color: tone ?? c.text }}>{value}</span>
    </div>
  );
}

function Badge() {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 16px",
        borderRadius: 999,
        border: "1px solid rgba(110,231,183,0.35)",
        background: "rgba(110,231,183,0.08)",
        color: c.mint,
        fontSize: 19,
      }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c.mint} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
      Opened on Solana mainnet
    </div>
  );
}

function Chip({ children, tone }: { children: React.ReactNode; tone: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        padding: "9px 16px",
        borderRadius: 12,
        border: `1px solid ${c.border}`,
        background: c.panel,
        fontSize: 21,
        color: tone,
      }}
    >
      {children}
    </div>
  );
}

/** Phoenix market logo (SVG) as a data URI, or null; a missing logo must not break the card. */
async function marketLogo(uri: string | null | undefined): Promise<string | null> {
  if (!uri?.startsWith("https://")) return null;
  try {
    const res = await fetch(uri, { signal: AbortSignal.timeout(3000) });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("svg")) return null;
    const svg = await res.text();
    return svg.length < 200_000 ? `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` : null;
  } catch {
    return null;
  }
}

async function jitoApy(): Promise<number | null> {
  try {
    const res = await fetch("https://kobe.mainnet.jito.network/api/v1/stake_pool_stats", { signal: AbortSignal.timeout(4000) });
    const d = await res.json();
    return d.apy?.length ? Number(d.apy[d.apy.length - 1].data) : null;
  } catch {
    return null;
  }
}

async function fundingApr(origin: string, perp: string): Promise<number | null> {
  try {
    const res = await fetch(`${origin}/api/funding/summary`, { signal: AbortSignal.timeout(6000) });
    const daily = (await res.json())?.markets?.[perp]?.daily7d;
    return typeof daily === "number" ? daily * 365 : null;
  } catch {
    return null;
  }
}

const headers = { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" };

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const asset = resolveCarryAsset(url.searchParams.get("asset") ?? "jitosol") ?? resolveCarryAsset("jitosol")!;
  const usd = Number(url.searchParams.get("usd"));
  const shortUnits = Number(url.searchParams.get("short"));
  const tx = url.searchParams.get("tx");

  const preset = asset.id === "jitosol" ? JITOSOL_ICON : asset.id === "spyx" ? SPYX_ICON : null;
  // The spot's own Phoenix market (e.g. NVDA for NVDAx) supplies its logo when there's no preset icon.
  const spotPerp = SPOT_MARKETS.find((m) => m.spotMint === asset.spotMint)?.perp ?? asset.perp;
  const logos = loadMarkets()
    .then((ms) => new Map(ms.map((m) => [m.symbol, m.logoUri])))
    .catch(() => new Map<string, string | null>());
  const [opened, funding, staking, history, spotLogo, hedgeLogo] = await Promise.all([
    isSignature(tx) ? confirmedPhoenixTx(tx) : Promise.resolve(false),
    fundingApr(url.origin, asset.perp),
    asset.holdYield === "staking" ? jitoApy() : Promise.resolve(null),
    loadFundingHistory(asset.perp)
      .then((h) => h.days)
      .catch((): FundingDay[] => []),
    preset ? Promise.resolve(null) : logos.then((l) => marketLogo(l.get(spotPerp))),
    logos.then((l) => marketLogo(l.get(asset.perp))),
  ]);
  // Same basis as the app: staking APY as a simple annual rate, plus 7-day realized funding.
  const hold = staking != null ? 365 * Math.expm1(Math.log1p(staking) / 365) : 0;
  const total = funding != null ? funding + hold : null;
  const positiveDays = history.filter((d) => d[1] > 0).length;
  const sized = usd > 0 && usd < 1e9;
  const perMonth = total != null ? (1000 * total) / 12 : null;
  const spotIcon = preset ?? spotLogo;
  // Show the hedge perp's logo too when it differs from the spot's own artwork (JitoSOL + SOL, COINx + BTC).
  const hedgeIcon = preset || spotPerp !== asset.perp ? hedgeLogo : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          backgroundColor: c.canvas,
          backgroundImage:
            "radial-gradient(circle at 18% 58%, rgba(110,231,183,0.13) 0%, rgba(4,4,5,0) 38%), radial-gradient(circle at 100% 0%, rgba(216,226,218,0.08) 0%, rgba(4,4,5,0) 34%)",
          color: c.text,
          padding: "40px 56px 36px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <Logo />
            <span style={{ fontSize: 30, letterSpacing: -0.5 }}>Pairwright</span>
          </div>
          {opened ? <Badge /> : <span style={{ fontSize: 18, color: c.muted, letterSpacing: 2 }}>CASH & CARRY · SOLANA</span>}
        </div>

        <div style={{ display: "flex", marginTop: 26, gap: 34 }}>
          <div style={{ display: "flex", flexDirection: "column", width: 560 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              {(spotIcon || hedgeIcon) && (
                <div style={{ display: "flex", alignItems: "center" }}>
                  {spotIcon && <img src={spotIcon} alt="" width={46} height={46} style={{ borderRadius: 23 }} />}
                  {hedgeIcon && (
                    <img
                      src={hedgeIcon}
                      alt=""
                      width={46}
                      height={46}
                      style={{ borderRadius: 23, marginLeft: spotIcon ? -14 : 0, border: `3px solid ${c.canvas}` }}
                    />
                  )}
                </div>
              )}
              <span style={{ fontSize: 40, letterSpacing: -1 }}>
                {asset.label} {preset || spotPerp === asset.perp ? "carry" : "hedge"}
              </span>
              <span style={{ fontSize: 24, color: c.muted, marginTop: 6 }}>· {asset.perp} short</span>
            </div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 16, marginTop: 10 }}>
              <span style={{ fontSize: 132, lineHeight: 1, letterSpacing: -5, color: c.mint }}>
                {total != null ? pct(total) : "—"}
              </span>
              <span style={{ fontSize: 24, color: c.muted, marginBottom: 18 }}>est. APR</span>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 18, flexWrap: "wrap" }}>
              {staking != null && <Chip tone={c.pearl}>{pct(hold)} staking</Chip>}
              {funding != null && (
                <Chip tone={funding >= 0 ? c.long : c.short}>
                  {pct(funding)} {asset.perp} short funding · 7d
                </Chip>
              )}
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              padding: "18px 22px 14px",
              borderRadius: 18,
              border: `1px solid ${c.border}`,
              background: c.panel,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span style={{ fontSize: 18, color: c.muted }}>{asset.perp} funding to shorts · 30D</span>
              {history.length > 0 && (
                <span style={{ fontSize: 18, color: c.muted }}>
                  {positiveDays}/{history.length} days paid
                </span>
              )}
            </div>
            <div style={{ display: "flex", marginTop: 16 }}>
              {history.length > 1 ? (
                <FundingBars days={history} width={440} height={196} />
              ) : (
                <span style={{ fontSize: 22, color: c.muted, height: 196 }}>Funding history unavailable</span>
              )}
            </div>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            marginTop: 26,
            padding: "18px 24px",
            borderRadius: 16,
            border: `1px solid ${c.border}`,
            background: c.panel,
          }}
        >
          <Stat label="Spot in wallet" value={sized ? `${money(usd)} ${asset.label}` : asset.label} />
          <Stat
            label="Short on Phoenix"
            value={shortUnits > 0 ? `${+shortUnits.toFixed(4)} ${asset.perp}` : `${asset.perp} perp`}
            tone={c.short}
          />
          <Stat label="Est. on $1,000 / month" value={perMonth != null ? money(perMonth) : "—"} tone={c.mint} />
          <Stat label="Legs" value="2 · 1 signature" />
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginTop: "auto",
            paddingTop: 16,
            borderTop: `1px solid ${c.border}`,
            fontSize: 21,
          }}
        >
          <span style={{ color: c.muted }}>
            {opened
              ? `Tx ${tx!.slice(0, 4)}…${tx!.slice(-4)} · spot and short settled in one transaction`
              : "Spot in the wallet, short on Phoenix. Both legs in one transaction."}
          </span>
          <span style={{ color: c.text }}>app.pairwright.xyz</span>
        </div>
      </div>
    ),
    { ...size, headers },
  );
}
