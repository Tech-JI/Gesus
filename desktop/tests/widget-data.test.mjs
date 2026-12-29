import assert from "node:assert/strict";
import test from "node:test";
import { nextRead, minute, WidgetData } from "../src/widget-data.ts";

test("daily data expires at Shanghai midnight, not the local UTC date", () => {
  const utc = Date.parse("2026-12-28T15:59:59Z");
  assert.equal(nextRead(utc, "daily"), utc + 1000);
  assert.equal(nextRead(utc + 1000, "daily"), utc + 1000 + 24 * 60 * minute);
  assert.equal(nextRead(utc, 15 * minute), utc + 15 * minute);
});
test("in-flight and cached widget reads are shared, refresh failure keeps old data", async () => {
  const saved = new WidgetData();
  let calls = 0;
  const query = async () => ++calls;
  const request = saved.load(query, "daily");
  assert.equal(saved.load(query, "daily", true), undefined);
  await request;
  assert.equal(saved.value, 1);
  assert.equal(saved.load(query, "daily"), undefined);
  await saved.load(
    async () => {
      throw Error("offline");
    },
    "daily",
    true,
  );
  assert.equal(saved.value, 1);
  assert.equal(saved.failed, true);
  assert.equal(saved.load(query, "daily"), undefined);
  await saved.load(query, "daily", true);
  assert.equal(saved.value, 2);
  assert.equal(saved.failed, false);
});

test("a daily request crossing Shanghai midnight cannot populate the next day", async (t) => {
  const start = Date.parse("2026-12-28T15:59:59Z");
  t.mock.timers.enable({ apis: ["Date"], now: start });
  const saved = new WidgetData();
  const pending = saved.load(async () => "yesterday", "daily");
  t.mock.timers.tick(1500);
  await pending;
  await saved.load(async () => "today", "daily");
  assert.equal(saved.value, "today");
  assert.equal(
    saved.load(async () => "again", "daily"),
    undefined,
  );
});

test("a timeout expires independently of other widgets, with retry after five minutes", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-28T03:00:00Z"),
  });
  const slow = new WidgetData();
  const fast = new WidgetData();
  await slow.load(async () => "last good", "daily");
  const expired = slow.load(
    async () => {
      throw new DOMException("timeout", "TimeoutError");
    },
    "daily",
    true,
  );
  await fast.load(async () => "live", 15 * minute);
  await expired;
  assert.equal(fast.value, "live");
  assert.equal(slow.busy, false);
  assert.equal(slow.value, "last good");
  t.mock.timers.tick(5 * minute - 1);
  assert.equal(
    slow.load(async () => "too early", "daily"),
    undefined,
  );
  t.mock.timers.tick(1);
  await slow.load(async () => "new", "daily");
  assert.equal(slow.value, "new");
  assert.equal(
    fast.load(async () => "no", "daily"),
    undefined,
  );
});
