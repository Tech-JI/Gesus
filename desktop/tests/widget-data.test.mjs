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
  const query = async () => ({ result: ++calls });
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

import { canvasSources, syncLabel } from "../src/sync-status.ts";

test("reading another window's daily cache never renews its timestamp", async () => {
  const resource = new WidgetData();
  const at = Date.parse("2026-12-28T15:59:00Z");
  await resource.load(async () => ({ result: [], checked: at }), "daily");
  assert.equal(resource.updatedAt, at);
  assert.equal(resource.expiresAt, at + minute);
  assert.match(syncLabel(resource, at), /缓存 23:59 · 刚刚/);
  assert.match(syncLabel(resource, at + minute), /缓存过期.*1 分钟前/);
  for (const reason of ["needs_login", "offline", "timeout"]) {
    await resource.load(
      async () => {
        throw Error(reason);
      },
      "daily",
      true,
    );
    assert.equal(resource.reason, reason);
    assert.equal(resource.updatedAt, at);
    assert.equal(resource.expiresAt, at + minute);
    assert.deepEqual(resource.value, []);
    assert.match(syncLabel(resource, at + 2 * minute), /刷新失败.*缓存过期/);
  }
  await resource.load(
    async () => ({ result: [1], checked: at + 2 * minute }),
    "daily",
    true,
  );
  assert.equal(resource.reason, "");
  assert.deepEqual(resource.value, [1]);
  assert.doesNotMatch(syncLabel(resource, at + 2 * minute), /失败|过期/);
});

test("independent API and ICS times reflect the displayed data, including partial refreshes", () => {
  const at = Date.parse("2026-12-28T15:59:00Z");
  const state = {
    canvas: {
      status: "ready",
      api_updated_at: at + minute,
      ics_updated_at: at,
      warnings: ["ICS"],
    },
    campus: {
      canvas: {
        data: { api_updated_at: at, ics_updated_at: at - 10 * minute },
      },
    },
  };
  const [api, feed] = canvasSources(state);
  assert.match(syncLabel(api, at), /数据不完整.*23:59/);
  assert.match(syncLabel(feed, at), /缓存过期.*23:49/);
  state.canvas.status = "needs_login";
  assert.match(syncLabel(canvasSources(state)[0], at), /刷新失败/);
  assert.doesNotMatch(syncLabel({ busy: true }, at), /刚刚|缓存/);
});
