"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import './pairwright-v2.css';

/**
 * ============================================================================
 * PAIRWRIGHT (app.pairwright.xyz)
 * Unified Institutional Landing Page + Redesigned Solana Atomic Trading Terminal
 *
 * Design System:
 *  - Obsidian Void (#040405) & Elevated Chrome (#0A0B0D / rgba(14,15,17,0.84))
 *  - Crisp 1px Hairline Borders (rgba(255,255,255,0.08)) & Top Specular Edge
 *  - Monochrome Primary Hierarchy (#F4F4F5 / #A1A1AA / #63636E)
 *  - Restrained Semantic Trading Signals Only (#4ADE80 / #6EE7B7, #F87171, #D4B483)
 *  - Volumetric Pearl-Celadon Mist & Film Grain strictly on Landing Page
 *  - Solid, Ultra-Crisp Data Surfaces in Inner Trading Terminal
 *  - Institutional Easing: cubic-bezier(0.16, 1, 0.3, 1)
 * ============================================================================
 */

// ----------------------------------------------------------------------------
// Types
// ----------------------------------------------------------------------------

type ViewMode = 'landing' | 'terminal';
type TerminalTab = 'trade' | 'scanner' | 'positions';
type TradeMode = 'pair' | 'carry' | 'basket';
type SizingMethod = 'dollar' | 'vol' | 'beta';
type Side = 'LONG' | 'SHORT';
type Timeframe = '1H' | '4H' | '1D' | '7D';
type PipePhase = 'idle' | 'signing' | 'simulating' | 'confirmed' | 'reverted';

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

interface TradeLeg {
  id: string;
  ticker: string;
  side: Side;
  venue: string;
  price: number;
  vol: number;
  beta: number;
}

interface AllocatedLeg extends TradeLeg {
  weightPct: number;
  usd: number;
  qty: number;
}

interface TradeConfig {
  presetKey: string;
  mode: TradeMode;
  sizingMethod: SizingMethod;
  notional: number;
  leverage: number;
  strictFok: boolean;
  legs: TradeLeg[];
}

interface QuickTerminalPreset {
  key: string;
  label: string;
  mode: TradeMode;
  sizingMethod: SizingMethod;
  notional: number;
  leverage: number;
  legs: TradeLeg[];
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
  legs: TradeLeg[];
}

interface PositionLeg {
  ticker: string;
  side: Side;
  venue: string;
  usd: number;
  fillPrice: number;
}

interface HedgedPosition {
  id: string;
  name: string;
  type: string;
  notional: number;
  collateral: number;
  longMargin: number;
  shortMargin: number;
  healthPct: number;
  skewDeg: number;
  nearestLiqPct: number;
  unrealizedPnl: number;
  accruedCarry7d: number;
  slot: number;
  sig: string;
  legs: PositionLeg[];
}

interface ExecutionLeg {
  venue: string;
  ticker: string;
  side: string;
  detail: string;
}

interface ExecutionRecord {
  id?: string;
  time?: string;
  pair: string;
  mode?: string;
  size?: string;
  slot: number;
  cu?: string;
  bytes?: string;
  sig: string;
  status?: string;
  legs: ExecutionLeg[];
}

interface PairPresetData {
  id: string;
  longTicker: string;
  shortTicker: string;
  longPrice: number;
  shortPrice: number;
  longVol: number;
  shortVol: number;
  olsBeta: number;
  corr30d: number;
  funding7d: string;
  ratioNow: number;
  zScore: number;
  series: Record<Timeframe, number[]>;
}

export interface PairwrightAppProps {
  initialView?: ViewMode;
  initialTab?: TerminalTab;
}

// ----------------------------------------------------------------------------
// Constants & Shared Market Datasets
// ----------------------------------------------------------------------------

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
  {
    symbol: 'JUP',
    name: 'Jupiter',
    category: 'Crypto',
    spotPrice: 1.14,
    perpPrice: 1.142,
    fundingApr7d: 26.9,
    baseSlipBps: 5.4,
    depthCapacityUsd: 210000,
    vol30d: 0.79,
    beta: 1.21,
    corr: 0.88,
  },
  {
    symbol: 'BONK',
    name: 'Bonk',
    category: 'Crypto',
    spotPrice: 0.0000314,
    perpPrice: 0.0000315,
    fundingApr7d: 34.5,
    baseSlipBps: 8.8,
    depthCapacityUsd: 130000,
    vol30d: 1.12,
    beta: 1.48,
    corr: 0.81,
  },
  {
    symbol: 'BTC',
    name: 'Bitcoin',
    category: 'Crypto',
    spotPrice: 96420.0,
    perpPrice: 96462.0,
    fundingApr7d: 16.2,
    baseSlipBps: 1.9,
    depthCapacityUsd: 880000,
    vol30d: 0.41,
    beta: 0.71,
    corr: 0.87,
  },
  {
    symbol: 'AMD',
    name: 'AMD Perp',
    category: 'Stock Perps',
    spotPrice: 158.4,
    perpPrice: 158.48,
    fundingApr7d: 11.4,
    baseSlipBps: 4.5,
    depthCapacityUsd: 260000,
    vol30d: 0.52,
    beta: 1.16,
    corr: 0.89,
  },
  {
    symbol: 'TSLA',
    name: 'Tesla Perp',
    category: 'Stock Perps',
    spotPrice: 346.2,
    perpPrice: 346.55,
    fundingApr7d: 19.4,
    baseSlipBps: 4.8,
    depthCapacityUsd: 295000,
    vol30d: 0.61,
    beta: 1.28,
    corr: 0.72,
  },
  {
    symbol: 'COIN',
    name: 'Coinbase Perp',
    category: 'Stock Perps',
    spotPrice: 288.6,
    perpPrice: 288.42,
    fundingApr7d: -4.2,
    baseSlipBps: 5.7,
    depthCapacityUsd: 185000,
    vol30d: 0.74,
    beta: 1.41,
    corr: 0.84,
  },
  {
    symbol: 'PYTH',
    name: 'Pyth Network',
    category: 'Crypto',
    spotPrice: 0.482,
    perpPrice: 0.4828,
    fundingApr7d: 21.8,
    baseSlipBps: 7.4,
    depthCapacityUsd: 145000,
    vol30d: 0.84,
    beta: 1.26,
    corr: 0.85,
  },
];

const EXTRA_BASKET_LEG_CATALOG = [
  { ticker: 'NVDA-PERP', price: 142.91, vol: 0.44, beta: 0.84, venue: 'Phoenix Perp' },
  { ticker: 'AMD-PERP', price: 158.48, vol: 0.52, beta: 1.16, venue: 'Phoenix Perp' },
  { ticker: 'SOL-PERP', price: 184.34, vol: 0.62, beta: 1.0, venue: 'Phoenix Perp' },
  { ticker: 'ETH-PERP', price: 3414.2, vol: 0.51, beta: 0.82, venue: 'Phoenix Perp' },
  { ticker: 'JTO-PERP', price: 3.426, vol: 0.88, beta: 1.34, venue: 'Phoenix Perp' },
  { ticker: 'TSLA-PERP', price: 346.55, vol: 0.61, beta: 1.28, venue: 'Phoenix Perp' },
  { ticker: 'JUP-PERP', price: 1.142, vol: 0.79, beta: 1.21, venue: 'Phoenix Perp' },
  { ticker: 'PYTH-PERP', price: 0.4828, vol: 0.84, beta: 1.26, venue: 'Phoenix Perp' },
];

const PAIR_ANALYTICS_PRESETS: Record<'NVDA / AMD' | 'SOL / ETH' | 'JTO / PYTH', PairPresetData> = {
  'NVDA / AMD': {
    id: 'NVDA / AMD',
    longTicker: 'NVDA-PERP',
    shortTicker: 'AMD-PERP',
    longPrice: 142.91,
    shortPrice: 158.48,
    longVol: 0.44,
    shortVol: 0.52,
    olsBeta: 0.84,
    corr30d: 0.89,
    funding7d: '+3.2% net',
    ratioNow: 0.9018,
    zScore: 1.84,
    series: {
      '1H': [0.42, 0.56, 0.71, 0.63, 0.88, 1.05, 0.98, 1.19, 1.31, 1.24, 1.48, 1.62, 1.55, 1.71, 1.79, 1.84],
      '4H': [-0.35, -0.18, 0.04, 0.22, 0.15, 0.49, 0.68, 0.82, 0.74, 1.09, 1.34, 1.21, 1.44, 1.65, 1.72, 1.84],
      '1D': [-1.42, -1.18, -0.84, -0.61, -0.32, -0.45, -0.08, 0.24, 0.58, 0.41, 0.89, 1.16, 1.39, 1.54, 1.76, 1.84],
      '7D': [-1.85, -1.52, -0.94, -0.41, 0.12, 0.44, -0.15, -0.62, -0.28, 0.19, 0.65, 0.98, 1.27, 1.48, 1.69, 1.84],
    },
  },
  'SOL / ETH': {
    id: 'SOL / ETH',
    longTicker: 'SOL-PERP',
    shortTicker: 'ETH-PERP',
    longPrice: 184.34,
    shortPrice: 3414.2,
    longVol: 0.62,
    shortVol: 0.51,
    olsBeta: 1.22,
    corr30d: 0.91,
    funding7d: '+6.2% net',
    ratioNow: 0.054,
    zScore: -1.62,
    series: {
      '1H': [-0.48, -0.61, -0.54, -0.78, -0.92, -0.86, -1.08, -1.21, -1.15, -1.34, -1.42, -1.38, -1.51, -1.49, -1.58, -1.62],
      '4H': [0.54, 0.31, 0.12, -0.08, -0.24, -0.19, -0.46, -0.71, -0.63, -0.94, -1.12, -1.25, -1.36, -1.44, -1.53, -1.62],
      '1D': [1.64, 1.38, 1.05, 0.72, 0.48, 0.21, -0.05, -0.34, -0.61, -0.52, -0.88, -1.09, -1.28, -1.41, -1.55, -1.62],
      '7D': [1.92, 1.45, 0.92, 0.51, 0.18, -0.25, -0.58, -0.32, -0.69, -0.95, -1.14, -1.02, -1.31, -1.46, -1.57, -1.62],
    },
  },
  'JTO / PYTH': {
    id: 'JTO / PYTH',
    longTicker: 'JTO-PERP',
    shortTicker: 'PYTH-PERP',
    longPrice: 3.426,
    shortPrice: 0.4828,
    longVol: 0.88,
    shortVol: 0.84,
    olsBeta: 1.06,
    corr30d: 0.85,
    funding7d: '+9.6% net',
    ratioNow: 7.0961,
    zScore: 1.28,
    series: {
      '1H': [0.18, 0.25, 0.41, 0.34, 0.52, 0.66, 0.59, 0.78, 0.85, 0.94, 0.89, 1.04, 1.12, 1.08, 1.21, 1.28],
      '4H': [-0.62, -0.44, -0.21, -0.09, 0.14, 0.28, 0.19, 0.45, 0.61, 0.74, 0.68, 0.89, 0.96, 1.08, 1.19, 1.28],
      '1D': [-1.14, -0.92, -0.68, -0.35, -0.12, 0.08, 0.29, 0.15, 0.42, 0.58, 0.77, 0.91, 1.02, 1.14, 1.22, 1.28],
      '7D': [-1.48, -1.05, -0.71, -0.38, 0.05, 0.31, 0.18, -0.04, 0.27, 0.51, 0.69, 0.84, 0.95, 1.09, 1.18, 1.28],
    },
  },
};

const QUICK_TERMINAL_PRESETS: QuickTerminalPreset[] = [
  {
    key: 'NVDA / AMD',
    label: 'NVDA / AMD',
    mode: 'pair',
    sizingMethod: 'beta',
    notional: 10000,
    leverage: 2,
    legs: [
      { id: 'l1', ticker: 'NVDA-PERP', side: 'LONG', venue: 'Phoenix Perp', price: 142.91, vol: 0.44, beta: 0.84 },
      { id: 'l2', ticker: 'AMD-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 158.48, vol: 0.52, beta: 1.16 },
    ],
  },
  {
    key: 'SOL / ETH',
    label: 'SOL / ETH',
    mode: 'pair',
    sizingMethod: 'vol',
    notional: 10000,
    leverage: 2,
    legs: [
      { id: 'l1', ticker: 'SOL-PERP', side: 'LONG', venue: 'Phoenix Perp', price: 184.34, vol: 0.62, beta: 1.0 },
      { id: 'l2', ticker: 'ETH-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 3414.2, vol: 0.51, beta: 0.82 },
    ],
  },
  {
    key: 'SOL Carry',
    label: 'SOL Carry',
    mode: 'carry',
    sizingMethod: 'dollar',
    notional: 25000,
    leverage: 1,
    legs: [
      { id: 'l1', ticker: 'SOL', side: 'LONG', venue: 'Jupiter Spot', price: 184.2, vol: 0.62, beta: 1.0 },
      { id: 'l2', ticker: 'SOL-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 184.34, vol: 0.62, beta: 1.0 },
    ],
  },
  {
    key: 'JTO Carry',
    label: 'JTO Carry',
    mode: 'carry',
    sizingMethod: 'dollar',
    notional: 10000,
    leverage: 1,
    legs: [
      { id: 'l1', ticker: 'JTO', side: 'LONG', venue: 'Jupiter Spot', price: 3.42, vol: 0.88, beta: 1.34 },
      { id: 'l2', ticker: 'JTO-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 3.426, vol: 0.88, beta: 1.34 },
    ],
  },
  {
    key: '4-Leg AI Basket',
    label: '4-Leg AI Basket',
    mode: 'basket',
    sizingMethod: 'beta',
    notional: 20000,
    leverage: 2,
    legs: [
      { id: 'l1', ticker: 'NVDA-PERP', side: 'LONG', venue: 'Phoenix Perp', price: 142.91, vol: 0.44, beta: 0.84 },
      { id: 'l2', ticker: 'SOL-PERP', side: 'LONG', venue: 'Phoenix Perp', price: 184.34, vol: 0.62, beta: 1.0 },
      { id: 'l3', ticker: 'AMD-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 158.48, vol: 0.52, beta: 1.16 },
      { id: 'l4', ticker: 'ETH-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 3414.2, vol: 0.51, beta: 0.82 },
    ],
  },
];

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
    shareUrl: 'https://app.pairwright.xyz/?legs=NVDA:long,AMD:short&usd=10000&mode=beta',
    legs: [
      { id: 'l1', ticker: 'NVDA-PERP', side: 'LONG', venue: 'Phoenix Perp', price: 142.91, vol: 0.44, beta: 0.84 },
      { id: 'l2', ticker: 'AMD-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 158.48, vol: 0.52, beta: 1.16 },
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
    shareUrl: 'https://app.pairwright.xyz/?legs=SOL:spot,SOL-PERP:short&usd=25000&mode=carry',
    legs: [
      { id: 'l1', ticker: 'SOL', side: 'LONG', venue: 'Jupiter Spot', price: 184.2, vol: 0.62, beta: 1.0 },
      { id: 'l2', ticker: 'SOL-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 184.34, vol: 0.62, beta: 1.0 },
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
    shareUrl: 'https://app.pairwright.xyz/?legs=SOL:long,JTO:long,ETH:short,PYTH:short&usd=20000&mode=vol',
    legs: [
      { id: 'l1', ticker: 'SOL-PERP', side: 'LONG', venue: 'Phoenix Perp', price: 184.34, vol: 0.62, beta: 1.0 },
      { id: 'l2', ticker: 'JTO-PERP', side: 'LONG', venue: 'Phoenix Perp', price: 3.426, vol: 0.88, beta: 1.34 },
      { id: 'l3', ticker: 'ETH-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 3414.2, vol: 0.51, beta: 0.82 },
      { id: 'l4', ticker: 'PYTH-PERP', side: 'SHORT', venue: 'Phoenix Perp', price: 0.4828, vol: 0.84, beta: 1.26 },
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

const INITIAL_POSITIONS: HedgedPosition[] = [
  {
    id: 'pos-nvda-amd',
    name: 'NVDA Long / AMD Short',
    type: 'Beta-Neutral Pair',
    notional: 10000,
    collateral: 5000,
    longMargin: 2500,
    shortMargin: 2500,
    healthPct: 95,
    skewDeg: 4,
    nearestLiqPct: 18.6,
    unrealizedPnl: 284.4,
    accruedCarry7d: 18.2,
    slot: 314889120,
    sig: '5kR9vT3x8pLm2Q1wN9aB4cZ7yF6dE3m7Qx',
    legs: [
      { ticker: 'NVDA-PERP', side: 'LONG', venue: 'Phoenix Perp', usd: 5430, fillPrice: 141.6 },
      { ticker: 'AMD-PERP', side: 'SHORT', venue: 'Phoenix Perp', usd: 4570, fillPrice: 159.9 },
    ],
  },
  {
    id: 'pos-sol-carry',
    name: 'SOL Spot + SOL-PERP Carry',
    type: 'Cash & Carry',
    notional: 25000,
    collateral: 12500,
    longMargin: 7650,
    shortMargin: 4850,
    healthPct: 74,
    skewDeg: 42,
    nearestLiqPct: 8.4,
    unrealizedPnl: 112.8,
    accruedCarry7d: 146.5,
    slot: 314871044,
    sig: '3xP2wK8mV4nR9tL1qJ6hG5dF2sA8zC4vBn',
    legs: [
      { ticker: 'SOL', side: 'LONG', venue: 'Jupiter Spot', usd: 12500, fillPrice: 183.1 },
      { ticker: 'SOL-PERP', side: 'SHORT', venue: 'Phoenix Perp', usd: 12500, fillPrice: 183.25 },
    ],
  },
];

const INITIAL_EXECUTIONS: ExecutionRecord[] = [
  {
    id: 'ex-1',
    time: '4m ago',
    pair: 'NVDA / AMD',
    mode: '2-Leg Atomic Pair',
    size: '$10,000',
    slot: 314889120,
    cu: '342,180',
    bytes: '944',
    sig: '5kR9vT3x8pLm2Q1wN9aB4cZ7yF6dE3m7Qx',
    status: '100% FILLED',
    legs: [
      { venue: 'Phoenix Perp', ticker: 'NVDA-PERP', side: 'LONG', detail: '$5,430 @ $141.60' },
      { venue: 'Phoenix Perp', ticker: 'AMD-PERP', side: 'SHORT', detail: '$4,570 @ $159.90' },
    ],
  },
  {
    id: 'ex-2',
    time: '28m ago',
    pair: 'SOL Cash & Carry',
    mode: 'Jupiter Spot + Phoenix Short',
    size: '$25,000',
    slot: 314871044,
    cu: '384,120',
    bytes: '964',
    sig: '3xP2wK8mV4nR9tL1qJ6hG5dF2sA8zC4vBn',
    status: '100% FILLED',
    legs: [
      { venue: 'Jupiter Spot', ticker: 'SOL', side: 'LONG', detail: '+68.26 SOL @ $183.10' },
      { venue: 'Phoenix Perp', ticker: 'SOL-PERP', side: 'SHORT', detail: '-68.26 SOL @ $183.25' },
    ],
  },
  {
    id: 'ex-3',
    time: '1h ago',
    pair: '4-Leg Solana Basket',
    mode: '4-Leg Phoenix Perps',
    size: '$20,000',
    slot: 314849902,
    cu: '514,900',
    bytes: '1,078',
    sig: '9nM4kL7pQ2wE5rT8yU1iO3aS6dF9gH2jKz',
    status: '100% FILLED',
    legs: [
      { venue: 'Phoenix Perp', ticker: 'SOL-PERP', side: 'LONG', detail: '$5,600 @ $182.90' },
      { venue: 'Phoenix Perp', ticker: 'JTO-PERP', side: 'LONG', detail: '$4,400 @ $3.39' },
      { venue: 'Phoenix Perp', ticker: 'ETH-PERP', side: 'SHORT', detail: '$5,200 @ $3,401.00' },
      { venue: 'Phoenix Perp', ticker: 'PYTH-PERP', side: 'SHORT', detail: '$4,800 @ $0.479' },
    ],
  },
];

// ----------------------------------------------------------------------------
// Utility Functions & Financial Math
// ----------------------------------------------------------------------------

function formatSlot(slot: number) {
  return `#${Number(slot).toLocaleString('en-US')}`;
}

function formatUsd(val: number, decimals = 0) {
  return `$${Number(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatPrice(p: number) {
  if (p < 0.01) return `$${p.toFixed(6)}`;
  if (p < 10) return `$${p.toFixed(3)}`;
  if (p < 1000) return `$${p.toFixed(2)}`;
  return `$${p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function makeFakeSig() {
  const chars = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let out = '';
  for (let i = 0; i < 36; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function shortSig(sig?: string) {
  if (!sig) return '';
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

function computeLegAllocations(
  legs: TradeLeg[],
  totalNotional: number,
  sizingMethod: SizingMethod,
  mode: TradeMode
): AllocatedLeg[] {
  const safeNotional = Math.max(100, Number(totalNotional) || 0);
  if (!legs.length) return [];

  if (mode === 'carry' || sizingMethod === 'dollar') {
    const w = 1 / legs.length;
    return legs.map((leg) => ({
      ...leg,
      weightPct: w * 100,
      usd: safeNotional * w,
      qty: (safeNotional * w) / leg.price,
    }));
  }

  if (sizingMethod === 'vol') {
    const invVols = legs.map((l) => 1 / Math.max(0.1, l.vol || 0.5));
    const sum = invVols.reduce((a, b) => a + b, 0);
    return legs.map((leg, i) => {
      const w = invVols[i] / sum;
      return {
        ...leg,
        weightPct: w * 100,
        usd: safeNotional * w,
        qty: (safeNotional * w) / leg.price,
      };
    });
  }

  const invBetas = legs.map((l) => 1 / Math.max(0.25, l.beta || 1.0));
  const sum = invBetas.reduce((a, b) => a + b, 0);
  return legs.map((leg, i) => {
    const w = invBetas[i] / sum;
    return {
      ...leg,
      weightPct: w * 100,
      usd: safeNotional * w,
      qty: (safeNotional * w) / leg.price,
    };
  });
}

function polarPoint(cx: number, cy: number, r: number, degFromTop: number) {
  const rad = ((degFromTop - 90) * Math.PI) / 180;
  return {
    x: Number((cx + r * Math.cos(rad)).toFixed(2)),
    y: Number((cy + r * Math.sin(rad)).toFixed(2)),
  };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const start = polarPoint(cx, cy, r, startDeg);
  const end = polarPoint(cx, cy, r, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y}`;
}

// ----------------------------------------------------------------------------
// Shared Monochrome Brand & Telemetry Components
// ----------------------------------------------------------------------------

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
    <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0A0B0D] border border-white/[0.08] pw-specular">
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

function LogRatioZScoreChart({
  series,
  ratioNow,
  height = 220,
  pairLabel,
  timeframe = '4H',
}: {
  series: number[];
  ratioNow: number;
  height?: number;
  pairLabel: string;
  timeframe?: Timeframe;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const width = 620;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minZ = -2.6;
  const maxZ = 2.6;

  const yForZ = (z: number) => padT + ((maxZ - z) / (maxZ - minZ)) * plotH;
  const xForIdx = (i: number) => padL + (i / Math.max(1, series.length - 1)) * plotW;

  const points = series.map((z, i) => ({
    i,
    z,
    x: xForIdx(i),
    y: yForZ(z),
    ratio: Number((ratioNow * Math.exp((z - series[series.length - 1]) * 0.012)).toFixed(4)),
    label:
      timeframe === '1H'
        ? `-${(series.length - 1 - i) * 4}m`
        : timeframe === '4H'
        ? `-${(series.length - 1 - i) * 15}m`
        : timeframe === '1D'
        ? `-${(series.length - 1 - i) * 90}m`
        : `D-${series.length - 1 - i}`,
  }));

  const polylineStr = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaStr = `M ${points[0].x.toFixed(1)} ${yForZ(0).toFixed(1)} L ${points
    .map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' L ')} L ${points[points.length - 1].x.toFixed(1)} ${yForZ(0).toFixed(1)} Z`;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padL, Math.min(width - padR, relX));
    const idx = Math.round(((clamped - padL) / plotW) * (series.length - 1));
    setHoverIdx(Math.max(0, Math.min(series.length - 1, idx)));
  };

  const hovered = hoverIdx !== null ? points[hoverIdx] : null;
  const lastPt = points[points.length - 1];
  const gradId = `pwZArea-${pairLabel.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <div className="relative w-full select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block cursor-crosshair"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        role="img"
        aria-label={`${pairLabel} rolling log-ratio Z-score chart`}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F4F4F5" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#F4F4F5" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {[
          { z: 2, label: '+2σ', stroke: 'rgba(248, 113, 113, 0.42)', dash: '4 4', text: '#F87171' },
          { z: 0, label: '0σ', stroke: 'rgba(255, 255, 255, 0.14)', dash: 'none', text: '#63636E' },
          { z: -2, label: '-2σ', stroke: 'rgba(74, 222, 128, 0.42)', dash: '4 4', text: '#6EE7B7' },
        ].map((band) => {
          const y = yForZ(band.z);
          return (
            <g key={band.label}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke={band.stroke}
                strokeWidth="1"
                strokeDasharray={band.dash}
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fill={band.text}
                fontSize="9.5"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {band.label}
              </text>
            </g>
          );
        })}

        <path d={areaStr} fill={`url(#${gradId})`} />

        <polyline
          points={polylineStr}
          fill="none"
          stroke="#F4F4F5"
          strokeWidth="1.65"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        <circle cx={lastPt.x} cy={lastPt.y} r="3.2" fill="#F4F4F5" />
        <circle cx={lastPt.x} cy={lastPt.y} r="7" fill="#F4F4F5" opacity="0.16" />

        {[0, 5, 10, 15].map((idx) => {
          const p = points[idx];
          if (!p) return null;
          return (
            <text
              key={idx}
              x={p.x}
              y={height - 6}
              textAnchor={idx === 0 ? 'start' : idx === 15 ? 'end' : 'middle'}
              fill="#63636E"
              fontSize="9.5"
              fontFamily="JetBrains Mono, ui-monospace, monospace"
            >
              {idx === 15 ? 'Now' : p.label}
            </text>
          );
        })}

        {hovered && (
          <g>
            <line
              x1={hovered.x}
              y1={padT}
              x2={hovered.x}
              y2={height - padB}
              stroke="rgba(255, 255, 255, 0.25)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <circle cx={hovered.x} cy={hovered.y} r="4" fill="#040405" stroke="#F4F4F5" strokeWidth="1.5" />

            {(() => {
              const boxW = 148;
              const boxH = 44;
              const boxX = hovered.x + 12 + boxW > width ? hovered.x - boxW - 12 : hovered.x + 12;
              const boxY = Math.max(padT, Math.min(height - padB - boxH, hovered.y - boxH / 2));
              return (
                <g>
                  <rect
                    x={boxX}
                    y={boxY}
                    width={boxW}
                    height={boxH}
                    rx="6"
                    fill="#0A0B0D"
                    stroke="rgba(255,255,255,0.16)"
                    strokeWidth="1"
                  />
                  <text
                    x={boxX + 9}
                    y={boxY + 16}
                    fill="#A1A1AA"
                    fontSize="9.2"
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                  >
                    {hovered.i === series.length - 1 ? 'Now' : hovered.label} · Ratio {hovered.ratio}
                  </text>
                  <text
                    x={boxX + 9}
                    y={boxY + 32}
                    fill={hovered.z >= 1.5 ? '#F87171' : hovered.z <= -1.5 ? '#6EE7B7' : '#F4F4F5'}
                    fontSize="10.5"
                    fontWeight="500"
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                  >
                    Z-Score: {hovered.z > 0 ? `+${hovered.z.toFixed(2)}σ` : `${hovered.z.toFixed(2)}σ`}
                  </text>
                </g>
              );
            })()}
          </g>
        )}
      </svg>
    </div>
  );
}

function AtomicBundlePipelineSvg({
  legs,
  phase,
  settledSlot,
}: {
  legs: AllocatedLeg[];
  phase: PipePhase;
  settledSlot?: number;
}) {
  const isFour = legs.length >= 4;
  const isThree = legs.length === 3;
  const legYs = isFour ? [26, 62, 98, 134] : isThree ? [32, 80, 128] : [48, 112];
  const coreCx = 314;
  const coreCy = 80;
  const junctionX = 244;

  const isBusy = phase === 'signing' || phase === 'simulating';
  const strokeColor =
    phase === 'confirmed'
      ? '#4ADE80'
      : phase === 'reverted'
      ? '#F87171'
      : isBusy
      ? 'rgba(244,244,245,0.65)'
      : 'rgba(255,255,255,0.18)';

  return (
    <div className="rounded-lg bg-[#040405] border border-white/[0.07] p-2">
      <svg
        viewBox="0 0 380 160"
        className="w-full h-auto block select-none"
        role="img"
        aria-label="Atomic bundle multi-leg convergence pipeline"
      >
        <defs>
          <linearGradient id="pwMiniCore" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#14161A" />
            <stop offset="100%" stopColor="#07080A" />
          </linearGradient>
        </defs>

        {legs.map((leg, idx) => {
          const y = legYs[idx] ?? 80;
          const pid = `term-pipe-${legs.length}-${idx}`;
          const d = `M 148 ${y} C 194 ${y}, 206 ${coreCy}, ${junctionX} ${coreCy}`;
          const isBadLeg = phase === 'reverted' && idx === 1;
          return (
            <g key={pid}>
              <path
                id={pid}
                d={d}
                fill="none"
                stroke={isBadLeg ? '#F87171' : strokeColor}
                strokeWidth={phase === 'confirmed' || isBadLeg ? 1.4 : 1.0}
                strokeDasharray={phase === 'reverted' ? '3 3' : 'none'}
                className={phase === 'reverted' ? 'pw-dash-retract' : ''}
              />
              {(phase === 'idle' || isBusy) && (
                <circle r={isBusy ? 2.3 : 1.8} fill="#F4F4F5" opacity={isBusy ? 0.95 : 0.72}>
                  <animateMotion
                    dur={isBusy ? '0.62s' : '2.4s'}
                    begin={isBusy ? '0s' : `${idx * 0.45}s`}
                    repeatCount="indefinite"
                  >
                    <mpath href={`#${pid}`} />
                  </animateMotion>
                </circle>
              )}
            </g>
          );
        })}

        <line
          x1={junctionX}
          y1={coreCy}
          x2={coreCx - 40}
          y2={coreCy}
          stroke={strokeColor}
          strokeWidth={phase === 'confirmed' ? 1.6 : 1.2}
          strokeDasharray={phase === 'reverted' ? '3 3' : 'none'}
        />
        <circle
          cx={junctionX}
          cy={coreCy}
          r="3.2"
          fill="#040405"
          stroke={strokeColor}
          strokeWidth="1.1"
        />

        {legs.map((leg, idx) => {
          const cy = legYs[idx] ?? 80;
          const h = isFour ? 26 : 34;
          const topY = cy - h / 2;
          const isLong = leg.side === 'LONG';
          const isBadLeg = phase === 'reverted' && idx === 1;
          return (
            <g key={leg.id || idx}>
              <rect
                x="8"
                y={topY}
                width="138"
                height={h}
                rx="6"
                fill="#0A0B0D"
                stroke={
                  isBadLeg
                    ? 'rgba(248,113,113,0.55)'
                    : phase === 'confirmed'
                    ? 'rgba(74,222,128,0.35)'
                    : 'rgba(255,255,255,0.09)'
                }
                strokeWidth="0.9"
              />
              <rect
                x="8.5"
                y={topY + 5}
                width="2"
                height={h - 10}
                rx="1"
                fill={isLong ? '#4ADE80' : '#F87171'}
                opacity="0.8"
              />
              <text
                x="17"
                y={isFour ? cy + 3 : cy - 1}
                fill="#F4F4F5"
                fontSize={isFour ? '9.2' : '10'}
                fontWeight="500"
                fontFamily="Inter, sans-serif"
              >
                {leg.ticker}
              </text>
              {!isFour && (
                <text
                  x="17"
                  y={cy + 10.5}
                  fill="#63636E"
                  fontSize="8"
                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                >
                  {leg.venue}
                </text>
              )}
              <text
                x="139"
                y={cy + 3}
                textAnchor="end"
                fill={
                  phase === 'confirmed'
                    ? '#6EE7B7'
                    : phase === 'reverted'
                    ? '#F87171'
                    : isLong
                    ? '#6EE7B7'
                    : '#F87171'
                }
                fontSize="8.2"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {phase === 'confirmed'
                  ? '100%'
                  : isBadLeg
                  ? 'UNMET'
                  : phase === 'reverted'
                  ? 'REVERT'
                  : leg.side}
              </text>
              <circle cx="148" cy={cy} r="2.3" fill="#040405" stroke={strokeColor} strokeWidth="1" />
            </g>
          );
        })}

        <g>
          {phase === 'confirmed' && (
            <circle cx={coreCx} cy={coreCy} r="36" fill="none" stroke="#4ADE80" strokeWidth="1.2" className="pw-verify-wave-sm" />
          )}
          <circle
            cx={coreCx}
            cy={coreCy}
            r="46"
            fill="none"
            stroke={
              phase === 'confirmed'
                ? 'rgba(74,222,128,0.28)'
                : phase === 'reverted'
                ? 'rgba(248,113,113,0.28)'
                : 'rgba(255,255,255,0.12)'
            }
            strokeWidth="0.85"
            className={phase === 'idle' ? 'pw-breathe-ring' : ''}
          />
          {isBusy && (
            <g className="pw-spin-core" style={{ transformOrigin: `${coreCx}px ${coreCy}px` }}>
              <circle
                cx={coreCx}
                cy={coreCy}
                r="41"
                fill="none"
                stroke="#F4F4F5"
                strokeWidth="1.5"
                strokeDasharray="24 16 10 16"
                strokeLinecap="round"
              />
            </g>
          )}
          <circle
            cx={coreCx}
            cy={coreCy}
            r="36"
            fill="url(#pwMiniCore)"
            stroke={
              phase === 'confirmed'
                ? '#4ADE80'
                : phase === 'reverted'
                ? '#F87171'
                : 'rgba(255,255,255,0.18)'
            }
            strokeWidth="1.1"
          />

          {phase === 'confirmed' ? (
            <g>
              <path
                d={`M ${coreCx - 5} ${coreCy - 9} L ${coreCx - 1} ${coreCy - 5} L ${coreCx + 6} ${coreCy - 13}`}
                fill="none"
                stroke="#6EE7B7"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <text x={coreCx} y={coreCy + 8} textAnchor="middle" fill="#F4F4F5" fontSize="9.5" fontWeight="500">
                1 Tx Filled
              </text>
              <text
                x={coreCx}
                y={coreCy + 20}
                textAnchor="middle"
                fill="#6EE7B7"
                fontSize="7.4"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {settledSlot ? `#${String(settledSlot).slice(-6)}` : '0 LEG RISK'}
              </text>
            </g>
          ) : phase === 'reverted' ? (
            <g>
              <path
                d={`M ${coreCx - 4} ${coreCy - 13} L ${coreCx + 4} ${coreCy - 5} M ${coreCx + 4} ${coreCy - 13} L ${coreCx - 4} ${coreCy - 5}`}
                fill="none"
                stroke="#F87171"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <text x={coreCx} y={coreCy + 8} textAnchor="middle" fill="#F87171" fontSize="9.5" fontWeight="500">
                Reverted
              </text>
              <text
                x={coreCx}
                y={coreCy + 20}
                textAnchor="middle"
                fill="#A1A1AA"
                fontSize="7.4"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                0 LEG RISK
              </text>
            </g>
          ) : (
            <g>
              <rect
                x={coreCx - 5.5}
                y={coreCy - 17}
                width="11"
                height="11"
                rx="2.5"
                fill="none"
                stroke="#F4F4F5"
                strokeWidth="1"
              />
              <circle cx={coreCx} cy={coreCy - 11.5} r="1.8" fill="#F4F4F5" />
              <text x={coreCx} y={coreCy + 8} textAnchor="middle" fill="#F4F4F5" fontSize="9.5" fontWeight="500">
                1 Tx · Atomic
              </text>
              <text
                x={coreCx}
                y={coreCy + 20}
                textAnchor="middle"
                fill="#63636E"
                fontSize="7.4"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {phase === 'signing' ? 'SOLFLARE...' : phase === 'simulating' ? 'FOK CHECK' : 'ALL-OR-NONE'}
              </text>
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}

function HedgeHealthGaugeCard({
  position,
  onShock,
  onRebalance,
  isRebalancing,
  lastReceipt,
}: {
  position: HedgedPosition;
  onShock: () => void;
  onRebalance: () => void;
  isRebalancing: boolean;
  lastReceipt: string | null;
}) {
  const cx = 160;
  const cy = 148;
  const arcRadius = 86;
  const arcPath = describeArc(cx, cy, arcRadius, -110, 110);
  const arcLength = Number((2 * Math.PI * arcRadius * (220 / 360)).toFixed(2));
  const arcOffset = Number((arcLength * (1 - position.healthPct / 100)).toFixed(2));

  const totalMargin = Math.max(1, position.longMargin + position.shortMargin);
  const longPct = (position.longMargin / totalMargin) * 100;
  const shortPct = (position.shortMargin / totalMargin) * 100;

  const statusTone =
    position.healthPct >= 82
      ? { label: 'Symmetric', stroke: '#4ADE80', text: '#6EE7B7', bg: 'rgba(74,222,128,0.1)', border: 'rgba(74,222,128,0.28)' }
      : position.healthPct >= 55
      ? { label: 'Margin Drift', stroke: '#D4B483', text: '#D4B483', bg: 'rgba(212,180,131,0.1)', border: 'rgba(212,180,131,0.32)' }
      : { label: 'Critical Skew', stroke: '#F87171', text: '#F87171', bg: 'rgba(248,113,113,0.12)', border: 'rgba(248,113,113,0.35)' };

  const ticks = useMemo(() => {
    const arr = [];
    for (let i = 0; i < 45; i++) {
      const deg = -110 + i * 5;
      const isMajor = i % 9 === 0 || i === 44;
      const isCenter = i === 22;
      const p1 = polarPoint(cx, cy, isMajor || isCenter ? 100 : 104, deg);
      const p2 = polarPoint(cx, cy, 112, deg);
      let stroke = 'rgba(255,255,255,0.16)';
      if (Math.abs(deg) >= 75) stroke = 'rgba(248,113,113,0.55)';
      else if (Math.abs(deg) <= 30) stroke = 'rgba(74,222,128,0.58)';
      else if (Math.abs(deg) >= 50) stroke = 'rgba(212,180,131,0.4)';
      arr.push({ i, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, stroke, w: isMajor || isCenter ? 1.2 : 0.8 });
    }
    return arr;
  }, []);

  return (
    <div className="rounded-xl bg-[#0A0B0D] border border-white/[0.08] pw-specular flex flex-col justify-between">
      <div className="px-5 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-medium tracking-[-0.01em] text-[#F4F4F5]">
            Hedge Health Symmetry
          </h3>
          <p className="font-mono text-[11px] text-[#63636E] mt-0.5">
            Inspecting: <span className="text-[#A1A1AA]">{position.name}</span>
          </p>
        </div>
        <span className="font-mono text-[10.5px] text-[#63636E] px-2 py-0.5 rounded bg-white/[0.03] border border-white/[0.07]">
          220° · 45 TICKS
        </span>
      </div>

      <div className="px-5 pt-4 pb-4 flex flex-col items-center">
        <svg
          viewBox="0 0 320 222"
          className="w-full max-w-[310px] h-auto overflow-visible select-none"
          role="img"
          aria-label={`Hedge Health ${position.healthPct}%`}
        >
          {ticks.map((t) => (
            <line
              key={t.i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={t.stroke}
              strokeWidth={t.w}
              strokeLinecap="round"
            />
          ))}

          <text x="42" y="198" textAnchor="middle" fill="#63636E" fontSize="8.5" fontFamily="JetBrains Mono, ui-monospace, monospace">
            SHORT SKEW
          </text>
          <text x="160" y="24" textAnchor="middle" fill="#6EE7B7" fontSize="8.5" opacity="0.82" fontFamily="JetBrains Mono, ui-monospace, monospace">
            OPTIMAL
          </text>
          <text x="278" y="198" textAnchor="middle" fill="#63636E" fontSize="8.5" fontFamily="JetBrains Mono, ui-monospace, monospace">
            LONG SKEW
          </text>

          <path d={arcPath} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="5" strokeLinecap="round" />
          <path
            d={arcPath}
            fill="none"
            stroke={statusTone.stroke}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={arcLength}
            strokeDashoffset={arcOffset}
            style={{ transition: `stroke-dashoffset 800ms ${EASE_INST}, stroke 450ms ${EASE_INST}` }}
          />

          <g
            style={{
              transform: `rotate(${position.skewDeg}deg)`,
              transformOrigin: `${cx}px ${cy}px`,
              transition: `transform 800ms ${EASE_INST}`,
            }}
          >
            <line x1={cx} y1={cy - 98} x2={cx} y2={cy - 70} stroke="#F4F4F5" strokeWidth="1.5" strokeLinecap="round" />
            <polygon points={`${cx},${cy - 103} ${cx - 3.2},${cy - 96} ${cx + 3.2},${cy - 96}`} fill="#F4F4F5" />
            <circle cx={cx} cy={cy - 70} r="2" fill="#040405" stroke="#F4F4F5" strokeWidth="1" />
          </g>

          <text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            fill="#F4F4F5"
            fontSize="38"
            fontWeight="400"
            letterSpacing="-0.03em"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
          >
            {position.healthPct}%
          </text>

          <rect
            x={cx - 48}
            y={cy + 9}
            width="96"
            height="20"
            rx="10"
            fill={statusTone.bg}
            stroke={statusTone.border}
            strokeWidth="0.85"
          />
          <text
            x={cx}
            y={cy + 22}
            textAnchor="middle"
            fill={statusTone.text}
            fontSize="9.5"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
          >
            {statusTone.label}
          </text>

          <text
            x={cx}
            y={cy + 46}
            textAnchor="middle"
            fill="#63636E"
            fontSize="10"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
          >
            Nearest Liq{' '}
            <tspan fill="#F4F4F5" fontWeight="500">
              {position.nearestLiqPct.toFixed(1)}%
            </tspan>
          </text>
        </svg>

        <div className="w-full mt-2 px-3.5 py-3 rounded-lg bg-[#040405] border border-white/[0.07]">
          <div className="flex items-center justify-between font-mono text-[11px] pw-tabular mb-2">
            <span className="text-[#A1A1AA]">
              Long Margin: <span className="text-[#F4F4F5]">{formatUsd(position.longMargin)}</span>
            </span>
            <span className="text-[#A1A1AA]">
              Short Margin: <span className="text-[#F4F4F5]">{formatUsd(position.shortMargin)}</span>
            </span>
          </div>
          <div className="relative h-2 w-full rounded-full bg-white/[0.06] overflow-hidden flex">
            <div
              className="h-full bg-[#4ADE80]/70"
              style={{ width: `${longPct}%`, transition: `width 800ms ${EASE_INST}` }}
            />
            <div
              className="h-full bg-[#F87171]/60 border-l border-[#040405]"
              style={{ width: `${shortPct}%`, transition: `width 800ms ${EASE_INST}` }}
            />
            <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-[#F4F4F5]" />
          </div>
          <div className="flex items-center justify-between font-mono text-[10px] text-[#63636E] mt-1.5 pw-tabular">
            <span>{longPct.toFixed(1)}%</span>
            <span>50/50 Equilibrium</span>
            <span>{shortPct.toFixed(1)}%</span>
          </div>
        </div>

        {lastReceipt && (
          <div className="w-full mt-2.5 px-3 py-2 rounded-lg bg-white/[0.03] border border-white/[0.1] font-mono text-[10.5px] text-[#E4E4E7] flex items-center gap-2 pw-tabular">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] shrink-0" />
            <span className="truncate">{lastReceipt}</span>
          </div>
        )}
      </div>

      <div className="px-5 py-4 border-t border-white/[0.08] bg-white/[0.015] flex flex-col sm:flex-row gap-2.5">
        <button
          type="button"
          onClick={onShock}
          disabled={isRebalancing}
          className="flex-1 py-2.5 px-3 rounded-lg text-[12px] font-normal text-[#A1A1AA] hover:text-[#F4F4F5] border border-white/[0.12] hover:border-white/[0.22] transition-colors cursor-pointer disabled:opacity-50"
        >
          Simulate +8% Volatility Shock
        </button>
        <button
          type="button"
          onClick={onRebalance}
          disabled={isRebalancing}
          className="flex-1 py-2.5 px-3 rounded-lg text-[12px] font-medium bg-[#F4F4F5] text-[#040405] hover:bg-white transition-all cursor-pointer disabled:opacity-50"
        >
          {isRebalancing ? 'Rebalancing (1 Tx)...' : 'Rebalance Margin (1-Click)'}
        </button>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Modals: Single-Slot Mainnet Proof & Solflare 1-Signature Confirmation
// ----------------------------------------------------------------------------

function MainnetProofModal({
  tx,
  onClose,
  onOpenTerminal,
}: {
  tx: ExecutionRecord | null;
  onClose: () => void;
  onOpenTerminal: (() => void) | null;
}) {
  if (!tx) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#0A0B0D] border border-white/[0.12] p-6 pw-specular"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between pb-4 border-b border-white/[0.08]">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#63636E]">
              Single-Slot Mainnet Proof · Solscan Trace
            </p>
            <h3 className="text-[17px] font-medium tracking-[-0.02em] text-[#F4F4F5] mt-1">
              {tx.pair || 'Atomic Multi-Leg Settlement'}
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
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-[#040405] border border-white/[0.07]">
            <span className="text-[#63636E]">Signature</span>
            <span className="text-[#F4F4F5]">{shortSig(tx.sig)}</span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-[#040405] border border-white/[0.07]">
            <span className="text-[#63636E]">Confirmed Slot</span>
            <span className="text-[#6EE7B7]">{formatSlot(tx.slot)} · Finalized</span>
          </div>

          <div className="pt-1 space-y-2">
            {(tx.legs || []).map((leg, i) => (
              <div
                key={i}
                className="px-3.5 py-2.5 rounded-lg bg-[#040405] border border-white/[0.08] flex items-center justify-between gap-2"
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
              CU: <strong className="text-[#F4F4F5] font-normal">{tx.cu || '348,120'}</strong> · Size:{' '}
              <strong className="text-[#F4F4F5] font-normal">{tx.bytes || '964'} B</strong> · 0 Leg Risk
            </span>
            {onOpenTerminal && (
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
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function SolflareConfirmModal({
  open,
  legs,
  notional,
  strictFok,
  cuEst,
  bytesEst,
  onApprove,
  onCancel,
}: {
  open: boolean;
  legs: AllocatedLeg[];
  notional: number;
  strictFok: boolean;
  cuEst: string;
  bytesEst: string;
  onApprove: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#0A0B0D] border border-white/[0.14] p-5 pw-specular"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3.5 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#F4F4F5] text-[#040405] flex items-center justify-center font-mono text-[11px] font-medium">
              SF
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#F4F4F5]">Solflare · 1-Signature Approval</div>
              <div className="font-mono text-[10px] text-[#63636E]">7xKp...9a3F · Mainnet-Beta</div>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-white/[0.05] border border-white/[0.1] text-[#A1A1AA]">
            Versioned Tx v0
          </span>
        </div>

        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between font-mono text-[11px] text-[#A1A1AA]">
            <span>Atomic Bundle ({legs.length} Legs)</span>
            <span className="text-[#F4F4F5] pw-tabular">{formatUsd(notional)} Total</span>
          </div>
          <div className="rounded-lg bg-[#040405] border border-white/[0.08] divide-y divide-white/[0.06] font-mono text-[11px]">
            {legs.map((leg, i) => (
              <div key={leg.id || i} className="px-3 py-2 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={leg.side === 'LONG' ? 'text-[#6EE7B7]' : 'text-[#F87171]'}>
                    {leg.side}
                  </span>
                  <span className="text-[#F4F4F5]">{leg.ticker}</span>
                  <span className="text-[#63636E] text-[10px]">({leg.venue})</span>
                </div>
                <span className="text-[#F4F4F5] pw-tabular">{formatUsd(leg.usd)}</span>
              </div>
            ))}
          </div>

          <div className="px-3 py-2 rounded-lg bg-white/[0.025] border border-white/[0.07] font-mono text-[10.5px] text-[#A1A1AA] flex items-center justify-between pw-tabular">
            <span>Est. {cuEst} CU · {bytesEst} B</span>
            <span className="text-[#6EE7B7]">
              {strictFok ? 'Strict FOK Guard ON' : 'Min-Fill Guard ON'}
            </span>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="py-2.5 rounded-lg text-[12px] text-[#A1A1AA] hover:text-[#F4F4F5] border border-white/[0.12] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onApprove}
            className="py-2.5 rounded-lg text-[12px] font-medium bg-[#F4F4F5] text-[#040405] hover:bg-white transition-all cursor-pointer"
          >
            Approve &amp; Sign (1 Tx)
          </button>
        </div>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// PART 1: ENHANCED LANDING PAGE COMPONENTS
// ----------------------------------------------------------------------------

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
                : 'bg-[#0A0B0D] text-[#F4F4F5] border border-white/[0.14] hover:border-white/[0.26]'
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
                : 'bg-[#0A0B0D] text-[#A1A1AA] hover:text-[#F4F4F5] border border-white/[0.1] hover:border-white/[0.22]'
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
        <div className="rounded-2xl bg-[#0A0B0D]/90 border border-white/[0.08] p-6 pw-specular flex flex-col justify-between">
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
                  : 'bg-white/[0.03] border-white/[0.08] text-[#A1A1AA]'
              }`}
            >
              {step === 2
                ? isThin
                  ? '-$286.40 Unhedged'
                  : '-$142.80 Exposed'
                : 'Leg Risk Present'}
            </span>
          </div>

          <div className="rounded-xl bg-[#040405] border border-white/[0.07] p-3">
            <svg viewBox="0 0 460 156" className="w-full h-auto block select-none">
              <line x1="28" y1="78" x2="432" y2="78" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />

              <rect
                x="156"
                y="26"
                width="148"
                height="104"
                rx="8"
                fill={step >= 1 ? 'rgba(248,113,113,0.08)' : 'rgba(255,255,255,0.02)'}
                stroke={step >= 1 ? 'rgba(248,113,113,0.35)' : 'rgba(255,255,255,0.06)'}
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

              <rect x="18" y="54" width="124" height="48" rx="8" fill="#0A0B0D" stroke="rgba(74,222,128,0.35)" />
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
                fill="#0A0B0D"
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

        <div className="rounded-2xl bg-[#0A0B0D]/90 border border-white/[0.11] p-6 pw-specular flex flex-col justify-between">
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

          <div className="rounded-xl bg-[#040405] border border-white/[0.07] p-3">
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

              <rect x="18" y="24" width="134" height="44" rx="8" fill="#0A0B0D" stroke="rgba(255,255,255,0.1)" />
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

              <rect x="18" y="88" width="134" height="44" rx="8" fill="#0A0B0D" stroke="rgba(255,255,255,0.1)" />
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
                fill="#0A0B0D"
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
  onLoadCarryInTerminal: (market: ComputedCarryMarket, sizeUsd: number) => void;
}) {
  const [sizeUsd, setSizeUsd] = useState(10000);
  const sizes = [1000, 10000, 50000, 100000, 250000];

  const rows = useMemo(() => {
    const flagship = ['SOL', 'JTO', 'WIF', 'NVDA', 'ETH'];
    return flagship
      .map((sym) => CARRY_MARKETS_DATA.find((m) => m.symbol === sym))
      .filter((m): m is CarryMarket => Boolean(m))
      .map((m) => computeCarryMetrics(m, sizeUsd))
      .sort((a, b) => {
        if (a.depthExceeded !== b.depthExceeded) return a.depthExceeded ? 1 : -1;
        return b.netApr - a.netApr;
      });
  }, [sizeUsd]);

  return (
    <section id="carry-preview" className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-16 scroll-mt-16">
      <div className="rounded-2xl bg-[#0A0B0D]/90 border border-white/[0.08] pw-specular overflow-hidden">
        <div className="px-6 py-5 border-b border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#63636E]">
              02 · 7-Day Realized Funding · Phoenix L2 Depth
            </p>
            <h2 className="text-xl sm:text-[28px] font-normal tracking-[-0.03em] text-[#F4F4F5] mt-1">
              Live Size-Adjusted Carry &amp; Breakeven Explorer
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#040405] border border-white/[0.08]">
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
                <tr key={row.symbol} className="group hover:bg-white/[0.025] transition-colors">
                  <td className="py-3.5 pl-6 pr-4">
                    <div className="flex items-center gap-2.5">
                      <span className="font-medium text-[#F4F4F5]">
                        {row.symbol} / {row.symbol}-PERP
                      </span>
                      <span className="px-1.5 py-0.5 rounded font-mono text-[9.5px] bg-white/[0.04] border border-white/[0.07] text-[#A1A1AA]">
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
                      onClick={() => onLoadCarryInTerminal(row, sizeUsd)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-mono text-[11px] bg-white/[0.04] border border-white/[0.1] text-[#F4F4F5] hover:bg-[#F4F4F5] hover:text-[#040405] disabled:opacity-35 disabled:hover:bg-white/[0.04] disabled:hover:text-[#F4F4F5] transition-colors cursor-pointer"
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
  onOpenPreset,
  onCopyLink,
}: {
  onOpenPreset: (card: ShareablePresetCard) => void;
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
        <div className="lg:col-span-7 rounded-2xl bg-[#0A0B0D]/90 border border-white/[0.08] p-6 pw-specular flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#040405] border border-white/[0.08]">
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

              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#040405] border border-white/[0.08]">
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
              <div className="p-3 rounded-xl bg-[#040405] border border-white/[0.07]">
                <div className="text-[10px] text-[#63636E]">LONG · {preset.longTicker}</div>
                <div className="text-[15px] text-[#6EE7B7] mt-1">{longWeight.toFixed(1)}%</div>
              </div>
              <div className="p-3 rounded-xl bg-[#040405] border border-white/[0.07]">
                <div className="text-[10px] text-[#63636E]">SHORT · {preset.shortTicker}</div>
                <div className="text-[15px] text-[#F87171] mt-1">{shortWeight.toFixed(1)}%</div>
              </div>
              <div className="p-3 rounded-xl bg-[#040405] border border-white/[0.07]">
                <div className="text-[10px] text-[#63636E]">LOG-RATIO Z-SCORE</div>
                <div className="text-[15px] text-[#F4F4F5] mt-1">
                  {preset.zScore > 0 ? `+${preset.zScore.toFixed(2)}σ` : `${preset.zScore.toFixed(2)}σ`}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[#040405] border border-white/[0.07] p-3">
              <LogRatioZScoreChart
                series={preset.series['4H']}
                ratioNow={preset.ratioNow}
                height={196}
                pairLabel={pairKey}
                timeframe="4H"
              />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between font-mono text-[11px] text-[#63636E] pw-tabular">
            <span>OLS Beta: {preset.olsBeta} · 30d Corr (ρ): {preset.corr30d}</span>
            <span>Hover chart for exact spread ratio</span>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col justify-between gap-4">
          {SHAREABLE_PRESET_CARDS.map((card) => (
            <div
              key={card.id}
              className="rounded-2xl bg-[#0A0B0D]/90 border border-white/[0.08] hover:border-white/[0.16] p-5 pw-specular transition-colors flex flex-col justify-between"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-white/[0.04] border border-white/[0.08] text-[#A1A1AA]">
                    {card.tag}
                  </span>
                  <h3 className="text-[15px] font-medium text-[#F4F4F5] mt-2">{card.title}</h3>
                  <p className="text-[12px] text-[#A1A1AA] mt-0.5">{card.subtitle}</p>
                </div>
                <span className="font-mono text-[12px] text-[#F4F4F5] pw-tabular shrink-0">
                  {formatUsd(card.notional)}
                </span>
              </div>

              <div className="mt-4 pt-3.5 border-t border-white/[0.07] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onCopyLink(card.shareUrl, card.title)}
                  className="px-3 py-1.5 rounded-lg font-mono text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] bg-white/[0.03] border border-white/[0.09] hover:border-white/[0.18] transition-colors cursor-pointer"
                >
                  Copy Link
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPreset(card)}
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
      <div className="rounded-[28px] bg-[#060709] border border-white/[0.08] p-6 sm:p-10 pw-specular relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 pw-mist-tr opacity-70" />
        <div className="pointer-events-none absolute inset-0 pw-mist-bl opacity-65" />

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
                        ? 'bg-white/[0.07] border-white/[0.22]'
                        : 'bg-[#0A0B0D]/80 border-white/[0.08]'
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

function LandingView({
  slot,
  latencyMs,
  onOpenTerminal,
  onOpenProof,
  onLoadCarryInTerminal,
  onOpenPresetInTerminal,
  onCopyLink,
}: {
  slot: number;
  latencyMs: number;
  onOpenTerminal: (tab?: TerminalTab) => void;
  onOpenProof: () => void;
  onLoadCarryInTerminal: (market: ComputedCarryMarket, sizeUsd: number) => void;
  onOpenPresetInTerminal: (preset: ShareablePresetCard) => void;
  onCopyLink: (url: string, label: string) => void;
}) {
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  const heroNodes = [
    {
      id: 'nvda',
      pos: 'top-[132px] left-[54px]',
      title: 'NVDA / AMD',
      metric: 'Z +1.84 · Beta 0.84',
      align: 'left',
      action: () => onOpenPresetInTerminal(SHAREABLE_PRESET_CARDS[0]),
    },
    {
      id: 'sol',
      pos: 'top-[132px] right-[54px]',
      title: 'SOL Carry',
      metric: '21.4% Net APR',
      align: 'right',
      action: () => onOpenPresetInTerminal(SHAREABLE_PRESET_CARDS[1]),
    },
    {
      id: 'basket',
      pos: 'bottom-[118px] left-[64px]',
      title: '4-Leg Basket',
      metric: '1 Tx · Versioned v0',
      align: 'left',
      action: () => onOpenPresetInTerminal(SHAREABLE_PRESET_CARDS[2]),
    },
    {
      id: 'jup-phx',
      pos: 'bottom-[118px] right-[64px]',
      title: 'Phoenix + Jupiter',
      metric: '0 Leg Risk · Atomic',
      align: 'right',
      action: onOpenProof,
    },
  ];

  return (
    <div className="relative min-h-screen bg-[#040405] overflow-x-hidden">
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
              { label: 'Architecture', href: '#architecture' },
              { label: 'Stress Test', href: '#stress-test' },
              { label: 'Carry Preview', href: '#carry-preview' },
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
              onClick={() => onOpenTerminal('trade')}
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
              onClick={onOpenProof}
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
                onClick={() => onOpenTerminal('trade')}
                className="px-6 py-2.5 rounded-full text-[13px] font-medium bg-[#F4F4F5] text-[#040405] hover:bg-white hover:-translate-y-0.5 transition-all cursor-pointer"
                style={{ transitionTimingFunction: EASE_INST }}
              >
                Open Terminal ↗
              </button>
              <button
                type="button"
                onClick={onOpenProof}
                className="px-5 py-2.5 rounded-full text-[13px] font-normal bg-white/[0.05] border border-white/[0.12] text-[#F4F4F5] hover:bg-white/[0.1] transition-colors cursor-pointer"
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
      <LandingCarryExplorer onLoadCarryInTerminal={onLoadCarryInTerminal} />
      <LandingPairAnalyticsAndPresets
        onOpenPreset={onOpenPresetInTerminal}
        onCopyLink={onCopyLink}
      />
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
            <button
              type="button"
              onClick={() => onOpenTerminal('trade')}
              className="hover:text-[#F4F4F5] cursor-pointer"
            >
              Trade Terminal
            </button>
            <button
              type="button"
              onClick={() => onOpenTerminal('scanner')}
              className="hover:text-[#F4F4F5] cursor-pointer"
            >
              Carry Scanner
            </button>
            <button
              type="button"
              onClick={() => onOpenTerminal('positions')}
              className="hover:text-[#F4F4F5] cursor-pointer"
            >
              Hedge Health
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

// ----------------------------------------------------------------------------
// PART 2: REDESIGNED INNER TRADING TERMINAL (app.pairwright.xyz)
// ----------------------------------------------------------------------------

function TerminalTradeTab({
  tradeConfig,
  setTradeConfig,
  slot,
  walletConnected,
  onConnectWallet,
  executions,
  onExecuteSuccess,
  onOpenProof,
  onCopyLink,
}: {
  tradeConfig: TradeConfig;
  setTradeConfig: React.Dispatch<React.SetStateAction<TradeConfig>>;
  slot: number;
  walletConnected: boolean;
  onConnectWallet: () => void;
  executions: ExecutionRecord[];
  onExecuteSuccess: (txObj: ExecutionRecord, allocatedLegs: AllocatedLeg[], cfg: TradeConfig) => void;
  onOpenProof: (tx: ExecutionRecord) => void;
  onCopyLink: (url: string, label: string) => void;
}) {
  const [timeframe, setTimeframe] = useState<Timeframe>('4H');
  const [drawerTab, setDrawerTab] = useState<'depth' | 'executions'>('depth');
  const [pipePhase, setPipePhase] = useState<PipePhase>('idle');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastSettledTx, setLastSettledTx] = useState<ExecutionRecord | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const allocatedLegs = useMemo(
    () =>
      computeLegAllocations(
        tradeConfig.legs,
        tradeConfig.notional,
        tradeConfig.sizingMethod,
        tradeConfig.mode
      ),
    [tradeConfig]
  );

  const chartPreset = useMemo(() => {
    const first = tradeConfig.legs[0]?.ticker || '';
    if (first.startsWith('SOL')) return PAIR_ANALYTICS_PRESETS['SOL / ETH'];
    if (first.startsWith('JTO')) return PAIR_ANALYTICS_PRESETS['JTO / PYTH'];
    return PAIR_ANALYTICS_PRESETS['NVDA / AMD'];
  }, [tradeConfig.legs]);

  const chartLabel = useMemo(() => {
    if (tradeConfig.legs.length >= 2) {
      return `${tradeConfig.legs[0].ticker} / ${tradeConfig.legs[1].ticker}`;
    }
    return 'NVDA-PERP / AMD-PERP';
  }, [tradeConfig.legs]);

  const shareUrl = useMemo(() => {
    const legStr = tradeConfig.legs
      .map((l) => `${l.ticker.replace('-PERP', '')}:${l.side.toLowerCase()}`)
      .join(',');
    return `https://app.pairwright.xyz/?legs=${legStr}&usd=${tradeConfig.notional}&mode=${tradeConfig.sizingMethod}`;
  }, [tradeConfig]);

  const estCu = tradeConfig.legs.length >= 4 ? '516k' : tradeConfig.mode === 'carry' ? '384k' : '348k';
  const estBytes = tradeConfig.legs.length >= 4 ? '1,076' : tradeConfig.mode === 'carry' ? '964' : '918';

  const applyPreset = (preset: QuickTerminalPreset) => {
    clearTimers();
    setPipePhase('idle');
    setLastSettledTx(null);
    setTradeConfig({
      presetKey: preset.key,
      mode: preset.mode,
      sizingMethod: preset.sizingMethod,
      notional: preset.notional,
      leverage: preset.leverage,
      strictFok: tradeConfig.strictFok,
      legs: preset.legs.map((l) => ({ ...l })),
    });
  };

  const handleModeChange = (nextMode: TradeMode) => {
    clearTimers();
    setPipePhase('idle');
    setLastSettledTx(null);
    if (nextMode === 'pair') {
      applyPreset(QUICK_TERMINAL_PRESETS[0]);
    } else if (nextMode === 'carry') {
      applyPreset(QUICK_TERMINAL_PRESETS[2]);
    } else {
      applyPreset(QUICK_TERMINAL_PRESETS[4]);
    }
  };

  const toggleLegSide = (legId: string) => {
    setTradeConfig((prev) => ({
      ...prev,
      legs: prev.legs.map((l) =>
        l.id === legId ? { ...l, side: l.side === 'LONG' ? 'SHORT' : 'LONG' } : l
      ),
    }));
  };

  const removeBasketLeg = (legId: string) => {
    if (tradeConfig.legs.length <= 2) return;
    setTradeConfig((prev) => ({
      ...prev,
      legs: prev.legs.filter((l) => l.id !== legId),
    }));
  };

  const addBasketLeg = () => {
    if (tradeConfig.legs.length >= 4) return;
    const used = new Set(tradeConfig.legs.map((l) => l.ticker));
    const next = EXTRA_BASKET_LEG_CATALOG.find((c) => !used.has(c.ticker)) || EXTRA_BASKET_LEG_CATALOG[0];
    setTradeConfig((prev) => ({
      ...prev,
      legs: [
        ...prev.legs,
        {
          id: `l-${Date.now()}`,
          ticker: next.ticker,
          side: prev.legs.length % 2 === 0 ? 'LONG' : 'SHORT',
          venue: next.venue,
          price: next.price,
          vol: next.vol,
          beta: next.beta,
        },
      ],
    }));
  };

  const handleClickExecute = () => {
    if (!walletConnected) {
      onConnectWallet();
      return;
    }
    setConfirmOpen(true);
  };

  const handleApproveSign = () => {
    setConfirmOpen(false);
    clearTimers();
    setPipePhase('signing');

    const t1 = setTimeout(() => {
      setPipePhase('simulating');
    }, 550);

    const t2 = setTimeout(() => {
      const settledSlot = slot + 2;
      const sig = makeFakeSig();
      const txObj: ExecutionRecord = {
        id: `ex-${Date.now()}`,
        time: 'Just now',
        pair:
          tradeConfig.mode === 'carry'
            ? `${allocatedLegs[0]?.ticker} Cash & Carry`
            : tradeConfig.mode === 'basket'
            ? `${allocatedLegs.length}-Leg Basket`
            : `${allocatedLegs[0]?.ticker.replace('-PERP', '')} / ${allocatedLegs[1]?.ticker.replace('-PERP', '')}`,
        mode:
          tradeConfig.mode === 'carry'
            ? 'Jupiter Spot + Phoenix Short'
            : `${allocatedLegs.length}-Leg Phoenix Atomic`,
        size: formatUsd(tradeConfig.notional),
        slot: settledSlot,
        cu: estCu.replace('k', ',120'),
        bytes: estBytes,
        sig,
        status: '100% FILLED',
        legs: allocatedLegs.map((l) => ({
          venue: l.venue,
          ticker: l.ticker,
          side: l.side,
          detail: `${formatUsd(l.usd)} @ ${formatPrice(l.price)}`,
        })),
      };

      setPipePhase('confirmed');
      setLastSettledTx(txObj);
      onExecuteSuccess(txObj, allocatedLegs, tradeConfig);
    }, 1500);

    timersRef.current.push(t1, t2);
  };

  const handleTestRevert = () => {
    clearTimers();
    setLastSettledTx(null);
    setPipePhase('simulating');
    const t1 = setTimeout(() => {
      setPipePhase('reverted');
    }, 750);
    const t2 = setTimeout(() => {
      setPipePhase('idle');
    }, 3600);
    timersRef.current.push(t1, t2);
  };

  const leg1 = allocatedLegs[0] || { ticker: 'NVDA-PERP', price: 142.91, usd: 5000 };
  const leg2 = allocatedLegs[1] || { ticker: 'AMD-PERP', price: 158.48, usd: 5000 };

  const buildBook = (midPrice: number, usdSize: number) => {
    const impactBps = Number(Math.min(18, 1.4 + (usdSize / 25000) * 2.8).toFixed(1));
    return {
      impactBps,
      asks: [3, 2, 1].map((lvl) => ({
        px: midPrice * (1 + lvl * 0.0004),
        sizeUsd: Math.round(28000 * lvl * 0.85),
        spline: lvl === 2,
        pct: 32 + lvl * 20,
      })),
      bids: [1, 2, 3].map((lvl) => ({
        px: midPrice * (1 - lvl * 0.0004),
        sizeUsd: Math.round(31000 * lvl * 0.8),
        spline: lvl === 1,
        pct: 35 + lvl * 19,
      })),
    };
  };

  const book1 = useMemo(() => buildBook(leg1.price, leg1.usd), [leg1.price, leg1.usd]);
  const book2 = useMemo(() => buildBook(leg2.price, leg2.usd), [leg2.price, leg2.usd]);

  const isBusy = pipePhase === 'signing' || pipePhase === 'simulating';

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#0A0B0D] border border-white/[0.08] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#63636E] mr-1">
            Presets
          </span>
          {QUICK_TERMINAL_PRESETS.map((p) => {
            const active = tradeConfig.presetKey === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => applyPreset(p)}
                className={`px-2.5 py-1 rounded-md font-mono text-[11px] transition-colors cursor-pointer border ${
                  active
                    ? 'bg-white/[0.1] text-[#F4F4F5] border-white/[0.2]'
                    : 'bg-[#040405] text-[#A1A1AA] border-white/[0.07] hover:text-[#F4F4F5]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <span className="hidden xl:inline font-mono text-[10.5px] text-[#63636E] truncate max-w-[280px]">
            {shareUrl.replace('https://app.pairwright.xyz/', '')}
          </span>
          <button
            type="button"
            onClick={() => onCopyLink(shareUrl, 'Trade Ticket Link')}
            className="px-3 py-1 rounded-md font-mono text-[11px] text-[#F4F4F5] bg-white/[0.05] border border-white/[0.12] hover:bg-white/[0.1] transition-colors cursor-pointer shrink-0"
          >
            Copy Share Link
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-4">
          <div className="rounded-xl bg-[#0A0B0D] border border-white/[0.08] pw-specular overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-5">
                <div>
                  <div className="text-[14px] font-medium text-[#F4F4F5]">{chartLabel}</div>
                  <div className="font-mono text-[10.5px] text-[#63636E]">
                    Log-Ratio Spread &amp; ±2σ Bands
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] pw-tabular">
                  <div>
                    <span className="text-[#63636E] block text-[9.5px]">RATIO</span>
                    <span className="text-[#F4F4F5]">{chartPreset.ratioNow}</span>
                  </div>
                  <div>
                    <span className="text-[#63636E] block text-[9.5px]">Z-SCORE</span>
                    <span className={chartPreset.zScore > 0 ? 'text-[#F87171]' : 'text-[#6EE7B7]'}>
                      {chartPreset.zScore > 0 ? `+${chartPreset.zScore}σ` : `${chartPreset.zScore}σ`}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#63636E] block text-[9.5px]">OLS BETA (β)</span>
                    <span className="text-[#F4F4F5]">{chartPreset.olsBeta}</span>
                  </div>
                  <div>
                    <span className="text-[#63636E] block text-[9.5px]">30D CORR (ρ)</span>
                    <span className="text-[#F4F4F5]">{chartPreset.corr30d}</span>
                  </div>
                  <div>
                    <span className="text-[#63636E] block text-[9.5px]">7D FUNDING</span>
                    <span className="text-[#6EE7B7]">{chartPreset.funding7d}</span>
                  </div>
                </div>
              </div>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#040405] border border-white/[0.08]">
                {(['1H', '4H', '1D', '7D'] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={`px-2.5 py-1 rounded-md font-mono text-[10.5px] transition-colors cursor-pointer ${
                      timeframe === tf
                        ? 'bg-white/[0.12] text-[#F4F4F5]'
                        : 'text-[#63636E] hover:text-[#A1A1AA]'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 bg-[#040405]">
              <LogRatioZScoreChart
                series={chartPreset.series[timeframe]}
                ratioNow={chartPreset.ratioNow}
                height={240}
                pairLabel={chartLabel}
                timeframe={timeframe}
              />
            </div>
          </div>

          <div className="rounded-xl bg-[#0A0B0D] border border-white/[0.08] pw-specular overflow-hidden">
            <div className="px-4 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'depth', label: 'Phoenix L2 Depth' },
                    { id: 'executions', label: `Recent Atomic Executions (${executions.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDrawerTab(t.id)}
                    className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                      drawerTab === t.id
                        ? 'bg-white/[0.09] text-[#F4F4F5]'
                        : 'text-[#63636E] hover:text-[#A1A1AA]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <span className="font-mono text-[10.5px] text-[#63636E] hidden sm:inline">
                CLOB + Spline Liquidity
              </span>
            </div>

            {drawerTab === 'depth' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.08]">
                {[
                  { leg: leg1, book: book1 },
                  { leg: leg2, book: book2 },
                ].map(({ leg, book }, bIdx) => (
                  <div key={bIdx} className="p-4 font-mono text-[11px] pw-tabular">
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-[#F4F4F5] font-medium">{leg.ticker} L2 Book</span>
                      <span className="text-[#A1A1AA] text-[10.5px]">
                        Est. Impact ({formatUsd(leg.usd)}):{' '}
                        <span className="text-[#F4F4F5]">{book.impactBps} bps</span>
                      </span>
                    </div>

                    <div className="space-y-1">
                      {book.asks.map((a, idx) => (
                        <div key={`a-${idx}`} className="relative flex items-center justify-between px-2 py-1 rounded overflow-hidden">
                          <div
                            className="absolute inset-y-0 right-0 bg-[#F87171]/10"
                            style={{ width: `${a.pct}%` }}
                          />
                          <span className="relative z-10 text-[#F87171]">{formatPrice(a.px)}</span>
                          <div className="relative z-10 flex items-center gap-2">
                            {a.spline && (
                              <span className="px-1.5 py-0.2 rounded bg-white/[0.06] text-[9px] text-[#A1A1AA]">
                                Spline
                              </span>
                            )}
                            <span className="text-[#A1A1AA]">{formatUsd(a.sizeUsd)}</span>
                          </div>
                        </div>
                      ))}

                      <div className="py-1 px-2 border-y border-white/[0.06] flex items-center justify-between text-[10.5px] text-[#63636E]">
                        <span>MID {formatPrice(leg.price)}</span>
                        <span>Spread 0.8 bps</span>
                      </div>

                      {book.bids.map((b, idx) => (
                        <div key={`b-${idx}`} className="relative flex items-center justify-between px-2 py-1 rounded overflow-hidden">
                          <div
                            className="absolute inset-y-0 right-0 bg-[#4ADE80]/10"
                            style={{ width: `${b.pct}%` }}
                          />
                          <span className="relative z-10 text-[#6EE7B7]">{formatPrice(b.px)}</span>
                          <div className="relative z-10 flex items-center gap-2">
                            {b.spline && (
                              <span className="px-1.5 py-0.2 rounded bg-white/[0.06] text-[9px] text-[#A1A1AA]">
                                Spline
                              </span>
                            )}
                            <span className="text-[#A1A1AA]">{formatUsd(b.sizeUsd)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left border-collapse font-mono text-[11.5px] pw-tabular">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-[10px] uppercase text-[#63636E]">
                      <th className="py-2.5 pl-4 pr-3 font-normal">Time</th>
                      <th className="py-2.5 px-3 font-normal">Strategy</th>
                      <th className="py-2.5 px-3 font-normal text-right">Notional</th>
                      <th className="py-2.5 px-3 font-normal text-right">Slot</th>
                      <th className="py-2.5 px-3 font-normal text-right">CU</th>
                      <th className="py-2.5 pl-3 pr-4 font-normal text-right">Proof</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {executions.map((ex, idx) => (
                      <tr key={ex.id || idx} className="hover:bg-white/[0.025] transition-colors">
                        <td className="py-2.5 pl-4 pr-3 text-[#63636E]">{ex.time}</td>
                        <td className="py-2.5 px-3">
                          <span className="text-[#F4F4F5]">{ex.pair}</span>
                          <span className="block text-[10px] text-[#63636E]">{ex.mode}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#F4F4F5]">{ex.size}</td>
                        <td className="py-2.5 px-3 text-right text-[#6EE7B7]">{formatSlot(ex.slot)}</td>
                        <td className="py-2.5 px-3 text-right text-[#A1A1AA]">{ex.cu}</td>
                        <td className="py-2.5 pl-3 pr-4 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenProof(ex)}
                            className="px-2 py-1 rounded bg-white/[0.04] border border-white/[0.1] text-[#F4F4F5] hover:bg-white/[0.1] text-[10.5px] cursor-pointer"
                          >
                            Solscan Proof ↗
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 rounded-xl bg-[#0A0B0D] border border-white/[0.08] pw-specular p-4 space-y-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#040405] border border-white/[0.08]">
            {(
              [
                { id: 'pair', label: 'Pair Trade' },
                { id: 'carry', label: 'Cash & Carry' },
                { id: 'basket', label: '4-Leg Basket' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => handleModeChange(m.id)}
                className={`py-1.5 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer ${
                  tradeConfig.mode === m.id
                    ? 'bg-[#F4F4F5] text-[#040405]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {tradeConfig.mode !== 'carry' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#63636E]">
                  Sizing Method
                </span>
                <span className="font-mono text-[10px] text-[#A1A1AA]">Auto-Weighted</span>
              </div>
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#040405] border border-white/[0.08]">
                {(
                  [
                    { id: 'dollar', label: 'Dollar' },
                    { id: 'vol', label: 'Vol (1/σ)' },
                    { id: 'beta', label: 'Beta (OLS)' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setTradeConfig((prev) => ({ ...prev, sizingMethod: s.id }))}
                    className={`py-1.5 rounded-md font-mono text-[10.5px] transition-colors cursor-pointer ${
                      tradeConfig.sizingMethod === s.id
                        ? 'bg-white/[0.12] text-[#F4F4F5]'
                        : 'text-[#63636E] hover:text-[#A1A1AA]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#63636E]">
                Atomic Legs ({allocatedLegs.length})
              </span>
              {tradeConfig.mode === 'basket' && allocatedLegs.length < 4 && (
                <button
                  type="button"
                  onClick={addBasketLeg}
                  className="font-mono text-[10.5px] text-[#F4F4F5] hover:underline cursor-pointer"
                >
                  + Add Leg
                </button>
              )}
            </div>

            {allocatedLegs.map((leg) => {
              const isLong = leg.side === 'LONG';
              return (
                <div
                  key={leg.id}
                  className="px-3 py-2.5 rounded-lg bg-[#040405] border border-white/[0.08] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleLegSide(leg.id)}
                        className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] border cursor-pointer transition-colors ${
                          isLong
                            ? 'bg-[#4ADE80]/10 border-[#4ADE80]/30 text-[#6EE7B7]'
                            : 'bg-[#F87171]/10 border-[#F87171]/30 text-[#F87171]'
                        }`}
                        title="Click to flip Long/Short"
                      >
                        {leg.side}
                      </button>
                      <span className="text-[12.5px] font-medium text-[#F4F4F5] truncate">
                        {leg.ticker}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-[#63636E] mt-1">
                      {leg.venue} · Fill ~{formatPrice(leg.price)}
                    </div>
                  </div>

                  <div className="text-right font-mono pw-tabular shrink-0 flex items-center gap-2">
                    <div>
                      <div className="text-[12px] text-[#F4F4F5]">{formatUsd(leg.usd)}</div>
                      <div className="text-[10px] text-[#A1A1AA]">
                        {leg.qty >= 100 ? leg.qty.toFixed(1) : leg.qty.toFixed(3)} · {leg.weightPct.toFixed(1)}%
                      </div>
                    </div>
                    {tradeConfig.mode === 'basket' && allocatedLegs.length > 2 && (
                      <button
                        type="button"
                        onClick={() => removeBasketLeg(leg.id)}
                        className="text-[#63636E] hover:text-[#F87171] text-xs px-1 cursor-pointer"
                        aria-label={`Remove ${leg.ticker}`}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label htmlFor="pw-notional" className="font-mono text-[10px] uppercase tracking-wider text-[#63636E]">
                Total Notional (USDC)
              </label>
              <span className="font-mono text-[10.5px] text-[#A1A1AA] pw-tabular">
                Margin Req: {formatUsd(Math.max(100, tradeConfig.notional) / tradeConfig.leverage)}
              </span>
            </div>

            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-[#63636E]">
                $
              </span>
              <input
                id="pw-notional"
                type="number"
                min="100"
                step="500"
                value={tradeConfig.notional}
                onChange={(e) => {
                  const v = Math.max(0, Number(e.target.value));
                  setTradeConfig((prev) => ({ ...prev, notional: v }));
                }}
                className="w-full pl-7 pr-14 py-2 rounded-lg bg-[#040405] border border-white/[0.1] focus:border-white/[0.28] focus:outline-none font-mono text-[13.5px] text-[#F4F4F5] pw-tabular"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[10.5px] text-[#63636E]">
                USDC
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1">
              {[1000, 5000, 10000, 25000, 50000].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setTradeConfig((prev) => ({ ...prev, notional: val }))}
                  className={`py-1 rounded font-mono text-[10.5px] pw-tabular border transition-colors cursor-pointer ${
                    tradeConfig.notional === val
                      ? 'bg-white/[0.1] border-white/[0.2] text-[#F4F4F5]'
                      : 'bg-[#040405] border-white/[0.07] text-[#63636E] hover:text-[#A1A1AA]'
                  }`}
                >
                  ${val / 1000}k
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#63636E]">
                Leverage
              </span>
              <div className="inline-flex items-center gap-1">
                {[1, 2, 3, 5].map((lev) => (
                  <button
                    key={lev}
                    type="button"
                    onClick={() => setTradeConfig((prev) => ({ ...prev, leverage: lev }))}
                    className={`px-2.5 py-0.5 rounded font-mono text-[10.5px] border transition-colors cursor-pointer ${
                      tradeConfig.leverage === lev
                        ? 'bg-[#F4F4F5] text-[#040405] border-[#F4F4F5] font-medium'
                        : 'bg-[#040405] text-[#A1A1AA] border-white/[0.08] hover:text-[#F4F4F5]'
                    }`}
                  >
                    {lev}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <AtomicBundlePipelineSvg
              legs={allocatedLegs}
              phase={pipePhase}
              settledSlot={lastSettledTx?.slot}
            />

            <div className="flex items-center justify-between font-mono text-[10.5px] text-[#A1A1AA] pw-tabular px-0.5">
              <span>
                Est. CU: <span className="text-[#F4F4F5]">{estCu}</span>/1.4M ·{' '}
                <span className="text-[#F4F4F5]">{estBytes}</span>/1232 B
              </span>
              <button
                type="button"
                onClick={() => setTradeConfig((prev) => ({ ...prev, strictFok: !prev.strictFok }))}
                className="inline-flex items-center gap-1.5 text-[#F4F4F5] cursor-pointer"
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    tradeConfig.strictFok ? 'bg-[#4ADE80]' : 'bg-[#63636E]'
                  }`}
                />
                <span>Strict FOK</span>
              </button>
            </div>
          </div>

          {pipePhase === 'confirmed' && lastSettledTx && (
            <div className="px-3 py-2.5 rounded-lg bg-[#4ADE80]/10 border border-[#4ADE80]/30 font-mono text-[11px] flex items-center justify-between gap-2 pw-tabular">
              <span className="text-[#6EE7B7]">
                100% FILLED · Slot {formatSlot(lastSettledTx.slot)}
              </span>
              <button
                type="button"
                onClick={() => onOpenProof(lastSettledTx)}
                className="text-[#F4F4F5] underline cursor-pointer shrink-0"
              >
                Solscan ↗
              </button>
            </div>
          )}

          {pipePhase === 'reverted' && (
            <div className="px-3 py-2.5 rounded-lg bg-[#F87171]/12 border border-[#F87171]/35 font-mono text-[11px] text-[#F87171]">
              REVERTED (0 LEG RISK) · Min-fill threshold unmet on Phoenix L2.
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleClickExecute}
              className="w-full py-2.5 rounded-lg text-[13px] font-medium bg-[#F4F4F5] text-[#040405] hover:bg-white disabled:opacity-50 transition-all cursor-pointer"
            >
              {!walletConnected
                ? 'Connect Solflare Wallet'
                : pipePhase === 'signing'
                ? 'Awaiting Solflare Signature...'
                : pipePhase === 'simulating'
                ? 'Verifying Single-Slot FOK...'
                : 'Execute Atomic Trade (Solflare)'}
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={handleTestRevert}
              className="w-full py-2 rounded-lg text-[11.5px] font-mono text-[#A1A1AA] hover:text-[#F4F4F5] border border-white/[0.1] hover:border-white/[0.2] disabled:opacity-50 transition-colors cursor-pointer"
            >
              Test Atomic Revert
            </button>
          </div>
        </div>
      </div>

      <SolflareConfirmModal
        open={confirmOpen}
        legs={allocatedLegs}
        notional={tradeConfig.notional}
        strictFok={tradeConfig.strictFok}
        cuEst={estCu}
        bytesEst={estBytes}
        onApprove={handleApproveSign}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}

function TerminalCarryScannerTab({
  onLoadCarry,
}: {
  onLoadCarry: (market: ComputedCarryMarket, sizeUsd: number) => void;
}) {
  const [sizeUsd, setSizeUsd] = useState(10000);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | 'Crypto' | 'Stock Perps' | 'Positive Carry'>('All');
  const [simLoading, setSimLoading] = useState(false);

  const filtered = useMemo(() => {
    return CARRY_MARKETS_DATA.map((m) => computeCarryMetrics(m, sizeUsd))
      .filter((m) => {
        if (query.trim()) {
          const q = query.trim().toLowerCase();
          if (!m.symbol.toLowerCase().includes(q) && !m.name.toLowerCase().includes(q)) return false;
        }
        if (category === 'Crypto' && m.category !== 'Crypto') return false;
        if (category === 'Stock Perps' && m.category !== 'Stock Perps') return false;
        if (category === 'Positive Carry' && m.netApr <= 0) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.depthExceeded !== b.depthExceeded) return a.depthExceeded ? 1 : -1;
        return b.netApr - a.netApr;
      });
  }, [sizeUsd, query, category]);

  return (
    <div className="rounded-xl bg-[#0A0B0D] border border-white/[0.08] pw-specular overflow-hidden">
      <div className="p-4 border-b border-white/[0.08] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#040405] border border-white/[0.08]">
            {[1000, 10000, 25000, 50000, 100000, 250000].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSizeUsd(s)}
                className={`px-2.5 py-1 rounded-md font-mono text-[11px] pw-tabular transition-colors cursor-pointer ${
                  sizeUsd === s
                    ? 'bg-[#F4F4F5] text-[#040405] font-medium'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                ${s / 1000}k
              </button>
            ))}
          </div>

          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#040405] border border-white/[0.08]">
            {(['All', 'Crypto', 'Stock Perps', 'Positive Carry'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded-md text-[11px] transition-colors cursor-pointer ${
                  category === cat
                    ? 'bg-white/[0.12] text-[#F4F4F5]'
                    : 'text-[#63636E] hover:text-[#A1A1AA]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search SOL, NVDA, JTO..."
            className="px-3 py-1.5 rounded-lg bg-[#040405] border border-white/[0.1] focus:border-white/[0.25] focus:outline-none text-[12px] font-mono text-[#F4F4F5] placeholder:text-[#63636E] w-48"
          />
          <button
            type="button"
            onClick={() => setSimLoading((v) => !v)}
            className={`px-3 py-1.5 rounded-lg font-mono text-[11px] border transition-colors cursor-pointer ${
              simLoading
                ? 'bg-white/[0.12] text-[#F4F4F5] border-white/[0.22]'
                : 'bg-[#040405] text-[#A1A1AA] border-white/[0.1] hover:text-[#F4F4F5]'
            }`}
          >
            {simLoading ? 'Exit Loading' : 'Simulate Loading'}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        {simLoading ? (
          <div className="p-4 space-y-2.5">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <svg key={idx} viewBox="0 0 1000 42" preserveAspectRatio="none" className="w-full h-[42px] block">
                <defs>
                  <linearGradient id={`scanSkel-${idx}`} x1="-100%" y1="0%" x2="0%" y2="0%">
                    <stop offset="0%" stopColor="rgba(255,255,255,0.03)" />
                    <stop offset="50%" stopColor="rgba(255,255,255,0.09)" />
                    <stop offset="100%" stopColor="rgba(255,255,255,0.03)" />
                    <animate attributeName="x1" values="-100%;100%" dur="1.4s" begin={`${idx * 0.1}s`} repeatCount="indefinite" />
                    <animate attributeName="x2" values="0%;200%" dur="1.4s" begin={`${idx * 0.1}s`} repeatCount="indefinite" />
                  </linearGradient>
                </defs>
                <rect x="0" y="9" width="170" height="11" rx="3" fill={`url(#scanSkel-${idx})`} />
                <rect x="0" y="25" width="95" height="7" rx="2" fill={`url(#scanSkel-${idx})`} opacity="0.6" />
                <rect x="260" y="14" width="84" height="12" rx="3" fill={`url(#scanSkel-${idx})`} />
                <rect x="420" y="14" width="76" height="12" rx="3" fill={`url(#scanSkel-${idx})`} />
                <rect x="570" y="14" width="80" height="12" rx="3" fill={`url(#scanSkel-${idx})`} />
                <rect x="720" y="14" width="74" height="12" rx="3" fill={`url(#scanSkel-${idx})`} />
                <rect x="880" y="11" width="110" height="18" rx="4" fill={`url(#scanSkel-${idx})`} />
              </svg>
            ))}
          </div>
        ) : (
          <table className="w-full min-w-[820px] text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.07] font-mono text-[10px] uppercase tracking-[0.08em] text-[#63636E]">
                <th className="py-3 pl-5 pr-4 font-normal">Market &amp; Category</th>
                <th className="py-3 px-4 font-normal text-right">7d Realized APR</th>
                <th className="py-3 px-4 font-normal text-right">Spot+Perp L2 Slip</th>
                <th className="py-3 px-4 font-normal text-right">Net APR ({formatUsd(sizeUsd)})</th>
                <th className="py-3 px-4 font-normal text-right">Breakeven</th>
                <th className="py-3 px-4 font-normal text-right">L2 Depth</th>
                <th className="py-3 pl-4 pr-5 font-normal text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-[12.5px]">
              {filtered.map((row) => (
                <tr key={row.symbol} className="hover:bg-white/[0.025] transition-colors">
                  <td className="py-3 pl-5 pr-4">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[#F4F4F5]">
                        {row.symbol} / {row.symbol}-PERP
                      </span>
                      <span className="px-1.5 py-0.5 rounded font-mono text-[9.5px] bg-white/[0.04] border border-white/[0.07] text-[#A1A1AA]">
                        {row.category}
                      </span>
                    </div>
                    <div className="font-mono text-[10.5px] text-[#63636E] mt-0.5">
                      {row.name} · Spot {formatPrice(row.spotPrice)}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono pw-tabular">
                    <span className={row.fundingApr7d >= 0 ? 'text-[#A1A1AA]' : 'text-[#F87171]'}>
                      {row.fundingApr7d >= 0 ? `+${row.fundingApr7d.toFixed(1)}%` : `${row.fundingApr7d.toFixed(1)}%`}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono pw-tabular text-[#A1A1AA]">
                    {row.slipBps.toFixed(1)} bps
                  </td>
                  <td className="py-3 px-4 text-right font-mono pw-tabular">
                    {row.depthExceeded ? (
                      <span className="text-[#63636E]">—</span>
                    ) : (
                      <span className={row.netApr > 0 ? 'text-[#6EE7B7] font-medium' : 'text-[#F87171]'}>
                        {row.netApr > 0 ? `+${row.netApr.toFixed(1)}%` : `${row.netApr.toFixed(1)}%`}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono pw-tabular text-[#F4F4F5]">
                    {row.depthExceeded || !row.breakevenDays ? '—' : `${row.breakevenDays.toFixed(1)}d`}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-[10.5px]">
                    <span
                      className={`px-2 py-0.5 rounded border ${
                        row.depthStatus === 'Deep'
                          ? 'bg-[#4ADE80]/10 border-[#4ADE80]/25 text-[#6EE7B7]'
                          : row.depthStatus === 'Moderate'
                          ? 'bg-white/[0.04] border-white/[0.12] text-[#A1A1AA]'
                          : 'bg-[#D4B483]/12 border-[#D4B483]/35 text-[#D4B483]'
                      }`}
                    >
                      {row.depthStatus}
                    </span>
                  </td>
                  <td className="py-3 pl-4 pr-5 text-right">
                    <button
                      type="button"
                      disabled={row.depthExceeded}
                      onClick={() => onLoadCarry(row, sizeUsd)}
                      className="px-3 py-1.5 rounded-lg font-mono text-[11px] bg-white/[0.04] border border-white/[0.1] text-[#F4F4F5] hover:bg-[#F4F4F5] hover:text-[#040405] disabled:opacity-35 transition-colors cursor-pointer"
                    >
                      Load Carry →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function TerminalPositionsTab({
  positions,
  onShockPosition,
  onRebalancePosition,
  onAtomicUnwind,
  onOpenProof,
  onGoTrade,
}: {
  positions: HedgedPosition[];
  onShockPosition: (posId: string) => void;
  onRebalancePosition: (posId: string) => string;
  onAtomicUnwind: (posId: string) => void;
  onOpenProof: (tx: ExecutionRecord) => void;
  onGoTrade: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(positions[0]?.id || null);
  const [rebalancingId, setRebalancingId] = useState<string | null>(null);
  const [unwindingId, setUnwindingId] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<string | null>(null);

  const selectedPos = positions.find((p) => p.id === selectedId) || positions[0] || null;

  const totals = useMemo(() => {
    const collateral = positions.reduce((a, p) => a + p.collateral, 0);
    const pnl = positions.reduce((a, p) => a + p.unrealizedPnl, 0);
    const carry = positions.reduce((a, p) => a + p.accruedCarry7d, 0);
    return { collateral, pnl, carry };
  }, [positions]);

  const handleRebalance = (pos: HedgedPosition) => {
    if (!pos || rebalancingId) return;
    setRebalancingId(pos.id);
    setTimeout(() => {
      const msg = onRebalancePosition(pos.id);
      setLastReceipt(msg);
      setRebalancingId(null);
    }, 620);
  };

  const handleUnwind = (pos: HedgedPosition) => {
    if (!pos || unwindingId) return;
    setUnwindingId(pos.id);
    setTimeout(() => {
      onAtomicUnwind(pos.id);
      setUnwindingId(null);
    }, 850);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 font-mono pw-tabular">
        {[
          { label: 'Active Hedged Positions', value: String(positions.length), tone: 'text-[#F4F4F5]' },
          { label: 'Net Portfolio Delta', value: '+$14.20 (0.04%)', tone: 'text-[#6EE7B7]' },
          { label: 'Total Collateral', value: formatUsd(totals.collateral), tone: 'text-[#F4F4F5]' },
          {
            label: 'Unrealized PnL',
            value: `${totals.pnl >= 0 ? '+' : ''}${formatUsd(totals.pnl, 2)}`,
            tone: totals.pnl >= 0 ? 'text-[#6EE7B7]' : 'text-[#F87171]',
          },
          {
            label: '7d Accrued Carry',
            value: `+${formatUsd(totals.carry, 2)}`,
            tone: 'text-[#6EE7B7]',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="p-3.5 rounded-xl bg-[#0A0B0D] border border-white/[0.08] pw-specular">
            <div className="text-[10px] uppercase tracking-wider text-[#63636E]">{kpi.label}</div>
            <div className={`text-[16px] font-medium mt-1 ${kpi.tone}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      {positions.length === 0 ? (
        <div className="rounded-xl bg-[#0A0B0D] border border-white/[0.08] p-12 text-center">
          <p className="text-[15px] text-[#F4F4F5]">No active hedged positions open.</p>
          <p className="text-[12.5px] text-[#63636E] mt-1">
            Execute a pair trade, cash-and-carry, or 4-leg basket atomically in the Trade terminal.
          </p>
          <button
            type="button"
            onClick={onGoTrade}
            className="mt-5 px-5 py-2.5 rounded-lg text-[12.5px] font-medium bg-[#F4F4F5] text-[#040405] hover:bg-white cursor-pointer"
          >
            Open Trade Composer →
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-5">
            {selectedPos && (
              <HedgeHealthGaugeCard
                position={selectedPos}
                onShock={() => {
                  setLastReceipt(null);
                  onShockPosition(selectedPos.id);
                }}
                onRebalance={() => handleRebalance(selectedPos)}
                isRebalancing={rebalancingId === selectedPos.id}
                lastReceipt={lastReceipt}
              />
            )}
          </div>

          <div className="lg:col-span-7 space-y-3">
            {positions.map((pos) => {
              const isSelected = selectedPos?.id === pos.id;
              const isUnwinding = unwindingId === pos.id;
              const isReb = rebalancingId === pos.id;
              return (
                <div
                  key={pos.id}
                  onClick={() => setSelectedId(pos.id)}
                  className={`rounded-xl bg-[#0A0B0D] border p-4 pw-specular transition-colors cursor-pointer ${
                    isSelected ? 'border-white/[0.22]' : 'border-white/[0.08] hover:border-white/[0.15]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-[14.5px] font-medium text-[#F4F4F5]">{pos.name}</h3>
                        <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-white/[0.04] border border-white/[0.08] text-[#A1A1AA]">
                          {pos.type}
                        </span>
                      </div>
                      <div className="font-mono text-[10.5px] text-[#63636E] mt-1 pw-tabular">
                        Notional {formatUsd(pos.notional)} · Collateral {formatUsd(pos.collateral)} · Opened Slot{' '}
                        {formatSlot(pos.slot)}
                      </div>
                    </div>

                    <div className="text-right font-mono pw-tabular">
                      <div className={pos.unrealizedPnl >= 0 ? 'text-[#6EE7B7] text-[13.5px]' : 'text-[#F87171] text-[13.5px]'}>
                        {pos.unrealizedPnl >= 0 ? '+' : ''}
                        {formatUsd(pos.unrealizedPnl, 2)}
                      </div>
                      <div className="text-[10.5px] text-[#63636E]">
                        Health {pos.healthPct}% · Liq {pos.nearestLiqPct.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {pos.legs.map((leg, i) => (
                      <div
                        key={i}
                        className="px-2.5 py-1.5 rounded-lg bg-[#040405] border border-white/[0.07] font-mono text-[11px] flex items-center gap-2 pw-tabular"
                      >
                        <span className={leg.side === 'LONG' ? 'text-[#6EE7B7]' : 'text-[#F87171]'}>
                          {leg.side}
                        </span>
                        <span className="text-[#F4F4F5]">{leg.ticker}</span>
                        <span className="text-[#63636E]">{formatUsd(leg.usd)}</span>
                      </div>
                    ))}
                  </div>

                  <div
                    className="mt-4 pt-3 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenProof({
                          pair: pos.name,
                          slot: pos.slot,
                          sig: pos.sig,
                          cu: '348,120',
                          bytes: '964',
                          legs: pos.legs.map((l) => ({
                            venue: l.venue,
                            ticker: l.ticker,
                            side: l.side,
                            detail: `${formatUsd(l.usd)} @ ${formatPrice(l.fillPrice)}`,
                          })),
                        })
                      }
                      className="font-mono text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                    >
                      Entry Proof {shortSig(pos.sig)} ↗
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isReb || isUnwinding}
                        onClick={() => {
                          setSelectedId(pos.id);
                          handleRebalance(pos);
                        }}
                        className="px-3 py-1.5 rounded-lg font-mono text-[11px] text-[#F4F4F5] bg-white/[0.05] border border-white/[0.12] hover:bg-white/[0.1] disabled:opacity-50 cursor-pointer"
                      >
                        {isReb ? 'Rebalancing...' : 'Rebalance Margin'}
                      </button>
                      <button
                        type="button"
                        disabled={isUnwinding || isReb}
                        onClick={() => handleUnwind(pos)}
                        className="px-3 py-1.5 rounded-lg font-mono text-[11px] font-medium bg-[#F4F4F5] text-[#040405] hover:bg-white disabled:opacity-50 cursor-pointer"
                      >
                        {isUnwinding ? 'Unwinding 1 Tx...' : 'Atomic Unwind (1 Tx)'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// ROOT APPLICATION (Unified Landing Page <-> Inner Trading Terminal)
// ----------------------------------------------------------------------------

export default function PairwrightApp({
  initialView = 'landing',
  initialTab = 'trade',
}: PairwrightAppProps) {
  const [view, setView] = useState<ViewMode>(initialView);
  const [terminalTab, setTerminalTab] = useState<TerminalTab>(initialTab);
  const [slot, setSlot] = useState(INITIAL_SLOT);
  const [latencyMs, setLatencyMs] = useState(18);
  const [walletConnected, setWalletConnected] = useState(true);
  const [toast, setToast] = useState<{ message: string; detail: string } | null>(null);
  const [proofModalTx, setProofModalTx] = useState<ExecutionRecord | null>(null);

  const [tradeConfig, setTradeConfig] = useState<TradeConfig>(() => ({
    presetKey: QUICK_TERMINAL_PRESETS[0].key,
    mode: QUICK_TERMINAL_PRESETS[0].mode,
    sizingMethod: QUICK_TERMINAL_PRESETS[0].sizingMethod,
    notional: QUICK_TERMINAL_PRESETS[0].notional,
    leverage: QUICK_TERMINAL_PRESETS[0].leverage,
    strictFok: true,
    legs: QUICK_TERMINAL_PRESETS[0].legs.map((l) => ({ ...l })),
  }));

  const [positions, setPositions] = useState<HedgedPosition[]>(INITIAL_POSITIONS);
  const [executions, setExecutions] = useState<ExecutionRecord[]>(INITIAL_EXECUTIONS);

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

  const openTerminal = useCallback((tab: TerminalTab = 'trade') => {
    setTerminalTab(tab);
    setView('terminal');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const loadCarryInTerminal = useCallback(
    (market: ComputedCarryMarket, sizeUsd: number) => {
      setTradeConfig({
        presetKey: `${market.symbol} Carry`,
        mode: 'carry',
        sizingMethod: 'dollar',
        notional: sizeUsd,
        leverage: 1,
        strictFok: true,
        legs: [
          {
            id: 'c1',
            ticker: market.symbol,
            side: 'LONG',
            venue: 'Jupiter Spot',
            price: market.spotPrice,
            vol: market.vol30d,
            beta: market.beta,
          },
          {
            id: 'c2',
            ticker: `${market.symbol}-PERP`,
            side: 'SHORT',
            venue: 'Phoenix Perp',
            price: market.perpPrice,
            vol: market.vol30d,
            beta: market.beta,
          },
        ],
      });
      openTerminal('trade');
      showToast(`Loaded ${market.symbol} Cash & Carry`, `${formatUsd(sizeUsd)} atomic ticket ready`);
    },
    [openTerminal, showToast]
  );

  const openPresetInTerminal = useCallback(
    (preset: ShareablePresetCard) => {
      setTradeConfig({
        presetKey: preset.title,
        mode: preset.mode,
        sizingMethod: preset.sizingMethod,
        notional: preset.notional,
        leverage: preset.leverage,
        strictFok: true,
        legs: preset.legs.map((l) => ({ ...l })),
      });
      openTerminal('trade');
      showToast(`Opened ${preset.title}`, `${formatUsd(preset.notional)} pre-filled in composer`);
    },
    [openTerminal, showToast]
  );

  const handleExecuteSuccess = useCallback(
    (txObj: ExecutionRecord, allocatedLegs: AllocatedLeg[], cfg: TradeConfig) => {
      setExecutions((prev) => [txObj, ...prev]);

      const collateral = Math.round(Math.max(100, cfg.notional) / cfg.leverage);
      const half = Math.round(collateral / 2);
      const newPos: HedgedPosition = {
        id: `pos-${Date.now()}`,
        name: txObj.pair,
        type:
          cfg.mode === 'carry'
            ? 'Cash & Carry'
            : cfg.mode === 'basket'
            ? `${allocatedLegs.length}-Leg Basket`
            : `${cfg.sizingMethod === 'beta' ? 'Beta-Neutral' : cfg.sizingMethod === 'vol' ? 'Vol-Weighted' : 'Dollar-Neutral'} Pair`,
        notional: cfg.notional,
        collateral,
        longMargin: half,
        shortMargin: collateral - half,
        healthPct: 96,
        skewDeg: 0,
        nearestLiqPct: Number((22 / cfg.leverage).toFixed(1)),
        unrealizedPnl: 0,
        accruedCarry7d: 0,
        slot: txObj.slot,
        sig: txObj.sig,
        legs: allocatedLegs.map((l) => ({
          ticker: l.ticker,
          side: l.side,
          venue: l.venue,
          usd: Math.round(l.usd),
          fillPrice: l.price,
        })),
      };

      setPositions((prev) => [newPos, ...prev]);
      showToast('Atomic Trade Settled (1 Tx)', `Slot ${formatSlot(txObj.slot)} · Added to Positions`);
    },
    [showToast]
  );

  const handleShockPosition = useCallback(
    (posId: string) => {
      setPositions((prev) =>
        prev.map((p) => {
          if (p.id !== posId) return p;
          const nextHealth = p.healthPct > 65 ? 64 : 36;
          const nextSkew = p.healthPct > 65 ? 56 : 92;
          const nextLiq = p.healthPct > 65 ? 6.2 : 2.3;
          const shift = Math.round(p.collateral * (p.healthPct > 65 ? 0.16 : 0.26));
          return {
            ...p,
            healthPct: nextHealth,
            skewDeg: nextSkew,
            nearestLiqPct: nextLiq,
            longMargin: Math.min(p.collateral - 350, Math.round(p.collateral / 2) + shift),
            shortMargin: Math.max(350, Math.round(p.collateral / 2) - shift),
          };
        })
      );
      showToast('Simulated +8% Volatility Shock', 'Isolated margin skewed across legs');
    },
    [showToast]
  );

  const handleRebalancePosition = useCallback(
    (posId: string) => {
      let transfer = 0;
      const rebSlot = slot + 1;
      setPositions((prev) =>
        prev.map((p) => {
          if (p.id !== posId) return p;
          transfer = Math.max(250, Math.round(Math.abs(p.longMargin - p.shortMargin) / 2));
          const half = Math.round(p.collateral / 2);
          return {
            ...p,
            longMargin: half,
            shortMargin: p.collateral - half,
            healthPct: 96,
            skewDeg: 0,
            nearestLiqPct: 18.8,
          };
        })
      );
      const msg = `Rebalanced ${formatUsd(transfer)} USDC · Long → Short · 1 Tx · Slot ${formatSlot(rebSlot)}`;
      showToast('Margin Rebalanced Atomically', `Slot ${formatSlot(rebSlot)}`);
      return msg;
    },
    [slot, showToast]
  );

  const handleAtomicUnwind = useCallback(
    (posId: string) => {
      const target = positions.find((p) => p.id === posId);
      if (!target) return;
      const closeSlot = slot + 1;
      const closeTx: ExecutionRecord = {
        id: `ex-close-${Date.now()}`,
        time: 'Just now',
        pair: `Unwind · ${target.name}`,
        mode: 'Atomic 1-Tx Unwind',
        size: formatUsd(target.notional),
        slot: closeSlot,
        cu: '332,400',
        bytes: '912',
        sig: makeFakeSig(),
        status: '100% FILLED',
        legs: target.legs.map((l) => ({
          venue: l.venue,
          ticker: l.ticker,
          side: l.side === 'LONG' ? 'CLOSE LONG' : 'CLOSE SHORT',
          detail: `${formatUsd(l.usd)} closed atomically`,
        })),
      };
      setExecutions((prev) => [closeTx, ...prev]);
      setPositions((prev) => prev.filter((p) => p.id !== posId));
      showToast('Atomic Unwind Confirmed (1 Tx)', `${target.name} closed in Slot ${formatSlot(closeSlot)}`);
    },
    [positions, slot, showToast]
  );

  return (
    <div className="pw-v2-root min-h-screen bg-[#040405] text-[#F4F4F5] antialiased selection:bg-white/20 selection:text-white">
      {view === 'landing' ? (
        <LandingView
          slot={slot}
          latencyMs={latencyMs}
          onOpenTerminal={openTerminal}
          onOpenProof={() => setProofModalTx(executions[1] || executions[0])}
          onLoadCarryInTerminal={loadCarryInTerminal}
          onOpenPresetInTerminal={openPresetInTerminal}
          onCopyLink={handleCopyLink}
        />
      ) : (
        <div className="min-h-screen bg-[#040405] flex flex-col">
          <header className="sticky top-0 z-30 bg-[#040405]/95 backdrop-blur-md border-b border-white/[0.08]">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <PairwrightMark className="w-5 h-5" />
                  <span className="text-[14px] font-medium tracking-[-0.01em] text-[#F4F4F5]">
                    Pairwright
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setView('landing')}
                  className="px-2.5 py-1 rounded-full font-mono text-[11px] bg-white/[0.04] border border-white/[0.1] text-[#A1A1AA] hover:text-[#F4F4F5] hover:border-white/[0.2] transition-colors cursor-pointer"
                >
                  ← Landing
                </button>
              </div>

              <nav
                aria-label="Terminal Sections"
                className="flex items-center gap-1 p-1 rounded-xl bg-[#0A0B0D] border border-white/[0.08]"
              >
                {(
                  [
                    { id: 'trade', label: 'Trade' },
                    { id: 'scanner', label: 'Carry Scanner (75)' },
                    { id: 'positions', label: 'Positions & Hedge Health', badge: positions.length },
                  ] as const
                ).map((tab) => {
                  const active = terminalTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTerminalTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#F4F4F5] text-[#040405]'
                          : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {'badge' in tab && typeof tab.badge === 'number' && (
                        <span
                          className={`px-1.5 py-0.2 rounded font-mono text-[10px] pw-tabular ${
                            active
                              ? 'bg-[#040405]/15 text-[#040405]'
                              : 'bg-white/[0.08] text-[#F4F4F5]'
                          }`}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="flex flex-wrap items-center gap-2.5">
                <MainnetHeartbeat slot={slot} latencyMs={latencyMs} />
                <button
                  type="button"
                  onClick={() => {
                    setWalletConnected((prev) => {
                      const next = !prev;
                      showToast(
                        next ? 'Solflare Wallet Connected' : 'Wallet Disconnected',
                        next ? '7xKp...9a3F · $24,850.00 USDC' : 'Click to reconnect Solflare'
                      );
                      return next;
                    });
                  }}
                  className={`px-3 py-1.5 rounded-lg font-mono text-[11px] pw-tabular border transition-colors cursor-pointer ${
                    walletConnected
                      ? 'bg-[#0A0B0D] border-white/[0.12] text-[#F4F4F5] hover:border-white/[0.24]'
                      : 'bg-[#F4F4F5] border-[#F4F4F5] text-[#040405] font-medium'
                  }`}
                >
                  {walletConnected ? 'Solflare · 7xKp...9a3F · $24,850.00 USDC' : 'Connect Solflare'}
                </button>
              </div>
            </div>
          </header>

          <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5">
            {terminalTab === 'trade' && (
              <TerminalTradeTab
                tradeConfig={tradeConfig}
                setTradeConfig={setTradeConfig}
                slot={slot}
                walletConnected={walletConnected}
                onConnectWallet={() => {
                  setWalletConnected(true);
                  showToast('Solflare Wallet Connected', '7xKp...9a3F · $24,850.00 USDC');
                }}
                executions={executions}
                onExecuteSuccess={handleExecuteSuccess}
                onOpenProof={(tx) => setProofModalTx(tx)}
                onCopyLink={handleCopyLink}
              />
            )}

            {terminalTab === 'scanner' && (
              <TerminalCarryScannerTab onLoadCarry={loadCarryInTerminal} />
            )}

            {terminalTab === 'positions' && (
              <TerminalPositionsTab
                positions={positions}
                onShockPosition={handleShockPosition}
                onRebalancePosition={handleRebalancePosition}
                onAtomicUnwind={handleAtomicUnwind}
                onOpenProof={(tx) => setProofModalTx(tx)}
                onGoTrade={() => setTerminalTab('trade')}
              />
            )}
          </main>
        </div>
      )}

      <MainnetProofModal
        tx={proofModalTx}
        onClose={() => setProofModalTx(null)}
        onOpenTerminal={view === 'landing' ? () => openTerminal('trade') : null}
      />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl bg-[#0A0B0D] border border-white/[0.16] px-4 py-3 pw-specular shadow-2xl">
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
