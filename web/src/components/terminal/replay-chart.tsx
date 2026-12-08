"use client";
import { useEffect, useId, useRef, useState } from "react";
import { replayPosition } from "@/lib/carry-replay";
import { usd } from "./shared";

export type ReplayMode = "margin" | "pnl";
type Point = ReturnType<typeof replayPosition>[number];
const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const axis = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

export function ReplayChart({
  rows,
  hour,
  mode,
  threshold,
}: {
  rows: Point[];
  hour: number;
  mode: ReplayMode;
  threshold: number;
}) {
  const chart = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(560);
  const hatch = useId().replace(/:/g, "");
  useEffect(() => {
    const svg = chart.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(220, entry.contentRect.width)),
    );
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  const end = rows.length - 1,
    lastDay = end / 24;
  const left = 42,
    right = width - 12,
    top = 28,
    bottom = 174,
    slot = (right - left) / lastDay;
  const isMargin = mode === "margin";
  const high = Math.max(
    0,
    ...rows.map((r) => (isMargin ? r.margin : Math.max(r.pnl, r.spotPnl))),
  );
  const low = Math.min(
    0,
    ...rows.map((r) => (isMargin ? r.margin : Math.min(r.pnl, r.spotPnl))),
  );
  const target = Math.max((high - low) / 4, 0.01);
  const power = 10 ** Math.floor(Math.log10(target));
  const step = ([1, 2, 5, 10].find((n) => n * power >= target) ?? 10) * power;
  const min = Math.floor(low / step) * step,
    max = Math.max(min + step, Math.ceil(high / step) * step);
  const y = (v: number) => bottom - ((v - min) / (max - min)) * (bottom - top);
  const x = (i: number) => left + ((right - left) * i) / end;
  const selectedDay = Math.max(0, Math.ceil(hour / 24) - 1);
  const activeX = isMargin ? left + (selectedDay + 0.5) * slot : x(hour);
  const value = isMargin ? rows[hour].margin : rows[hour].pnl;
  const text = usd(value),
    labelWidth = text.length * 7 + 14;
  const labelX = Math.max(
      left,
      Math.min(right - labelWidth, activeX - labelWidth / 2),
    ),
    labelY = Math.max(2, y(value) - 24);
  return (
    <svg
      ref={chart}
      className="replay-plot"
      viewBox={`0 0 ${width} 200`}
      preserveAspectRatio="none"
      role="img"
      aria-label={
        isMargin
          ? `Daily modeled free margin. Hour ${hour}: ${usd(value)}. Alert threshold ${usd(threshold)}.`
          : `Seven-day hedged and hold-only P&L. Hour ${hour}: hedge ${usd(value)}, hold ${usd(rows[hour].spotPnl)}.`
      }
    >
      <defs>
        <pattern id={hatch} width="7" height="7" patternUnits="userSpaceOnUse">
          <path
            d="M-1,-1 L8,8 M-1,6 L1,8 M6,-1 L8,1"
            stroke="#78797f"
            strokeWidth=".9"
          />
        </pattern>
      </defs>
      {Array.from(
        { length: Math.round((max - min) / step) + 1 },
        (_, i) => min + i * step,
      ).map((v) => (
        <g key={v}>
          <path
            d={`M${left} ${y(v)} H${right}`}
            stroke={v === 0 ? "#434346" : "#292a2d"}
            strokeDasharray="3 5"
          />
          <text x="1" y={y(v) + 4}>
            {axis.format(v)}
          </text>
        </g>
      ))}
      {Array.from({ length: lastDay }, (_, i) => {
        const isSelected = i === selectedDay,
          endHour = (i + 1) * 24,
          price = rows[isSelected ? hour : endHour].margin;
        const dayHasRebalance = rows
          .slice(i * 24 + 1, endHour + 1)
          .some((r) => r.rebalanced);
        const center = left + (i + 0.5) * slot;
        const tickEvery = lastDay > 10 ? Math.ceil(lastDay / 7) : width > 380 ? 1 : 2;
        const showLabel = i % tickEvery === 0 || i === lastDay - 1;
        return (
          <g key={i}>
            {isMargin && (
              <>
                <rect
                  x={center - slot * 0.25}
                  y={Math.min(y(0), y(price))}
                  width={Math.max(2, slot * 0.5)}
                  height={Math.max(1, Math.abs(y(price) - y(0)))}
                  rx={lastDay > 10 ? "2.5" : "5"}
                  fill={
                    isSelected
                      ? "var(--brand-accent)"
                      : dayHasRebalance
                        ? "rgba(74, 222, 128, 0.35)"
                        : `url(#${hatch})`
                  }
                />
                <circle
                  cx={center}
                  cy={y(price)}
                  r={dayHasRebalance ? "3.6" : "3"}
                  fill={dayHasRebalance ? "#4ade80" : "#111214"}
                  stroke={
                    dayHasRebalance
                      ? "#4ade80"
                      : isSelected
                        ? "var(--brand-accent)"
                        : "#ceced2"
                  }
                  strokeWidth="1.4"
                />
              </>
            )}
            {showLabel && (
              <text
                x={isMargin ? center : Math.min(right - 12, x(endHour))}
                y="195"
                textAnchor="middle"
              >
                {day.format(
                  rows[isMargin && isSelected ? hour : endHour].time * 1000,
                )}
              </text>
            )}
          </g>
        );
      })}
      {isMargin ? (
        <path
          d={`M${left} ${y(threshold)} H${right}`}
          stroke="#cfad68"
          strokeDasharray="4 5"
        />
      ) : (
        <>
          {(["spotPnl", "pnl"] as const).map((k) => (
            <polyline
              key={k}
              points={rows.map((r, i) => x(i) + "," + y(r[k])).join(" ")}
              fill="none"
              stroke={k === "pnl" ? "var(--brand-accent)" : "#bdbdc5"}
              strokeWidth="2"
              strokeDasharray={k === "pnl" ? undefined : "4 4"}
            />
          ))}
          <line
            x1={activeX}
            x2={activeX}
            y1={top}
            y2={bottom}
            stroke="#85868d"
            strokeDasharray="2 4"
          />
          <circle cx={activeX} cy={y(value)} r="3.4" fill="var(--brand-accent)" />
        </>
      )}
      <rect
        x={labelX}
        y={labelY}
        width={labelWidth}
        height="18"
        rx="7"
        fill="#2b2c2f"
      />
      <text
        x={labelX + labelWidth / 2}
        y={labelY + 12.5}
        textAnchor="middle"
        className="plot-label"
      >
        {text}
      </text>
    </svg>
  );
}
