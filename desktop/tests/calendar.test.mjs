import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  eventsOn,
  monthDays,
  shanghaiDay,
  shiftMonth,
  termAt,
  upcomingEvents,
  weekLabel,
} from "../src/calendar.ts";

test("GC holiday remains explicit alongside SJTU teaching week", () => {
  assert.equal(termAt("GC", "2026-12-24").teaching, false);
  assert.equal(weekLabel("GC", "2026-12-24"), "寒假");
  assert.equal(termAt("SJTU", "2026-12-24").week, 15);
  assert.equal(termAt("GC", "2027-05-10").week, 1);
  assert.equal(termAt("GC", "2027-09-06"), undefined);
});
test("overlapping and ongoing events use exclusive end dates", () => {
  assert.equal(eventsOn("2026-12-16").length, 2);
  assert.equal(eventsOn("2026-12-18")[0][2], "GC 秋季考试周");
  assert.equal(eventsOn("2026-12-19").length, 0);
  assert.equal(upcomingEvents("2026-12-16")[0][2], "GC 秋季考试周");
  assert.equal(eventsOn("2026-09-20")[0][2], "补上 10 月 2 日课程");
});
test("month grids start on Monday, cover leap days and cross years", () => {
  const days = monthDays("2026-12");
  assert.equal(days.length, 42);
  assert.equal(days[0], "2026-11-30");
  assert.equal(days.at(-1), "2027-01-10");
  assert.equal(new Set(days).size, 42);
  assert(monthDays("2028-02").includes("2028-02-29"));
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
  assert.equal(addDays("2028-03-01", -1), "2028-02-29");
});
test("academic date stays in Shanghai regardless of machine timezone", () => {
  assert.equal(shanghaiDay(new Date("2026-12-23T16:30:00Z")), "2026-12-24");
});
test("Shanghai dates cross midnight and survive an invalid deadline", () => {
  const midnight = Date.parse("2027-01-01T00:00:00+08:00");
  assert.equal(shanghaiDay(new Date(midnight - 1)), "2026-12-31");
  assert.equal(shanghaiDay(new Date(NaN)), "Invalid Date");
  assert.equal(shanghaiDay(new Date(midnight)), "2027-01-01");
  assert.equal(shanghaiDay(new Date(midnight - 1)), "2026-12-31");
});
