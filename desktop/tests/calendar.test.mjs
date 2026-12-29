import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  calendarMove,
  mainCampusRule,
  teachingWeekStart,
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
test("Shanghai dates cross midnight and survive an invalid deadline", () => {
  const midnight = Date.parse("2027-01-01T00:00:00+08:00");
  assert.equal(shanghaiDay(new Date(midnight - 1)), "2026-12-31");
  assert.equal(shanghaiDay(new Date(NaN)), "Invalid Date");
  assert.equal(shanghaiDay(new Date(midnight)), "2027-01-01");
  assert.equal(shanghaiDay(new Date(midnight - 1)), "2026-12-31");
});

test("keyboard navigation crosses months and keeps Monday as the first day", () => {
  assert.equal(calendarMove("2026-12-31", "ArrowRight"), "2027-01-01");
  assert.equal(calendarMove("2028-03-01", "ArrowLeft"), "2028-02-29");
  assert.equal(calendarMove("2027-01-03", "Home"), "2026-12-28");
  assert.equal(calendarMove("2026-12-28", "End"), "2027-01-03");
  assert.equal(calendarMove("2026-12-31", "ArrowDown"), "2027-01-07");
  assert.equal(calendarMove("2027-01-07", "ArrowUp"), "2026-12-31");
  assert.equal(calendarMove("2027-01-31", "PageUp"), "2026-12-01");
  assert.equal(calendarMove("2026-12-31", "PageDown"), "2027-01-01");
  assert.equal(calendarMove("2026-12-31", "Tab"), undefined);
});

test("timetable dates and scoped exceptions stay within documented terms", () => {
  assert.equal(teachingWeekStart(2026, 3, 15), "2026-12-21");
  assert.equal(teachingWeekStart(2026, 12, 12), "2027-05-03");
  assert.equal(teachingWeekStart(2026, 16, 1), "2027-05-10");
  assert.equal(teachingWeekStart(2026, 3, 19), undefined);
  assert.equal(teachingWeekStart(2027, 3, 1), undefined);
  assert.equal(mainCampusRule("2026-09-20").weekday, 5);
  assert.equal(mainCampusRule("2027-05-08").week, 12);
  assert.equal(mainCampusRule("2027-01-02").weekday, 0);
  assert.equal(mainCampusRule("2028-01-02"), undefined);
});
