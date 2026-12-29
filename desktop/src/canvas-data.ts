import ICAL from "ical.js";
import { addDays, shanghaiDay, shiftMonth } from "./calendar.ts";

export interface CanvasTask {
  id: string;
  title: string;
  due_at: string | null;
  url: string;
  course: string;
  done: boolean | null;
  kind: string;
  source: "canvas" | "local";
  missing?: boolean;
}
export interface CanvasEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  all_day: boolean;
  url: string;
  course: string;
  assignment_id: string | null;
  done: boolean | null;
}
export interface CanvasData {
  user_id: string;
  name: string;
  events: CanvasEvent[];
  assignments: CanvasTask[];
  feedback: {
    id: string;
    title: string;
    course: string;
    score: number | null;
    possible: number | null;
    grade: string;
    url: string;
    at: string | null;
  }[];
  announcement_status?: "failed" | "partial" | "ready";
  announcements_updated_at?: number;
  announcements: {
    id: string;
    title: string;
    text: string;
    url: string;
    course: string;
    at: string | null;
    unread: boolean;
  }[];
  warnings: string[];
  range: { start: string; end: string };
  normalized_at: number;
  api_updated_at?: number;
  ics_updated_at?: number;
}
const text = (s: unknown, max = 500) => String(s ?? "").slice(0, max);
export function canvasUrl(value: unknown, origin = "https://oc.sjtu.edu.cn") {
  if (!value) return "";
  try {
    const u = new URL(String(value), origin);
    return u.origin === origin &&
      /^https?:$/.test(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.pathname.startsWith("/feeds/")
      ? u.href
      : "";
  } catch {
    return "";
  }
}
const validDate = (s: unknown) =>
  typeof s === "string" && Number.isFinite(Date.parse(s)) ? s : null;
const strip = (s: unknown) =>
  text(s, 3000)
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);

export function normalizeCanvas(
  source: any,
  today = shanghaiDay(),
  origin = "https://oc.sjtu.edu.cn",
): CanvasData {
  const warnings: string[] = Array.isArray(source.warnings)
    ? source.warnings.filter((entry: unknown) => typeof entry === "string")
    : [];
  // Individual Canvas endpoints may return error objects or partial pages.
  // Keep usable sections independent and never coalesce tasks under a missing ID.
  const invalid = "部分 Canvas 数据格式异常，已跳过。";
  const hasId = (id: unknown) =>
    (typeof id === "string" && id.trim().length > 0) ||
    Number.isSafeInteger(id);
  function rows(
    value: unknown,
    limit: number,
    id?: (row: any) => unknown,
  ): any[] {
    if (value == null) return [];
    if (!Array.isArray(value)) {
      warnings.push(invalid);
      return [];
    }
    return value.slice(0, limit).filter((row) => {
      if (
        row &&
        typeof row === "object" &&
        !Array.isArray(row) &&
        (!id || hasId(id(row)))
      )
        return true;
      warnings.push(invalid);
      return false;
    });
  }
  const courses = new Map(
    rows(source.courses, 2000, (c) => c.id).map((c) => [
      String(c.id),
      text(c.name || c.course_code),
    ]),
  );
  const course = (id: unknown) =>
    String(courses.get(String(id)) || (id ? `课程 ${id}` : "Canvas"));
  const assignments = new Map<string, CanvasTask>();
  for (const p of rows(source.planner, 2000)) {
    if (
      !["assignment", "quiz", "discussion_topic", "planner_note"].includes(
        p.plannable_type,
      )
    )
      continue;
    const item = p.plannable || {},
      sub = p.submissions || {};
    const id = item.assignment_id ?? p.plannable_id ?? item.id;
    if (!hasId(id)) {
      warnings.push(invalid);
      continue;
    }
    const done =
      p.planner_override?.marked_complete === true ||
      sub.submitted === true ||
      sub.graded === true ||
      sub.excused === true ||
      sub.needs_grading === true ||
      ["submitted", "graded", "pending_review"].includes(
        item.submission?.workflow_state,
      );
    const key = `${item.assignment_id != null ? "assignment" : p.plannable_type}:${id}`;
    assignments.set(key, {
      id: key,
      title: text(item.title || item.name || "未命名任务"),
      due_at: validDate(p.plannable_date || item.due_at || item.todo_date),
      url: canvasUrl(p.html_url, origin),
      course: course(p.course_id),
      done,
      source: "canvas",
      kind: p.plannable_type,
      missing: sub.missing === true,
    });
  }
  // A denied Planner endpoint does not mean every subscription event is unfinished.
  // Todo supplies known unfinished tasks; completion stays unknown for other events.
  for (const row of rows(source.todo, 500, (row) => row.assignment?.id)) {
    const a = row.assignment;
    const id = `assignment:${a.id}`;
    if (assignments.has(id)) continue;
    assignments.set(id, {
      id,
      title: text(a.name || row.type || "Canvas 待办"),
      due_at: validDate(a.due_at),
      url: canvasUrl(row.html_url || a.html_url, origin),
      course: course(row.course_id || a.course_id),
      done: a.submission?.submitted_at ? true : false,
      source: "canvas",
      kind: "assignment",
    });
  }
  let events: CanvasEvent[] = [];
  if (source.ics) {
    try {
      events = parseIcs(source.ics, today, origin, warnings);
    } catch {
      warnings.push("ICS 解析失败，已保留任务 API 数据。");
    }
  }
  for (const event of events) {
    if (!event.assignment_id) continue;
    const id = "assignment:" + event.assignment_id;
    const task = assignments.get(id);
    if (task) {
      event.done = task.done;
      event.course = task.course;
      if (!task.due_at) task.due_at = event.start;
    } else
      assignments.set(id, {
        id,
        title: event.title,
        due_at: event.start,
        url: event.url,
        course: event.course,
        done: null,
        source: "canvas",
        kind: "assignment",
      });
  }
  const uniqueTasks = [...assignments.values()].sort((a, b) =>
    (a.due_at || "z").localeCompare(b.due_at || "z"),
  );
  const feedback = rows(source.feedback, 30, (s) => s.id ?? s.assignment_id)
    .map((s) => {
      const a = s.assignment || {};
      return {
        id: String(s.id ?? s.assignment_id),
        title: text(a.name || s.assignment_name || "作业反馈"),
        course: course(s.course_id || a.course_id),
        score: typeof s.score === "number" ? s.score : null,
        possible:
          typeof a.points_possible === "number" ? a.points_possible : null,
        grade: text(s.grade),
        url: canvasUrl(s.html_url || a.html_url, origin),
        at: validDate(s.graded_at || s.submitted_at),
      };
    })
    .sort((a: any, b: any) => (b.at || "").localeCompare(a.at || ""));
  const announcements = rows(source.announcements, 100, (a) => a.id).map(
    (a) => ({
      id: String(a.id),
      title: text(a.title),
      text: strip(a.message),
      url: canvasUrl(a.html_url, origin),
      course: course(
        a.course_id || String(a.context_code || "").replace("course_", ""),
      ),
      at: validDate(a.posted_at || a.created_at),
      unread: a.read_state === "unread",
    }),
  );
  return {
    user_id: String(source.user_id),
    name: text(source.name, 80),
    events,
    assignments: uniqueTasks,
    feedback,
    announcements,
    announcement_status: source.announcement_status,
    announcements_updated_at: source.announcements_updated_at,
    warnings: [...new Set(warnings)],
    range: source.range || {
      start: addDays(today, -35),
      end: addDays(today, 65),
    },
    normalized_at: Date.now(),
    api_updated_at: source.api_updated_at,
    ics_updated_at: source.ics_updated_at,
  };
}
function parseIcs(
  input: string,
  today: string,
  origin: string,
  warnings: string[],
): CanvasEvent[] {
  if (input.length > 2097152) throw Error("ICS too large");
  const calendar = new ICAL.Component(ICAL.parse(input));
  const defaultZone = String(
    calendar.getFirstPropertyValue("x-wr-timezone") || "Asia/Shanghai",
  );
  const components = calendar.getAllSubcomponents("vevent");
  // ical.js otherwise scans the whole calendar for every event and can
  // apply an unrelated series' exception at the same recurrence time.
  const exceptions = new Map<string, typeof components>();
  for (const component of components) {
    if (!component.hasProperty("recurrence-id")) continue;
    const uid = component.getFirstPropertyValue("uid");
    if (typeof uid !== "string" || !uid) continue;
    const group = exceptions.get(uid);
    if (group) group.push(component);
    else exceptions.set(uid, [component]);
  }
  const min = addDays(today, -366),
    max = addDays(today, 366);
  const result: CanvasEvent[] = [],
    seen = new Set<string>();
  for (const component of components.slice(0, 5000)) {
    if (
      component.hasProperty("recurrence-id") ||
      component.getFirstPropertyValue("status") === "CANCELLED"
    )
      continue;
    try {
      const uid = component.getFirstPropertyValue("uid");
      if (typeof uid !== "string" || !uid) continue;
      const event = new ICAL.Event(component, {
        exceptions: exceptions.get(uid) || [],
        strictExceptions: true,
      });
      if (!event.startDate) continue;
      const tzid = String(
        component.getFirstProperty("dtstart")?.getParameter("tzid") ||
          defaultZone,
      );
      const rule = component.getFirstPropertyValue("rrule") as any;
      if (
        rule &&
        !["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(rule.freq)
      ) {
        warnings.push("已跳过过密的重复日程。");
        continue;
      }
      const iterator = event.iterator();
      for (let i = 0; i < 5000; i++) {
        const occurrence = iterator.next();
        if (!occurrence) break;
        const detail = event.getOccurrenceDetails(occurrence);
        if (
          detail.item.component.getFirstPropertyValue("status") === "CANCELLED"
        )
          continue;
        const start = icalDate(detail.startDate, tzid),
          end = icalDate(detail.endDate, tzid);
        if (start.slice(0, 10) > max) break;
        if (end.slice(0, 10) < min) continue;
        const id = text(event.uid, 200) + ":" + start;
        if (seen.has(id)) continue;
        seen.add(id);
        const url = canvasUrl(
          detail.item.component.getFirstPropertyValue("url"),
          origin,
        );
        const assignment =
          url.match(/\/assignments\/(\d+)/)?.[1] ||
          String(event.uid).match(/assignment[_-](\d+)/i)?.[1] ||
          null;
        result.push({
          id,
          title: text(detail.item.summary || event.summary || "未命名日程"),
          start,
          end,
          all_day: detail.startDate.isDate,
          url,
          assignment_id: assignment,
          course: "Canvas",
          done: null,
        });
        if (result.length >= 2000) {
          warnings.push("日程较多，仅显示当前日期前后一年内前 2000 项。");
          return result;
        }
        if (!event.isRecurring()) break;
        if (i === 4999) warnings.push("部分重复日程已限制展开数量。");
      }
    } catch {
      warnings.push("部分日程格式或时区无法识别，已跳过。");
    }
  }
  return result.sort((a, b) => a.start.localeCompare(b.start));
}
function icalDate(time: any, fallbackZone: string): string {
  const pad = (v: number) => String(v).padStart(2, "0");
  const day = `${time.year}-${pad(time.month)}-${pad(time.day)}`;
  if (time.isDate) return day;
  if (time.zone?.tzid === "UTC" || time.zone?.component)
    return time.toJSDate().toISOString();
  const zone =
    time.zone?.tzid && time.zone.tzid !== "floating"
      ? time.zone.tzid
      : fallbackZone;
  const wall = Date.UTC(
    time.year,
    time.month - 1,
    time.day,
    time.hour,
    time.minute,
    time.second,
  );
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  let instant = wall;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(
      format
        .formatToParts(new Date(instant))
        .filter((p) => p.type !== "literal")
        .map((p) => [p.type, Number(p.value)]),
    );
    const mapped = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    instant += wall - mapped;
  }
  return new Date(instant).toISOString();
}
export function eventDays(event: CanvasEvent) {
  const from = event.all_day
    ? event.start.slice(0, 10)
    : shanghaiDay(new Date(event.start));
  // DTEND is exclusive for all-day events; timed deadlines may have equal endpoints.
  const last = event.all_day
    ? addDays(event.end.slice(0, 10), -1)
    : shanghaiDay(
        new Date(Math.max(Date.parse(event.start), Date.parse(event.end) - 1)),
      );
  return { from, last };
}

export function eventOnDay(event: CanvasEvent, day: string) {
  const { from, last } = eventDays(event);
  return from <= day && day <= last;
}
export function periodRange(day: string, mode: "day" | "week" | "month") {
  if (mode === "day") return { start: day, end: addDays(day, 1) };
  if (mode === "month")
    return {
      start: day.slice(0, 7) + "-01",
      end: shiftMonth(day.slice(0, 7), 1) + "-01",
    };
  const offset = (new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7;
  const start = addDays(day, -offset);
  return { start, end: addDays(start, 7) };
}
// Compare calendar days in Shanghai. A date-only task has no deadline within
// its day, so timed tasks on that day appear first.
export function dueOrder(a: CanvasTask, b: CanvasTask) {
  const due = (t: CanvasTask) =>
    t.due_at
      ? Date.parse(
          t.due_at.length === 10 ? t.due_at + "T23:59:59.999+08:00" : t.due_at,
        )
      : Number.POSITIVE_INFINITY;
  const left = due(a),
    right = due(b);
  return (
    Number(!!b.missing) - Number(!!a.missing) ||
    (left === right ? 0 : left - right)
  );
}

export function progress(tasks: CanvasTask[]) {
  const done = tasks.filter((t) => t.done === true).length,
    unknown = tasks.filter((t) => t.done === null).length;
  return {
    done,
    total: tasks.length,
    unknown,
    percent:
      tasks.length && !unknown ? Math.round((done / tasks.length) * 100) : null,
  };
}

export function outerProgress(
  tasks: CanvasTask[],
  day: string,
  scope: "month" | "all" | "off",
) {
  if (scope === "all") return progress(tasks);
  if (scope !== "month") return progress([]);
  const month = day.slice(0, 7);
  return progress(
    tasks.filter(
      ({ due_at }) =>
        due_at &&
        (due_at.length === 10
          ? due_at
          : shanghaiDay(new Date(due_at))
        ).startsWith(month),
    ),
  );
}
