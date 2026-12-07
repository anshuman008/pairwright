"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  ColorType,
  createChart,
  LineStyle,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";

export interface LandingPairChartProps {
  pairKey: "NVDA / AMD" | "SOL / ETH" | "JTO / PYTH";
  ratioNow: number;
  targetZ: number;
  height?: number;
}

/**
 * Deterministic PRNG + Ornstein-Uhlenbeck mean-reverting spread generator.
 * Produces 120 realistic intraday market bars with volatility clustering,
 * pullbacks, and natural micro-structure instead of a flat straight line.
 */
function buildRealisticSpreadSeries(
  seed: number,
  ratioNow: number,
  targetZ: number,
  count = 120
) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const randn = () => {
    const u = Math.max(1e-6, rand());
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  // Start near an opposite regime so the path has realistic swings & pullbacks
  const rawZ: number[] = [];
  let z = -targetZ * 0.65;
  let vol = 0.24;

  for (let i = 0; i < count; i++) {
    const progress = i / (count - 1);
    // Volatility clustering
    vol = Math.max(0.14, Math.min(0.42, vol * 0.88 + Math.abs(randn()) * 0.08));
    // Mean reversion + gentle regime drift toward targetZ with realistic reversals
    const regimeTarget =
      Math.sin(progress * Math.PI * 2.4 + seed) * 0.9 +
      targetZ * Math.pow(progress, 1.35);
    const pull = (regimeTarget - z) * 0.14;
    z = Math.max(-2.45, Math.min(2.45, z + pull + randn() * vol));
    rawZ.push(z);
  }

  // Smoothly anchor the last 8 bars so the final point lands cleanly at targetZ
  const finalDelta = targetZ - rawZ[count - 1];
  for (let i = count - 10; i < count; i++) {
    const w = (i - (count - 10)) / 9;
    rawZ[i] = Number((rawZ[i] + finalDelta * w * w).toFixed(3));
  }
  rawZ[count - 1] = targetZ;

  // Convert Z-scores to realistic ratio values around a base mean
  const spreadScale = 0.014;
  const meanRatio = ratioNow / Math.exp(targetZ * spreadScale);
  const upperBand = meanRatio * Math.exp(2 * spreadScale);
  const lowerBand = meanRatio * Math.exp(-2 * spreadScale);

  // Anchor timestamps to a fixed UTC reference (15-minute bars over ~30h)
  const endTs = 1765080000;
  const stepSec = 900;

  const points = rawZ.map((zVal, idx) => ({
    time: (endTs - (count - 1 - idx) * stepSec) as UTCTimestamp,
    value: Number((meanRatio * Math.exp(zVal * spreadScale)).toFixed(4)),
    z: zVal,
  }));

  return { points, meanRatio, upperBand, lowerBand };
}

const SEEDS: Record<LandingPairChartProps["pairKey"], number> = {
  "NVDA / AMD": 41923,
  "SOL / ETH": 78211,
  "JTO / PYTH": 93517,
};

export function LandingPairChart({
  pairKey,
  ratioNow,
  targetZ,
  height = 236,
}: LandingPairChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    timeLabel: string;
    ratio: number;
    z: number;
  } | null>(null);

  const dataset = useMemo(
    () => buildRealisticSpreadSeries(SEEDS[pairKey], ratioNow, targetZ, 120),
    [pairKey, ratioNow, targetZ]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8b9099",
        fontSize: 10.5,
        fontFamily: "JetBrains Mono, ui-monospace, monospace",
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.14, bottom: 0.14 },
      },
      grid: {
        vertLines: { color: "rgba(255, 255, 255, 0.03)", style: LineStyle.Dotted },
        horzLines: { color: "rgba(255, 255, 255, 0.055)", style: LineStyle.Dashed },
      },
      crosshair: {
        vertLine: {
          color: "rgba(244, 244, 245, 0.25)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#14161a",
        },
        horzLine: {
          color: "rgba(244, 244, 245, 0.2)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#14161a",
        },
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (time: Time) =>
          new Date(Number(time) * 1000).toLocaleTimeString("en-US", {
            timeZone: "UTC",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }),
      },
      handleScroll: false,
      handleScale: false,
    });

    const decimals = ratioNow < 0.1 ? 4 : ratioNow < 10 ? 3 : 2;
    const formatRatio = (v: number) => v.toFixed(decimals);

    const series = chart.addSeries(AreaSeries, {
      lineColor: "#e8ece9",
      lineWidth: 2,
      topColor: "rgba(216, 226, 218, 0.22)",
      bottomColor: "rgba(216, 226, 218, 0.01)",
      crosshairMarkerRadius: 4,
      crosshairMarkerBorderColor: "#040405",
      crosshairMarkerBackgroundColor: "#f4f4f5",
      lastValueVisible: true,
      priceLineVisible: false,
      priceFormat: { type: "custom", formatter: formatRatio },
      autoscaleInfoProvider: (
        base: () => { priceRange: { minValue: number; maxValue: number } } | null
      ) => {
        const info = base();
        if (!info) return info;
        return {
          ...info,
          priceRange: {
            minValue: Math.min(info.priceRange.minValue, dataset.lowerBand * 0.996),
            maxValue: Math.max(info.priceRange.maxValue, dataset.upperBand * 1.004),
          },
        };
      },
    });

    series.setData(dataset.points.map((p) => ({ time: p.time, value: p.value })));

    series.createPriceLine({
      price: dataset.upperBand,
      color: "rgba(248, 113, 113, 0.45)",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      axisLabelColor: "#261618",
      axisLabelTextColor: "#f87171",
      title: "+2σ",
    });

    series.createPriceLine({
      price: dataset.meanRatio,
      color: "rgba(255, 255, 255, 0.18)",
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: true,
      axisLabelColor: "#14161a",
      axisLabelTextColor: "#a1a1aa",
      title: "mean",
    });

    series.createPriceLine({
      price: dataset.lowerBand,
      color: "rgba(74, 222, 128, 0.45)",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      axisLabelColor: "#12241a",
      axisLabelTextColor: "#6ee7b7",
      title: "−2σ",
    });

    const lookup = new Map(dataset.points.map((p) => [p.time, p]));
    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoverInfo(null);
        return;
      }
      const pt = lookup.get(param.time as UTCTimestamp);
      if (!pt) {
        setHoverInfo(null);
        return;
      }
      const d = new Date(Number(pt.time) * 1000);
      const timeLabel = `${d.toISOString().slice(11, 16)} UTC`;
      setHoverInfo({ timeLabel, ratio: pt.value, z: pt.z });
    });

    chart.timeScale().fitContent();

    const observer = new ResizeObserver(([entry]) => {
      const w = Math.floor(entry.contentRect.width);
      if (w > 0) {
        chart.resize(w, height);
        chart.timeScale().fitContent();
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.remove();
    };
  }, [dataset, height, ratioNow]);

  const decimals = ratioNow < 0.1 ? 4 : ratioNow < 10 ? 3 : 2;

  return (
    <div className="relative w-full">
      <div className="pointer-events-none absolute top-2 left-2.5 z-10 flex items-center gap-2 font-mono text-[10.5px] pw-tabular">
        {hoverInfo ? (
          <div className="px-2.5 py-1 rounded-md bg-[#0a0b0d]/90 border border-white/[0.12] text-[#e4e4e7] flex items-center gap-2">
            <span className="text-[#8b9099]">{hoverInfo.timeLabel}</span>
            <span>Ratio {hoverInfo.ratio.toFixed(decimals)}</span>
            <span
              className={
                hoverInfo.z >= 1.5
                  ? "text-[#f87171]"
                  : hoverInfo.z <= -1.5
                    ? "text-[#6ee7b7]"
                    : "text-[#f4f4f5]"
              }
            >
              {hoverInfo.z > 0 ? `+${hoverInfo.z.toFixed(2)}σ` : `${hoverInfo.z.toFixed(2)}σ`}
            </span>
          </div>
        ) : (
          <span className="text-[#63636e]">15m · TradingView Lightweight Charts</span>
        )}
      </div>
      <div ref={containerRef} style={{ height }} className="w-full" />
    </div>
  );
}
