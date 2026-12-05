// Client-side record of carry positions (spot held in the wallet + Phoenix short).
// Phoenix nets positions per market, so the record is what ties the two legs together.
export interface CarryRecord {
  id: string;
  assetId: string;
  createdAt: number;
  openSig: string;
  /** USD notional targeted at open. */
  usd: number;
  /** Spot received, raw token units (string to keep bigint precision). */
  spotAmount: string;
  /** True when spotAmount was read from the confirmed transaction, false when taken from the quote. */
  spotConfirmed: boolean;
  shortSymbol: string;
  /** Short size, positive base units. */
  shortUnits: number;
  entryPerpMark: number;
  status: "open" | "closed";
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
