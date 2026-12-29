import { lessonLabel } from "../src/lesson-time.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { audit, offHours, overlaps, semester, weekSet } from "../src/study.ts";
test("semester codes match the academic start year, including January", () => {
  assert.deepEqual(semester("2027-01-01"), { year: 2026, term: 3 });
  assert.deepEqual(semester("2027-04-18"), { year: 2026, term: 12 });
  assert.deepEqual(semester("2027-07-18"), { year: 2026, term: 16 });
});
test("overlapping periods respect odd/even weeks and the weekday", () => {
  const a = { day: 2, period: "3-5", weeks: "1-8周(单),10周" };
  assert.deepEqual([...weekSet(a.weeks)], [1, 3, 5, 7, 10]);
  assert(!overlaps(a, { ...a, period: "4-6", weeks: "2-8周(双)" }));
  assert(overlaps(a, { ...a, period: "5", weeks: "10" }));
  assert(!overlaps(a, { ...a, day: 3 }));
});
test("repeated, unpassed and cross-listed classes do not inflate total credits", () => {
  const x = { code: "M1", credits: "4", grade: "A-" };
  const courses = [
    x,
    { ...x, code: "M2", grade: "F" },
    { ...x, code: "M3", grade: "缓考" },
  ];
  const g = { name: "Core", required: "6", courses };
  const r = audit({
    grades: [...courses, x],
    plan: { required: "12", groups: [g, g] },
  });
  assert.equal(r.total, 4);
  assert.equal(r.groups[0].remaining, 2);
  assert.equal(r.groups[0].choices.length, 2);
  assert.equal(r.unmatched.length, 0);
});
test("dining period takes precedence over old rates; no row of midnight zeros", () => {
  const halls = [{ rate: 0, isOpen: 1 }];
  assert(offHours(halls));
  assert(offHours([{ rate: 16, isOpen: 1 }], { scheduleStatus: 0 }));
  assert(!offHours(halls, { scheduleStatus: 1 }));
  assert(!offHours([{ rate: 12, isOpen: 1 }]));
});
test("timetable clock labels use supported SJTU periods only", () => {
  assert.equal(lessonLabel("1-2"), "08:00–09:40");
  assert.equal(lessonLabel("3-4"), "10:00–11:40");
  assert.equal(lessonLabel("11-13"), "18:00–20:20");
  for (const period of ["13", "14", "0", "4-2", "TBA"])
    assert.equal(lessonLabel(period), "");
});
