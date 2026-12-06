// Share card for a pair link: /api/og/pair?legs=NVDA:long:500,AMD:short:500
// Rendered as a 1200×630 PNG for X / Telegram / Discord link previews.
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

const size = { width: 1200, height: 630 };
const c = {
  canvas: "#0C1015",
  panel: "#11171E",
  border: "#2B3541",
  text: "#EFF3F8",
  muted: "#A2AEBD",
  action: "#98BDFF",
  long: "#79DFB0",
  short: "#FF9D9F",
  line: "#bda5ef",
};

const money = (n: number) =>
  "$" + (n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : n.toFixed(n % 1 ? 2 : 0));
const signed = (n: number, digits = 2) => (n >= 0 ? "+" : "") + n.toFixed(digits);

function Logo() {
  return (
    <svg width="44" height="44" viewBox="0 0 36 36">
      <defs>
        <linearGradient id="tile" x1="0" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#e4d7ff" />
          <stop offset="1" stopColor="#a384e9" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="35" height="35" rx="10" fill="url(#tile)" />
      <path fill="#221833" d="M6 22 15.2 9.5h6.6L12.6 22zm8 4 9.2-12.5h6.6L20.6 26z" />
    </svg>
  );
}

function Spark({ samples, width, height }: { samples: Sample[]; width: number; height: number }) {
  const values = samples.map((s) => s.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const pts = values.map((v, i) => [
    (i / (values.length - 1)) * width,
    height - 6 - ((v - lo) / span) * (height - 12),
  ]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <defs>
        <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="rgba(173,139,238,0.28)" />
          <stop offset="1" stopColor="rgba(173,139,238,0)" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#fill)" />
      <path d={line} fill="none" stroke={c.line} strokeWidth="4" strokeLinejoin="round" />
    </svg>
  );
}

function Leg({ leg }: { leg: StatLeg }) {
  const long = leg.side === "long";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 18px",
        borderRadius: 12,
        border: `2px solid ${long ? "rgba(121,223,176,0.35)" : "rgba(255,157,159,0.35)"}`,
        background: long ? "rgba(121,223,176,0.08)" : "rgba(255,157,159,0.08)",
      }}
    >
      <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: 1, color: long ? c.long : c.short }}>
        {long ? "LONG" : "SHORT"}
      </span>
      <span style={{ fontSize: 28, fontWeight: 700, color: c.text }}>{leg.symbol}</span>
      <span style={{ fontSize: 22, color: c.muted }}>{money(Number(leg.amount))}</span>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 18, color: c.muted, letterSpacing: 1 }}>{label}</span>
      <span style={{ fontSize: 34, fontWeight: 700, color: tone ?? c.text }}>{value}</span>
    </div>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: `radial-gradient(circle at 85% 10%, #1b2230 0%, ${c.canvas} 55%)`,
        color: c.text,
        padding: "44px 56px",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Logo />
          <span style={{ fontSize: 30, fontWeight: 700 }}>Pairwright</span>
        </div>
        <span style={{ fontSize: 20, color: c.muted, letterSpacing: 2 }}>PHOENIX PERPS · SOLANA</span>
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
          fontSize: 22,
        }}
      >
        <span style={{ color: c.muted }}>Every leg in one Solana transaction. All fill, or none do.</span>
        <span style={{ color: c.action, fontWeight: 700 }}>app.pairwright.xyz</span>
      </div>
    </div>
  );
}

const headers = { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" };

export async function GET(request: Request) {
  await connection();
  const legs = decodeLegs(new URL(request.url).searchParams.get("legs"));
  if (!legs) {
    return new ImageResponse(
      (
        <Frame>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 90, gap: 20 }}>
            <span style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.05 }}>Hedged trades on Solana.</span>
            <span style={{ fontSize: 34, color: c.muted }}>Pairs, baskets and cash-and-carry in one signature.</span>
          </div>
        </Frame>
      ),
      { ...size, headers },
    );
  }

  const longs = legs.filter((l) => l.side === "long");
  const shorts = legs.filter((l) => l.side === "short");
  let samples: Sample[] = [];
  try {
    samples = observations(legs, await loadHistory(legs.map((l) => l.symbol), "30D"));
  } catch {
    // Render the card without history rather than failing the preview.
  }
  const first = samples[0];
  const last = samples.at(-1);
  const change = first && last ? (last.value / first.value - 1) * 100 : null;
  const beta = hedgeBeta(samples);
  const corr = correlation(samples).value;
  const z = ratioZ(samples);
  const title = `${longs.map((l) => l.symbol).join(" + ")} / ${shorts.map((l) => l.symbol).join(" + ")}`;

  return new ImageResponse(
    (
      <Frame>
        <div style={{ display: "flex", marginTop: 34, gap: 40 }}>
          <div style={{ display: "flex", flexDirection: "column", width: 560, gap: 22 }}>
            <span style={{ fontSize: title.length > 22 ? 52 : 68, fontWeight: 700, lineHeight: 1.05 }}>{title}</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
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
              padding: "20px 24px",
              borderRadius: 20,
              border: `1px solid ${c.border}`,
              background: c.panel,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span style={{ fontSize: 20, color: c.muted, letterSpacing: 1 }}>
                {legs.length > 2 ? "RELATIVE INDEX · 30D" : "PRICE RATIO · 30D"}
              </span>
              {change != null && (
                <span style={{ fontSize: 34, fontWeight: 700, color: change >= 0 ? c.long : c.short }}>
                  {signed(change)}%
                </span>
              )}
            </div>
            <div style={{ display: "flex", marginTop: 14 }}>
              {samples.length > 1 ? (
                <Spark samples={samples} width={436} height={190} />
              ) : (
                <span style={{ fontSize: 22, color: c.muted, height: 190 }}>Price history unavailable</span>
              )}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 64, marginTop: 30 }}>
          <Stat label="BETA" value={beta.beta != null && !beta.issue ? beta.beta.toFixed(2) : "—"} />
          <Stat label="CORRELATION" value={corr != null ? signed(corr) : "—"} />
          <Stat label="Z-SCORE" value={z ? signed(z.z) : "—"} />
          <Stat label="LEGS" value={`${legs.length} · 1 signature`} tone={c.action} />
        </div>
      </Frame>
    ),
    { ...size, headers },
  );
}
