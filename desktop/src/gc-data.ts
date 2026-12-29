import type { Meeting, Preview, Round, Scheduled, Section } from "./planner";

function required(ok: unknown): asserts ok {
  if (!ok) throw Error("invalid_response");
}
function id(x: unknown) {
  required(typeof x === "string" && x.trim().length && x.length <= 180);
  return x;
}
type Row = Record<string, unknown>;
function obj(x: unknown): Row {
  required(!!x && typeof x === "object" && !Array.isArray(x));
  return x as Row;
}
function rows(x: unknown) {
  required(Array.isArray(x));
  return x.map(obj);
}
function str(x: unknown) {
  return typeof x === "string" ? x.trim() : "";
}
function clock(x: unknown) {
  const v = str(x);
  required(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v));
  return v.length === 5 ? v + ":00" : v;
}
function validDay(x: unknown) {
  const date = str(x);
  required(
    /^\d{4}-\d\d-\d\d$/.test(date) &&
      new Date(date + "T00:00:00Z").toISOString().slice(0, 10) === date,
  );
  return date;
}
function interval(a: unknown, b: unknown) {
  const start = clock(a),
    end = clock(b);
  required(start < end);
  return { start, end };
}
export function parseRounds(body: unknown): Round[] {
  const seen = new Set<string>();
  return rows(body).map((x) => {
    const turn = id(x.electTurnId);
    required(!seen.has(turn));
    seen.add(turn);
    const start = id(x.beginTime),
      end = id(x.endTime);
    for (const when of [start, end]) {
      validDay(when.slice(0, 10));
      clock(when.slice(11));
      required(/[T ]/.test(when[10]!));
    }
    required(start < end);
    return { id: turn, name: id(x.electTurnName), start, end };
  });
}
function byTime(a: { start: string }, b: { start: string }) {
  return a.start.localeCompare(b.start);
}
function section(r: Row): Section {
  const code = id(r.courseCode);
  const label =
    str(r.lessonClassName) ||
    str(r.lessonClassShortName) ||
    str(r.lessonClassCode) ||
    str(r.section);
  const term = str(r.termName);
  const afterTerm =
    term && label.includes(term)
      ? label.slice(label.indexOf(term) + term.length)
      : "";
  const teacher =
    str(r.teacherName) ||
    str(r.teacherNameEn) ||
    str(r.teachers) ||
    afterTerm.match(/^[-_ ]+S?[0-9]{1,3}\s+(.+)$/i)?.[1] ||
    "";
  const cap = Number(r.maxNum),
    used = Number(r.studentNum);
  const known =
    r.professionLimit === 0 &&
    typeof r.studentNum === "number" &&
    Number.isSafeInteger(used) &&
    used >= 0 &&
    /^\d+$/.test(String(r.maxNum)) &&
    cap > 0 &&
    Number.isSafeInteger(cap) &&
    (r.studiedStudentNum == null || r.studiedStudentNum === used);
  const credits = r.totalCredit ?? r.credit;
  return {
    id: id(r.lessonTaskId),
    token: str(r.token),
    course: id(r.courseId),
    code,
    title: str(r.courseName) || str(r.courseNameEn) || code,
    label,
    teacher,
    credits:
      typeof credits === "number" && credits > 0 && credits < 100
        ? credits
        : null,
    used: known ? used : null,
    limit: known ? cap : null,
  };
}
function meeting(r: Row, term: string): Meeting {
  required(r.termId === term && r.adjustStatus === 0 && !r.shiftLessonDate);
  return {
    date: validDay(r.lessonDate),
    ...interval(r.sectionBeginTime, r.sectionEndTime),
    room: str(r.classRoomName) || str(r.classroomName),
  };
}
function ordered(list: Meeting[]) {
  return [
    ...new Map(list.map((x) => [x.date + x.start + x.end, x])).values(),
  ].sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b));
}
export function parseCalendar(raw: unknown, term: string, task: string) {
  const body = obj(raw);
  required(body.success === true);
  const data = rows(body.data);
  required(data.length && data.length === Number(body.total));
  return ordered(
    data.map((row) => {
      required(row.lessonTaskId === task);
      return meeting(row, term);
    }),
  );
}
export function parsePreview(
  raw: unknown,
  round: string,
  axis: unknown,
  occupied: unknown,
): Preview | null {
  const body = obj(raw);
  required(body.success === true);
  const data = obj(body.data);
  required(obj(data.electTurn).electTurnId === round);
  const list = rows(data.lessonTasks);
  if (!list.length) return null;
  const term = id(list[0]!.termName),
    termId = id(list[0]!.termId);
  const tasks = new Map<string, Section>();
  for (const x of list) {
    required(x.termId === termId && x.termName === term);
    const s = section(x);
    required(!tasks.has(s.id));
    tasks.set(s.id, s);
  }
  const time = obj(axis);
  required(time.success === true);
  const periods = Object.values(obj(obj(time.data).sections))
    .filter(Array.isArray)
    .flatMap(rows)
    .map((r) => interval(r.beginTime, r.endTime))
    .sort(byTime);
  required(
    periods.length &&
      periods.every((p, i) => i === 0 || periods[i - 1]!.end <= p.start),
  );
  const entries = new Map<string, Scheduled>();
  let complete = true;
  try {
    const virtual = obj(occupied);
    required(virtual.success !== false);
    const groups = obj(virtual.data);
    for (const name of ["studied", "draft", "elected", "drop"]) {
      for (const row of rows(groups[name])) {
        const key = id(row.lessonTaskId);
        const s = tasks.get(key) || section(row);
        required(
          (!row.courseId || row.courseId === s.course) &&
            (!row.courseCode || str(row.courseCode) === s.code),
        );
        const entry = entries.get(key) || { ...s, meetings: [] as Meeting[] };
        const m = meeting(row, termId);
        required(periods.some((p) => m.start >= p.start && m.end <= p.end));
        entry.meetings.push(m);
        entries.set(key, entry);
      }
    }
  } catch {
    entries.clear();
    complete = false;
  }
  for (const s of entries.values()) s.meetings = ordered(s.meetings);
  return {
    term,
    termId,
    classes: [...tasks.values()],
    periods,
    existing: [...entries.values()],
    complete,
  };
}

function atlasMatch(code: string, body?: unknown) {
  const clean = code.trim().toUpperCase();

  try {
    const page = obj(body);
    const results = rows(page.results);
    if (page.next || page.count !== results.length) return;
    const matches = results.filter(
      (x) => str(x.course_code).toUpperCase() === clean,
    );
    const key = matches[0]?.id;
    if (
      matches.length === 1 &&
      typeof key === "number" &&
      Number.isSafeInteger(key) &&
      key > 0
    )
      return matches[0];
  } catch {
    /* An incomplete or missing lookup still has a course search page. */
  }
  return;
}

export function atlasTarget(code: string, body?: unknown) {
  const row = atlasMatch(code, body);
  return row
    ? "https://atlas.gcers.org/course/" + row.id
    : "https://atlas.gcers.org/courses?code=" +
        encodeURIComponent(code.trim().toUpperCase());
}
export const courseCatalog =
  "https://gc.sjtu.edu.cn/academics/courses/courses-by-number/";
export function courseFacts(code: string, atlas: unknown, catalog: unknown) {
  const row = atlasMatch(code, atlas);
  const count = row?.review_count;
  const offered = str(row?.last_offered);
  const ids = new Set<number>();
  if (Array.isArray(catalog))
    for (const r of catalog) {
      if (
        str(r?.code).toUpperCase() === code.trim().toUpperCase() &&
        Number.isSafeInteger(r.id) &&
        r.id > 0
      )
        ids.add(r.id);
    }
  return {
    reviews:
      typeof count === "number" && Number.isSafeInteger(count) && count >= 0
        ? count
        : null,
    offered: /^[a-z0-9 -]{1,16}$/i.test(offered) ? offered : "",
    directory:
      ids.size === 1
        ? courseCatalog + "course-info/?id=" + [...ids][0]
        : courseCatalog,
  };
}
