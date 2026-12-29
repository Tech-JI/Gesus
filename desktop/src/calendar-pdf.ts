import {
  addDays,
  type AcademicYear,
  type AcademicEvent,
  terms,
} from "./calendar.ts";

type Cell = [string, number, number];
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error("Unsupported academic calendar");
}
function dateOf(year: number, month: number, day: number) {
  const d = new Date(Date.UTC(year + Number(month < 8), month, day));
  requireValid(month >= 0 && d.getUTCMonth() === month);
  return d.toISOString().slice(0, 10);
}

// Infer weeks from the two printed columns, never from class-start event dates.
export function parseGrid(
  cells: Cell[],
  year: number,
  source: string,
): AcademicYear {
  requireValid(
    cells.some(([s]) =>
      s.includes(`Academic Calendar for ${year}-${year + 1}`),
    ),
  );
  const header = [
    "SJTU",
    "GC",
    "Mon",
    "Tues",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
    "Sun",
    "Events",
  ].map((name) => cells.find(([s]) => s === name)!);
  requireValid(
    header.every(
      (c, i) =>
        c &&
        (!i || c[1] > header[i - 1][1]) &&
        Math.abs(c[2] - header[0][2]) < 3,
    ),
  );
  const x = header.map((c) => c[1]);
  const mondays = cells
    .filter(
      ([s, a, b]) =>
        Math.abs(a - x[2]) < 8 &&
        b < header[2][2] - 5 &&
        /^(\d+|[A-Za-z]{3,4})$/.test(s),
    )
    .sort((a, b) => b[2] - a[2]);
  requireValid(mondays.length >= 48 && mondays.length <= 54);
  const first =
    mondays[0][0] === "Sep"
      ? Number(
          cells.find(
            ([, a, b]) =>
              Math.abs(a - x[3]) < 8 && Math.abs(b - mondays[0][2]) < 3,
          )?.[0],
        ) - 1
      : Number(mondays[0][0]);
  const start = dateOf(year, 8, first);
  requireValid(new Date(start).getUTCDay() === 1);
  const weeks: number[][] = [[], []],
    found: AcademicEvent[] = [];
  for (const [i, [, , y]] of mondays.entries()) {
    const row = cells
      .filter(([, , b]) => Math.abs(b - y) < 3)
      .sort((a, b) => a[1] - b[1]);
    for (let j = 0; j < 7; j++) {
      const d = new Date(addDays(start, 7 * i + j));
      const value = row.find(([, a]) => Math.abs(a - x[j + 2]) < 8)?.[0];
      requireValid(
        Number(value) === d.getUTCDate() ||
          (value?.slice(0, 3).toLowerCase() === months[d.getUTCMonth()] &&
            (i + j === 0 || d.getUTCDate() === 1)),
      );
    }
    for (let j = 0; j < 2; j++) {
      const n = Number(
        row.find(
          ([s, a]) => a >= x[j] - 2 && a < x[j + 1] - 6 && /^\d+$/.test(s),
        )?.[0] ?? 0,
      );
      requireValid(
        n === 0 ||
          n === (weeks[j].at(-1) ?? 0) + 1 ||
          (n === 1 && !weeks[j].at(-1)),
      );
      weeks[j].push(n);
    }
    const line = row
      .filter(([, a]) => a > x[8] + 10)
      .map(([s]) => s)
      .join(" ");
    if (!line || /^Grades Due/i.test(line)) continue;
    const match = /^([a-z]{3,9})\.?\s*(\d+)(?:[-–](\d+))?\s+(.+)$/i.exec(line);
    requireValid(match);
    const month = months.indexOf(match[1].slice(0, 3).toLowerCase());
    const from = dateOf(year, month, +match[2]),
      until = addDays(dateOf(year, month, +(match[3] || match[2])), 1);
    requireValid(until > from);
    const labels = new Map([
      [
        "Classes Begin",
        month === 8 ? "秋季学期开课" : month === 1 ? "春季学期开课" : "开课",
      ],
      [
        "Examination Week",
        month === 11
          ? "GC 秋季考试周"
          : month === 7
            ? "GC 夏季考试周"
            : "考试周",
      ],
      ["Registration Day", "注册日"],
      ["the Moon Festival", "中秋节假期"],
      ["National Holiday", "国庆节假期"],
      ["Capstone Defense & Design Expo", "毕业设计答辩与展览"],
      ["New Year's Day", "元旦"],
      ["Chinese New Year's Eve", "除夕"],
      ["Tomb Sweeping Day", "清明节"],
      ["SJTU Anniversary Day", "上海交通大学校庆"],
      ["Labor Day", "劳动节"],
      ["Dragon Boat Festival", "端午节"],
      ["Last Day of SJTU Spring Semester", "交大春季学期最后一天"],
      ["GC Undergrad Commencement", "GC 本科毕业典礼"],
      ["Degree Awarding Day", "学位授予日"],
    ]);
    found.push([from, until, labels.get(match[4]) ?? match[4], match[4]]);
  }
  requireValid(found.some((e) => /classes begin/i.test(e[3])));
  const schedule = {} as AcademicYear["terms"];
  for (const [i, school] of (["SJTU", "GC"] as const).entries()) {
    const column = weeks[i];
    const ranges = column.flatMap((n, j) =>
      n === 1 || (!n && column[j - 1]) ? [addDays(start, 7 * j)] : [],
    );
    requireValid(column[0] === 1 && ranges.length === terms[school].length);
    schedule[school] = ranges.map((date, j) => [date, terms[school][j][1]]);
  }
  const { GC, SJTU } = schedule;
  requireValid(GC[2][0] === SJTU[2][0]);
  for (const [from, zh, en] of [
    [SJTU[1][0], "交大寒假开始", "SJTU winter break begins"],
    [GC[3][0], "GC 春假开始", "GC spring break begins"],
    [GC[4][0], "GC 夏季学期第一周开始", "GC summer week 1 begins"],
  ]) {
    found.push([from, addDays(from, 1), zh, en]);
  }
  return {
    year,
    source,
    terms: schedule,
    end: addDays(start, 7 * mondays.length),
    events: found.sort((a, b) => a[0].localeCompare(b[0])),
  };
}
