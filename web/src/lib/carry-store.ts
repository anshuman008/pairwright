// Client-side record of carry positions (spot held in the wallet + Phoenix short).
// Phoenix nets positions per market, so the record is what ties the two legs together.
export interface CarryRecord {
  id: string;
  assetId: string;
  createdAt: number;
  openSig: string;
  /** USD notional targeted at open. */
  usd: number;
  /** Spot purchased or existing spot covered, in raw token units. */
  spotAmount: string;
  /** True when spotAmount was read from the confirmed transaction, false when taken from the quote. */
  spotConfirmed: boolean;
  shortSymbol: string;
  /** Short size, positive base units. */
  shortUnits: number;
  entryPerpMark: number;
  mode?: "existing";
  status: "pending" | "open" | "closed";
  pending?: { signature: string; lastValidBlockHeight: number };
  closeSig?: string;
  closedAt?: number;
}

const key = (authority: string) => `pairwright-carry:v1:${authority}`;
export const CARRY_EVENT = "pairwright-carry:changed";

export function listCarry(authority: string): CarryRecord[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key(authority)) ?? "[]") as CarryRecord[];
  } catch {
    return [];
  }
}

function write(authority: string, records: CarryRecord[]) {
  localStorage.setItem(key(authority), JSON.stringify(records));
  window.dispatchEvent(new Event(CARRY_EVENT));
}

export function addCarry(authority: string, record: CarryRecord) {
  write(authority, [record, ...listCarry(authority)]);
}

export function markCarryClosed(authority: string, id: string, closeSig: string) {
  write(
    authority,
    listCarry(authority).map((r) => (r.id === id ? { ...r, status: "closed", closeSig, closedAt: Date.now() } : r)),
  );
}

export const carryStorageKey = key;

export function settleHeldHedge(authority: string, signature: string, confirmed: boolean) {
  const records = listCarry(authority);
  const record = records.find((r) => r.pending?.signature === signature);
  if (!record) return;
  if (record.status === "pending" && !confirmed) {
    write(authority, records.filter((r) => r.id !== record.id));
    return;
  }
  write(authority, records.map((r) => r.id !== record.id ? r : {
    ...r,
    pending: undefined,
    status: confirmed && r.status === "open" ? "closed" : "open",
    ...(confirmed && r.status === "open" ? { closeSig: signature, closedAt: Date.now() } : {}),
  }));
}

export function trackHedgeClose(authority: string, id: string, pending: NonNullable<CarryRecord["pending"]>) {
  write(authority, listCarry(authority).map((r) => r.id === id ? { ...r, pending } : r));
}

/** Record a re-sized hedge so later closes buy back the right amount. */
export function setCarryShortUnits(authority: string, id: string, shortUnits: number) {
  write(authority, listCarry(authority).map((r) => (r.id === id ? { ...r, shortUnits } : r)));
}

/** After a margin rebalance both legs shrink: raw spot units and short base units. */
export function setCarrySize(authority: string, id: string, size: { spotAmount: bigint; shortUnits: number }) {
  write(
    authority,
    listCarry(authority).map((r) =>
      r.id === id ? { ...r, spotAmount: size.spotAmount.toString(), shortUnits: size.shortUnits } : r,
    ),
  );
}
