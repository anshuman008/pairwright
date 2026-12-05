"use client";
import { useEffect, useRef } from "react";
import {
  ColorType,
  createChart,
  HistogramSeries,
  LineStyle,
  type UTCTimestamp,
} from "lightweight-charts";
import { useFundingHistory } from "@/hooks/use-carry";

export const percent = (fraction: number | null) =>
  fraction != null && Number.isFinite(fraction)
    ? (fraction * 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) +
      "%"
    : "—";

function FundingPlot({ days }: { days: [string, number, number][] }) {
  const plot = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    const element = plot.current!;
    const chart = createChart(element, {
      width: element.clientWidth,
      height: element.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: "#11171e" },
        textColor: "#a2aebd",
        fontSize: 11,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "#2b3541", style: LineStyle.Dashed },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, minBarSpacing: 0.5 },
      handleScale: false,
      handleScroll: false,
    });
    const histogram = chart.addSeries(HistogramSeries, {
      priceFormat: {
        type: "custom",
        formatter: (v: number) => v.toFixed(1) + "%",
      },
      lastValueVisible: false,
      priceLineVisible: false,
    });
    const observed = new Map(
      days.map((row) => [Date.parse(row[0]) / 1000, row]),
    );
    const bars = [];
    const lastDay = Math.max(...observed.keys());
    for (let t = Math.min(...observed.keys()); t <= lastDay; t += 86400) {
      const row = observed.get(t);
      const time = t as UTCTimestamp;
      bars.push(
        row
          ? { time, value: row[1], color: row[1] >= 0 ? "#79dfb0" : "#ff9d9f" }
          : { time },
      );
    }
    histogram.setData(bars);
    chart.subscribeCrosshairMove(({ time }) => {
      const row = observed.get(Number(time));
      if (tooltip.current)
        tooltip.current.textContent = row
          ? row[0] + " · " + row[1] + "% APR · " + row[2] + " observations"
          : "";
    });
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
  }, [days]);
  return (
    <div className="series">
      <div
        className="chartplot"
        ref={plot}
        aria-label="Daily funding APR on observed dates"
      />
      <output ref={tooltip} className="tooltip" />
    </div>
  );
}

export function CarryHistory({ symbol }: { symbol: string }) {
  const { days, loaded, avgApr, positiveShare } = useFundingHistory(symbol);
  return (
    <section className="panel">
      <div className="charthead between">
        <h2 className="sectiontitle">Funding history</h2>
        <span className="k">{symbol} perp</span>
      </div>
      <div className="chartmain">
        {days.length ? (
          <>
            <div className="between">
              <div>
                <p className="k">Average funding APR</p>
                <b className="value">{percent(avgApr)}</b>
              </div>
              <div className="carry-right">
                <p className="k">Positive days</p>
                <b>{percent(positiveShare)}</b>
              </div>
            </div>
            <FundingPlot days={days} />
            <p className="chartfoot">
              {days.length} observed days · {days[0][0]} –{" "}
              {days[days.length - 1][0]} UTC
            </p>
            <p className="accountnote">
              Blank dates have no observations. Each observed day counts
              equally.
            </p>
          </>
        ) : (
          <div className="chartempty chartplot">
            <div>
              <strong>
                {loaded
                  ? "No history yet, current rate only"
                  : "Loading funding history…"}
              </strong>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
