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
} from "@/hooks/use-phoenix";
import type { MarketInfo } from "@/lib/phoenix/markets";
import { correlation, observations, ratioZ, type RatioZ, type Sample } from "@/lib/phoenix/pair-stats";
import { group, Logo, ratio, SideLabel, type DraftLeg } from "./shared";

function Plot({ samples, cadence, bands }: { samples: Sample[]; cadence: number; bands: RatioZ | null }) {
  const element = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    const el = element.current!;
    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8b9099",
        fontSize: 11,
      },
      rightPriceScale: { borderVisible: false },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "rgba(255,255,255,0.06)", style: LineStyle.Dashed },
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
        lineColor: "#e4e8e5",
        lineWidth: 2,
        topColor: "rgba(216, 226, 218, 0.18)",
        bottomColor: "rgba(216, 226, 218, 0.01)",
        lastValueVisible: last,
        priceLineVisible: last,
        pointMarkersVisible: segment.length === 1,
        priceFormat: { type: "custom", formatter: ratio },
        // Keep the ±2σ bands in view.
        autoscaleInfoProvider: (base: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
          const info = base();
          if (!info || !bands) return info;
          return {
            ...info,
            priceRange: {
              minValue: Math.min(info.priceRange.minValue, bands.lower),
              maxValue: Math.max(info.priceRange.maxValue, bands.upper),
            },
          };
        },
      });
      series.setData(segment.map((p) => ({ ...p, time: p.time as UTCTimestamp })));
      if (last && bands) {
        const band = { color: "#8a8f9c", lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, axisLabelColor: "#2c2d30", axisLabelTextColor: "#c9cbd3" } as const;
        series.createPriceLine({ ...band, price: bands.mean, title: "mean" });
        series.createPriceLine({ ...band, price: bands.upper, title: "+2σ" });
        series.createPriceLine({ ...band, price: bands.lower, title: "−2σ" });
      }
    });
    const lookup = new Map(samples.map((s) => [s.time, s]));
    chart.subscribeCrosshairMove((event) => {
      const s = lookup.get(event.time as number);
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
  }, [samples, cadence, bands]);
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
  const z = useMemo(() => ratioZ(samples), [samples]);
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
            <Plot samples={samples} cadence={cadence} bands={z} />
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
          [
            "Z-score",
            z == null ? "—" : (z.z >= 0 ? "+" : "") + z.z.toFixed(2) + "σ",
          ],
          [period + " low", ratio(Math.min(...values))],
          [period + " high", ratio(Math.max(...values))],
        ].map(([label, value], i) => (
          <div
            key={label}
            title={
              i === 0
                ? `${corr.count} paired daily returns`
                : i === 1
                  ? `Standard deviations between the latest ratio and its ${period} mean (log scale). Dotted lines on the chart mark the mean and ±2σ.`
                  : undefined
            }
          >
            <span className="k">{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
    </section>
  );
}
