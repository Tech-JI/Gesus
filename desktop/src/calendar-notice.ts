import { calendarSource, mainCampusRule, termAt } from "./calendar";
import { tr } from "./i18n";
export function calendarNotice(day: string) {
  const rule = mainCampusRule(day);
  const move =
    day === "2026-09-20" || day === "2026-10-02"
      ? { original: "2026-10-02", makeup: "2026-09-20", source: calendarSource }
      : undefined;
  const gcLabel =
    move &&
    (day === move.makeup
      ? tr(
          "GC 补上 " + move.original.slice(5) + " 的课",
          "GC make-up for " + move.original.slice(5),
        )
      : tr(
          "GC 已调至 " + move.makeup.slice(5),
          "GC moved to " + move.makeup.slice(5),
        ));
  const gcLink = move
    ? `<button class="textbutton" data-open="${move.source}">${gcLabel} ↗</button>`
    : "";
  if (!rule)
    return gcLink ? `<div class="calendar-source">${gcLink}</div>` : "";
  const { week, weekday, source } = rule;
  const label = weekday
    ? tr(
        `本部按第 ${week} 周周${"一二三四五六日"[weekday - 1]}课表上课`,
        `Main campus · Week ${week} ${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][weekday - 1]} classes`,
      )
    : rule.resume
      ? tr(
          `本部寒假，${rule.resume.slice(5)} 开课`,
          `Main campus · Classes resume ${rule.resume}`,
        )
      : tr("本部放假", "Main campus · Holiday");
  const gc =
    termAt("GC", day)?.name === "recess"
      ? tr("GC 春假", "GC spring break")
      : tr("GC 课另看院历", "Check GC separately");
  return `<div class="calendar-source"><button class="textbutton" data-open="${source}">${label} · ${rule.published} ↗</button>${gcLink || `<span>${gc}</span>`}</div>`;
}
