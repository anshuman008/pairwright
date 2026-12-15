"use client";

import { useEffect, useRef, useState } from "react";
import { ColorType, createChart, LineSeries, LineStyle, type UTCTimestamp } from "lightweight-charts";
import type { HedgeFold, WalletHedgeAnalysis } from "@/lib/hedge/types";

export function percent(value?: number | null, digits = 0) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { style: "percent", maximumFractionDigits: digits });
}

// Rounding a small residual to zero would imply complete protection.
export function riskPercent(value: number) {
  if (value > 0 && value < 0.001) return "<0.1%";
  if (value > 0.999 && value < 1) return ">99.9%";
  return percent(value, 1);
}

export function riskChange(reduction: number | null) {
  if (reduction == null) return "—";
  if (reduction === 0) return "Unchanged";
  return riskPercent(Math.abs(reduction)) + (reduction < 0 ? " more risk" : " less risk");
}

const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-US", {
  month: "short", day: "numeric", timeZone: "UTC",
});

// The first close is the baseline. Daily returns are in (testFrom, testTo].
export const dateRange = (fold: HedgeFold) => day(fold.testFrom + 86400) + " – " + day(fold.testTo);

type Point = WalletHedgeAnalysis["chart"][number];

export function HedgeChart({ data }: { data: WalletHedgeAnalysis }) {
  const { chart: points, folds } = data;
  const plot = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<Point>();
  const point = cursor ?? points[points.length - 1];
  useEffect(() => {
    const element = plot.current!;
    const chart = createChart(element, {
      width: element.clientWidth,
      height: element.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#a8a7b1",
        fontSize: 11,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "#292a2d", style: LineStyle.Dashed },
      },
      rightPriceScale: { borderVisible: false, entireTextOnly: true },
      timeScale: { borderVisible: false, minBarSpacing: 0.5 },
      handleScale: false,
      handleScroll: false,
    });
    for (const key of ["unhedged", "hedged"] as const) {
      const line = chart.addSeries(LineSeries, {
        color: key === "hedged" ? "#78dfb1" : "#a1b6e5",
        lineWidth: 2,
        lineStyle: key === "hedged" ? LineStyle.Solid : LineStyle.Dashed,
        priceFormat: { type: "custom", formatter: (v: number) => v.toFixed(1) + "%" },
        lastValueVisible: false,
        priceLineVisible: false,
      });
      line.setData(points.map((p) => ({ time: p.t as UTCTimestamp, value: p[key] * 100 })));
    }
    chart.subscribeCrosshairMove(({ time }) => setCursor(points.find((p) => p.t === time)));
    const resize = new ResizeObserver(() => {
      chart.resize(element.clientWidth, element.clientHeight);
      chart.timeScale().fitContent();
    });
    resize.observe(element);
    chart.timeScale().fitContent();
    return () => {
      resize.disconnect();
      chart.remove();
    };
  }, [points]);

  return (
    <section className="panel wh-panel wh-chart">
      <div className="between">
        <h2 className="sectiontitle">Cumulative return</h2>
        <span className="k">{dateRange(folds[0])} UTC</span>
      </div>
      <div className="wh-legend">
        <span>Unhedged <strong>{percent(point.unhedged, 2)}</strong></span>
        <span>Hedged <strong>{percent(point.hedged, 2)}</strong></span>
        <time>{day(point.t)}</time>
      </div>
      <div className="chartplot" ref={plot} aria-label="Cumulative returns in the latest held-out month" />
      <details className="wh-folds">
        <summary>Held-out tests · {folds[0].hedge} short in the latest month</summary>
        {folds.map((f) => (
          <div className="between" key={f.testTo}>
            <span>{dateRange(f)}</span>
            <span>{f.hedge} · β {f.beta.toFixed(2)}</span>
            <span className={f.reduction < 0 ? "short" : "long"}>{riskChange(f.reduction)}</span>
          </div>
        ))}
      </details>
    </section>
  );
}
