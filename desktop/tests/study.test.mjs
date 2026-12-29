import { lessonLabel } from "../src/lesson-time.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  audit,
  offHours,
  groupLessons,
  semester,
  weekSet,
} from "../src/study.ts";
test("semester codes match the academic start year, including January", () => {
  assert.deepEqual(semester("2027-01-01"), { year: 2026, term: 3 });
  assert.deepEqual(semester("2027-04-18"), { year: 2026, term: 12 });
  assert.deepEqual(semester("2027-07-18"), { year: 2026, term: 16 });
});
test("teaching weeks respect odd and even selectors before grouping", () => {
  assert.deepEqual([...weekSet("1-8周(单),10周")], [1, 3, 5, 7, 10]);
  assert.deepEqual([...weekSet("2-8周(双)")], [2, 4, 6, 8]);
});
test("adjusted days group overlapping periods across terms without losing a class", () => {
  const rows = ["7-8", "3-4", "4-5", "1", "5", "待定", "11-13", "0-200"].map(
    (period, i) => ({ period, weeks: String(i + 1) }),
  );
  const { groups, unknown } = groupLessons(rows);
  assert.deepEqual(
    groups.map((g) => [g.start, g.end, g.lessons.length]),
    [
      [1, 1, 1],
      [3, 5, 3],
      [7, 8, 1],
      [11, 13, 1],
    ],
  );
  assert.deepEqual(unknown, [rows[5], rows[7]]);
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
