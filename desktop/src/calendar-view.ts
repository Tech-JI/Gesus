import { icon, escapeHTML as html } from "./icons";
import { locale, t as translate, timeFormat, tr } from "./i18n";
import { eventDays, type CanvasEvent } from "./canvas-data";
import { calendarStatus } from "./calendar-update";
import { calendarNotice } from "./calendar-notice";
import { syncLabel } from "./sync-status";
import type { BrowserState } from "./types";
import {
  addDays,
  calendarMove,
  calendarAt,
  calendarEvents,
  mainCampusRule,
  monthDays,
  shiftMonth,
  termAt,
  termNames,
  weekLabel,
} from "./calendar";

export interface CalendarState {
  selected: string;
  view: "month" | "week" | "list" | "schedule";
  filter: string;
  zoom: number;
}

export function stepCalendar(state: CalendarState, step: number) {
  state.selected =
    state.view === "week" || state.view === "schedule"
      ? addDays(state.selected, step * 7)
      : shiftMonth(state.selected.slice(0, 7), step) + "-01";
}

function calendarSourceLabel(connection: BrowserState["canvas"]) {
  const at = connection?.ics_updated_at;
  const busy = connection?.status === "syncing";
  const reason =
    connection?.status === "parse_failed"
      ? tr("无法读取新日历，请重试", "Could not read new calendar. Retry.")
      : connection?.status === "needs_login"
        ? tr("请重新登录", "Sign in again")
        : connection?.status === "offline"
          ? tr("无法连接 Canvas", "Canvas offline")
          : connection?.warnings?.some((w) => /ICS/i.test(w))
            ? tr("订阅刷新不完整", "Incomplete calendar sync")
            : "";
  const expiresAt = at ? at + 300_000 : undefined;
  const label = syncLabel({ updatedAt: at, busy, failed: !!reason, expiresAt });
  const retry = !!(connection?.subscribed || reason);
  return {
    text:
      "Canvas ICS · " +
      [reason, retry || busy ? label : tr("未接入", "Not connected")]
        .filter(Boolean)
        .join(" · "),
    warning: !!reason || (!!expiresAt && expiresAt <= Date.now()),
    busy,
    retry,
  };
}

export function updateCalendarAge(connection: BrowserState["canvas"]) {
  const label = document.querySelector(".calendar-personal-status > span");
  if (!label) return;
  const { text, warning } = calendarSourceLabel(connection);
  if (label.textContent !== text) label.textContent = text;
  label.classList.toggle("warning", warning);
}

function sourceStatus(connection: BrowserState["canvas"], count: number) {
  const { text, busy, retry, warning } = calendarSourceLabel(connection);
  return `<div class="calendar-personal-status" role="status">
    <span class="${warning ? "warning" : ""}">${html(text)}</span>
    <button class="textbutton" ${retry ? 'data-action="canvas-refresh"' : 'data-action="account"'} ${busy ? "disabled" : ""}>${retry ? "刷新个人日历" : "登录后自动接入 →"}</button>
    ${count ? `<span>${tr(count + " 项日程", count + (count === 1 ? " event" : " events"))}</span>` : ""}</div>`;
}

export function calendarView(
  state: CalendarState,
  today: string,
  personal: CanvasEvent[] = [],
  connection?: BrowserState["canvas"],
) {
  const { selected, view, zoom } = state;
  const data = calendarAt(selected);
  const years = data ? `${data.year}–${data.year + 1}` : selected.slice(0, 4);
  const { busy, failed, enabled, cache } = calendarStatus;
  const checked = cache.years[0]?.year === data?.year && cache.checked;
  const status = busy
    ? tr("正在核对校历…", "Checking calendar…")
    : failed
      ? tr("更新失败，保留离线数据", "Update failed · offline copy")
      : !data
        ? tr("暂无该学年数据", "Year unavailable")
        : checked
          ? tr("已核对 · ", "Checked ") + checked
          : tr("离线校历", "Offline calendar");
  const college = `<div class="calendar-source"><span>${years} · ${status}</span><button class="textbutton" data-open="${html(data?.source ?? "https://gc.sjtu.edu.cn/cn/academic-calendar/")}">学院原始校历 ↗</button><button class="textbutton" data-open="https://jwc.sjtu.edu.cn/jxxl/bnxlst.htm">${tr("教务处校历", "SJTU calendar")} ↗</button><button class="textbutton" data-open="https://www.sjtu.edu.cn/tg/index.html">${calendarStatus.noticeFailed ? tr("调课核对失败 · 原文", "Check failed · SJTU notices") : tr("校级通知", "SJTU notices")} ↗</button>${enabled ? `<button class="textbutton" data-action="calendar-refresh" ${busy ? "disabled" : ""}>${tr("刷新院历", "Refresh GC")}</button>` : ""}</div>`;
  const month = selected.slice(0, 7);
  const weekly = view === "week";
  const monday = calendarMove(selected, "Home")!;
  const english = locale() === "en-US";
  const allDay = tr("全天", "All day");
  const courses = [
    ...new Set(
      personal
        .map((event) => event.course)
        .filter((name) => name && name !== "Canvas"),
    ),
  ].sort();
  const filters = [
    ["", tr("全部来源", "All sources")],
    ["gc", tr("学院校历", "GC calendar")],
    ["canvas", "Canvas"],
    ...courses.map((course) => ["course:" + course, "Canvas · " + course]),
  ];
  if (!filters.some(([value]) => value === state.filter)) state.filter = "";
  const filter = state.filter;
  const times = timeFormat("campus");
  // All-day DTEND is exclusive. Expand dates only when drawing a visible day.
  const events = [
    ...(!filter || filter === "gc" ? calendarEvents() : []).map(
      ([from, until, zh, en]) => ({
        from,
        last: addDays(until, -1),
        title: english ? en : zh,
        label: `GC · ${allDay}`,
        url: "",
        personal: false,
        done: false,
      }),
    ),
    ...personal
      .filter(
        (e) =>
          !filter || filter === "canvas" || filter === "course:" + e.course,
      )
      .map((e) => ({
        ...eventDays(e),
        title: e.title,
        label: [
          "Canvas",
          e.course !== "Canvas" && e.course,
          e.all_day ? allDay : times.format(new Date(e.start)),
        ]
          .filter(Boolean)
          .join(" · "),
        url: e.url,
        personal: true,
        done: e.done,
      })),
  ].sort((a, b) => a.from.localeCompare(b.from));
  const dayItems = (day: string, preview = true) => {
    const items = events.filter((e) => e.from <= day && day <= e.last);
    if (preview && (!filter || filter === "gc") && mainCampusRule(day)?.weekday)
      items.unshift({
        from: day,
        last: day,
        title: tr("本部补课", "Main campus make-up"),
        label: "SJTU",
        url: "",
        personal: false,
        done: false,
      });
    return items;
  };
  const eventLabel = (event: (typeof events)[number]) =>
    html(
      event.label +
        " · " +
        event.from +
        (event.last > event.from ? " – " + event.last : ""),
    );
  const empty = (day: string) =>
    filter
      ? tr("当天没有符合筛选的日程。", "No matching events on this day.")
      : !calendarAt(day)
        ? translate("该日期尚未收录学年事件。")
        : tr("当天没有已收录的日程。", "No events in the available calendars.");
  const [year, number] = month.split("-").map(Number);
  const weekpair = `<div class="weekpair">${(["GC", "SJTU"] as const)
    .map((s) => {
      const t = termAt(s, selected);
      const value = t?.teaching
        ? String(t.week).padStart(2, "0")
        : t
          ? translate(termNames[t.name])
          : translate("未收录");
      const label = !t
        ? tr("暂无周次", "Week unavailable")
        : t.teaching
          ? translate(termNames[t.name]) + " · " + translate("教学周")
          : translate("下一阶段") + " " + t.until.slice(5).replace("-", "/");
      return `<div><b class="${t?.teaching ? "" : "term-break"}">${value}</b><span>${s}<small>${label}</small></span></div>`;
    })
    .join("")}</div>`;
  const title = weekly
    ? `${monday} – ${addDays(monday, 6)}`
    : translate(`${year} 年 ${number} 月`);
  const controls = `<div class="calendar-nav"><button data-calendar-step="-1" aria-label="${weekly ? tr("上一周", "Previous week") : translate("上个月")}">${icon("back")}</button><h2>${title}</h2><button data-calendar-step="1" aria-label="${weekly ? tr("下一周", "Next week") : translate("下个月")}">${icon("forward")}</button><button class="tonal" data-calendar-today>今天</button></div>
    <div class="calendar-controls">
      <select id="calendar-view" aria-label="${tr("日历视图", "Calendar view")}">${[
        ["month", tr("月历", "Month")],
        ["week", tr("周历", "Week")],
        ["list", tr("月度列表", "Month list")],
      ]
        .map(
          ([id, name]) =>
            `<option value="${id}" ${view === id ? "selected" : ""}>${name}</option>`,
        )
        .join("")}</select>
      <select id="calendar-filter" aria-label="${tr("来源或课程", "Source or course")}">${filters.map(([id, name]) => `<option data-user-content value="${html(id)}" ${filter === id ? "selected" : ""}>${html(name)}</option>`).join("")}</select>
      <select id="calendar-zoom" aria-label="${tr("日历缩放", "Calendar zoom")}">${[100, 125, 150].map((n) => `<option value="${n}" ${zoom === n ? "selected" : ""}>${n}%</option>`).join("")}</select>
    </div>
    <p class="micro">${tr("上海时间", "Shanghai time")} (UTC+8) · ${weekly ? tr("切周保留星期几", "Changing weeks keeps the weekday") : tr("切月选中 1 日", "Changing months selects day 1")}</p>`;
  const dates = weekly
    ? Array.from({ length: 7 }, (_, i) => addDays(monday, i))
    : monthDays(month);
  const weekday = new Intl.DateTimeFormat(locale(), {
    weekday: "long",
    timeZone: "UTC",
  });
  const grid = () =>
    `<p class="micro" id="calendar-keys">${tr("方向键选择日期，Home / End 跳至周一或周日，Page Up / Page Down 切月。", "Use arrows to choose a date, Home or End for Monday or Sunday, and Page Up or Page Down to change month.")}</p>
    <div class="month-weekdays" aria-hidden="true">${(english ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["一", "二", "三", "四", "五", "六", "日"]).map((d) => `<span>${d}</span>`).join("")}</div><div class="month-grid" role="group" aria-label="${title}" aria-describedby="calendar-keys">${dates
      .map((day) => {
        const items = dayItems(day),
          outside = !day.startsWith(month);
        const names = items.map((e) => html(e.title)).join(" · ");
        const accessible = [
          day,
          weekday.format(new Date(day)),
          ...items.map((e) => html(e.title + " · " + e.label)),
        ].join(" · ");
        return `<button class="month-day ${outside ? "outside" : ""} ${day === today ? "is-today" : ""}" data-calendar-day="${day}" tabindex="${day === selected ? 0 : -1}" ${day === today ? 'aria-current="date"' : ""} aria-controls="calendar-details" aria-pressed="${day === selected}" aria-label="${accessible}" title="${names || translate(weekLabel("GC", day))}"><time datetime="${day}">${Number(day.slice(8))}</time>${items.length ? `<span class="event-dot" aria-hidden="true"></span><small data-user-content>${html(items[0].title)}${items.length > 1 ? ` +${items.length - 1}` : ""}</small>` : ""}</button>`;
      })
      .join("")}</div>`;
  const list = () =>
    dates
      .filter((day) => weekly || day.startsWith(month))
      .map((day) => {
        const items = dayItems(day);
        if (!weekly && !items.length) return "";
        return `<button class="calendar-list-day" data-calendar-day="${day}" ${day === today ? 'aria-current="date"' : ""} aria-controls="calendar-details" aria-pressed="${day === selected}"><time datetime="${day}">${day} · ${weekday.format(new Date(day))}</time>${items.map((e) => `<span data-user-content>${html(e.title)}<small>${eventLabel(e)}</small></span>`).join("") || `<small>${empty(day)}</small>`}</button>`;
      })
      .join("") ||
    `<p class="calendar-empty">${tr("本月没有符合条件的日程。", "No matching events this month.")}</p>`;
  const items = dayItems(selected, false);
  const notice = filter && filter !== "gc" ? "" : calendarNotice(selected);
  const selectedDate = new Date(selected + "T00:00:00Z");
  const dateLabel = selectedDate.toLocaleDateString(locale(), {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
  });
  const selectedEvents = `<section id="calendar-details" class="day-detail" aria-labelledby="calendar-selected-date" aria-live="polite"><div class="calendar-selected-heading"><h3 id="calendar-selected-date">${dateLabel}${selected === today ? " · " + translate("今天") : ""}</h3><span>${selectedDate.toLocaleDateString(locale(), { timeZone: "UTC", weekday: "short" })}</span></div>${notice}${items.length ? items.map((e) => `<div class="day-event ${e.personal ? "canvas-day-event" : ""}"><b data-user-content>${e.url ? `<button data-open="${html(e.url)}">${html(e.title)} ↗</button>` : html(e.title)}</b><small data-user-content>${eventLabel(e)}</small></div>`).join("") : notice ? "" : `<p class="calendar-empty">${empty(selected)}</p>`}</section>`;
  const upcoming = events
    .filter((e) => e.done !== true && e.last >= today)
    .slice(0, 8);
  return `<div class="pagehead"><div class="eyebrow">GC / SJTU · ${years}</div><h1>学院与 Canvas，一张日历。</h1><p>个人作业、课程日程与学院安排放在一起，点选日期查看详情。</p></div><div class="academic-calendar"><section class="panel calendar-month">${controls}${sourceStatus(connection, personal.length)}${college}<div class="calendar-scroll"><div style="zoom:${zoom}%">${view === "month" ? grid() : list()}</div></div></section><aside class="calendar-agenda"><section class="panel"><p class="micro">${translate("所选日期")} ${selected}</p>${weekpair}${selectedEvents}</section><section class="panel upcoming-events"><h2>接下来的安排</h2>${upcoming.length ? upcoming.map((e) => `<button data-calendar-day="${e.from <= today ? today : e.from}"><time>${e.from < today ? "进行中" : e.from === today ? "今天" : e.from.slice(5).replace("-", "/")}</time><span data-user-content>${html(e.title)}<small>${eventLabel(e)}</small></span></button>`).join("") : `<p class="calendar-empty">${tr("没有符合条件的后续日程。", "No matching upcoming events.")}</p>`}</section></aside></div><p class="micro">${tr("双教学周取自院历，按周一计。实际开课、放假和调课以各校通知为准。", "Both week numbers follow GC’s Monday-based calendar. Check each school’s notices for class dates and changes.")} ${checked && !cache.listed ? tr("教务处目录未核对到同学年。", "Matching year unconfirmed in the SJTU index.") : ""}</p>`;
}
