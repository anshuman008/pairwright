// Cross-account headroom for opening risk, in USD. Withdrawable collateral is a separate metric.
export function freeMargin(margin?: {
  effectiveCollateral?: { ui: string };
  initialMargin?: { ui: string };
}) {
  const equity = margin?.effectiveCollateral?.ui;
  const initial = margin?.initialMargin?.ui;
  if (!equity?.trim() || !initial?.trim()) return null;
  const value = Number(equity) - Number(initial);
  return Number.isFinite(value) ? value : null;
}

export function buybackCost(
  asks: [number, number][],
  units: number,
  limit: number,
) {
  let remaining = units;
  let cost = 0;
  for (const [price, size] of asks) {
    if (!(price > 0 && size > 0) || price > limit) continue;
    const take = Math.min(remaining, size);
    cost += take * price;
    remaining -= take;
    if (remaining <= 1e-10) return cost;
  }
  throw new Error("Insufficient ask depth inside the Phoenix close limit.");
}
