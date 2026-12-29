import assert from "node:assert/strict";
import test from "node:test";
import {
  visibleRounds,
  sectionLoad,
  isPreview,
  monday,
  sectionNumber,
  collisions,
  timetableBlocks,
  withSection,
} from "../src/planner.ts";

test("registration dates use Shanghai time and keep pre-opening previews", () => {
  const first = { start: "2027-02-01 12:00", end: "2027-02-23 16:00" };
  const second = { start: "2027-02-24 12:00", end: "2027-02-26 16:00" };
  const now = Date.parse("2027-02-23T07:59:59Z");
  assert.deepEqual(visibleRounds([second, first], now), [first, second]);
  assert.deepEqual(visibleRounds([first], now + 1000), []);
  assert.equal(isPreview(second, now), true);
  assert.equal(isPreview(first, now), false);
  assert.equal(monday("2027-02-21"), "2027-02-15");
  assert.equal(
    sectionNumber({ label: "EnglishSP2027-03 Name" }, "SP2027"),
    "S3",
  );
});
const periods = [
  { start: "08:00", end: "08:45" },
  { start: "08:55", end: "09:40" },
];
const on = (date) => periods.map((p) => ({ ...p, date, room: "A101" }));
const section = {
  id: "s1",
  course: "a",
  meetings: [...on("2027-02-18"), ...on("2027-02-25")],
};
test("check whole dates, deduplicate hits and split a partially overlapping class", () => {
  const other = {
    id: "s2",
    course: "b",
    meetings: [
      on("2027-02-25")[1],
      { date: "2027-02-18", start: "09:40", end: "10:00" },
    ],
  };
  const hits = collisions(section, [other, { ...other, id: "s3" }]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].row.date, "2027-02-25");
  assert.equal(hits[0].hits.length, 2);
  const blocks = timetableBlocks([section, other], periods).filter(
    (b) => b.section === section,
  );
  assert.deepEqual(
    blocks.map((b) => b.conflict),
    [false, false, true],
  );
  assert.equal(blocks[0].end, "09:40");
  assert.equal(section.meetings[0].end, "08:45");
});
test("previewing a different section leaves the saved plan untouched", () => {
  const replacement = { ...section, id: "s2" };
  const saved = [section];
  assert.deepEqual(withSection(saved, replacement), [replacement]);
  assert.deepEqual(saved, [section]);
});

test("teaching hours omit breaks and count distinct dates", () => {
  assert.deepEqual(
    sectionLoad([
      { date: "2027-03-02", start: "08:00", end: "08:45" },
      { date: "2027-03-02", start: "08:55", end: "09:40" },
    ]),
    { days: 1, hours: 1.5 },
  );
});
