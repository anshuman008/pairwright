// Share card for a pair link: /api/og/pair?legs=NVDA:long:500,AMD:short:500[&tx=<signature>]
// Rendered as a 1200×630 PNG for X / Telegram / Discord link previews, in the
// terminal's obsidian theme. With a `tx` that confirms on Solana and touched
// Phoenix, the card shows the pair as opened; otherwise it is a plain pair card.
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { loadHistory } from "@/lib/phoenix/history";
import {
  correlation,
  decodeLegs,
  hedgeBeta,
  observations,
  ratioZ,
  type Sample,
  type StatLeg,
} from "@/lib/phoenix/pair-stats";
import { confirmedPhoenixTx, isSignature } from "@/lib/phoenix/share";

const size = { width: 1200, height: 630 };
const c = {
  canvas: "#040405",
  panel: "#0a0b0d",
  inset: "#101215",
  border: "rgba(255,255,255,0.09)",
  text: "#f4f4f5",
  muted: "#a1a1aa",
  long: "#4ade80",
  short: "#f87171",
  mint: "#6ee7b7",
};

const money = (n: number) =>
  "$" + (n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : n.toFixed(n % 1 ? 2 : 0));
const signed = (n: number, digits = 2) => (n >= 0 ? "+" : "") + n.toFixed(digits);

/** The Pairwright mark (same artwork as app/icon.svg). */
function Logo({ size = 48 }: { size?: number }) {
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

function Arrow({ up, color }: { up: boolean; color: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      {up ? <path d="M3 17l6-6 4 4 8-8M15 7h6v6" /> : <path d="M3 7l6 6 4-4 8 8M15 17h6v-6" />}
    </svg>
  );
}

function Spark({ samples, width, height }: { samples: Sample[]; width: number; height: number }) {
  const values = samples.map((s) => s.value);
  const z = ratioZ(samples);
  const lo = Math.min(...values, ...(z ? [z.lower] : []));
  const hi = Math.max(...values, ...(z ? [z.upper] : []));
  const span = hi - lo || 1;
  const y = (v: number) => height - 8 - ((v - lo) / span) * (height - 16);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * width, y(v)]);
  const line = pts.map(([x, py], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${py.toFixed(1)}`).join(" ");
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const guide = (v: number, dash: string, opacity: number) => (
    <path d={`M0 ${y(v).toFixed(1)} H${width}`} stroke="#FFFFFF" strokeOpacity={opacity} strokeWidth="1.5" strokeDasharray={dash} />
  );
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <defs>
        <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="rgba(244,244,245,0.16)" />
          <stop offset="1" stopColor="rgba(244,244,245,0)" />
        </linearGradient>
      </defs>
      {z && guide(z.upper, "3 6", 0.28)}
      {z && guide(z.mean, "8 6", 0.4)}
      {z && guide(z.lower, "3 6", 0.28)}
      <path d={area} fill="url(#fill)" />
      <path d={line} fill="none" stroke={c.text} strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

function Leg({ leg }: { leg: StatLeg }) {
  const long = leg.side === "long";
  const tone = long ? c.long : c.short;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 16px",
        borderRadius: 12,
        border: `1px solid ${c.border}`,
        background: c.panel,
      }}
    >
      <Arrow up={long} color={tone} />
      <span style={{ fontSize: 20, color: tone }}>{long ? "Long" : "Short"}</span>
      <span style={{ fontSize: 26, color: c.text, marginLeft: 4 }}>{leg.symbol}</span>
      <span style={{ fontSize: 21, color: c.muted }}>{money(Number(leg.amount))}</span>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
      <span style={{ fontSize: 19, color: c.muted }}>{label}</span>
      <span style={{ fontSize: 34, color: c.text }}>{value}</span>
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

function Frame({ right, footer, children }: { right: React.ReactNode; footer: string; children: React.ReactNode }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: c.canvas,
        backgroundImage: "radial-gradient(circle at 100% 0%, rgba(216,226,218,0.09) 0%, rgba(4,4,5,0) 34%)",
        color: c.text,
        padding: "42px 56px 38px",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Logo />
          <span style={{ fontSize: 30, letterSpacing: -0.5 }}>Pairwright</span>
        </div>
        {right}
      </div>
      {children}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: "auto",
          paddingTop: 18,
          borderTop: `1px solid ${c.border}`,
          fontSize: 21,
        }}
      >
        <span style={{ color: c.muted }}>{footer}</span>
        <span style={{ color: c.text }}>app.pairwright.xyz</span>
      </div>
    </div>
  );
}

const muted = (text: string) => <span style={{ fontSize: 18, color: c.muted, letterSpacing: 2 }}>{text}</span>;
const headers = { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" };

export async function GET(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  const legs = decodeLegs(params.get("legs"));
  if (!legs) {
    return new ImageResponse(
      (
        <Frame right={muted("PHOENIX PERPS · SOLANA")} footer="Every leg in one Solana transaction. All fill, or none do.">
          <div style={{ display: "flex", flexDirection: "column", marginTop: 92, gap: 22 }}>
            <span style={{ fontSize: 78, lineHeight: 1.04, letterSpacing: -2 }}>Hedged trades on Solana.</span>
            <span style={{ fontSize: 32, color: c.muted }}>Pairs, baskets and cash-and-carry in one signature.</span>
          </div>
        </Frame>
      ),
      { ...size, headers },
    );
  }

  const tx = params.get("tx");
  const [opened, samples] = await Promise.all([
    isSignature(tx) ? confirmedPhoenixTx(tx) : Promise.resolve(false),
    loadHistory(legs.map((l) => l.symbol), "30D")
      .then((points) => observations(legs, points))
      // Render the card without history rather than failing the preview.
      .catch((): Sample[] => []),
  ]);
  const first = samples[0];
  const last = samples.at(-1);
  const change = first && last ? (last.value / first.value - 1) * 100 : null;
  const beta = hedgeBeta(samples);
  const corr = correlation(samples).value;
  const z = ratioZ(samples);
  const names = (side: "long" | "short") => legs.filter((l) => l.side === side).map((l) => l.symbol).join(" + ");
  const title = `${names("long")} / ${names("short")}`;
  const footer = opened
    ? `Tx ${tx!.slice(0, 4)}…${tx!.slice(-4)} · every leg filled in one transaction`
    : "Every leg in one Solana transaction. All fill, or none do.";

  return new ImageResponse(
    (
      <Frame right={opened ? <Badge /> : muted("PHOENIX PERPS · SOLANA")} footer={footer}>
        <div style={{ display: "flex", marginTop: 30, gap: 34 }}>
          <div style={{ display: "flex", flexDirection: "column", width: 540, gap: 22, paddingTop: 6 }}>
            <span style={{ fontSize: title.length > 20 ? 38 : title.length > 12 ? 52 : 70, lineHeight: 1.04, letterSpacing: -2 }}>{title}</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              {legs.map((l) => (
                <Leg key={l.symbol} leg={l} />
              ))}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              padding: "18px 22px 16px",
              borderRadius: 18,
              border: `1px solid ${c.border}`,
              background: c.panel,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span style={{ fontSize: 18, color: c.muted }}>
                {legs.length > 2 ? "Relative index · 30D" : "Mark price ratio · 30D"}
              </span>
              {change != null && (
                <span style={{ fontSize: 26, color: change >= 0 ? c.long : c.short }}>{signed(change)}%</span>
              )}
            </div>
            <div style={{ display: "flex", marginTop: 12 }}>
              {samples.length > 1 ? (
                <Spark samples={samples} width={474} height={196} />
              ) : (
                <span style={{ fontSize: 22, color: c.muted, height: 196 }}>Price history unavailable</span>
              )}
            </div>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 28,
            padding: "18px 24px",
            borderRadius: 16,
            border: `1px solid ${c.border}`,
            background: c.panel,
          }}
        >
          <Stat label="Beta" value={beta.beta != null && !beta.issue ? beta.beta.toFixed(2) : "—"} />
          <Stat label="30D corr." value={corr != null ? signed(corr) : "—"} />
          <Stat label="Z-score" value={z ? signed(z.z) : "—"} />
          <Stat label="Legs" value={`${legs.length} · 1 signature`} />
        </div>
      </Frame>
    ),
    { ...size, headers },
  );
}
