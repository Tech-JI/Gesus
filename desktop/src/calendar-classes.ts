import { calendarAt, gcMakeup, mainCampusRule, termAt } from "./calendar.ts";
import { weekSet, type ClassSlot } from "./study.ts";

// SJTU spring and GC summer can overlap for several weeks.
export function teachingTerms(day: string) {
  const year = calendarAt(day)?.year;
  if (!year) return [];
  const result: { year: number; term: number; week: number }[] = [];
  for (const school of ["SJTU", "GC"] as const) {
    const t = termAt(school, day);
    if (!t?.teaching) continue;
    const term = t.name === "fall" ? 3 : t.name === "spring" ? 12 : 16;
    if (!result.some((item) => item.term === term))
      result.push({ year, term, week: t.week });
  }
  return result;
}
export function adjustedDay(rows: ClassSlot[], day: string, week: number) {
  const weekday = ((new Date(day).getUTCDay() + 6) % 7) + 1;
  const rule = mainCampusRule(day);
  const gc = gcMakeup(day);
  const review: ClassSlot[] = [];
  const classes = rows.filter((c) => {
    const weeks = weekSet(c.weeks);
    const regular = Number(c.day) === weekday && (!c.weeks || weeks.has(week));
    if (!rule && !gc) return regular;
    if (/医学院|终身教育|智慧能源|高级金融/i.test(c.college || ""))
      return regular;
    if (
      /密西根|浦江国际|Global College/i.test(c.college || "") ||
      /J$/i.test(c.code)
    ) {
      // Leave one-off sessions in the registrar's timetable alone. A GC
      // make-up adds the displaced lessons to any existing classes that day.
      if (!gc || weeks.size === 1) return regular;
      if (day === gc.original) return false;
      return (
        regular ||
        (Number(c.day) === gc.weekday && (!c.weeks || weeks.has(gc.week)))
      );
    }
    if (!rule) return regular;
    // Only apply the SJTU rule with positive teaching-unit and campus evidence.
    const replacement =
      Number(c.day) === rule.weekday && (!c.weeks || weeks.has(rule.week));
    if (
      !/学院$|系$|教学中心$|体育部$/.test(c.college || "") ||
      !/^闵行(校区)?$/.test(c.campus || "")
    ) {
      if (replacement) review.push(c);
      return regular;
    }
    // Keep explicitly scheduled single-week sessions even on a special day.
    return replacement || (regular && weeks.size === 1);
  });
  const unique = new Map<string, ClassSlot>();
  for (const row of classes) {
    const key = JSON.stringify([
      row.id,
      row.code,
      row.title,
      row.period,
      row.college,
      row.campus,
      row.room,
      row.teacher,
    ]);
    if (!unique.has(key) || Number(row.day) === weekday) unique.set(key, row);
  }
  return { classes: [...unique.values()], review };
}
