import { tr, locale } from "./i18n";
import { escapeHTML as esc, icon } from "./icons";
import { clockTime, lessonTime, lessonLabel } from "./lesson-time";
import type { groupLessons, ClassSlot } from "./study";
import "./timetable.css";

export type TimetableDay = ReturnType<typeof groupLessons> & {
  date: string;
  notice: string;
  today: boolean;
};
export type TimetableMode = "day" | "week";

export function timetableTools(
  mode: TimetableMode,
  week: number,
  term: string,
  lastWeek: number,
) {
  const action = (cmd: string, name: string, content: string, attrs = "") =>
    `<button data-study="${cmd}" title="${name}" aria-label="${name}" ${attrs}>${content}</button>`;
  const toggle = (value: TimetableMode, name: string, text: string) =>
    action(value, name, text, `aria-pressed="${mode === value}"`);
  return `<div class="tt-nav">
    ${action("previous", tr("上一周", "Previous week"), icon("back"), week === 1 ? "disabled" : "")}
    ${action("today", term + " · " + tr("回到今天", "Back to today"), tr("第" + week + "周", "W" + week))}
    ${action("next", tr("下一周", "Next week"), icon("forward"), week >= lastWeek ? "disabled" : "")}
    </div>
    <div class="tt-mode" role="group" aria-label="${tr("课表视图", "Timetable view")}">
      ${toggle("day", tr("日课表", "Day view"), tr("日", "Day"))}
      ${toggle("week", tr("周课表", "Week view"), tr("周", "Week"))}
    </div>
    ${action("focus", tr("找自习", "Study gaps"), icon("courses") + `<span>${tr("找自习", "Study gaps")}</span>`, 'aria-haspopup="dialog"')}
    ${action("retry-schedule", tr("刷新课表", "Refresh timetable"), icon("reload"))}
    ${action("expand", tr("展开课表与选课记录", "Full timetable and registration log"), icon("fullscreen"), 'aria-haspopup="dialog"')}`;
}

function weekday(index: number) {
  return locale() === "en-US"
    ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][index]
    : "一二三四五六日"[index];
}
function dayName(d: TimetableDay, index: number) {
  return [tr("周", "") + weekday(index), d.date.slice(5).replace("-", "/")]
    .filter(Boolean)
    .join(" ");
}
function dayDescription(d: TimetableDay, index: number) {
  const weekday = tr(
    "星期" + "一二三四五六日"[index],
    [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ][index],
  );
  return [d.date, weekday].filter(Boolean).join(" · ");
}
function dayHeading(d: TimetableDay, index: number, selected?: number) {
  const n = d.groups.reduce(
    (sum, g) => sum + g.lessons.length,
    d.unknown.length,
  );
  const label =
    dayDescription(d, index) +
    " · " +
    tr(n + " 次课", n + (n === 1 ? " class" : " classes"));
  const text = `<span>${weekday(index)}</span>${d.date ? `<b>${+d.date.slice(-2)}</b>` : ""}`;
  const attrs = `class="tt-date" ${d.today ? 'aria-current="date"' : ""} title="${label}"`;
  return selected === undefined
    ? `<div ${attrs}>${text}</div>`
    : `<button ${attrs} data-study="day" data-day="${index + 1}" ${selected ? `tabindex="${selected === index + 1 ? 0 : -1}" aria-controls="study-day-classes"` : ""} aria-label="${label}" aria-pressed="${selected === index + 1}" data-occupied="${n > 0}">${text}</button>`;
}
function lessonDescription(c: ClassSlot) {
  return [
    lessonLabel(c.period),
    c.period ? c.period + tr(" 节", "") : "",
    c.code,
    c.title,
    c.room,
    c.teacher,
    c.weeks,
  ]
    .filter(Boolean)
    .join(" · ");
}

function lessonRow(
  c: ClassSlot,
  clash: boolean,
  index: number,
  position: number,
  expanded: boolean,
) {
  const times = lessonTime(c.period);
  const period = c.period
    ? esc(String(c.period).replace("-", "–")) + tr(" 节", "")
    : tr("待定", "TBA");
  const time = times
    ? `<time>${clockTime(times.from)}<span>–${clockTime(times.to)}</span></time>`
    : "";
  const info = [c.code, c.teacher, c.weeks]
    .filter(Boolean)
    .map(esc)
    .join(" · ");
  const id = `tt-${index}-${position}`;
  const tag = expanded ? "div" : "button";
  const attr = expanded
    ? `id="${id}" role="group" tabindex="-1"`
    : `data-study="expand" data-lesson="${id}" aria-haspopup="dialog"`;
  const desc = esc(lessonDescription(c));
  const warning = tr("冲突", "Clash");
  return `<${tag} class="tt-row" data-user-content ${attr} title="${desc}" aria-label="${clash ? warning + " · " : ""}${desc}">
   <span class="tt-time">${time}<small>${period}</small></span>
   <span class="tt-subject"><b>${esc(c.title || c.code)}</b>${info ? `<small>${info}</small>` : ""}</span>
   ${clash ? `<strong>${warning}</strong>` : ""}<span class="tt-room">${esc(c.room || tr("地点待定", "Room TBA"))}</span>
   </${tag}>`;
}
function dayLessons(day: TimetableDay, index: number, expanded = false) {
  const entries = day.groups.flatMap((g) =>
    g.lessons.map((c) => ({ c, clash: g.lessons.length > 1 })),
  );
  for (const c of day.unknown) entries.push({ c, clash: false });
  if (!entries.length) return "";
  return `<div class="tt-rows" ${entries.length <= 3 ? "data-sparse" : ""}>${entries.map(({ c, clash }, pos) => lessonRow(c, clash, index, pos, expanded)).join("")}</div>`;
}

export function dayView(
  days: TimetableDay[],
  selected: number,
  status: string,
) {
  const day = days[selected - 1];
  const list = dayLessons(day, selected - 1);
  const empty =
    status || (day.notice ? "" : tr("这天没有排课", "No classes on this day"));
  return `<div class="tt-strip">${days.map((d, i) => dayHeading(d, i, selected)).join("")}</div>
    <div class="study-list" id="study-day-classes" aria-live="polite">${day.notice}${list || (empty ? `<div class="campus-state">${empty}</div>` : "")}</div>`;
}

function blockTitle(c: ClassSlot) {
  const code = String(c.code ?? "").replace(/\s/g, "");
  return code && /^[a-z]/i.test(c.title) && c.title.length > 7
    ? code
    : c.title || code;
}

export function weekGrid(days: TimetableDay[], expanded = false) {
  const count = Math.max(8, ...days.flatMap((d) => d.groups.map((g) => g.end)));
  const tones = new Map<string, number>();
  const widths = days.map((d) =>
    d.groups.length ? "minmax(0,1fr)" : "minmax(21px,.38fr)",
  );
  const labels = Array.from(
    { length: count },
    (_, i) =>
      `<span class="tt-index" style="grid-row:${i + 2}">${i + 1}</span>`,
  ).join("");
  const cells = days
    .map((d, i) => {
      const col = i + 2;
      let position = 0;
      const bg = `<div class="tt-track" style="grid-column:${col}"></div>`;
      return (
        bg +
        d.groups
          .map((g) => {
            const c = g.lessons[0];
            const key = c.code || c.title;
            if (!tones.has(key)) tones.set(key, tones.size % 6);
            const clash = g.lessons.length > 1;
            const warning = tr(
              g.lessons.length + " 门冲突",
              g.lessons.length + " clashes",
            );
            const title = esc(
              dayDescription(d, i) +
                " · " +
                g.lessons.map(lessonDescription).join(" / "),
            );
            const id = `tt-${i}-${position}`;
            position += g.lessons.length;
            const attrs = expanded
              ? `data-study="show-slot" data-lesson="${id}" aria-controls="${id}"`
              : `data-study="day" data-day="${i + 1}"`;
            return `<button class="tt-block" aria-label="${title}" data-user-content data-tone="${clash ? "clash" : tones.get(key)}" style="grid-column:${col};grid-row:${g.start + 1}/${g.end + 2}" title="${title}" ${attrs}>
        <b>${clash ? warning : esc(blockTitle(c))}</b>
        <small>${clash ? esc(g.lessons.map((c) => c.code || c.title).join(" / ")) : esc(c.room)}</small>
       </button>`;
          })
          .join("")
      );
    })
    .join("");
  return `<div class="tt-grid" style="--tt-columns:${widths.join(" ")};--tt-periods:${count}">
    <span class="tt-unit">${tr("节", "#")}</span>${days.map((d, i) => dayHeading(d, i, expanded ? undefined : 0)).join("")}
    ${labels}${cells}</div>`;
}
export function weekNotes(days: TimetableDay[], expanded = false) {
  return days
    .map((day, i) => {
      const extra =
        !expanded && day.unknown.length
          ? `<button class="textbutton" data-study="day" data-day="${i + 1}">${tr("节次待核对", "Check periods")} · ${day.unknown.map((c) => esc(c.title)).join(" / ")}</button>`
          : "";
      if (!day.notice && !extra) return "";
      return `<div class="tt-note"><b>${expanded && day.date ? day.date : dayName(day, i)}</b><div>${day.notice}${extra}</div></div>`;
    })
    .join("");
}
export function expandedLessons(days: TimetableDay[]) {
  return days
    .map((d, i) => {
      const list = dayLessons(d, i, true);
      return list
        ? `<section class="tt-details"><h3>${dayName(d, i)}</h3>${list}</section>`
        : "";
    })
    .join("");
}
