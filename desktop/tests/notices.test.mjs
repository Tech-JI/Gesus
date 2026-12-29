import test from "node:test";
import assert from "node:assert/strict";
import { aggregate, change } from "../src/notices.ts";
import { normalizeCanvas } from "../src/canvas-data.ts";

const prefs = { gc: true, jwc: true, canvas: true, topics: "抢选" };
const pause = {
  id: "138551",
  source: "jwc",
  title: "关于抢选暂停的紧急通知",
  text: "具体选课时间另行通知。",
  at: "2026-12-28",
};
const prior = {
  ...pause,
  id: "130391",
  title: "关于2026-2027学年春季学期海选选课结果查看的通知",
  text: "为抢选做好准备",
  at: "2026-12-24",
};
test("out-of-order notices preserve prior links and distinguish college and course channels", () => {
  const resumed = {
    ...pause,
    id: "3",
    title: "抢选恢复通知",
    at: "2026-12-30",
  };
  const rows = [
    resumed,
    pause,
    prior,
    { ...pause, source: "gc" },
    { ...pause, source: "canvas" },
    prior,
  ];
  const { items } = aggregate(rows, prefs, [], "one");
  assert.equal(items.length, 5);
  assert.deepEqual(
    items.map((x) => x.status),
    ["resume", "pause", "pause", "pause", undefined],
  );
  const hidden = ["one:jwc:138551", "one:138551"];
  assert.equal(aggregate(rows, prefs, hidden, "one").items.length, 3);
  assert.equal(aggregate(rows, prefs, hidden, "two").items.length, 5);
  assert.equal(
    aggregate(rows, { ...prefs, jwc: false }, [], "two").items.length,
    2,
  );
});
test("change tags cover explicit corrections and ignore negations", () => {
  for (const [text, status] of [
    ["活动延期", "delay"],
    ["更正说明", "correct"],
    ["Enrollment suspended", "pause"],
    ["尚未恢复", undefined],
  ]) {
    assert.equal(change({ title: "通知", text }), status);
  }
});
test("normalization keeps sync metadata even on empty lists", () => {
  for (const announcement_status of ["failed", "partial", "ready"]) {
    const data = normalizeCanvas({
      user_id: "1",
      announcements: [],
      announcement_status,
      announcements_updated_at: 30,
    });
    assert.equal(data.announcement_status, announcement_status);
    assert.equal(data.announcements_updated_at, 30);
  }
});
