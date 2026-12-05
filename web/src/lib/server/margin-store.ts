import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  generateVAPIDKeys,
  type VapidKeys,
  type PushSubscription,
} from "web-push";

let database: DatabaseSync;
export function db() {
  if (database) return database;
  const dir =
    process.env.PAIRWRIGHT_DATA_DIR || path.join(process.cwd(), ".pairwright");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const sql = new DatabaseSync(path.join(dir, "alerts.sqlite"));
  sql.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS watches (id TEXT PRIMARY KEY, authority TEXT NOT NULL, symbol TEXT NOT NULL,
      positionId TEXT NOT NULL, threshold REAL NOT NULL, subscription TEXT NOT NULL,
      below INTEGER NOT NULL DEFAULT 0, lastMargin REAL, checked INTEGER, triggered INTEGER, revision INTEGER NOT NULL DEFAULT 0);`);
  database = sql;
  return sql;
}
export function vapid() {
  const sql = db();
  const read = () =>
    sql.prepare("SELECT value FROM config WHERE name='vapid'").get()?.value as
      string | undefined;
  const saved = read();
  if (saved) return JSON.parse(saved) as VapidKeys;
  sql
    .prepare("INSERT OR IGNORE INTO config VALUES ('vapid',?)")
    .run(JSON.stringify(generateVAPIDKeys()));
  return JSON.parse(read()!) as VapidKeys;
}
export interface Watch {
  id: string;
  authority: string;
  symbol: string;
  positionId: string;
  threshold: number;
  subscription: string;
  below: number;
  lastMargin: number | null;
  checked: number | null;
  revision: number;
}
export function watches() {
  return db().prepare("SELECT * FROM watches").all() as unknown as Watch[];
}
export function validPushSubscription(s: PushSubscription) {
  try {
    const u = new URL(s.endpoint);
    return (
      u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|(?:[a-z0-9-]+\.)?web\.push\.apple\.com)$/.test(
        u.hostname,
      ) &&
      /^[-_A-Za-z0-9]{87}$/.test(s.keys.p256dh) &&
      /^[-_A-Za-z0-9]{22}$/.test(s.keys.auth)
    );
  } catch {
    return false;
  }
}
