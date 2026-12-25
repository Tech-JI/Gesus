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
