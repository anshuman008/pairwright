import { sendNotification } from "web-push";
import { freeMargin } from "../carry-risk";
import { db, vapid, watches, type Watch } from "./margin-store";

type Cross = {
  subaccountIndex: number;
  positions: { symbol: string; basePositionLots: string }[];
  margin?: Parameters<typeof freeMargin>[0];
};
async function snapshot(authority: string) {
  const r = await fetch(
    "https://perp-api.phoenix.trade/v1/trader/state/" +
      authority +
      "?traderPdaIndex=0",
    { cache: "no-store", signal: AbortSignal.timeout(8000) },
  );
  if (!r.ok) throw new Error("Account feed unavailable");
  const data = (await r.json()) as { snapshot: { subaccounts: Cross[] } };
  return data.snapshot.subaccounts.find((s) => s.subaccountIndex === 0);
}
async function notify(w: Watch, margin: number) {
  const keys = vapid();
  await sendNotification(
    JSON.parse(w.subscription),
    JSON.stringify({
      title: "Phoenix margin below your threshold",
      body:
        (w.lastMargin == null
          ? "Free margin is $"
          : "Free margin moved from $" + w.lastMargin.toFixed(2) + " to $") +
        margin.toFixed(2) +
        " on your " +
        w.symbol +
        " hedge account. Your alert is set to $" +
        w.threshold.toFixed(2) +
        ".",
      positionId: w.positionId,
    }),
    {
      TTL: 120,
      timeout: 8000,
      vapidDetails: {
        subject: process.env.VAPID_SUBJECT || "mailto:alerts@pairwright.local",
        ...keys,
      },
    },
  );
}

export async function checkWatch(w: Watch, cross: Cross, send = notify) {
  const sql = db();
  if (
    !cross.positions.some(
      (p) => p.symbol === w.symbol && Number(p.basePositionLots) < 0,
    )
  ) {
    sql
      .prepare("DELETE FROM watches WHERE id=? AND revision=?")
      .run(w.id, w.revision);
    return;
  }
  const margin = freeMargin(cross.margin);
  if (margin == null) return;
  const now = Date.now();
  const below = margin < w.threshold;
  // A pending delivery can be retried after a process restart. The timestamp
  // also gives a slow delivery a lease across multiple server instances.
  if (w.below === 2 && now - (w.checked ?? 0) < 30000) return;
  const deliver = below && w.below !== 1;
  const changed = sql
    .prepare(
      "UPDATE watches SET below=?, lastMargin=?, checked=?, revision=revision+1 WHERE id=? AND revision=?",
    )
    .run(deliver ? 2 : Number(below), margin, now, w.id, w.revision);
  if (!changed.changes || !deliver) return;
  try {
    await send(w, margin);
    sql
      .prepare(
        "UPDATE watches SET below=1, triggered=? WHERE id=? AND revision=?",
      )
      .run(now, w.id, w.revision + 1);
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410)
      sql
        .prepare("DELETE FROM watches WHERE id=? AND revision=?")
        .run(w.id, w.revision + 1);
    else
      sql
        .prepare("UPDATE watches SET below=0 WHERE id=? AND revision=?")
        .run(w.id, w.revision + 1);
  }
}

export function startWatcher() {
  const g = globalThis as typeof globalThis & { pairwrightWatching?: boolean };
  if (g.pairwrightWatching) return;
  g.pairwrightWatching = true;
  const busy = new Set<string>();
  async function check(authority: string, group: Watch[]) {
    if (busy.has(authority)) return;
    busy.add(authority);
    try {
      const cross = await snapshot(authority);
      if (cross) for (const w of group) await checkWatch(w, cross);
    } catch {
      /* Keep state on provider outages. Retry on the next snapshot. */
    } finally {
      busy.delete(authority);
    }
  }
  async function cycle() {
    try {
      const rows = watches();
      for (const owner of new Set(rows.map((w) => w.authority)))
        await check(
          owner,
          rows.filter((w) => w.authority === owner),
        );
    } finally {
      setTimeout(() => void cycle(), 15000).unref();
    }
  }
  void cycle();
  if (process.env.YELLOWSTONE_GRPC_URL)
    void import("./margin-stream")
      .then(({ watchAccounts }) =>
        watchAccounts((owner) =>
          check(
            owner,
            watches().filter((w) => w.authority === owner),
          ),
        ),
      )
      .catch(() =>
        console.warn(
          "gRPC watcher unavailable. Margin polling remains active.",
        ),
      );
}
