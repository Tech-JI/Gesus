import { test } from "node:test";
import assert from "node:assert/strict";
import { initialInterests, recommend } from "../src/activities.ts";
const now = Date.parse("2026-10-28T10:00:00+08:00");
const event = {
  id: 1,
  name: "Design",
  sponsor: "Studio",
  place: "Hall",
  time: ["2026-10-30 10:00:00", "2026-10-30 11:00:00"],
  window: ["2026-10-28 09:30:00", "2026-10-29 12:00:00"],
  capacity: 20,
  taken: 9,
};
const sample = [
  event,
  { ...event, id: 2, name: "Music", taken: 20 },
  { ...event, id: 3, window: [null, null] },
  { ...event, id: 4, window: ["2026-10-28 11:00:00", "2026-10-30 09:30:00"] },
];
test("rank by interest, separate upcoming, full and unspecified registration", () => {
  const rows = recommend(
    sample,
    { ...initialInterests, include: "music，ART" },
    now,
  );
  assert.deepEqual(
    rows.map((x) => x.state),
    ["full", "open", "soon", "info"],
  );
  assert.equal(rows[1].remaining, 11);
  assert.equal(
    recommend(sample, { ...initialInterests, open: true }, now).length,
    1,
  );
});
test("block exclusions, repeats, past events and expired signups", () => {
  const rows = recommend(
    [
      ...sample,
      event,
      { ...event, id: 5, time: ["2025-12-30 11:00:00"] },
      { ...event, id: 6, window: [null, "2026-10-28 09:30:00"] },
    ],
    { ...initialInterests, include: "STUDIO", strict: true, exclude: "music" },
    now,
  );
  assert.deepEqual(
    rows.map((x) => x.id),
    [1, 4, 3],
  );
});
test("source-qualified IDs preserve unsafe digits and never form arbitrary URLs", () => {
  const id = "227617947760201728";
  const gc = { ...event, source: "gc", id, registration: "closed" };
  const rows = recommend(
    [gc, gc, { ...event, id }, { ...gc, id: "../" }, { ...gc, id: Number(id) }],
    initialInterests,
    now,
  );
  assert.deepEqual(
    rows.map((a) => a.url),
    [
      "https://activity.sjtu.edu.cn/activity/detail/" + id,
      "https://events.gc.sjtu.edu.cn/activities/" + id,
    ],
  );
  assert.equal(rows[1].state, "closed");
});
test("conflicts are flagged by default, hiding only confirmed overlaps", () => {
  const lookup = (day) =>
    day === "2026-10-30" ? [{ period: "3-4" }] : undefined;
  const list = (conflict, time = event.time) =>
    recommend(
      [{ ...event, time }],
      { ...initialInterests, conflict },
      now,
      lookup,
    );
  assert.equal(list(initialInterests.conflict)[0].timing, "conflict");
  assert.equal(list("off")[0].timing, undefined);
  assert.equal(list("hide").length, 0);
  assert.equal(list("hide", ["2026-10-30 09:00"])[0].timing, "unknown");
  assert.equal(
    list("hide", ["2026-10-30 09:00", "2026-10-30 10:00"])[0].timing,
    "close",
  );
  assert.equal(
    list("hide", ["2026-10-30 12:00", "2026-10-30 13:00"])[0].timing,
    "free",
  );
});
