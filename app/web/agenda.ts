import "@material/web/labs/segmentedbutton/outlined-segmented-button.js";
import "@material/web/labs/segmentedbuttonset/outlined-segmented-button-set.js";
import {
  addDays,
  calendarMove,
  calendarAt,
  eventsOn,
  mainCampusRule,
  monthDays,
  shanghaiDay,
  weekLabel,
} from "../../desktop/src/calendar";
import type { CalendarState } from "../../desktop/src/calendar-view";
import { eventDays } from "../../desktop/src/canvas-data";
import { classesOn, requestSchedule } from "../../desktop/src/study-view";
import { lessonLabel } from "../../desktop/src/lesson-time";
import { groupLessons } from "../../desktop/src/study";
import { locale, t, timeFormat, tr } from "../../desktop/src/i18n";
import { escapeHTML as esc, icon } from "../../desktop/src/icons";
import type { BrowserState, Preferences } from "../../desktop/src/types";

type Row = {
  title: string;
  time: string;
  note: string;
  kind: "college" | "class" | "canvas" | "task";
  url?: string;
  done?: boolean | null;
  id?: string;
};
let visibleDays: string[] = [];
document.addEventListener("gesus:agenda-refresh", () => {
  requestSchedule(visibleDays, true);
  document
    .querySelector<HTMLButtonElement>(
      ".phone-agenda [data-action=canvas-refresh]",
    )
    ?.click();
});
const dayNumber = (s: string) => Number(s.slice(8));
const dayLabel = (s: string) =>
  tr(
    Number(s.slice(5, 7)) + " 月 " + dayNumber(s) + " 日",
    new Date(s).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }),
  );

function rowsFor(days: string[], s: BrowserState, p: Preferences) {
  const times = timeFormat("campus");
  const timeOf = (iso: string) => times.format(new Date(iso));
  const byDay = new Map(days.map((day) => [day, [] as Row[]]));
  const push = (day: string, row: Row) => byDay.get(day)?.push(row);
  for (const day of days) {
    for (const [, , zh, en] of eventsOn(day))
      push(day, {
        title: tr(zh, en),
        note: tr("学院校历", "GC calendar"),
        time: "",
        kind: "college",
      });
    if (mainCampusRule(day)?.weekday)
      push(day, {
        title: tr("本部补课", "Make-up class"),
        note: "SJTU",
        time: "",
        kind: "college",
      });
    for (const c of classesOn(day) ?? [])
      push(day, {
        title: c.title || c.code,
        time: lessonLabel(c.period),
        note: [
          tr("第 " + c.period + " 节", "Period " + c.period),
          c.room,
          c.teacher,
        ]
          .filter(Boolean)
          .join(" · "),
        kind: "class",
      });
  }
  const data = s.campus?.canvas?.data;
  const linked = new Set<string>();
  for (const a of data?.assignments ?? []) {
    if (!a.due_at) continue;
    const day = shanghaiDay(new Date(a.due_at));
    if (a.url) linked.add(day + " " + a.url);
    push(day, {
      title: a.title,
      time: timeOf(a.due_at),
      kind: "canvas",
      url: a.url,
      done: a.done,
      note: (a.course || "Canvas") + tr(" · 截止", " · Due"),
    });
  }
  for (const e of data?.events ?? []) {
    const { from, last } = eventDays(e);
    for (const day of days)
      if (day >= from && day <= last && !linked.has(day + " " + e.url)) {
        push(day, {
          title: e.title,
          time: e.all_day || day !== from ? "" : timeOf(e.start),
          note: e.course || "Canvas",
          url: e.url,
          kind: "canvas",
          done: e.done,
        });
      }
  }
  for (const task of p.todos)
    if (task.due_at) {
      push(shanghaiDay(new Date(task.due_at)), {
        title: task.text,
        time: "",
        note: tr("本机待办", "Local task"),
        kind: "task",
        id: task.id,
        done: task.done,
      });
    }
  for (const rows of byDay.values())
    rows.sort(
      (a, b) =>
        Number(!!a.done) - Number(!!b.done) || a.time.localeCompare(b.time),
    );
  return byDay;
}

function row(r: Row) {
  const glyph = {
    class: "courses",
    canvas: "calendar",
    college: "calendar",
    task: "check",
  }[r.kind];
  const attrs = r.id
    ? 'data-edit-todo="' + esc(r.id) + '"'
    : r.url
      ? 'data-open="' + esc(r.url) + '"'
      : "";
  const tag = attrs ? "button" : "div";
  return `<article class="plan-row ${r.kind}${r.done ? " done" : ""}">
    ${r.id ? `<input type="checkbox" aria-label="${esc(r.title)}" data-todo="${esc(r.id)}" ${r.done ? "checked" : ""}>` : `<span>${icon(r.done ? "check" : glyph)}</span>`}
    <${tag} ${attrs} data-user-content>${r.time ? `<time>${esc(r.time)}</time>` : ""}<b>${esc(r.title)}</b><small>${esc(r.note)}</small></${tag}>
    ${r.id ? `<button data-delete-todo="${esc(r.id)}" aria-label="${t("删除")}">${icon("close")}</button>` : ""}</article>`;
}

// A compact week map shows course blocks. Tapping a block reveals full details below.
function timetable(days: string[], selected: string) {
  const groups = days.map((day) => groupLessons(classesOn(day) ?? []));
  const periods = Math.max(
    8,
    ...groups.flatMap((d) => d.groups.map((x) => x.end)),
  );
  const ticks = Array.from(
    { length: periods },
    (_, i) => `<small style="grid-area:${i + 1}/1">${i + 1}</small>`,
  ).join("");
  return `<div class="plan-grid" style="--periods:${periods}">
    ${ticks}${groups
      .map(
        (d, i) =>
          `<i class="${days[i] === selected ? "picked" : ""}" style="grid-area:1/${i + 2}/-1"></i>` +
          d.groups
            .map((g) => {
              const title = g.lessons.map((l) => l.title || l.code).join(" / ");
              const hue =
                Array.from(title).reduce((n, x) => n + x.charCodeAt(0), 0) % 4;
              return `<button data-calendar-day="${days[i]}" data-tone="${hue}" aria-label="${esc(days[i] + " " + title)}" style="grid-area:${g.start}/${i + 2}/${g.end + 1}"><span data-user-content>${esc(title)}</span></button>`;
            })
            .join(""),
      )
      .join("")}
    </div>${groups.some((g) => g.unknown.length) ? `<small>${tr("未确定节次的课程请点日期查看。", "Select a date for classes without confirmed periods.")}</small>` : ""}`;
}

export function agenda(
  model: CalendarState,
  today: string,
  s: BrowserState,
  p: Preferences,
) {
  const { view, selected } = model;
  const monthly = view === "month",
    schedule = view === "schedule",
    en = locale() === "en-US";
  const month = selected.slice(0, 7),
    monday = calendarMove(selected, "Home")!;
  const days = monthly
    ? monthDays(month)
    : Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  while (monthly && days.length > 28 && !days.at(-7)!.startsWith(month))
    days.splice(-7);
  visibleDays = days;
  const status = requestSchedule(days);
  const byDay = rowsFor(days, s, p);
  const rows = byDay.get(selected)!;
  const weekdays = en
    ? ["M", "T", "W", "T", "F", "S", "S"]
    : ["一", "二", "三", "四", "五", "六", "日"];
  const heading = new Date(selected).toLocaleDateString(locale(), {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  const dayNames = new Intl.DateTimeFormat(locale(), {
    timeZone: "UTC",
    weekday: "long",
  });
  const modes = [
    ["week", tr("周历", "Week")],
    ["schedule", tr("周课表", "Classes")],
    ["month", tr("月历", "Month")],
  ];
  const items = days
    .map((day) => {
      const n = byDay.get(day)!.length;
      return `<button class="${monthly && !day.startsWith(month) ? "faded" : ""}" data-calendar-day="${day}" aria-label="${day} · ${tr(n + " 项", n + " items")}" aria-pressed="${day === selected}" ${day === today ? 'aria-current="date"' : ""} aria-controls="calendar-details">
      <time>${dayNumber(day)}</time>${n ? '<i class="event-dot" aria-hidden="true"></i>' : ""}</button>`;
    })
    .join("");
  const needLogin = status === "signed-out";
  const connect = needLogin
    ? `<button class="plan-connect" data-action="account">${icon("user")}<span>${schedule ? tr("用交我办登录，查看整周课表", "Sign in to see all classes") : tr("用交我办接入课表与 Canvas", "Connect classes and Canvas")}</span>${icon("chevron")}</button>`
    : status === "unavailable"
      ? `<div class="plan-hint"><button data-open="https://i.sjtu.edu.cn/">${tr("登录教务", "Sign in to academics")} ↗</button><button data-action="agenda-retry">${tr("重试课表", "Retry classes")}</button></div>`
      : status === "loading"
        ? `<small role="status">${tr("正在读取课表…", "Loading classes…")}</small>`
        : "";
  return `<section class="phone-agenda ${schedule ? "is-schedule" : ""}">
    <header><div><h1>${heading}</h1><small>SJTU · ${esc(t(weekLabel("SJTU", selected)))}</small></div>
      <button data-calendar-step="-1" aria-label="${tr("上一页", "Previous")}">${icon("back")}</button>
      <button data-calendar-today>${tr("今天", "Today")}</button>
      <button data-calendar-step="1" aria-label="${tr("下一页", "Next")}">${icon("forward")}</button>
    </header>
    <md-outlined-segmented-button-set aria-label="${tr("课表与校历", "Calendar and classes")}">${modes.map(([id, label]) => `<md-outlined-segmented-button data-view="${id}" label="${label}" ${id === view ? "selected" : ""}></md-outlined-segmented-button>`).join("")}</md-outlined-segmented-button-set>
    <div class="plan-dates ${monthly ? "monthly" : ""}">
      <div class="plan-weekdays" aria-hidden="true">${weekdays.map((d) => "<span>" + d + "</span>").join("")}</div>
      <div class="plan-days">${items}</div>
      ${schedule && status === "ready" ? timetable(days, selected) : ""}
      ${schedule && status === "break" ? `<p>${tr("本周暂无教学周数据", "No teaching week recorded")}</p>` : ""}
    </div>
    ${schedule ? connect : ""}
    <section id="calendar-details" aria-live="polite"><header><h2>${selected === today ? tr("今天", "Today") : dayLabel(selected)}<small>${dayNames.format(new Date(selected))}</small></h2>
      <button data-action="agenda-add">${icon("plus")}${tr("待办", "Task")}</button></header>
      ${rows.length ? rows.map(row).join("") : `<div class="plan-free">${icon("sun")}${tr("这一天还没有安排", "Nothing scheduled for this day")}</div>`}
    </section>
    ${schedule ? "" : connect}
    <details class="plan-sources"><summary>${tr("日历来源与同步", "Calendars and sync")}</summary>
      <small>GC · ${esc(t(weekLabel("GC", selected)))} · ${tr("上海时间", "Shanghai time")}</small>
      <div><button data-open="${esc(calendarAt(selected)?.source || "https://gc.sjtu.edu.cn/cn/academic-calendar/")}">${tr("学院校历", "GC calendar")} ↗</button>
      <button data-open="https://jwc.sjtu.edu.cn/jxxl/bnxlst.htm">${tr("教务校历", "SJTU calendar")} ↗</button>
      <button data-open="https://www.sjtu.edu.cn/tg/index.html">${tr("调课通知", "Notices")} ↗</button>
      ${p.campus_consent ? `<button data-action="calendar-refresh">${tr("更新校历", "Refresh calendar")}</button><button data-action="canvas-refresh">${tr("同步 Canvas", "Sync Canvas")}</button>` : ""}</div>
    </details></section>`;
}
