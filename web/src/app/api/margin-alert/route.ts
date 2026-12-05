import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { db, validPushSubscription, vapid } from "@/lib/server/margin-store";

function watchId(req: Request) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer /, "");
  return token && /^[a-f0-9]{64}$/.test(token)
    ? createHash("sha256").update(token).digest("hex")
    : null;
}
export async function GET(req: Request) {
  const id = watchId(req);
  const watch = id
    ? db()
        .prepare(
          "SELECT threshold, below, checked, lastMargin, triggered FROM watches WHERE id=?",
        )
        .get(id)
    : null;
  return Response.json(
    { publicKey: vapid().publicKey, watch: watch ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function PUT(req: Request) {
  const id = watchId(req);
  if (!id) return new Response("Missing watch token", { status: 401 });
  if (Number(req.headers.get("content-length")) > 8192)
    return new Response("Alert too large", { status: 413 });
  const raw = await req.text();
  if (raw.length > 8192)
    return new Response("Alert too large", { status: 413 });
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  if (!data || typeof data !== "object")
    return new Response("Invalid alert", { status: 400 });
  const { authority, symbol, positionId, threshold, subscription } = data;
  try {
    new PublicKey(authority);
  } catch {
    return new Response("Invalid wallet", { status: 400 });
  }
  if (
    typeof authority !== "string" ||
    !["SOL", "SPY"].includes(symbol) ||
    !/^[1-9A-HJ-NP-Za-km-z]{16}$/.test(positionId) ||
    !Number.isFinite(threshold) ||
    threshold <= 0 ||
    !validPushSubscription(subscription)
  )
    return new Response("Invalid margin alert or unsupported push provider", {
      status: 400,
    });
  const sql = db();
  if (
    !sql.prepare("SELECT id FROM watches WHERE id=?").get(id) &&
    Number(sql.prepare("SELECT count(*) AS n FROM watches").get()?.n) >= 200
  )
    return new Response("Watcher is at capacity", { status: 503 });
  const saved = sql
    .prepare(
      `INSERT INTO watches (id, authority, symbol, positionId, threshold, subscription) VALUES(?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET threshold=excluded.threshold, subscription=excluded.subscription,
      below=CASE WHEN watches.threshold=excluded.threshold THEN watches.below ELSE 0 END, revision=revision+1
    WHERE watches.authority=excluded.authority AND watches.positionId=excluded.positionId`,
    )
    .run(
      id,
      authority,
      symbol,
      positionId,
      threshold,
      JSON.stringify(subscription),
    );
  if (!saved.changes)
    return new Response("Watch belongs to another position", { status: 409 });
  return Response.json({ saved: true });
}
export async function DELETE(req: Request) {
  const id = watchId(req);
  if (!id) return new Response("Missing watch token", { status: 401 });
  db().prepare("DELETE FROM watches WHERE id=?").run(id);
  return new Response(null, { status: 204 });
}
