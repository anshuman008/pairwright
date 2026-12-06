"use client";
import { useEffect, useRef } from "react";
import {
  ColorType,
  createChart,
  HistogramSeries,
  LineStyle,
  type UTCTimestamp,
} from "lightweight-charts";
import type { MarketInfo } from "@/lib/phoenix/markets";
import { Logo } from "./shared";
import { useFundingHistory } from "@/hooks/use-carry";
import {
  fundingHistoryDays,
  type FundingDay,
} from "@/lib/phoenix/funding-history";

export const percent = (fraction: number | null) =>
  fraction != null && Number.isFinite(fraction)
    ? (fraction * 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) +
      "%"
    : "—";

function FundingPlot({
  days,
  start,
  end,
}: {
  days: FundingDay[];
  start: number;
  end: number;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLOutputElement>(null);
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
    for (let t = start; t < end; t += 86400) {
      const row = observed.get(t);
      const time = t as UTCTimestamp;
      bars.push(
        row
          ? { time, value: row[1], color: row[1] >= 0 ? "#69dc80" : "#fa93a1" }
          : { time },
      );
    }
    histogram.setData(bars);
    chart.subscribeCrosshairMove(({ time }) => {
      const row = observed.get(Number(time));
      if (tooltip.current)
        tooltip.current.textContent = row
          ? row[0] +
            " · " +
            percent(row[1] / 100) +
            " APR · " +
            row[2] +
            "/24 hours"
          : typeof time === "number"
            ? new Date(time * 1000).toISOString().slice(0, 10) +
              " · No settled rates"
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
  }, [days, end, start]);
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

export function CarryHistory({ symbol, market }: { symbol: string; market?: MarketInfo }) {
  const result = useFundingHistory(symbol);
  const history = result?.history;
  const days = history?.days ?? [];
  const avgApr = days.length
    ? days.reduce((sum, day) => sum + day[1], 0) / days.length / 100
    : null;
  const positiveShare = days.length
    ? days.filter((day) => day[1] > 0).length / days.length
    : null;
  return (
    <section className="panel">
      <div className="charthead between">
        <h2 className="sectiontitle">Funding history</h2>
        <span className="k carry-unit"><Logo symbol={symbol} market={market} />{symbol} perp</span>
      </div>
      <div className="chartmain">
        {history && days.length ? (
          <>
            <div className="between">
              <div>
                <p className="k">Average daily funding APR</p>
                <b className="value">{percent(avgApr)}</b>
              </div>
              <div className="carry-right">
                <p className="k">Positive days</p>
                <b>{percent(positiveShare)}</b>
              </div>
            </div>
            <FundingPlot days={days} start={history.start} end={history.end} />
            <p className="chartfoot">
              {days.length}/{fundingHistoryDays} days with data ·{" "}
              {new Date(history.start * 1000).toISOString().slice(0, 10)} –{" "}
              {new Date((history.end - 1) * 1000).toISOString().slice(0, 10)}{" "}
              UTC
            </p>
            <p className="accountnote">
              {result?.failed
                ? "Refresh unavailable. Showing the last loaded settlement history."
                : "Each bar annualizes the day’s observed hourly settlements. Blank days are excluded."}
            </p>
          </>
        ) : (
          <div className="chartempty chartplot">
            <div>
              <strong>
                {result?.failed
                  ? "Phoenix funding history unavailable. Retrying…"
                  : result
                    ? "No settled funding in this period"
                    : "Loading funding history…"}
              </strong>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
