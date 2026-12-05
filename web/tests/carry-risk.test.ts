import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buybackCost, freeMargin } from "../src/lib/carry-risk";
import { replayHours, replayPosition } from "../src/lib/carry-replay";
import { checkWatch } from "../src/lib/server/margin-worker";
import {
  watches,
  db,
  vapid,
  validPushSubscription,
} from "../src/lib/server/margin-store";
import {
  openingExecution,
  accountFunding,
} from "../src/lib/phoenix/carry-metrics";
import type { CarryRecord } from "../src/lib/carry-store";

test("price the whole hedge within the limit and preserve negative free margin", () => {
  assert.equal(
    buybackCost(
      [
        [50, 1],
        [51, 2],
      ],
      2,
      51,
    ),
    101,
  );
  assert.throws(() =>
    buybackCost(
      [
        [50, 1],
        [52, 2],
      ],
      2,
      51,
    ),
  );
  assert.equal(
    freeMargin({
      effectiveCollateral: { ui: "10.1" },
      initialMargin: { ui: "11.1" },
    }),
    -1,
  );
  assert.equal(freeMargin(undefined), null);
});

test("replay uses equal starting capital, prior completed intervals, no extra staking credit", () => {
  const rows = replayPosition(100);
  assert.equal(rows.length, 169);
  assert.equal(rows[0].funding, 0);
  assert.equal(rows[0].shortPnl, 0);
  assert.ok(rows[0].pnl < rows[0].spotPnl && rows[0].spotPnl < 0);
  let sum = 0;
  for (const [i, r] of rows.entries()) {
    if (i) {
      assert.equal(r.time - rows[i - 1].time, 3600);
      sum += r.units * replayHours[i].funding;
    }
    assert.ok(Math.abs(sum - r.funding) < 1e-10);
    assert.ok(
      Math.abs(r.pnl - (r.spotPnl + r.shortPnl + r.funding - r.fees)) < 1e-8,
    );
  }
  assert.ok(Number.isFinite(sum));
  assert.ok(rows.findIndex((r) => r.margin < 15) > 0);
});

test("signed funding, duplicate rows, incomplete history and unrelated subaccounts", async (t) => {
  const since = Date.parse("2026-12-01T00:30:00Z");
  const events = [
    {
      timestamp: "2026-12-01T01:00:00Z",
      subaccountIndex: 0,
      symbol: "SOL",
      fundingPayment: "0.3",
      positionSize: "-1",
    },
    {
      timestamp: "2026-12-01T02:00:00Z",
      subaccountIndex: 0,
      symbol: "SOL",
      fundingPayment: "-0.2",
      positionSize: "-1",
    },
  ];
  const r = {
    shortSymbol: "SOL",
    shortUnits: 1,
    openSig: "opening",
  } as CarryRecord;
  const original = {
    fillId: "1",
    signature: "opening",
    marketSymbol: "SOL",
    subaccountIndex: 0,
    timestamp: new Date(since).toISOString(),
    price: "60",
    fees: "0.02",
    baseLotsDelta: "-1",
  };
  const pages = [
    { data: [original, original], hasMore: false },
    {
      events: [events[1], { ...events[1], subaccountIndex: 1 }],
      hasMore: true,
      nextCursor: "next",
    },
    { events: [events[1], events[0]], hasMore: false },
    { events: [], hasMore: true, nextCursor: null },
    {
      data: [{ ...original, signature: "modified" }, original],
      hasMore: false,
    },
  ];
  t.mock.method(globalThis, "fetch", async () => Response.json(pages.shift()));
  assert.deepEqual(await openingExecution("wallet", r), {
    shortProceeds: 60,
    fees: 0.02,
    time: since,
  });
  const funding = await accountFunding("wallet", r, since, since + 7200000);
  assert.equal(funding.count, 2);
  assert.ok(Math.abs(funding.total - 0.1) < 1e-9);
  await assert.rejects(
    accountFunding("wallet", r, since, since + 7200000),
    /Incomplete/,
  );
  await assert.rejects(openingExecution("wallet", r), /other fills/);
});

test("durable alert crosses once, re-arms, retries and stops after close", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pairwright-watch-"));
  process.env.PAIRWRIGHT_DATA_DIR = dir;
  try {
    assert.equal(vapid().publicKey, vapid().publicKey);
    assert.equal(
      validPushSubscription({
        endpoint: "http://127.0.0.1",
        keys: { auth: "x", p256dh: "x" },
      }),
      false,
    );
    db()
      .prepare(
        "INSERT INTO watches (id,authority,symbol,positionId,threshold,subscription) VALUES('test','owner','SOL','position',10,'{}')",
      )
      .run();
    const cross = {
      subaccountIndex: 0,
      positions: [{ symbol: "SOL", basePositionLots: "-100" }],
      margin: { initialMargin: { ui: "5" }, effectiveCollateral: { ui: "12" } },
    };
    let alerts = 0;
    const send = async () => {
      alerts++;
    };
    const old = watches()[0];
    await Promise.all([
      checkWatch(old, cross, send),
      checkWatch(old, cross, send),
    ]);
    await checkWatch(watches()[0], cross, send);
    assert.equal(alerts, 1);
    cross.margin.effectiveCollateral.ui = "22";
    await checkWatch(watches()[0], cross, send);
    cross.margin.effectiveCollateral.ui = "12";
    await checkWatch(watches()[0], cross, async () => {
      throw Error("offline");
    });
    await checkWatch(watches()[0], cross, send);
    assert.equal(alerts, 2);
    await checkWatch(watches()[0], { ...cross, positions: [] }, send);
    assert.equal(watches().length, 0);
  } finally {
    db().close();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.PAIRWRIGHT_DATA_DIR;
  }
});
