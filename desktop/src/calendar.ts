import {
  parseNotice,
  type OfficialNotice,
  type Rule,
} from "./calendar-rules.ts";
// GC calendar dated 2026-12-11. Both columns use Monday-based weeks.
// End dates are exclusive, including the all-day calendar export.
export const terms = {
  GC: [
    ["2026-09-14", "fall"],
    ["2026-12-21", "winter"],
    ["2027-02-15", "spring"],
    ["2027-04-26", "recess"],
    ["2027-05-10", "summer"],
    ["2027-08-09", "vacation"],
  ],
  SJTU: [
    ["2026-09-14", "fall"],
    ["2027-01-18", "winter"],
    ["2027-02-15", "spring"],
    ["2027-06-21", "vacation"],
  ],
} as const;
export const end = "2027-09-06";
export const events = [
  ["2026-09-13", "2026-09-14", "秋季学期注册", "Fall registration"],
  ["2026-09-14", "2026-09-15", "秋季学期开课", "Fall classes begin"],
  [
    "2026-09-20",
    "2026-09-21",
    "补上 10 月 2 日课程",
    "Make-up classes for Oct 2",
  ],
  ["2026-09-25", "2026-09-28", "中秋节假期", "Mid-Autumn Festival"],
  ["2026-10-01", "2026-10-08", "国庆节假期", "National Day break"],
  ["2026-12-14", "2026-12-19", "GC 秋季考试周", "GC fall exams"],
  [
    "2026-12-16",
    "2026-12-17",
    "毕业设计答辩与展览",
    "Capstone defense & design expo",
  ],
  ["2027-01-01", "2027-01-02", "元旦", "New Year’s Day"],
  ["2027-01-18", "2027-01-19", "交大寒假开始", "SJTU winter break begins"],
  ["2027-02-05", "2027-02-06", "除夕", "Lunar New Year’s Eve"],
  ["2027-02-17", "2027-02-18", "春季学期开课", "Spring classes begin"],
  ["2027-04-05", "2027-04-06", "清明节", "Qingming Festival"],
  ["2027-04-08", "2027-04-09", "上海交通大学校庆", "SJTU anniversary"],
  ["2027-04-26", "2027-04-27", "GC 春假开始", "GC spring break begins"],
  ["2027-05-01", "2027-05-02", "劳动节", "Labour Day"],
  [
    "2027-05-10",
    "2027-05-11",
    "GC 夏季学期第一周开始",
    "GC summer week 1 begins",
  ],
  ["2027-06-09", "2027-06-10", "端午节", "Dragon Boat Festival"],
  [
    "2027-06-22",
    "2027-06-23",
    "交大春季学期最后一天",
    "Last day of SJTU spring semester",
  ],
  ["2027-08-02", "2027-08-07", "GC 夏季考试周", "GC summer exams"],
  [
    "2027-08-04",
    "2027-08-05",
    "毕业设计答辩与展览",
    "Capstone defense & design expo",
  ],
  [
    "2027-08-06",
    "2027-08-07",
    "GC 本科毕业典礼",
    "GC undergraduate commencement",
  ],
  ["2027-08-15", "2027-08-16", "学位授予日", "Degree awarding day"],
] as const;

export type AcademicEvent = readonly [string, string, string, string];
export type AcademicYear = {
  year: number;
  source: string;
  terms: Record<
    keyof typeof terms,
    readonly (readonly [string, keyof typeof termNames])[]
  >;
  end: string;
  events: readonly AcademicEvent[];
};
const saved = new Map<number, AcademicYear>();
export function installYear(data: AcademicYear) {
  if (
    !Number.isInteger(data.year) ||
    data.year < 2026 ||
    data.year > 2100 ||
    !/^https:\/\/gc\.sjtu\.edu\.cn\/wp-content\/uploads\/[\w./%-]+\.pdf$/i.test(
      data.source,
    )
  )
    throw Error("Invalid calendar source");
  const valid = (d: string) =>
    /^20\d\d-\d\d-\d\d$/.test(d) && addDays(d, 0) === d;
  for (const school of ["GC", "SJTU"] as const) {
    const column = data.terms[school];
    if (
      column.length !== terms[school].length ||
      column.some(
        ([date, name], i) =>
          !valid(date) ||
          new Date(date).getUTCDay() !== 1 ||
          name !== terms[school][i][1] ||
          date >= (column[i + 1]?.[0] ?? data.end),
      ) ||
      !column[0][0].startsWith(data.year + "-09")
    )
      throw Error("Invalid calendar weeks");
  }
  if (
    !valid(data.end) ||
    !data.end.startsWith(data.year + 1 + "-") ||
    !Array.isArray(data.events) ||
    !data.events.length ||
    data.events.some(
      (e) =>
        !Array.isArray(e) ||
        e.length !== 4 ||
        !valid(e[0]) ||
        !valid(e[1]) ||
        e[0] >= e[1] ||
        !e.every((v) => typeof v === "string"),
    )
  )
    throw Error("Invalid calendar events");
  saved.set(data.year, data);
}
function calendars(): AcademicYear[] {
  const list = [...saved.values()];
  if (!saved.has(2026))
    list.push({ year: 2026, terms, events, end, source: calendarSource });
  return list.sort((a, b) => b.year - a.year);
}
export function calendarAt(day: string) {
  return calendars().find(
    (y) => addDays(y.terms.GC[0][0], -1) <= day && day < y.end,
  );
}
export function termAt(school: keyof typeof terms, day: string) {
  const data = calendarAt(day);
  if (!data) return;
  const { end } = data;
  const schedule = data.terms[school];
  const i = schedule.findLastIndex(([from]) => from <= day);
  if (i < 0 || day >= end) return;
  const [start, name] = schedule[i]!;
  const until = schedule[i + 1]?.[0] ?? end;
  const weeks = (d: string) =>
    Math.floor((Date.parse(d) - Date.parse(start)) / 604800000);
  return {
    name,
    week: weeks(day) + 1,
    count: weeks(until),
    until,
    teaching: ["spring", "summer", "fall"].includes(name),
  };
}

// A GC make-up must name the original date in the college calendar. Validate
// both dates against the same GC term, independently of the SJTU notice.
const monthNames =
  "january february march april may june july august september october november december".split(
    " ",
  );
export function gcMakeup(day: string) {
  const year = calendarAt(day);
  if (!year) return;
  const pairs = year.events.flatMap(([makeup, until, , title]) => {
    const m =
      /^(?:Substitute Class|Make-up classes) for ([A-Za-z]{3,9})\.?\s*(\d{1,2})$/i.exec(
        title,
      );
    if (!m || addDays(makeup, 1) !== until) return [];
    const label = m[1].toLowerCase();
    const month = monthNames.findIndex(
      (name) =>
        name === label ||
        name.slice(0, 3) === label ||
        (name === "september" && label === "sept"),
    );
    if (month < 0) return [];
    const date = new Date(
      Date.UTC(year.year + Number(month < 8), month, +m[2]),
    );
    const original = date.toISOString().slice(0, 10);
    if (date.getUTCMonth() !== month || makeup === original) return [];
    return [{ makeup, original }];
  });
  const found = pairs.find((p) => p.makeup === day || p.original === day);
  if (!found) return;
  const { makeup, original } = found;
  if (
    pairs.some(
      (p) =>
        p !== found &&
        [p.makeup, p.original].some((d) => d === makeup || d === original),
    )
  )
    return;
  const from = termAt("GC", original);
  const to = termAt("GC", makeup);
  if (!from?.teaching || from.until !== to?.until) return;
  return {
    source: year.source,
    makeup,
    original,
    week: from.week,
    weekday: new Date(original).getUTCDay() || 7,
  };
}

export const calendarSource =
  "https://gc.sjtu.edu.cn/wp-content/uploads/2026/12/ACADEMIC-CALENDAR-2026-2027.pdf";
export const termNames = {
  fall: "秋季学期",
  winter: "寒假",
  spring: "春季学期",
  summer: "夏季学期",
  recess: "春假",
  vacation: "暑假",
} as const;
// A single dashboard render can convert thousands of deadlines and events.
let shanghaiDate: Intl.DateTimeFormat | undefined;
export function shanghaiDay(date = new Date()) {
  if (!Number.isFinite(date.getTime())) return "Invalid Date";
  shanghaiDate ??= new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
  });
  return shanghaiDate.format(date);
}
export function addDays(day: string, amount: number) {
  return new Date(Date.parse(day + "T00:00:00Z") + amount * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function shiftMonth(month: string, amount: number) {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + amount, 1))
    .toISOString()
    .slice(0, 7);
}
export function monthDays(month: string) {
  const first = month + "-01";
  const offset = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => addDays(first, i - offset));
}
export function calendarEvents() {
  return calendars().flatMap((y) => y.events);
}
export function eventsOn(day: string) {
  return calendarEvents().filter(([from, until]) => from <= day && day < until);
}
export function upcomingEvents(day: string) {
  return calendarEvents()
    .filter(([, until]) => until > day)
    .sort((a, b) => a[0].localeCompare(b[0]));
}
export function weekLabel(school: keyof typeof terms, day: string) {
  const t = termAt(school, day);
  return !t
    ? "学年数据未收录"
    : t.teaching
      ? `${termNames[t.name]} · 第 ${t.week} 周`
      : termNames[t.name];
}

// Explicit, scoped teaching notices. Day types in SJTU's enterprise API
// describe working days and cannot identify the substituted timetable.
const official = new Map<
  string,
  { notice: OfficialNotice; parsed: ReturnType<typeof parseNotice> }
>();
export function mergeNotices(notices: OfficialNotice[]) {
  const parsed = notices.map((notice) => ({
    notice,
    parsed: parseNotice(notice),
  }));
  for (const entry of parsed) {
    const { year, winter, issued, id } = entry.parsed;
    const key = year + (winter ? "winter" : "annual");
    if (year === 2027 && issued < (winter ? "2026-12-28" : "2026-12-10"))
      continue;
    const old = official.get(key)?.parsed;
    if (!old || issued > old.issued || (issued === old.issued && id >= old.id))
      official.set(key, entry);
  }
  return [...official.values()]
    .sort((a, b) => b.parsed.issued.localeCompare(a.parsed.issued))
    .slice(0, 6)
    .map((entry) => entry.notice);
}
export function mainCampusRule(day: string): Rule | undefined {
  const year = day.slice(0, 4);
  const annual = official.get(year + "annual")?.parsed.rules;
  const winter = official.get(year + "winter")?.parsed.rules;
  const current = winter?.get(day) ?? annual?.get(day);
  if (current) return current;
  if (!winter && day >= "2027-01-18" && day <= "2027-02-16")
    return {
      source: "https://www.sjtu.edu.cn/tg/20261228/228852.html",
      published: "2026-12-28",
      week: 0,
      weekday: 0,
      resume: "2027-02-17",
    };
  if (annual) return;
  if (year === "2026") {
    const base = {
      source: "https://www.sjtu.edu.cn/tg/20251126/217243.html",
      published: "2025-11-26",
    };
    if (day === "2026-09-20") return { ...base, week: 3, weekday: 5 };
    if (day === "2026-10-10") return { ...base, week: 4, weekday: 2 };
    if (
      (day >= "2026-09-25" && day <= "2026-09-27") ||
      (day >= "2026-10-01" && day <= "2026-10-07")
    )
      return { ...base, week: 0, weekday: 0 };
  }
  if (year !== "2027") return;
  const published = "2026-12-10";
  const source = "https://www.sjtu.edu.cn/tg/20261210/228451.html";
  const shifts: Record<string, number> = {
    "2027-05-08": 1,
    "2027-09-26": 2,
    "2027-10-09": 3,
  };
  if (shifts[day])
    return {
      source,
      published,
      weekday: shifts[day],
      week: day === "2027-05-08" ? 12 : 5,
    };
  if (
    [
      ["01-01", "01-03"],
      ["04-03", "04-05"],
      ["05-01", "05-05"],
      ["06-09", "06-09"],
      ["09-15", "09-15"],
      ["10-01", "10-07"],
    ].some(([a, b]) => day >= "2027-" + a && day <= "2027-" + b)
  )
    return { source, published, weekday: 0, week: 0 };
}

export function calendarMove(day: string, key: string) {
  const weekday = (new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7;
  switch (key) {
    case "ArrowLeft":
      return addDays(day, -1);
    case "ArrowRight":
      return addDays(day, 1);
    case "ArrowUp":
      return addDays(day, -7);
    case "ArrowDown":
      return addDays(day, 7);
    case "Home":
      return addDays(day, -weekday);
    case "End":
      return addDays(day, 6 - weekday);
    case "PageUp":
    case "PageDown":
      return shiftMonth(day.slice(0, 7), key === "PageUp" ? -1 : 1) + "-01";
  }
}

export function teachingWeekStart(year: number, term: number, week: number) {
  const school = term === 16 ? "GC" : "SJTU";
  const name = term === 3 ? "fall" : term === 12 ? "spring" : "summer";
  const data = calendars().find((y) => y.year === year);
  if (!data) return;
  const first = data.terms[school].find(([, t]) => t === name)?.[0];
  if (!first || week < 1) return;
  const start = addDays(first, 7 * (week - 1));
  if (start < data.end && termAt(school, start)?.name === name) return start;
}
