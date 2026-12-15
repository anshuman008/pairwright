// Wallet Hedge checks.
//
// 1. Math: synthetic series with a known beta and noise, so the fit, the
//    held-out variance reduction and the basket index can be checked against
//    the values they must produce.
// 2. Live (optional): run the /api/hedge analysis for a wallet and print it.
//
//   npx tsx scripts/hedge-check.mts                      # math only
//   APP_ORIGIN=http://localhost:3101 npx tsx scripts/hedge-check.mts <wallet>
import {
  basketIndex,
  DAY,
  fitBeta,
  pairedReturns,
  residualShares,
  varianceReduction,
  walkForward,
  type Prices,
} from "../src/lib/hedge/math";
import { hedgeHealth, quoteHedge } from "../src/lib/hedge/plan";
import type { WalletHedgeAnalysis } from "../src/lib/hedge/types";

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
  if (!ok) failures++;
}

// Deterministic normal noise (Box-Muller on a small LCG).
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
const normal = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

const days = 181;
const start = 1_780_000_000 - (1_780_000_000 % DAY);
function series(returns: number[]): Prices {
  const p: Prices = new Map();
  let level = 100;
  p.set(start, level);
  returns.forEach((r, i) => {
    level *= 1 + r;
    p.set(start + (i + 1) * DAY, level);
  });
  return p;
}

// Hedge asset: 4% daily vol. Token: beta 1.5 to it plus 3% idiosyncratic noise.
const h = Array.from({ length: days }, () => 0.04 * normal());
const own = Array.from({ length: days }, () => 0.03 * normal());
const tokenReturns = h.map((x, i) => 1.5 * x + own[i]);
const hedge = series(h);
const token = series(tokenReturns);
// Theory: R² = (1.5·0.04)² / ((1.5·0.04)² + 0.03²) = 0.0036 / 0.0045 = 0.8.

const fit = fitBeta(pairedReturns(token, hedge));
check("beta recovered", Math.abs(fit.beta - 1.5) < 0.12, `fitted ${fit.beta.toFixed(3)}, true 1.5`);
check("R² near theory", Math.abs(fit.r2 - 0.8) < 0.07, `fitted ${fit.r2.toFixed(3)}, theory 0.800`);

const rows = pairedReturns(token, hedge);
check("perfect-beta reduction ≈ R²", Math.abs(varianceReduction(rows, 1.5) - 0.8) < 0.07, varianceReduction(rows, 1.5).toFixed(3));
check("no hedge removes nothing", Math.abs(varianceReduction(rows, 0)) < 1e-12, varianceReduction(rows, 0).toExponential(1));
check("wrong-sign hedge adds risk", varianceReduction(rows, -1.5) < 0, varianceReduction(rows, -1.5).toFixed(3));

const end = Math.max(...token.keys());
const folds = walkForward(token, { SOL: hedge, NOISE: series(own.map((x) => -x)) }, end, { fitDays: 90, testDays: 30 }, 3);
check("walk-forward picks the real hedge", folds.length === 3 && folds.every((f) => f.hedge === "SOL"), folds.map((f) => f.hedge).join(","));
check(
  "walk-forward held-out reduction ≈ 0.8",
  folds.every((f) => f.reduction > 0.6 && f.reduction < 0.95),
  folds.map((f) => f.reduction.toFixed(2)).join(", "),
);
check("fit and test windows don't overlap", folds.every((f) => f.testTo - f.testFrom === 30 * DAY), "30-day test windows");

// Basket of the token and an exact copy of the hedge, 50/50: beta = (1.5 + 1) / 2.
const basket = basketIndex([
  { prices: token, weight: 0.5 },
  { prices: hedge, weight: 0.5 },
]);
const bFit = fitBeta(pairedReturns(basket, hedge));
check("basket beta is the weighted beta", Math.abs(bFit.beta - 1.25) < 0.08, `fitted ${bFit.beta.toFixed(3)}, true 1.25`);

const shares = residualShares(
  [
    { prices: token, weight: 0.5, beta: 1.5 },
    { prices: hedge, weight: 0.5, beta: 1 },
  ],
  hedge,
  -Infinity,
  Infinity,
);
check("residual risk sits in the noisy holding", shares[0] > 0.99 && Math.abs(shares[1]) < 0.01, shares.map((s) => s.toFixed(3)).join(", "));

const q = quoteHedge(10_000, { takerFee: 0.00035, maxLeverage: 25 }, 0.0002);
check("ticket fee = 2 × taker", Math.abs(q.roundTripFeeUsd - 7) < 1e-9, `$${q.roundTripFeeUsd}`);
check("short receives positive funding", Math.abs(q.fundingUsd - 60) < 1e-9, `$${q.fundingUsd.toFixed(2)} over 30 days`);
check("margin at max leverage", Math.abs(q.marginUsd - 400) < 1e-9, `$${q.marginUsd}`);

// Half hedge of a $10k basket at beta 1.2: covers $5k, shorts $6k of SOL at $100.
// Basket drops 10% and SOL drops 10%: covered loses $500, short gains $600.
const health = hedgeHealth(
  {
    id: "x", createdAt: 0, openSig: "x", symbol: "SOL", units: 60, entryPrice: 100,
    beta: 1.2, hedgeRatio: 0.5, basketUsdAtOpen: 5_000, status: "open",
    basket: [{ mint: "A", symbol: "A", amount: 100 }, { mint: "B", symbol: "B", amount: 1 }],
  },
  { A: { amount: 100, priceUsd: 90 } },
  90,
);
check("covered basket P&L uses hedge ratio", Math.abs(health.basketPnlUsd + 500) < 1e-9, `$${health.basketPnlUsd}`);
check("short P&L", Math.abs(health.shortPnlUsd - 600) < 1e-9, `$${health.shortPnlUsd}`);
check("target = beta × covered", Math.abs(health.targetNotionalUsd - 5_400) < 1e-9 && Math.abs(health.drift) < 1e-9, `$${health.targetNotionalUsd}, drift ${health.drift}`);
check("missing holding flagged", health.missing.join() === "B", health.missing.join());

const wallet = process.argv[2];
if (wallet) {
  const origin = process.env.APP_ORIGIN ?? "http://localhost:3100";
  const res = await fetch(`${origin}/api/hedge?owner=${wallet}`);
  const a = (await res.json()) as WalletHedgeAnalysis & { error?: string };
  if (!res.ok) {
    console.log(`FAIL live analysis: ${a.error}`);
    failures++;
  } else {
    const pct = (x: number | null | undefined) => (x == null ? "—" : `${(x * 100).toFixed(0)}%`);
    console.log(`\n${wallet}: total $${a.totalUsd.toFixed(0)}, basket $${a.measuredUsd.toFixed(0)}, stable $${a.stableUsd.toFixed(0)}, excluded $${a.excludedUsd.toFixed(0)}`);
    const r = a.recommendation;
    console.log(r ? `hedge: short $${r.notionalUsd.toFixed(0)} ${r.symbol} (β ${r.beta.toFixed(2)}, R² ${r.r2.toFixed(2)}), held-out median ${pct(r.heldOutMedian)}, ${r.reliable ? "reliable" : "NOT recommended"}` : "no hedge");
    for (const f of a.folds)
      console.log(`  test ${new Date(f.testFrom * 1000).toISOString().slice(0, 10)}→${new Date(f.testTo * 1000).toISOString().slice(0, 10)}: ${f.hedge} β ${f.beta.toFixed(2)} removed ${pct(f.reduction)} (SOL ${pct(f.solReduction)}), worst day ${pct(f.worstUnhedged)} → ${pct(f.worstHedged)}`);
    for (const h of a.holdings.filter((x) => x.status === "measured"))
      console.log(`  ${h.symbol.padEnd(10)} $${h.valueUsd.toFixed(0).padStart(7)} β ${h.beta?.toFixed(2)} held-out ${pct(h.heldOutReduction)} ${h.verdict} residual ${pct(h.residualShare)}`);
    for (const w of a.warnings) console.log(`  warning: ${w}`);
  }
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
