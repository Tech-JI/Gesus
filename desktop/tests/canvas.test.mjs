import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCanvas,
  dueOrder,
  eventOnDay,
  eventDays,
  progress,
  periodRange,
  outerProgress,
  canvasUrl,
} from "../src/canvas-data.ts";
import { canvasFixture, fixtureDay } from "./fixtures/canvas.mjs";

test("malformed Canvas sections do not discard valid tasks or create phantom IDs", () => {
  const source = canvasFixture();
  source.warnings = { error: "unexpected payload" };
  source.courses = [null, ...source.courses];
  source.planner.unshift(null, { plannable_type: "assignment" });
  source.todo = { errors: [] };
  source.feedback.unshift(null, {});
  source.announcements.push(null, { title: "No identifier" });
  const data = normalizeCanvas(source, fixtureDay);
  assert.equal(data.assignments.length, 8);
  assert.equal(progress(data.assignments).done, 8);
  assert.deepEqual(
    data.feedback.map((row) => row.id),
    ["81"],
  );
  assert.deepEqual(
    data.announcements.map((row) => row.id),
    ["91"],
  );
  assert(data.events.length > 0);
  assert(data.warnings.length > 0);
  assert(!JSON.stringify(data).includes("undefined"));
});

test("unavailable Canvas sections can fail independently", () => {
  for (const section of [
    "courses",
    "todo",
    "feedback",
    "announcements",
    "ics",
  ]) {
    const source = canvasFixture();
    source[section] = { errors: [{ message: "offline fixture" }] };
    const data = normalizeCanvas(source, fixtureDay);
    assert.equal(progress(data.assignments).done, 8, section);
    if (section !== "feedback") assert.equal(data.feedback.length, 1);
    if (section !== "ics") assert(data.events.length > 0);
  }
});

test("local and Canvas tasks share Shanghai deadline order with missing first and undated last", () => {
  const tasks = [
    { id: "undated", due_at: null },
    { id: "later", due_at: "2026-12-25T00:00:00+08:00" },
    { id: "all-day", due_at: "2026-12-24" },
    { id: "timed", due_at: "2026-12-24T15:00:00Z" },
    { id: "missing", missing: true, due_at: null },
  ];
  assert.deepEqual(
    tasks.sort(dueOrder).map((t) => t.id),
    ["missing", "timed", "all-day", "later", "undated"],
  );
});

test("Canvas ICS merges assignments without duplicates and shows true 8/8 completion", () => {
  const data = normalizeCanvas(canvasFixture(), fixtureDay);
  assert.equal(data.assignments.length, 8);
  assert.deepEqual(progress(data.assignments), {
    done: 8,
    total: 8,
    unknown: 0,
    percent: 100,
  });
  assert.equal(data.feedback[0].score, 16);
  assert.equal(data.feedback[0].possible, 130);
  assert(!JSON.stringify(data).includes("OFFLINE_SECRET"));
});
test("duplicate Planner rows use the same completion state on the calendar and task list", () => {
  const source = canvasFixture();
  source.planner.push({ ...source.planner[0], submissions: {} });
  const data = normalizeCanvas(source, fixtureDay);
  const task = data.assignments.find((t) => t.id === "assignment:1");
  assert.equal(data.assignments.length, 8);
  assert.equal(task.done, false);
  assert.equal(
    data.events.find((e) => e.assignment_id === "1").done,
    task.done,
  );
});
test("ICS UTC, IANA timezone, recurrence exclusions and exclusive all-day ends are retained", () => {
  const data = normalizeCanvas(canvasFixture(), fixtureDay);
  const repeat = data.events.filter((e) => e.title === "讨论");
  assert.deepEqual(
    repeat.map((e) => e.start),
    ["2026-12-21T01:00:00.000Z", "2026-12-23T01:00:00.000Z"],
  );
  const allDay = data.events.find((e) => e.title === "两天活动");
  assert(eventOnDay(allDay, "2026-12-24"));
  assert(eventOnDay(allDay, "2026-12-25"));
  assert(!eventOnDay(allDay, "2026-12-26"));
  assert.equal(
    data.events.find((e) => e.assignment_id === "1").start,
    "2026-12-21T08:00:00.000Z",
  );
});
test("missing Planner statuses stay unknown; empty range never claims 100%", () => {
  const raw = canvasFixture();
  raw.planner = null;
  const data = normalizeCanvas(raw, fixtureDay);
  assert.equal(progress(data.assignments).percent, null);
  assert.equal(progress(data.assignments).unknown, 8);
  assert.equal(progress([]).percent, null);
  assert.equal(canvasUrl("javascript:alert(1)"), "");
  assert.equal(canvasUrl("https://evil.invalid/task"), "");
  assert.equal(canvasUrl(raw.feed_url), "");
  assert.deepEqual(periodRange(fixtureDay, "week"), {
    start: "2026-12-21",
    end: "2026-12-28",
  });
});
test("embedded timezones and detached recurrence exceptions are applied", () => {
  const raw = canvasFixture();
  raw.ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VTIMEZONE",
    "TZID:Campus/Clock",
    "BEGIN:STANDARD",
    "DTSTART:19700101T000000",
    "TZOFFSETFROM:+0800",
    "TZOFFSETTO:+0800",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    "UID:custom-clock",
    "DTSTART;TZID=Campus/Clock:20261224T090000",
    "DTEND;TZID=Campus/Clock:20261224T100000",
    "SUMMARY:时区测试",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:moved-event",
    "DTSTART:20261221T010000Z",
    "DTEND:20261221T020000Z",
    "RRULE:FREQ=DAILY;COUNT=2",
    "SUMMARY:原定讨论",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:unrelated-series",
    "DTSTART:20261221T010000Z",
    "DTEND:20261221T020000Z",
    "RRULE:FREQ=DAILY;COUNT=2",
    "SUMMARY:同一时间的另一门课",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:moved-event",
    "RECURRENCE-ID:20261222T010000Z",
    "DTSTART:20261222T030000Z",
    "DTEND:20261222T040000Z",
    "SUMMARY:调整后讨论",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const data = normalizeCanvas(raw, fixtureDay);
  assert.deepEqual(
    data.events
      .filter((e) => e.title === "同一时间的另一门课")
      .map((e) => e.start),
    ["2026-12-21T01:00:00.000Z", "2026-12-22T01:00:00.000Z"],
    "an exception from another UID cannot move this course",
  );
  assert.equal(
    data.events.find((e) => e.title === "时区测试").start,
    "2026-12-24T01:00:00.000Z",
  );
  assert.equal(
    data.events.find((e) => e.title === "调整后讨论").start,
    "2026-12-22T03:00:00.000Z",
  );
  assert.equal(data.events.filter((e) => e.title === "原定讨论").length, 1);
});

test("Upcoming events and month cells use Shanghai dates including midnight deadlines", () => {
  const deadline = {
    start: "2026-12-23T16:00:00Z",
    end: "2026-12-23T16:00:00Z",
    all_day: false,
  };
  const day = "2026-12-24";
  assert.deepEqual(eventDays(deadline), { from: day, last: day });
  assert.equal(eventOnDay(deadline, day), true);
  assert.equal(
    eventDays({ ...deadline, start: "2026-12-23T15:45:00Z" }).last,
    "2026-12-23",
  );
  assert.deepEqual(
    eventDays({ start: day, end: "2026-12-26", all_day: true }),
    { from: day, last: "2026-12-25" },
  );
});

test("optional progress follows Shanghai month boundaries and all includes undated tasks", () => {
  const tasks = [
    { due_at: "2026-12-31T16:00:00Z", done: true },
    { due_at: "2027-01-31", done: false },
    { due_at: "2027-01-31T16:00:00Z", done: true },
    { due_at: null, done: null },
  ];
  const day = "2027-01-17";
  assert.equal(outerProgress(tasks, day, "off").total, 0);
  assert.deepEqual(outerProgress(tasks, day, "month"), {
    done: 1,
    total: 2,
    unknown: 0,
    percent: 50,
  });
  assert.equal(outerProgress(tasks, "2027-03-01", "month").percent, null);
  assert.deepEqual(outerProgress(tasks, day, "all"), {
    done: 2,
    total: 4,
    unknown: 1,
    percent: null,
  });
});
