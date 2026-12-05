"use client";
import { Icon } from "./icon";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  ColorType,
  createChart,
  LineStyle,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  usePriceHistory,
  type HistoryWindow,
  type HistoryPoint,
} from "@/hooks/use-phoenix";
import type { MarketInfo } from "@/lib/phoenix/markets";
import { group, Logo, ratio, SideLabel, type DraftLeg } from "./shared";

function observations(legs: DraftLeg[], points: HistoryPoint[]) {
  const aligned = points.filter((p) =>
    legs.every(
      (l) => Number.isFinite(p.close[l.symbol]) && p.close[l.symbol] > 0,
    ),
  );
  const base = aligned[0]?.close;
  if (!base) return [];
  const baskets = legs.length > 2;
  const sides = (["long", "short"] as const).map((side) => group(legs, side));
  return aligned.flatMap((p) => {
    const [long, short] = sides.map((side) => {
      if (!baskets) return p.close[side[0].symbol];
      const total = side.reduce((s, l) => s + Number(l.amount), 0);
      return side.reduce(
        (s, l) =>
          s + ((Number(l.amount) / total) * p.close[l.symbol]) / base[l.symbol],
        0,
      );
    });
    const value = ((baskets ? 100 : 1) * long) / short;
    return Number.isFinite(value) && value > 0
      ? [{ time: p.time as UTCTimestamp, long, short, value }]
      : [];
  });
}
type Sample = ReturnType<typeof observations>[number];
function correlation(samples: Sample[]) {
  const days = [
    ...new Map(samples.map((s) => [Math.floor(s.time / 86400), s])).values(),
  ];
  const returns = days
    .slice(1)
    .flatMap((s, i) =>
      Math.floor(s.time / 86400) - Math.floor(days[i].time / 86400) === 1
        ? [[Math.log(s.long / days[i].long), Math.log(s.short / days[i].short)]]
        : [],
    );
  const count = returns.length;
  if (count < 5) return { count, value: null };
  const means = [0, 1].map(
    (i) => returns.reduce((sum, r) => sum + r[i], 0) / count,
  );
  let sum = 0,
    x = 0,
    y = 0;
  for (const [a, b] of returns) {
    sum += (a - means[0]) * (b - means[1]);
    x += (a - means[0]) ** 2;
    y += (b - means[1]) ** 2;
  }
  return { count, value: x * y > 0 ? sum / Math.sqrt(x * y) : null };
}
function Plot({ samples, cadence }: { samples: Sample[]; cadence: number }) {
  const element = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    const el = element.current!;
    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#a8a7b1",
        fontSize: 11,
      },
      rightPriceScale: { borderVisible: false },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "#292a2d", style: LineStyle.Dashed },
      },
      timeScale: {
        borderVisible: false,
        tickMarkMaxCharacterLength: 7,
        tickMarkFormatter: (time: Time) =>
          new Date(Number(time) * 1000).toLocaleDateString("en-US", {
            timeZone: "UTC",
            month: "short",
            day: "2-digit",
          }),
      },
      handleScroll: false,
      handleScale: false,
    });
    const segments: Sample[][] = [];
    for (const s of samples) {
      const segment = segments.at(-1);
      if (!segment || s.time - segment[segment.length - 1].time > cadence * 1.5)
        segments.push([s]);
      else segment.push(s);
    }
    segments.forEach((segment, i) => {
      const last = i === segments.length - 1;
      const series = chart.addSeries(AreaSeries, {
        lineColor: "#bda5ef",
        lineWidth: 2,
        topColor: "rgba(173,139,238,.18)",
        bottomColor: "rgba(173,139,238,.01)",
        lastValueVisible: last,
        priceLineVisible: last,
        pointMarkersVisible: segment.length === 1,
        priceFormat: { type: "custom", formatter: ratio },
      });
      series.setData(segment);
    });
    const lookup = new Map(samples.map((s) => [s.time, s]));
    chart.subscribeCrosshairMove((event) => {
      const s = lookup.get(event.time as UTCTimestamp);
      if (tip.current)
        tip.current.textContent = s
          ? `${new Date(s.time * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC · Long ${ratio(s.long)} · Short ${ratio(s.short)} · Ratio ${ratio(s.value)}`
          : "";
    });
    chart.timeScale().fitContent();
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        chart.resize(Math.floor(width), Math.floor(height));
        chart.timeScale().fitContent();
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      chart.remove();
    };
  }, [samples, cadence]);
  return (
    <>
      <div className="chartplot" ref={element} />
      <output className="tooltip" ref={tip} />
    </>
  );
}
export function RatioPanel({
  legs,
  markets,
  marks,
  fresh,
}: {
  legs: DraftLeg[];
  markets: Record<string, MarketInfo>;
  marks: Record<string, number>;
  fresh: boolean;
}) {
  const [period, setPeriod] = useState<HistoryWindow>("30D");
  const symbols = useMemo(() => legs.map((l) => l.symbol), [legs]);
  const history = usePriceHistory(symbols, period);
  const samples = useMemo(
    () => observations(legs, history.points),
    [legs, history.points],
  );
  const intervals = samples
    .slice(1)
    .map((p, i) => p.time - samples[i].time)
    .sort((a, b) => a - b);
  const cadence = intervals[Math.floor(intervals.length / 2)] ?? 86400;
  const corr = correlation(samples);
  const first = samples[0],
    last = samples.at(-1);
  const change =
    first &&
    last &&
    last.time - first.time >=
      parseInt(period) * 86400 - Math.min(cadence, 86400)
      ? (last.value / first.value - 1) * 100
      : null;
  const two = legs.length === 2;
  const live = two
    ? marks[legs[0].symbol] / marks[legs[1].symbol]
    : last?.value;
  const classes = [
    ...new Set(legs.map((l) => markets[l.symbol]?.assetClass).filter(Boolean)),
  ];
  const values = samples.map((p) => p.value);
  return (
    <section className="panel pair-analytics" aria-label="Pair analytics">
      <div className="charthead">
        <div className="titleline">
          <span className="pair-emblems" aria-hidden="true">
            {legs.map(leg => <Logo key={leg.symbol} symbol={leg.symbol} market={markets[leg.symbol]} />)}
          </span>
          <h2>
            {group(legs, "long")
              .map((l) => l.symbol)
              .join(" + ")}{" "}
            <span className="slash">/</span>{" "}
            {group(legs, "short")
              .map((l) => l.symbol)
              .join(" + ")}
          </h2>
          {classes.length > 0 && (
            <span className="chip">
              {classes.length === 1 ? classes[0] : "Mixed assets"}
            </span>
          )}
        </div>
        <div className="marks">
          {legs.map((l) => (
            <span key={l.symbol}>
              <SideLabel side={l.side} /> {markets[l.symbol]?.name ?? l.symbol}
            </span>
          ))}
        </div>
      </div>
      <div className="chartmain">
        <div className="between">
          <div>
            <div className="k">
              {two ? "Mark price ratio" : "Relative index · starts at 100"}
            </div>
            <span className="value">{ratio(live)}</span>
            {change != null && (
              <b className={`delta ${change < 0 ? "short" : "long"}`}>
                {change >= 0 ? "+" : ""}
                {change.toFixed(2)}%
              </b>
            )}
          </div>
          <div className="ranges" aria-label="Chart range">
            {(["7D", "30D", "90D"] as const).map((p) => (
              <button
                key={p}
                className={"period " + (p === period ? "sel" : "")}
                aria-pressed={p === period}
                onClick={() => setPeriod(p)}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
        <div
          className="series"
          aria-label={`${period} relative performance. Latest observation ${ratio(last?.value)}.`}
        >
          {!history.loading && !history.unavailable && samples.length > 1 ? (
            <Plot samples={samples} cadence={cadence} />
          ) : (
            <div className="chartplot chartempty">
              <div>
                <span className="emptyglyph" aria-hidden="true">
                  <Icon name="chart" />
                </span>
                <strong>
                  {history.loading
                    ? "Loading price history…"
                    : "Price history unavailable"}
                </strong>
                <p>
                  {fresh
                    ? "Live Phoenix marks are available in the ticket."
                    : "Waiting for synchronized market prices."}
                </p>
              </div>
            </div>
          )}
        </div>
        <div className="chartfoot">
          <span>{history.source || "Phoenix marks"} · UTC</span>
          <a
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noreferrer"
          >
            Charts by TradingView <Icon name="external" />
          </a>
        </div>
      </div>
      <div className="stats">
        {[
          [
            period + " corr.",
            corr.value == null
              ? "—"
              : (corr.value >= 0 ? "+" : "") + corr.value.toFixed(2),
          ],
          [period + " low", ratio(Math.min(...values))],
          [period + " high", ratio(Math.max(...values))],
        ].map(([label, value], i) => (
          <div
            key={label}
            title={i === 0 ? `${corr.count} paired daily returns` : undefined}
          >
            <span className="k">{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
    </section>
  );
}
