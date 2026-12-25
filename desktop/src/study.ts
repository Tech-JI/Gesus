export type ClassSlot = {
  title: string;
  code: string;
  room: string;
  day: number;
  period: string;
  weeks: string;
  teacher?: string;
  id?: string;
};
export type Draft = ClassSlot & { id: string; term: string };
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
export function overlaps(a: ClassSlot, b: ClassSlot) {
  if (a === b || Number(a.day) !== Number(b.day)) return false;
  const [l, h = l] = String(a.period || "")
      .split("-")
      .map(Number),
    [u, v = u] = String(b.period || "")
      .split("-")
      .map(Number);
  if (h < u || l > v) return false;
  const first = weekSet(a.weeks),
    second = weekSet(b.weeks);
  return !first.size || !second.size || [...first].some((w) => second.has(w));
}
const key = (v: Course) =>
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
    if (key(g) && passed(g) && Number(g.credits) > 0) earned.set(key(g), g);
  const matched = new Set<string>();
  const groups = (d.plan?.groups || []).map((group) => {
    const courses = [
      ...new Map((group.courses || []).map((c) => [key(c), c])).values(),
    ];
    const done = courses.filter((c) => earned.has(key(c)));
    for (const c of done) matched.add(key(c));
    const credits = done.reduce(
      (n, c) => n + Number(earned.get(key(c))!.credits),
      0,
    );
    return {
      ...group,
      credits,
      remaining: Math.max(0, Number(group.required) - credits),
      done,
      choices: courses.filter((c) => !earned.has(key(c))),
    };
  });
  const total = [...earned.values()].reduce((n, g) => n + Number(g.credits), 0);
  return {
    total,
    earned,
    groups,
    unmatched: [...earned.values()].filter((g) => !matched.has(key(g))),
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
export type Floor = {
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
