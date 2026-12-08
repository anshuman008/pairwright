"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { LandingPairChart } from './LandingPairChart';
import './pairwright-v2.css';

/**
 * ============================================================================
 * PAIRWRIGHT (www.pairwright.xyz)
 * Institutional Landing Page wired directly into the live Solana Terminal
 *
 * Design System:
 *  - Obsidian Void (#040405) & Atmospheric Pearl-Celadon Cards (.pw-card-surface)
 *  - Crisp 1px Hairline Borders (rgba(255,255,255,0.09)) & Top Specular Edge
 *  - Monochrome Primary Hierarchy (#F4F4F5 / #A1A1AA / #63636E)
 *  - Restrained Semantic Trading Signals Only (#4ADE80 / #6EE7B7, #F87171, #D4B483)
 *  - Real TradingView lightweight-charts Spread Analytics Canvas
 *  - Institutional Easing: cubic-bezier(0.16, 1, 0.3, 1)
 * ============================================================================
 */

type TradeMode = 'pair' | 'carry' | 'basket';
type SizingMethod = 'dollar' | 'vol' | 'beta';
type Side = 'LONG' | 'SHORT';

interface CarryMarket {
  symbol: string;
  name: string;
  category: 'Crypto' | 'Stock Perps';
  spotPrice: number;
  perpPrice: number;
  fundingApr7d: number;
  baseSlipBps: number;
  depthCapacityUsd: number;
  vol30d: number;
  beta: number;
  corr: number;
}

interface ComputedCarryMarket extends CarryMarket {
  slipBps: number;
  netApr: number;
  breakevenDays: number | null;
  depthExceeded: boolean;
  depthStatus: 'Deep' | 'Moderate' | 'Depth Exceeded';
}

interface ShareablePresetCard {
  id: string;
  title: string;
  subtitle: string;
  mode: TradeMode;
  sizingMethod: SizingMethod;
  notional: number;
  leverage: number;
  tag: string;
  shareUrl: string;
  terminalHref: string;
  legs: { ticker: string; side: Side }[];
}

interface ExecutionLeg {
  venue: string;
  ticker: string;
  side: string;
  detail: string;
}

interface ExecutionRecord {
  pair: string;
  slot: number;
  cu: string;
  bytes: string;
  sig: string;
  legs: ExecutionLeg[];
}

interface PairPresetData {
  id: 'NVDA / AMD' | 'SOL / ETH' | 'JTO / PYTH';
  longTicker: string;
  shortTicker: string;
  longVol: number;
  shortVol: number;
  olsBeta: number;
  corr30d: number;
  ratioNow: number;
  zScore: number;
}

const EASE_INST = 'cubic-bezier(0.16, 1, 0.3, 1)';
const INITIAL_SLOT = 314892401;

const CARRY_MARKETS_DATA: CarryMarket[] = [
  {
    symbol: 'SOL',
    name: 'Solana',
    category: 'Crypto',
    spotPrice: 184.2,
    perpPrice: 184.34,
    fundingApr7d: 24.8,
    baseSlipBps: 2.8,
    depthCapacityUsd: 420000,
    vol30d: 0.62,
    beta: 1.0,
    corr: 0.99,
  },
  {
    symbol: 'JTO',
    name: 'Jito',
    category: 'Crypto',
    spotPrice: 3.42,
    perpPrice: 3.426,
    fundingApr7d: 31.4,
    baseSlipBps: 6.2,
    depthCapacityUsd: 165000,
    vol30d: 0.88,
    beta: 1.34,
    corr: 0.86,
  },
  {
    symbol: 'WIF',
    name: 'dogwifhat',
    category: 'Crypto',
    spotPrice: 2.18,
    perpPrice: 2.186,
    fundingApr7d: 38.2,
    baseSlipBps: 9.6,
    depthCapacityUsd: 115000,
    vol30d: 1.18,
    beta: 1.62,
    corr: 0.78,
  },
  {
    symbol: 'NVDA',
    name: 'NVIDIA Perp',
    category: 'Stock Perps',
    spotPrice: 142.8,
    perpPrice: 142.91,
    fundingApr7d: 14.6,
    baseSlipBps: 3.9,
    depthCapacityUsd: 340000,
    vol30d: 0.44,
    beta: 0.84,
    corr: 0.89,
  },
  {
    symbol: 'ETH',
    name: 'Ethereum',
    category: 'Crypto',
    spotPrice: 3412.5,
    perpPrice: 3414.2,
    fundingApr7d: 18.6,
    baseSlipBps: 2.4,
    depthCapacityUsd: 520000,
    vol30d: 0.51,
    beta: 0.82,
    corr: 0.91,
  },
];

const PAIR_ANALYTICS_PRESETS: Record<'NVDA / AMD' | 'SOL / ETH' | 'JTO / PYTH', PairPresetData> = {
  'NVDA / AMD': {
    id: 'NVDA / AMD',
    longTicker: 'NVDA-PERP',
    shortTicker: 'AMD-PERP',
    longVol: 0.44,
    shortVol: 0.52,
    olsBeta: 0.84,
    corr30d: 0.89,
    ratioNow: 0.9018,
    zScore: 1.84,
  },
  'SOL / ETH': {
    id: 'SOL / ETH',
    longTicker: 'SOL-PERP',
    shortTicker: 'ETH-PERP',
    longVol: 0.62,
    shortVol: 0.51,
    olsBeta: 1.22,
    corr30d: 0.91,
    ratioNow: 0.054,
    zScore: -1.62,
  },
  'JTO / PYTH': {
    id: 'JTO / PYTH',
    longTicker: 'JTO-PERP',
    shortTicker: 'PYTH-PERP',
    longVol: 0.88,
    shortVol: 0.84,
    olsBeta: 1.06,
    corr30d: 0.85,
    ratioNow: 7.0961,
    zScore: 1.28,
  },
};

const SHAREABLE_PRESET_CARDS: ShareablePresetCard[] = [
  {
    id: 'nvda-amd',
    title: 'NVDA Long / AMD Short',
    subtitle: 'Beta-Neutral Semiconductor Spread · Z +1.84',
    mode: 'pair',
    sizingMethod: 'beta',
    notional: 10000,
    leverage: 2,
    tag: '2-Leg Phoenix Perps',
    shareUrl: 'https://app.pairwright.xyz/?legs=NVDA:long,AMD:short',
    terminalHref: '/?legs=NVDA:long,AMD:short',
    legs: [
      { ticker: 'NVDA-PERP', side: 'LONG' },
      { ticker: 'AMD-PERP', side: 'SHORT' },
    ],
  },
  {
    id: 'sol-carry',
    title: 'SOL Cash-and-Carry',
    subtitle: 'Jupiter Spot + Phoenix Short · 23.1% Net APR',
    mode: 'carry',
    sizingMethod: 'dollar',
    notional: 25000,
    leverage: 1,
    tag: '1.6d Breakeven',
    shareUrl: 'https://app.pairwright.xyz/carry',
    terminalHref: '/carry',
    legs: [
      { ticker: 'SOL', side: 'LONG' },
      { ticker: 'SOL-PERP', side: 'SHORT' },
    ],
  },
  {
    id: 'sol-beta-basket',
    title: '4-Leg Solana Beta Basket',
    subtitle: 'Long SOL + JTO / Short ETH + PYTH · Single Slot',
    mode: 'basket',
    sizingMethod: 'vol',
    notional: 20000,
    leverage: 2,
    tag: '4-Leg Versioned Tx',
    shareUrl: 'https://app.pairwright.xyz/?legs=SOL:long,JTO:long,ETH:short,PYTH:short',
    terminalHref: '/?legs=SOL:long,JTO:long,ETH:short,PYTH:short',
    legs: [
      { ticker: 'SOL-PERP', side: 'LONG' },
      { ticker: 'JTO-PERP', side: 'LONG' },
      { ticker: 'ETH-PERP', side: 'SHORT' },
      { ticker: 'PYTH-PERP', side: 'SHORT' },
    ],
  },
];

const ATOMIC_ENGINE_STEPS = [
  {
    index: 0,
    code: 'Step 01',
    name: 'Route & Depth',
    pillLabel: '01 Route & Depth',
    statLabel: 'L2 Walked Depth',
    statValue: '$420,000',
    angle: 0,
    activeCard: 0,
    cards: [
      { title: 'Jupiter Spot Route', sub: 'Direct AMM · 0.03% slip', value: '+135.7 SOL' },
      { title: 'Phoenix L2 Walk', sub: 'CLOB + Spline Liquidity', value: 'Top 15 Lvls' },
      { title: 'ALT + FOK Check', sub: 'Versioned Tx v0 Pack', value: '964 / 1232 B' },
      { title: 'Slot #314,892,408', sub: 'Single-Slot Finality', value: 'Pending' },
    ],
  },
  {
    index: 1,
    code: 'Step 02',
    name: 'Vol/Beta Size',
    pillLabel: '02 Vol/Beta Size',
    statLabel: 'Hedge Ratio (β)',
    statValue: '0.84 OLS',
    angle: 90,
    activeCard: 1,
    cards: [
      { title: 'Jupiter Spot Route', sub: 'Quote Locked · 400ms', value: '$184.20' },
      { title: 'Phoenix L2 Walk', sub: 'Beta-Weighted Sizing', value: '54.3% / 45.7%' },
      { title: 'ALT + FOK Check', sub: 'Min-Fill Threshold', value: '100% Exact' },
      { title: 'Slot #314,892,408', sub: 'Net Delta Exposure', value: '0.00 USD' },
    ],
  },
  {
    index: 2,
    code: 'Step 03',
    name: 'Atomic Pack',
    pillLabel: '03 Atomic Pack',
    statLabel: 'Compute Budget',
    statValue: '348k CU',
    angle: 180,
    activeCard: 2,
    cards: [
      { title: 'Jupiter Spot Route', sub: 'Ix 01 · Spot Leg', value: 'Packed' },
      { title: 'Phoenix L2 Walk', sub: 'Ix 02 · Perp Short', value: 'Packed' },
      { title: 'ALT + FOK Check', sub: 'Solflare 1-Signature', value: 'Verified ✓' },
      { title: 'Slot #314,892,408', sub: 'Priority Tip · Jito', value: '0.0002 SOL' },
    ],
  },
  {
    index: 3,
    code: 'Step 04',
    name: 'Single-Slot Settle',
    pillLabel: '04 Single-Slot Settle',
    statLabel: 'Leg Risk',
    statValue: '0.00%',
    angle: 270,
    activeCard: 3,
    cards: [
      { title: 'Jupiter Spot Route', sub: 'Slot #314,892,408', value: '100% FILLED' },
      { title: 'Phoenix L2 Walk', sub: 'Slot #314,892,408', value: '100% FILLED' },
      { title: 'ALT + FOK Check', sub: 'Post-Fill Assertion', value: 'Passed ✓' },
      { title: 'Slot #314,892,408', sub: 'Atomic Settlement', value: 'Confirmed ✓' },
    ],
  },
];

const SAMPLE_PROOF_TX: ExecutionRecord = {
  pair: 'SOL Cash & Carry',
  slot: 314871044,
  cu: '384,120',
  bytes: '964',
  sig: '3xP2wK8mV4nR9tL1qJ6hG5dF2sA8zC4vBn',
  legs: [
    { venue: 'Jupiter Spot', ticker: 'SOL', side: 'LONG', detail: '+68.26 SOL @ $183.10' },
    { venue: 'Phoenix Perp', ticker: 'SOL-PERP', side: 'SHORT', detail: '-68.26 SOL @ $183.25' },
  ],
};

function formatSlot(slot: number) {
  return `#${Number(slot).toLocaleString('en-US')}`;
}

function formatUsd(val: number) {
  return `$${Number(val).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function shortSig(sig: string) {
  return `${sig.slice(0, 6)}…${sig.slice(-4)}`;
}

async function copyToClipboard(text: string) {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    document.body.removeChild(el);
    return true;
  } catch {
    return false;
  }
}

function computeCarryMetrics(market: CarryMarket, sizeUsd: number): ComputedCarryMarket {
  const slipMult =
    sizeUsd <= 1000
      ? 0.55
      : sizeUsd <= 10000
      ? 1.0
      : sizeUsd <= 25000
      ? 1.55
      : sizeUsd <= 50000
      ? 2.25
      : sizeUsd <= 100000
      ? 3.7
      : 6.4;

  const depthExceeded = sizeUsd > market.depthCapacityUsd;
  const depthRatio = sizeUsd / market.depthCapacityUsd;
  const depthStatus: ComputedCarryMarket['depthStatus'] = depthExceeded
    ? 'Depth Exceeded'
    : depthRatio > 0.45
    ? 'Moderate'
    : 'Deep';

  const slipBps = Number((market.baseSlipBps * slipMult).toFixed(1));
  const roundTripCostPct = (8 + slipBps * 2) / 100;
  const netApr = Number((market.fundingApr7d - roundTripCostPct * 4.2).toFixed(1));
  const dailyYieldPct = netApr / 365;
  const breakevenDays =
    netApr > 0.5 ? Number((roundTripCostPct / dailyYieldPct).toFixed(1)) : null;

  return {
    ...market,
    slipBps,
    netApr,
    breakevenDays,
    depthExceeded,
    depthStatus,
  };
}

function PairwrightMark({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <path
        d="M19.8 6.8A9.2 9.2 0 1 0 21.6 19.4A7.1 7.1 0 1 1 19.8 6.8Z"
        fill="#F4F4F5"
      />
      <circle cx="18.2" cy="13.8" r="2.1" fill="#F4F4F5" opacity="0.92" />
    </svg>
  );
}

function MainnetHeartbeat({
  slot,
  latencyMs = 18,
  compact = false,
}: {
  slot: number;
  latencyMs?: number;
  compact?: boolean;
}) {
  return (
    <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg pw-card-surface-subtle border border-white/[0.09]">
      <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0 overflow-visible" aria-hidden="true">
        <circle cx="12" cy="12" r="3.2" fill="none" stroke="#4ADE80" strokeWidth="0.95" opacity="0">
          <animate attributeName="r" values="3.2;10.5" dur="2.4s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.7;0" dur="2.4s" repeatCount="indefinite" />
        </circle>
        <circle cx="12" cy="12" r="3.2" fill="none" stroke="#4ADE80" strokeWidth="0.75" opacity="0">
          <animate attributeName="r" values="3.2;10.5" dur="2.4s" begin="1.15s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.5;0" dur="2.4s" begin="1.15s" repeatCount="indefinite" />
        </circle>
        <circle cx="12" cy="12" r="5.4" fill="none" stroke="#4ADE80" strokeOpacity="0.28" strokeWidth="0.7" />
        <circle cx="12" cy="12" r="2.2" fill="#6EE7B7" />
      </svg>
      <div className="flex items-center gap-1.5 font-mono text-[11px] leading-none pw-tabular">
        <span className="text-[#F4F4F5]">{formatSlot(slot)}</span>
        {!compact && (
          <>
            <span className="text-white/20">·</span>
            <span className="text-[#A1A1AA]">{latencyMs}ms</span>
          </>
        )}
      </div>
    </div>
  );
}

function HeroAtmosphereSvg() {
  return (
    <svg
      viewBox="0 0 1200 640"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 w-full h-full"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pwHeroRay" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="30%" stopColor="#FFFFFF" stopOpacity="0.2" />
          <stop offset="78%" stopColor="#D8E2DA" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      <path id="lpOrbitTL" d="M 0 170 C 130 170, 220 135, 315 215" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="0.75" />
      <path id="lpOrbitTR" d="M 1200 165 C 1070 165, 980 130, 885 210" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="0.75" />
      <path id="lpOrbitBL" d="M 0 470 C 135 470, 215 510, 320 445" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="0.75" />
      <path id="lpOrbitBR" d="M 1200 475 C 1065 475, 985 510, 885 445" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="0.75" />

      {[
        { href: '#lpOrbitTL', dur: '7.2s', begin: '0s' },
        { href: '#lpOrbitTR', dur: '8.0s', begin: '1.6s' },
        { href: '#lpOrbitBL', dur: '8.8s', begin: '2.9s' },
        { href: '#lpOrbitBR', dur: '7.6s', begin: '0.8s' },
      ].map((p, idx) => (
        <circle key={idx} r="1.8" fill="#F4F4F5" opacity="0.82">
          <animateMotion dur={p.dur} begin={p.begin} repeatCount="indefinite">
            <mpath href={p.href} />
          </animateMotion>
        </circle>
      ))}

      {[492, 528, 564, 600, 636, 672, 708].map((x, idx) => {
        const yStart = 420 + Math.abs(idx - 3) * 14;
        const dur = `${4.4 + (idx % 3) * 1.1}s`;
        const begin = `${idx * 0.52}s`;
        return (
          <g key={x}>
            <line x1={x} y1={yStart} x2={x} y2="640" stroke="url(#pwHeroRay)" strokeWidth="0.85" />
            <circle cx={x} cy={yStart} r="1.2" fill="#F4F4F5" opacity="0">
              <animate attributeName="cy" from={yStart} to="636" dur={dur} begin={begin} repeatCount="indefinite" />
              <animate attributeName="opacity" values="0;0.82;0.18;0" dur={dur} begin={begin} repeatCount="indefinite" />
            </circle>
          </g>
        );
      })}
    </svg>
  );
}

function VolatilityStressTestSandbox() {
  const [scenario, setScenario] = useState<'idle' | 'spike' | 'thin'>('idle');
  const [step, setStep] = useState<number>(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const triggerScenario = (type: 'spike' | 'thin') => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setScenario(type);
    setStep(1);
    timerRef.current = setTimeout(() => {
      setStep(2);
    }, 850);
  };

  const reset = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setScenario('idle');
    setStep(0);
  };

  const isSpike = scenario === 'spike';
  const isThin = scenario === 'thin';

  return (
    <section id="stress-test" className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-16 scroll-mt-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#63636E]">
            01 · Execution Architecture
          </p>
          <h2 className="text-2xl sm:text-[34px] font-normal tracking-[-0.03em] text-[#F4F4F5] mt-1.5">
            Volatility Stress-Test Sandbox
          </h2>
          <p className="text-[14px] text-[#A1A1AA] mt-2 max-w-xl">
            Multi-leg trades elsewhere execute sequentially across slots. Test what happens when
            price moves 2.4% or book depth vanishes mid-flight.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => triggerScenario('spike')}
            className={`px-3.5 py-2 rounded-lg text-[12px] font-medium transition-all cursor-pointer ${
              isSpike
                ? 'bg-[#F4F4F5] text-[#040405]'
                : 'pw-card-surface-subtle text-[#F4F4F5] border border-white/[0.14] hover:border-white/[0.26]'
            }`}
          >
            Trigger Volatility Spike (-2.4%)
          </button>
          <button
            type="button"
            onClick={() => triggerScenario('thin')}
            className={`px-3.5 py-2 rounded-lg text-[12px] font-medium transition-all cursor-pointer ${
              isThin
                ? 'bg-[#F4F4F5] text-[#040405]'
                : 'pw-card-surface-subtle text-[#A1A1AA] hover:text-[#F4F4F5] border border-white/[0.1] hover:border-white/[0.22]'
            }`}
          >
            Test Thin Book Revert
          </button>
          {scenario !== 'idle' && (
            <button
              type="button"
              onClick={reset}
              className="px-3 py-2 rounded-lg font-mono text-[11px] text-[#63636E] hover:text-[#F4F4F5] cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl pw-card-surface border border-white/[0.09] p-6 flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <div>
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#63636E]">
                Elsewhere · 2 Separate Transactions
              </span>
              <h3 className="text-[16px] font-medium text-[#F4F4F5] mt-0.5">Sequential Execution</h3>
            </div>
            <span
              className={`px-2.5 py-1 rounded-md font-mono text-[11px] pw-tabular border ${
                step === 2
                  ? 'bg-[#F87171]/12 border-[#F87171]/35 text-[#F87171]'
                  : 'bg-white/[0.04] border-white/[0.1] text-[#A1A1AA]'
              }`}
            >
              {step === 2
                ? isThin
                  ? '-$286.40 Unhedged'
                  : '-$142.80 Exposed'
                : 'Leg Risk Present'}
            </span>
          </div>

          <div className="rounded-xl pw-well-surface border border-white/[0.08] p-3">
            <svg viewBox="0 0 460 156" className="w-full h-auto block select-none">
              <line x1="28" y1="78" x2="432" y2="78" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />

              <rect
                x="156"
                y="26"
                width="148"
                height="104"
                rx="8"
                fill={step >= 1 ? 'rgba(248,113,113,0.08)' : 'rgba(255,255,255,0.025)'}
                stroke={step >= 1 ? 'rgba(248,113,113,0.35)' : 'rgba(255,255,255,0.08)'}
                strokeDasharray="4 4"
              />
              <text
                x="230"
                y="46"
                textAnchor="middle"
                fill={step >= 1 ? '#F87171' : '#63636E'}
                fontSize="9"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {step >= 1
                  ? isThin
                    ? 'BOOK PULLED (400ms)'
                    : 'PRICE SPIKE -2.4% (400ms)'
                  : '400ms SLOT GAP'}
              </text>

              {step === 1 && (
                <circle cx="156" cy="78" r="3" fill="#F87171">
                  <animate attributeName="cx" from="140" to="320" dur="0.85s" fill="freeze" />
                </circle>
              )}

              <rect x="18" y="54" width="124" height="48" rx="8" fill="#0d0f12" stroke="rgba(74,222,128,0.35)" />
              <text x="30" y="73" fill="#F4F4F5" fontSize="10.5" fontWeight="500">
                Tx 1 · Spot Buy
              </text>
              <text x="30" y="90" fill="#6EE7B7" fontSize="9" fontFamily="JetBrains Mono, ui-monospace, monospace">
                {step >= 1 ? 'FILLED #314892408' : 'Jupiter Spot'}
              </text>

              <rect
                x="318"
                y="54"
                width="124"
                height="48"
                rx="8"
                fill="#0d0f12"
                stroke={step === 2 ? 'rgba(248,113,113,0.6)' : 'rgba(255,255,255,0.12)'}
              />
              <text x="330" y="73" fill="#F4F4F5" fontSize="10.5" fontWeight="500">
                Tx 2 · Perp Short
              </text>
              <text
                x="330"
                y="90"
                fill={step === 2 ? '#F87171' : '#A1A1AA'}
                fontSize="9"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {step === 2
                  ? isThin
                    ? 'MISSED · NAKED LONG'
                    : 'SLIPPED -240 bps'
                  : 'Slot #314892409'}
              </text>
            </svg>
          </div>

          <p className="text-[12.5px] text-[#A1A1AA] mt-4">
            {step === 2
              ? isThin
                ? 'Leg 1 settled on Jupiter, then Phoenix liquidity moved before Tx 2 landed—leaving you holding unhedged spot exposure.'
                : 'Leg 1 filled on Slot #408, market dropped 2.4% before Tx 2 landed on Slot #409—locking in -$142.80 immediate slippage.'
              : 'Requires two separate signatures or an off-chain bot. Any price move between slots breaks your hedge.'}
          </p>
        </div>

        <div className="rounded-2xl pw-card-surface border border-white/[0.12] p-6 flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <div>
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#6EE7B7]">
                Pairwright · Single Solana Slot
              </span>
              <h3 className="text-[16px] font-medium text-[#F4F4F5] mt-0.5">Atomic Execution (1 Tx)</h3>
            </div>
            <span className="px-2.5 py-1 rounded-md font-mono text-[11px] pw-tabular bg-[#4ADE80]/10 border border-[#4ADE80]/30 text-[#6EE7B7]">
              $0.00 Unhedged Loss
            </span>
          </div>

          <div className="rounded-xl pw-well-surface border border-white/[0.08] p-3">
            <svg viewBox="0 0 460 156" className="w-full h-auto block select-none">
              <path
                id="stAtom1"
                d="M 152 46 C 218 46, 232 78, 286 78"
                fill="none"
                stroke={
                  step === 2
                    ? isThin
                      ? '#D4B483'
                      : '#4ADE80'
                    : 'rgba(255,255,255,0.22)'
                }
                strokeWidth="1.25"
                strokeDasharray={step === 2 && isThin ? '4 4' : 'none'}
              />
              <path
                id="stAtom2"
                d="M 152 110 C 218 110, 232 78, 286 78"
                fill="none"
                stroke={
                  step === 2
                    ? isThin
                      ? '#D4B483'
                      : '#4ADE80'
                    : 'rgba(255,255,255,0.22)'
                }
                strokeWidth="1.25"
                strokeDasharray={step === 2 && isThin ? '4 4' : 'none'}
              />

              {step <= 1 && (
                <>
                  <circle r="2.2" fill="#F4F4F5">
                    <animateMotion dur={step === 1 ? '0.6s' : '2.2s'} repeatCount="indefinite">
                      <mpath href="#stAtom1" />
                    </animateMotion>
                  </circle>
                  <circle r="2.2" fill="#F4F4F5">
                    <animateMotion dur={step === 1 ? '0.6s' : '2.2s'} repeatCount="indefinite">
                      <mpath href="#stAtom2" />
                    </animateMotion>
                  </circle>
                </>
              )}

              <rect x="18" y="24" width="134" height="44" rx="8" fill="#0d0f12" stroke="rgba(255,255,255,0.12)" />
              <text x="30" y="43" fill="#F4F4F5" fontSize="10.2" fontWeight="500">
                Ix 01 · Spot Buy
              </text>
              <text
                x="30"
                y="58"
                fill={step === 2 ? (isThin ? '#D4B483' : '#6EE7B7') : '#A1A1AA'}
                fontSize="8.8"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {step === 2 ? (isThin ? 'CLEAN REVERT' : '100% FILLED') : 'Jupiter Spot'}
              </text>

              <rect x="18" y="88" width="134" height="44" rx="8" fill="#0d0f12" stroke="rgba(255,255,255,0.12)" />
              <text x="30" y="107" fill="#F4F4F5" fontSize="10.2" fontWeight="500">
                Ix 02 · Perp Short
              </text>
              <text
                x="30"
                y="122"
                fill={step === 2 ? (isThin ? '#D4B483' : '#6EE7B7') : '#A1A1AA'}
                fontSize="8.8"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {step === 2 ? (isThin ? 'MIN-FILL GUARD' : '100% FILLED') : 'Phoenix Perp'}
              </text>

              <rect
                x="286"
                y="32"
                width="156"
                height="92"
                rx="12"
                fill="#0d0f12"
                stroke={
                  step === 2
                    ? isThin
                      ? 'rgba(212,180,131,0.5)'
                      : 'rgba(74,222,128,0.45)'
                    : 'rgba(255,255,255,0.16)'
                }
              />
              <text x="364" y="56" textAnchor="middle" fill="#63636E" fontSize="8.8" fontFamily="JetBrains Mono, ui-monospace, monospace">
                SLOT #314,892,408
              </text>
              <text x="364" y="79" textAnchor="middle" fill="#F4F4F5" fontSize="11.5" fontWeight="500">
                {step === 2
                  ? isThin
                    ? 'Tx Reverted Safely'
                    : 'Both Legs Settled'
                  : 'All-or-Nothing'}
              </text>
              <text
                x="364"
                y="100"
                textAnchor="middle"
                fill={step === 2 && isThin ? '#D4B483' : '#6EE7B7'}
                fontSize="9"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {step === 2
                  ? isThin
                    ? '0 FILLED · FUNDS SAFE'
                    : '0ms GAP · 0 LEG RISK'
                  : '1 WALLET SIGNATURE'}
              </text>
            </svg>
          </div>

          <p className="text-[12.5px] text-[#A1A1AA] mt-4">
            {step === 2
              ? isThin
                ? 'Phoenix FOK check detected thin depth and reverted the entire Versioned Tx. Neither leg filled—$0.00 unhedged exposure.'
                : 'Both Jupiter Spot and Phoenix Perp settled inside Slot #314,892,408 at the exact same instant—zero slot gap, zero leg risk.'
              : 'Both instructions live in one Solana Versioned Transaction. Either every leg fills inside the exact same slot, or all revert.'}
          </p>
        </div>
      </div>
    </section>
  );
}

function LandingCarryExplorer({
  onLoadCarryInTerminal,
}: {
  onLoadCarryInTerminal: () => void;
}) {
  const [sizeUsd, setSizeUsd] = useState(10000);
  const sizes = [1000, 10000, 50000, 100000, 250000];

  const rows = useMemo(() => {
    return CARRY_MARKETS_DATA.map((m) => computeCarryMetrics(m, sizeUsd)).sort((a, b) => {
      if (a.depthExceeded !== b.depthExceeded) return a.depthExceeded ? 1 : -1;
      return b.netApr - a.netApr;
    });
  }, [sizeUsd]);

  return (
    <section id="carry-preview" className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-16 scroll-mt-16">
      <div className="rounded-2xl pw-card-surface border border-white/[0.09] overflow-hidden">
        <div className="px-6 py-5 border-b border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#63636E]">
              02 · 7-Day Realized Funding · Phoenix L2 Depth
            </p>
            <h2 className="text-xl sm:text-[28px] font-normal tracking-[-0.03em] text-[#F4F4F5] mt-1">
              Live Size-Adjusted Carry &amp; Breakeven Explorer
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-black/40 border border-white/[0.09]">
            <span className="px-2.5 font-mono text-[10.5px] text-[#63636E]">SIZE:</span>
            {sizes.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSizeUsd(s)}
                className={`px-3 py-1.5 rounded-lg font-mono text-[11.5px] pw-tabular transition-colors cursor-pointer ${
                  sizeUsd === s
                    ? 'bg-[#F4F4F5] text-[#040405] font-medium'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                {s >= 1000 ? `$${s / 1000}k` : `$${s}`}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.07] font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#63636E]">
                <th className="py-3 pl-6 pr-4 font-normal">Spot + Perp Market</th>
                <th className="py-3 px-4 font-normal text-right">7d Realized Funding</th>
                <th className="py-3 px-4 font-normal text-right">Round-Trip Slippage</th>
                <th className="py-3 px-4 font-normal text-right">Net APR at {formatUsd(sizeUsd)}</th>
                <th className="py-3 px-4 font-normal text-right">Breakeven Days</th>
                <th className="py-3 pl-4 pr-6 font-normal text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-[13px]">
              {rows.map((row) => (
                <tr key={row.symbol} className="group hover:bg-white/[0.03] transition-colors">
                  <td className="py-3.5 pl-6 pr-4">
                    <div className="flex items-center gap-2.5">
                      <span className="font-medium text-[#F4F4F5]">
                        {row.symbol} / {row.symbol}-PERP
                      </span>
                      <span className="px-1.5 py-0.5 rounded font-mono text-[9.5px] bg-white/[0.05] border border-white/[0.08] text-[#A1A1AA]">
                        {row.category}
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono pw-tabular text-[#A1A1AA]">
                    +{row.fundingApr7d.toFixed(1)}%
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono pw-tabular">
                    {row.depthExceeded ? (
                      <span className="px-2 py-0.5 rounded bg-[#D4B483]/12 border border-[#D4B483]/35 text-[#D4B483] text-[10.5px]">
                        Depth Exceeded
                      </span>
                    ) : (
                      <span className="text-[#A1A1AA]">{row.slipBps.toFixed(1)} bps</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono pw-tabular">
                    {row.depthExceeded ? (
                      <span className="text-[#63636E]">Cap {formatUsd(row.depthCapacityUsd)}</span>
                    ) : (
                      <span className="text-[#6EE7B7] font-medium">+{row.netApr.toFixed(1)}%</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono pw-tabular text-[#F4F4F5]">
                    {row.depthExceeded || !row.breakevenDays ? '—' : `${row.breakevenDays.toFixed(1)}d`}
                  </td>
                  <td className="py-3.5 pl-4 pr-6 text-right">
                    <button
                      type="button"
                      disabled={row.depthExceeded}
                      onClick={onLoadCarryInTerminal}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-mono text-[11px] bg-white/[0.05] border border-white/[0.11] text-[#F4F4F5] hover:bg-[#F4F4F5] hover:text-[#040405] disabled:opacity-35 disabled:hover:bg-white/[0.05] disabled:hover:text-[#F4F4F5] transition-colors cursor-pointer"
                    >
                      Load in Terminal →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function LandingPairAnalyticsAndPresets({
  onOpenHref,
  onCopyLink,
}: {
  onOpenHref: (href: string) => void;
  onCopyLink: (url: string, label: string) => void;
}) {
  const [pairKey, setPairKey] = useState<'NVDA / AMD' | 'SOL / ETH' | 'JTO / PYTH'>('NVDA / AMD');
  const [sizing, setSizing] = useState<'dollar' | 'beta'>('beta');
  const preset = PAIR_ANALYTICS_PRESETS[pairKey];

  const longWeight =
    sizing === 'dollar'
      ? 50.0
      : Number(((1 / preset.longVol / (1 / preset.longVol + 1 / preset.shortVol)) * 100).toFixed(1));
  const shortWeight = Number((100 - longWeight).toFixed(1));

  return (
    <section id="architecture" className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-16 scroll-mt-16">
      <div className="mb-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#63636E]">
          03 · Quantitative Pair Sizing &amp; Shareable Presets
        </p>
        <h2 className="text-2xl sm:text-[34px] font-normal tracking-[-0.03em] text-[#F4F4F5] mt-1.5">
          Volatility-Weighted Spreads &amp; 1-Click Share Links
        </h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 rounded-2xl pw-card-surface border border-white/[0.09] p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-black/45 border border-white/[0.09]">
                {(Object.keys(PAIR_ANALYTICS_PRESETS) as Array<'NVDA / AMD' | 'SOL / ETH' | 'JTO / PYTH'>).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPairKey(k)}
                    className={`px-3 py-1.5 rounded-md font-mono text-[11px] transition-colors cursor-pointer ${
                      pairKey === k
                        ? 'bg-[#F4F4F5] text-[#040405] font-medium'
                        : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-black/45 border border-white/[0.09]">
                {(
                  [
                    { id: 'dollar', label: 'Dollar-Neutral' },
                    { id: 'beta', label: 'Beta-Neutral (Vol)' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSizing(m.id)}
                    className={`px-2.5 py-1.5 rounded-md font-mono text-[10.5px] transition-colors cursor-pointer ${
                      sizing === m.id
                        ? 'bg-white/[0.12] text-[#F4F4F5]'
                        : 'text-[#63636E] hover:text-[#A1A1AA]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 mb-4 font-mono pw-tabular">
              <div className="p-3 rounded-xl pw-well-surface border border-white/[0.08]">
                <div className="text-[10px] text-[#63636E]">LONG · {preset.longTicker}</div>
                <div className="text-[15px] text-[#6EE7B7] mt-1">{longWeight.toFixed(1)}%</div>
              </div>
              <div className="p-3 rounded-xl pw-well-surface border border-white/[0.08]">
                <div className="text-[10px] text-[#63636E]">SHORT · {preset.shortTicker}</div>
                <div className="text-[15px] text-[#F87171] mt-1">{shortWeight.toFixed(1)}%</div>
              </div>
              <div className="p-3 rounded-xl pw-well-surface border border-white/[0.08]">
                <div className="text-[10px] text-[#63636E]">LOG-RATIO Z-SCORE</div>
                <div className="text-[15px] text-[#F4F4F5] mt-1">
                  {preset.zScore > 0 ? `+${preset.zScore.toFixed(2)}σ` : `${preset.zScore.toFixed(2)}σ`}
                </div>
              </div>
            </div>

            {/* Real TradingView lightweight-charts canvas */}
            <div className="rounded-xl pw-well-surface border border-white/[0.08] p-2.5">
              <LandingPairChart
                pairKey={pairKey}
                ratioNow={preset.ratioNow}
                targetZ={preset.zScore}
                height={232}
              />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between font-mono text-[11px] text-[#63636E] pw-tabular">
            <span>OLS Beta: {preset.olsBeta} · 30d Corr (ρ): {preset.corr30d}</span>
            <span>Scrub chart for exact ratio &amp; Z-score</span>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col justify-between gap-4">
          {SHAREABLE_PRESET_CARDS.map((card) => (
            <div
              key={card.id}
              className="rounded-2xl pw-card-surface-subtle border border-white/[0.09] hover:border-white/[0.2] p-5 transition-colors flex flex-col justify-between"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-white/[0.05] border border-white/[0.09] text-[#A1A1AA]">
                    {card.tag}
                  </span>
                  <h3 className="text-[15px] font-medium text-[#F4F4F5] mt-2">{card.title}</h3>
                  <p className="text-[12px] text-[#A1A1AA] mt-0.5">{card.subtitle}</p>
                </div>
                <span className="font-mono text-[12px] text-[#F4F4F5] pw-tabular shrink-0">
                  {formatUsd(card.notional)}
                </span>
              </div>

              <div className="mt-4 pt-3.5 border-t border-white/[0.08] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onCopyLink(card.shareUrl, card.title)}
                  className="px-3 py-1.5 rounded-lg font-mono text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] bg-white/[0.04] border border-white/[0.1] hover:border-white/[0.2] transition-colors cursor-pointer"
                >
                  Copy Link
                </button>
                <button
                  type="button"
                  onClick={() => onOpenHref(card.terminalHref)}
                  className="px-3.5 py-1.5 rounded-lg font-mono text-[11px] font-medium bg-[#F4F4F5] text-[#040405] hover:bg-white transition-colors cursor-pointer"
                >
                  Open Ticket →
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function LandingAtomicEngineShowcase() {
  const [stepIdx, setStepIdx] = useState(0);
  const active = ATOMIC_ENGINE_STEPS[stepIdx];

  const nextStep = () => setStepIdx((i) => (i + 1) % ATOMIC_ENGINE_STEPS.length);
  const prevStep = () => setStepIdx((i) => (i - 1 + ATOMIC_ENGINE_STEPS.length) % ATOMIC_ENGINE_STEPS.length);

  return (
    <section id="atomic-engine" className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-16 scroll-mt-16">
      <div className="rounded-[28px] bg-[#060709] border border-white/[0.09] p-6 sm:p-10 pw-specular relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 pw-mist-tr opacity-75" />
        <div className="pointer-events-none absolute inset-0 pw-mist-bl opacity-70" />

        <div className="relative z-10 text-center max-w-xl mx-auto mb-10">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#63636E]">
            04 · Single-Slot Pipeline
          </p>
          <h2 className="text-2xl sm:text-[38px] font-normal tracking-[-0.03em] text-[#F4F4F5] mt-1.5">
            Atomic Engine Architecture
          </h2>
          <p className="text-[13.5px] text-[#A1A1AA] mt-2">
            From Phoenix L2 depth walking to single-slot Solflare settlement in one verifiable loop.
          </p>
        </div>

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 relative min-h-[320px] flex flex-col justify-between">
            <svg
              viewBox="0 0 600 320"
              className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
              aria-hidden="true"
            >
              <path
                id="aeTrack1"
                d="M -10 250 C 160 275, 360 210, 535 58"
                fill="none"
                stroke="rgba(255,255,255,0.1)"
                strokeWidth="0.9"
              />
              <path
                d="M 20 300 C 195 292, 400 228, 575 104"
                fill="none"
                stroke="rgba(255,255,255,0.06)"
                strokeWidth="0.8"
                strokeDasharray="3 5"
              />
              <circle r="2" fill="#F4F4F5" opacity="0.85">
                <animateMotion dur="8s" repeatCount="indefinite">
                  <mpath href="#aeTrack1" />
                </animateMotion>
              </circle>
            </svg>

            <div className="relative z-10 mb-5">
              <p className="font-mono text-[11px] text-[#63636E]">{active.statLabel}</p>
              <div className="text-3xl sm:text-[42px] font-normal tracking-[-0.03em] text-[#F4F4F5] font-mono pw-tabular">
                {active.statValue}
              </div>
            </div>

            <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {active.cards.map((card, idx) => {
                const isLit = active.activeCard === idx;
                return (
                  <div
                    key={card.title}
                    className={`rounded-xl px-4 py-3 border transition-all ${
                      isLit
                        ? 'bg-white/[0.08] border-white/[0.24]'
                        : 'pw-card-surface-subtle border-white/[0.09]'
                    }`}
                    style={{ transitionTimingFunction: EASE_INST }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-medium text-[#F4F4F5]">{card.title}</span>
                      <span
                        className={`font-mono text-[11px] pw-tabular ${
                          card.value.includes('FILLED') || card.value.includes('✓')
                            ? 'text-[#6EE7B7]'
                            : 'text-[#A1A1AA]'
                        }`}
                      >
                        {card.value}
                      </span>
                    </div>
                    <div className="font-mono text-[10.5px] text-[#63636E] mt-1">{card.sub}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col items-center justify-center">
            <button
              type="button"
              onClick={nextStep}
              className="relative group focus:outline-none cursor-pointer"
              aria-label={`Active ${active.code}: ${active.name}. Click to advance.`}
            >
              <svg viewBox="0 0 260 260" className="w-[240px] sm:w-[260px] h-[240px] sm:h-[260px]">
                <defs>
                  <radialGradient id="aeDialCore" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#16181C" />
                    <stop offset="100%" stopColor="#07080A" />
                  </radialGradient>
                  <linearGradient id="aeArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.1" />
                    <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.92" />
                    <stop offset="100%" stopColor="#D8E2DA" stopOpacity="0.24" />
                  </linearGradient>
                </defs>

                <circle cx="130" cy="130" r="122" fill="rgba(12,13,15,0.65)" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
                <circle cx="130" cy="130" r="98" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                <circle cx="130" cy="130" r="72" fill="rgba(255,255,255,0.02)" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />

                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                  <line
                    key={deg}
                    x1="130"
                    y1="14"
                    x2="130"
                    y2="28"
                    stroke="rgba(255,255,255,0.1)"
                    strokeWidth="0.85"
                    transform={`rotate(${deg} 130 130)`}
                  />
                ))}

                <g
                  style={{
                    transform: `rotate(${active.angle}deg)`,
                    transformOrigin: '130px 130px',
                    transition: `transform 650ms ${EASE_INST}`,
                  }}
                >
                  <path d="M 130 58 A 72 72 0 0 1 202 130" fill="none" stroke="url(#aeArcGrad)" strokeWidth="9" />
                  <circle cx="181" cy="79" r="2.2" fill="#FFFFFF" />
                </g>

                <circle
                  cx="130"
                  cy="130"
                  r="48"
                  fill="url(#aeDialCore)"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="1"
                  className="group-hover:stroke-white/30 transition-colors"
                />

                <path d="M131.5 106L124 118.5H129.8L128.6 126.5L136.5 114H130.6L131.5 106Z" fill="#F4F4F5" />
                <text x="130" y="144" textAnchor="middle" fill="#F4F4F5" fontSize="12" fontWeight="500">
                  {active.code}
                </text>
                <text x="130" y="158" textAnchor="middle" fill="#A1A1AA" fontSize="9.2" fontFamily="JetBrains Mono, ui-monospace, monospace">
                  {active.name}
                </text>
              </svg>
            </button>
          </div>
        </div>

        <div className="relative z-10 mt-8 pt-5 border-t border-white/[0.08] flex flex-col sm:flex-row items-start sm:items-center gap-4">
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={prevStep}
              className="w-8 h-8 rounded-full bg-white/[0.04] border border-white/[0.1] text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center justify-center cursor-pointer"
              aria-label="Previous step"
            >
              ↑
            </button>
            <button
              type="button"
              onClick={nextStep}
              className="w-8 h-8 rounded-full bg-white/[0.04] border border-white/[0.1] text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center justify-center cursor-pointer"
              aria-label="Next step"
            >
              ↓
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ATOMIC_ENGINE_STEPS.map((st, idx) => {
              const selected = stepIdx === idx;
              return (
                <button
                  key={st.code}
                  type="button"
                  onClick={() => setStepIdx(idx)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-mono transition-all cursor-pointer ${
                    selected
                      ? 'bg-[#F4F4F5] text-[#040405] font-medium'
                      : 'bg-white/[0.035] border border-white/[0.09] text-[#A1A1AA] hover:text-[#F4F4F5]'
                  }`}
                >
                  <span>✦</span>
                  <span>{st.pillLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function MainnetProofModal({
  tx,
  onClose,
  onOpenTerminal,
}: {
  tx: ExecutionRecord | null;
  onClose: () => void;
  onOpenTerminal: () => void;
}) {
  if (!tx) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl pw-card-surface border border-white/[0.14] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between pb-4 border-b border-white/[0.08]">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#63636E]">
              Single-Slot Mainnet Proof · Solscan Trace
            </p>
            <h3 className="text-[17px] font-medium tracking-[-0.02em] text-[#F4F4F5] mt-1">
              {tx.pair}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/[0.1] text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center justify-center text-xs cursor-pointer"
            aria-label="Close proof modal"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-2.5 font-mono text-[11.5px] pw-tabular">
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg pw-well-surface border border-white/[0.08]">
            <span className="text-[#63636E]">Signature</span>
            <span className="text-[#F4F4F5]">{shortSig(tx.sig)}</span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg pw-well-surface border border-white/[0.08]">
            <span className="text-[#63636E]">Confirmed Slot</span>
            <span className="text-[#6EE7B7]">{formatSlot(tx.slot)} · Finalized</span>
          </div>

          <div className="pt-1 space-y-2">
            {tx.legs.map((leg, i) => (
              <div
                key={i}
                className="px-3.5 py-2.5 rounded-lg pw-well-surface border border-white/[0.08] flex items-center justify-between gap-2"
              >
                <div>
                  <div className="text-[#F4F4F5]">
                    Ix 0{i + 1} · {leg.venue} ({leg.ticker})
                  </div>
                  <div className="text-[10.5px] text-[#63636E] mt-0.5">{leg.detail}</div>
                </div>
                <span className="px-2 py-0.5 rounded bg-[#4ADE80]/10 border border-[#4ADE80]/30 text-[#6EE7B7] text-[10px]">
                  100% FILLED
                </span>
              </div>
            ))}
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A1A1AA]">
            <span>
              CU: <strong className="text-[#F4F4F5] font-normal">{tx.cu}</strong> · Size:{' '}
              <strong className="text-[#F4F4F5] font-normal">{tx.bytes} B</strong> · 0 Leg Risk
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTerminal();
              }}
              className="text-[#F4F4F5] hover:underline cursor-pointer"
            >
              Open Terminal ↗
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PairwrightApp() {
  const router = useRouter();
  const [slot, setSlot] = useState(INITIAL_SLOT);
  const [latencyMs, setLatencyMs] = useState(18);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; detail: string } | null>(null);
  const [proofModalTx, setProofModalTx] = useState<ExecutionRecord | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setSlot((prev) => prev + 1);
      setLatencyMs(16 + Math.floor(Math.random() * 6));
    }, 520);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProofModalTx(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const showToast = useCallback((message: string, detail = '') => {
    setToast({ message, detail });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 2800);
  }, []);

  const handleCopyLink = useCallback(
    async (url: string, label: string) => {
      await copyToClipboard(url);
      showToast(`${label} copied`, url.replace('https://', ''));
    },
    [showToast]
  );

  const goTo = useCallback(
    (href: string) => {
      router.push(href);
    },
    [router]
  );

  const heroNodes = [
    {
      id: 'nvda',
      pos: 'top-[132px] left-[54px]',
      title: 'NVDA / AMD',
      metric: 'Z +1.84 · Beta 0.84',
      align: 'left',
      action: () => goTo('/?legs=NVDA:long,AMD:short'),
    },
    {
      id: 'sol',
      pos: 'top-[132px] right-[54px]',
      title: 'SOL Carry',
      metric: '21.4% Net APR',
      align: 'right',
      action: () => goTo('/carry'),
    },
    {
      id: 'basket',
      pos: 'bottom-[118px] left-[64px]',
      title: '4-Leg Basket',
      metric: '1 Tx · Versioned v0',
      align: 'left',
      action: () => goTo('/?legs=SOL:long,JTO:long,ETH:short,PYTH:short'),
    },
    {
      id: 'jup-phx',
      pos: 'bottom-[118px] right-[64px]',
      title: 'Phoenix + Jupiter',
      metric: '0 Leg Risk · Atomic',
      align: 'right',
      action: () => setProofModalTx(SAMPLE_PROOF_TX),
    },
  ];

  return (
    <div className="pw-v2-root relative min-h-screen bg-[#040405] text-[#F4F4F5] antialiased selection:bg-white/20 selection:text-white overflow-x-hidden">
      <svg className="pointer-events-none fixed inset-0 z-40 w-full h-full opacity-[0.04]" aria-hidden="true">
        <filter id="pwLandingGrain">
          <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="3" stitchTiles="stitch" />
        </filter>
        <rect width="100%" height="100%" filter="url(#pwLandingGrain)" />
      </svg>

      <header className="relative z-30 max-w-[1260px] mx-auto px-4 sm:px-6 pt-5 pb-3 bg-transparent border-0">
        <div className="flex items-center justify-between gap-3">
          <a href="#top" className="flex items-center gap-2.5">
            <PairwrightMark className="w-6 h-6" />
            <span className="text-[14px] font-medium tracking-[-0.01em] text-[#F4F4F5]">
              Pairwright
            </span>
          </a>

          <nav
            aria-label="Landing Navigation"
            className="hidden md:flex items-center gap-1 bg-white/[0.035] border border-white/[0.08] backdrop-blur-xl rounded-full px-2 py-1.5 pw-specular"
          >
            {[
              { label: 'Stress Test', href: '#stress-test' },
              { label: 'Carry Preview', href: '#carry-preview' },
              { label: 'Analytics', href: '#architecture' },
              { label: 'Atomic Engine', href: '#atomic-engine' },
            ].map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="px-3.5 py-1 rounded-full text-[12px] text-[#A1A1AA] hover:text-[#F4F4F5] transition-colors border-0"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2.5">
            <div className="hidden sm:block">
              <MainnetHeartbeat slot={slot} latencyMs={latencyMs} compact />
            </div>
            <button
              type="button"
              onClick={() => goTo('/')}
              className="px-4 py-2 rounded-full text-[12.5px] font-medium bg-[#F4F4F5] text-[#040405] hover:bg-white hover:-translate-y-0.5 transition-all cursor-pointer"
              style={{ transitionTimingFunction: EASE_INST }}
            >
              Open Terminal ↗
            </button>
          </div>
        </div>
      </header>

      <section id="top" className="relative z-10 max-w-[1260px] mx-auto px-4 sm:px-6 pt-2">
        <div className="relative rounded-[28px] bg-[#060709] border border-white/[0.08] pw-specular overflow-hidden min-h-[590px] sm:min-h-[630px] flex flex-col justify-between">
          <div className="pointer-events-none absolute inset-0 pw-mist-tr" />
          <div className="pointer-events-none absolute inset-0 pw-mist-bl" />

          <HeroAtmosphereSvg />

          <div className="hidden lg:block">
            {heroNodes.map((node) => {
              const isHover = hoveredNode === node.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  onMouseEnter={() => setHoveredNode(node.id)}
                  onMouseLeave={() => setHoveredNode(null)}
                  onClick={node.action}
                  className={`absolute ${node.pos} z-20 flex items-center gap-2.5 px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                    isHover
                      ? 'bg-[#0E1014]/95 border-white/[0.24] -translate-y-0.5'
                      : 'bg-[#0A0B0D]/75 border-white/[0.09]'
                  }`}
                  style={{ transitionTimingFunction: EASE_INST }}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full transition-colors ${
                      isHover ? 'bg-[#6EE7B7]' : 'bg-[#F4F4F5]'
                    }`}
                  />
                  <div className={node.align === 'right' ? 'text-right' : 'text-left'}>
                    <div className="text-[12px] font-medium text-[#F4F4F5]">{node.title}</div>
                    <div className="font-mono text-[10.5px] text-[#A1A1AA] pw-tabular">
                      {node.metric}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="relative z-10 flex-1 flex flex-col items-center justify-center text-center px-5 py-16">
            <button
              type="button"
              onClick={() => setProofModalTx(SAMPLE_PROOF_TX)}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0A0B0D]/85 border border-white/[0.1] text-[11.5px] font-mono text-[#A1A1AA] hover:text-[#F4F4F5] hover:border-white/[0.2] transition-colors cursor-pointer mb-7"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80]" />
              <span>Live on Solana Mainnet · app.pairwright.xyz</span>
            </button>

            <h1 className="pw-headline-grad font-normal tracking-[-0.03em] text-4xl sm:text-5xl md:text-[60px] leading-[1.06] max-w-3xl">
              One-signature atomic execution for hedged trades.
            </h1>

            <p className="mt-5 text-[14.5px] sm:text-[15.5px] text-[#A1A1AA] max-w-xl mx-auto leading-relaxed">
              Pack up to four Phoenix perp orders or a Jupiter spot buy plus a Phoenix perp short
              into one wallet-signed Solana transaction. Every leg fills in full, or the entire
              transaction reverts.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => goTo('/')}
                className="px-6 py-2.5 rounded-full text-[13px] font-medium bg-[#F4F4F5] text-[#040405] hover:bg-white hover:-translate-y-0.5 transition-all cursor-pointer"
                style={{ transitionTimingFunction: EASE_INST }}
              >
                Open Terminal ↗
              </button>
              <button
                type="button"
                onClick={() => goTo('/replay')}
                className="px-5 py-2.5 rounded-full text-[13px] font-normal bg-white/[0.06] border border-white/[0.15] text-[#F4F4F5] hover:bg-white/[0.11] transition-colors cursor-pointer"
              >
                Try Replay (No Wallet)
              </button>
              <button
                type="button"
                onClick={() => setProofModalTx(SAMPLE_PROOF_TX)}
                className="px-5 py-2.5 rounded-full text-[13px] font-normal bg-white/[0.03] border border-white/[0.1] text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                Simulate Atomic Proof
              </button>
            </div>
          </div>

          <div className="relative z-10 px-6 sm:px-8 pb-6 flex items-center justify-between font-mono text-[11px] text-[#63636E]">
            <a href="#stress-test" className="hover:text-[#F4F4F5] transition-colors">
              ↓ 01/04 · Stress Test
            </a>
            <span>Phoenix Perps · Jupiter v6 · Solflare</span>
          </div>
        </div>
      </section>

      <VolatilityStressTestSandbox />
      <LandingCarryExplorer onLoadCarryInTerminal={() => goTo('/carry')} />
      <LandingPairAnalyticsAndPresets onOpenHref={goTo} onCopyLink={handleCopyLink} />
      <LandingAtomicEngineShowcase />

      <footer className="relative z-10 border-t border-white/[0.08] mt-10 mb-0 pt-0">
        <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-[12px] text-[#63636E]">
          <div className="flex items-center gap-2.5">
            <PairwrightMark className="w-4 h-4" />
            <span className="text-[#A1A1AA]">Pairwright</span>
            <span>·</span>
            <span className="font-mono">app.pairwright.xyz</span>
          </div>
          <div className="flex items-center gap-4 font-mono text-[11px]">
            <button type="button" onClick={() => goTo('/')} className="hover:text-[#F4F4F5] cursor-pointer">
              Trade Terminal
            </button>
            <button type="button" onClick={() => goTo('/carry')} className="hover:text-[#F4F4F5] cursor-pointer">
              Carry Scanner
            </button>
            <button type="button" onClick={() => goTo('/positions')} className="hover:text-[#F4F4F5] cursor-pointer">
              Positions
            </button>
            <button type="button" onClick={() => goTo('/replay')} className="hover:text-[#F4F4F5] cursor-pointer">
              7-Day Replay
            </button>
          </div>
        </div>
      </footer>

      <MainnetProofModal
        tx={proofModalTx}
        onClose={() => setProofModalTx(null)}
        onOpenTerminal={() => goTo('/')}
      />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl pw-card-surface border border-white/[0.16] px-4 py-3 shadow-2xl">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] shrink-0" />
            <span className="text-[12.5px] font-medium text-[#F4F4F5]">{toast.message}</span>
          </div>
          {toast.detail && (
            <div className="font-mono text-[10.5px] text-[#A1A1AA] mt-1 pl-3.5 truncate">
              {toast.detail}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
