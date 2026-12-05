import capture from "@/data/jitosol-replay.json";
export const replayHours = capture.hours;
export const replaySources = {
  spot: capture.spotSource,
  perp: capture.perpSource,
};
const spotCost = 0.001; // modeled trading friction per side
const perpFee = 0.00035;
const leverage = 25;
export function replayPosition(capital: number) {
  const entry = replayHours[0];
  const spend = capital * 0.8;
  const cash = capital - spend;
  const tokens = spend / (entry.spot * (1 + spotCost));
  const units = Math.floor((spend / entry.perp) * 100) / 100;
  let funding = 0;
  return replayHours.map((row, i) => {
    if (i > 0) funding += units * row.funding;
    const sale = tokens * row.spot * (1 - spotCost);
    const spotPnl = sale - spend;
    const shortPnl = units * (entry.perp - row.perp);
    const openFee = units * entry.perp * perpFee;
    const closeFee = units * row.perp * perpFee;
    const margin =
      cash + shortPnl + funding - openFee - (units * row.perp) / leverage;
    return {
      ...row,
      tokens,
      units,
      spotPnl,
      shortPnl,
      funding,
      fees: openFee + closeFee,
      margin,
      pnl: spotPnl + shortPnl + funding - openFee - closeFee,
    };
  });
}
