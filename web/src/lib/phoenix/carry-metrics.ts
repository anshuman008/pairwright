import type { CarryRecord } from "../carry-store";
import { getJson } from "./client";

interface Fill {
  fillId: string;
  signature: string;
  marketSymbol: string;
  subaccountIndex: number;
  timestamp: string;
  price: string;
  fees: string;
  baseLotsDelta: string;
}
interface Funding {
  timestamp: string;
  symbol: string;
  subaccountIndex: number;
  fundingPayment: string;
  positionSize: string;
}

// The open is required to begin flat. A later external fill breaks attribution even if
// the account eventually returns to the original size.
export async function openingExecution(authority: string, r: CarryRecord) {
  const path = "/v1/users/" + authority + "/trades_v2";
  const query = new URLSearchParams({
    trader_pda_index: "0",
    market_symbol: r.shortSymbol,
    limit: "100",
  });
  const fills = new Map<string, Fill>();
  let seenOlder = false;
  for (let page = 0; page < 100; page++) {
    const result = await getJson<{
      data: Fill[];
      nextCursor: string | null;
      hasMore: boolean;
    }>(path + "?" + query);
    for (const f of result.data) {
      if (f.subaccountIndex !== 0 || f.marketSymbol !== r.shortSymbol) continue;
      if (f.signature === r.openSig) fills.set(f.fillId, f);
      else if (fills.size) seenOlder = true;
      else
        throw new Error(
          "Opening fill is pending or the Phoenix position has other fills.",
        );
    }
    if (seenOlder || !result.hasMore) break;
    if (
      !result.nextCursor ||
      result.nextCursor === query.get("cursor") ||
      page === 99
    )
      throw new Error("Incomplete Phoenix fill history.");
    query.set("cursor", result.nextCursor);
  }
  const rows = [...fills.values()];
  const qty = rows.reduce((s, f) => s - Number(f.baseLotsDelta), 0);
  if (!rows.length || Math.abs(qty - r.shortUnits) > 1e-9)
    throw new Error("Phoenix has not confirmed the complete opening fill.");
  return {
    shortProceeds: rows.reduce(
      (s, f) => s - Number(f.baseLotsDelta) * Number(f.price),
      0,
    ),
    fees: rows.reduce((s, f) => s + Number(f.fees), 0),
    time: Date.parse(rows[0].timestamp),
  };
}

export async function accountFunding(
  authority: string,
  r: CarryRecord,
  since: number,
  end: number,
) {
  const q = new URLSearchParams({
    traderPdaIndex: "0",
    symbol: r.shortSymbol,
    startTime: String(since),
    endTime: String(end),
    limit: "100",
  });
  const payments = new Map<number, number>();
  for (let page = 0; page < 200; page++) {
    const res = await getJson<{
      events: Funding[];
      hasMore: boolean;
      nextCursor: string | null;
    }>("/v1/trader/" + authority + "/funding-history?" + q);
    for (const e of res.events) {
      const at = Date.parse(e.timestamp);
      if (!Number.isFinite(at)) throw new Error("Invalid funding timestamp.");
      if (
        e.subaccountIndex !== 0 ||
        e.symbol !== r.shortSymbol ||
        at <= since ||
        at > end
      )
        continue;
      if (
        !Number.isFinite(Number(e.positionSize)) ||
        Math.abs(Number(e.positionSize) + r.shortUnits) > 1e-9
      )
        throw new Error("Funding includes a different hedge size.");
      const payment = Number(e.fundingPayment);
      if (!Number.isFinite(payment))
        throw new Error("Invalid Phoenix funding payment.");
      payments.set(at, payment);
    }
    if (!res.hasMore || res.events.some((e) => Date.parse(e.timestamp) < since))
      return {
        total: [...payments.values()].reduce((a, b) => a + b, 0),
        count: payments.size,
      };
    if (!res.nextCursor || q.get("cursor") === res.nextCursor) break;
    q.set("cursor", res.nextCursor);
  }
  throw new Error("Incomplete Phoenix funding history.");
}
