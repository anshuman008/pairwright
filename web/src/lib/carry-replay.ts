import capture from "@/data/jitosol-replay.json";
export const replayHours = capture.hours;
export const replaySources = {
  spot: capture.spotSource,
  perp: capture.perpSource,
};
const spotCost = 0.001; // modeled trading friction per side
const perpFee = 0.00035;
const leverage = 25;
export function replayPosition(
  capital: number,
  windowHours?: number,
  autoRebalance = false,
) {
  const source =
    windowHours && windowHours < replayHours.length
      ? replayHours.slice(-(windowHours + 1))
      : replayHours;
  const entry = source[0];
  const initialSpend = capital * 0.8;
  const threshold = capital * 0.15;
  const targetMargin = capital * 0.32;

  let cash = capital - initialSpend;
  let tokens = initialSpend / (entry.spot * (1 + spotCost));
  let units = Math.floor((initialSpend / entry.perp) * 100) / 100;
  const entryPerp = entry.perp;
  let funding = 0;
  let realizedShortPnl = 0;
  let totalFees = units * entry.perp * perpFee;

  const holdTokens = tokens;

  return source.map((row, i) => {
    if (i > 0) funding += units * row.funding;

    let openShortPnl = units * (entryPerp - row.perp);
    let closeFee = units * row.perp * perpFee;
    let margin =
      cash +
      realizedShortPnl +
      openShortPnl +
      funding -
      totalFees -
      (units * row.perp) / leverage;

    let rebalanced = false;
    if (autoRebalance && i > 0 && margin < threshold && tokens > 0 && units > 0.02) {
      const spotVal = tokens * row.spot * (1 - spotCost);
      const needed = Math.max(0, targetMargin - margin);
      const frac = Math.min(0.45, Math.max(0.15, needed / Math.max(1, spotVal)));
      const sellTokens = tokens * frac;
      const buyUnits = Math.floor(units * frac * 100) / 100;
      const spotProceeds = sellTokens * row.spot * (1 - spotCost);
      const legShortPnl = buyUnits * (entryPerp - row.perp);
      const legFee = buyUnits * row.perp * perpFee;

      tokens -= sellTokens;
      units = Math.max(0, Number((units - buyUnits).toFixed(2)));
      cash += spotProceeds;
      realizedShortPnl += legShortPnl;
      totalFees += legFee;
      rebalanced = true;

      openShortPnl = units * (entryPerp - row.perp);
      closeFee = units * row.perp * perpFee;
      margin =
        cash +
        realizedShortPnl +
        openShortPnl +
        funding -
        totalFees -
        (units * row.perp) / leverage;
    }

    const spotSale = tokens * row.spot * (1 - spotCost);
    const holdSpotPnl = holdTokens * row.spot * (1 - spotCost) - initialSpend;
    const totalEquity = cash + spotSale + realizedShortPnl + openShortPnl + funding - totalFees - closeFee;
    const hedgedPnl = totalEquity - capital;

    return {
      ...row,
      tokens,
      units,
      spotPnl: holdSpotPnl,
      shortPnl: realizedShortPnl + openShortPnl,
      funding,
      fees: totalFees + closeFee,
      margin,
      pnl: hedgedPnl,
      rebalanced,
    };
  });
}
