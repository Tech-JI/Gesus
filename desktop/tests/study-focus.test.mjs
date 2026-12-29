import test from "node:test";
import assert from "node:assert/strict";
import { studyWindows } from "../src/study-focus.ts";
import { lessonTime } from "../src/lesson-time.ts";

const day = "2027-05-08",
  now = new Date("2027-05-08T02:02:01Z");
test("Shanghai study windows round up, merge overlaps and reserve travel both ways", () => {
  const rows = ["11-13", "5-6", "5", "1-2"].map((period) => ({ period }));
  assert.deepEqual(studyWindows(day, rows, 60, now), [
    { from: 605, to: 705 },
    { from: 835, to: 1065 },
    { from: 1235, to: 1320 },
  ]);
  assert.deepEqual(studyWindows(day, rows, 150, now), [
    { from: 835, to: 1065 },
  ]);
  assert.deepEqual(
    studyWindows(day, [], 60, new Date("2027-05-08T13:00:01Z")),
    [],
  );
  assert.deepEqual(studyWindows("2027-05-09", [], 60, now), [
    { from: 480, to: 1320 },
  ]);
});
test("unverified timetable, date or evening period does not imply free time", () => {
  assert.equal(studyWindows(day, undefined, 60, now), undefined);
  assert.equal(studyWindows(day, [{ period: "13" }], 60, now), undefined);
  assert.equal(
    studyWindows(day, [], 60, new Date("2027-05-08T16:00:00Z")),
    undefined,
  );
  assert.equal(studyWindows("2027-02-29", [], 60, now), undefined);
  assert.deepEqual(lessonTime("11-13"), { from: 1080, to: 1220 });
  assert.deepEqual(lessonTime("12"), { from: 1135, to: 1180 });
});
