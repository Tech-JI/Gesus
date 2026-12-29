import { periodBounds } from "./lesson-time.ts";
export type ClassSlot = {
  title: string;
  code: string;
  room: string;
  day: number;
  period: string;
  weeks: string;
  teacher?: string;
  college?: string | null;
  campus?: string | null;
  id?: string;
};
export type Course = {
  code: string;
  title: string;
  credits: string;
  type?: string;
};
export type Grade = Course & {
  grade: string;
  points?: string;
  year: string;
  term: string;
};
export type Group = {
  name: string;
  required: string;
  courses: Course[] | null;
};
export type Transcript = {
  grades: Grade[];
  plan?: { required: string; groups: Group[] };
};
export function semester(day: string) {
  const [year, month] = day.split("-").map(Number);
  return {
    year: month < 9 ? year - 1 : year,
    term: month >= 9 || month === 1 ? 3 : month >= 7 ? 16 : 12,
  };
}
export function weekSet(pattern: string) {
  const weeks = new Set<number>();
  for (const part of String(pattern || "").split(/[,，、;；]/)) {
    const match = part.match(/(\d+)(?:\s*[-~至–]\s*(\d+))?/);
    if (!match) continue;
    for (
      let i = Number(match[1]);
      i <= Math.min(53, Number(match[2] || match[1]));
      i++
    )
      if (
        i > 0 &&
        !(part.includes("单") && i % 2 === 0) &&
        !(part.includes("双") && i % 2 !== 0)
      )
        weeks.add(i);
  }
  return weeks;
}
// Compare sessions after applying make-ups and merging terms. Their original
// weekdays and week numbers no longer describe when they actually meet.
export function groupLessons(classes: ClassSlot[]) {
  type Group = { start: number; end: number; lessons: ClassSlot[] };
  const blocks: Group[] = [];
  const unknown: ClassSlot[] = [];
  for (const lesson of classes) {
    const bounds = periodBounds(lesson.period);
    if (bounds) blocks.push({ ...bounds, lessons: [lesson] });
    else unknown.push(lesson);
  }
  const groups: Group[] = [];
  for (const block of blocks.sort(
    (a, b) => a.start - b.start || a.end - b.end,
  )) {
    const last = groups.at(-1);
    if (last && block.start <= last.end) {
      last.end = Math.max(last.end, block.end);
      last.lessons.push(...block.lessons);
    } else groups.push(block);
  }
  return { groups, unknown };
}
export const courseKey = (v: Course) =>
  String(v.code || "")
    .trim()
    .toUpperCase();
function passed(g: Grade) {
  const mark = String(g.grade ?? "")
    .toUpperCase()
    .trim();
  if (/^(F|FAIL|NP|U|I|W|不通过|不及格|不合格|缺考|缓考|取消)$/.test(mark))
    return false;
  if (/^\d+(\.\d+)?$/.test(mark)) return Number(mark) >= 60;
  return (
    /^(?:[A-D][+-]?|P|PASS|S|通过|及格|合格|优秀|优|良好|良|中等|中)$/.test(
      mark,
    ) || Number(g.points) > 0
  );
}
export function audit(d: Transcript) {
  const earned = new Map<string, Grade>();
  for (const g of d.grades)
    if (courseKey(g) && passed(g) && Number(g.credits) > 0)
      earned.set(courseKey(g), g);
  const matched = new Set<string>();
  const groups = (d.plan?.groups || []).map((group) => {
    const courses = [
      ...new Map((group.courses || []).map((c) => [courseKey(c), c])).values(),
    ];
    const done = courses.filter((c) => earned.has(courseKey(c)));
    for (const c of done) matched.add(courseKey(c));
    const credits = done.reduce(
      (n, c) => n + Number(earned.get(courseKey(c))!.credits),
      0,
    );
    return {
      ...group,
      credits,
      remaining: Math.max(0, Number(group.required) - credits),
      done,
      choices: courses.filter((c) => !earned.has(courseKey(c))),
    };
  });
  const total = [...earned.values()].reduce((n, g) => n + Number(g.credits), 0);
  return {
    total,
    earned,
    groups,
    unmatched: [...earned.values()].filter((g) => !matched.has(courseKey(g))),
    required: Number(d.plan?.required) || null,
  };
}
export type Rate = { time: string; rate: number };
export type Hall = {
  id: number;
  name: string;
  isOpen: number;
  rate: number | null;
};
type Floor = {
  name: string;
  isOpen: number;
  latest?: Rate;
  yesterday: Rate[] | null;
};
export type Floors = {
  scheduleDesc: string;
  scheduleStatus: number;
  subs: Floor[];
};
export function offHours(halls: Hall[], details?: Floors) {
  if (
    details?.scheduleStatus === 0 ||
    /非用餐|非供餐|non.dining/i.test(details?.scheduleDesc || "")
  )
    return true;
  if (details?.scheduleStatus != null) return false;
  return (
    !!halls.length && !halls.some((h) => h.isOpen === 1 && Number(h.rate) > 0)
  );
}
