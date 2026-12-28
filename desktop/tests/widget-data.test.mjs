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
