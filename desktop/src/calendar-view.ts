import { icon } from "./icons";
import { locale } from "./i18n";
import { eventOnDay, type CanvasEvent } from "./canvas-data";
import type { BrowserState } from "./types";
const html = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
import {
  addDays,
  calendarSource,
  end,
  eventsOn,
  monthDays,
  termAt,
  termNames,
  upcomingEvents,
  weekLabel,
} from "./calendar";

export function calendarView(
  month: string,
  selected: string,
  today: string,
  compact = false,
  personal: CanvasEvent[] = [],
  connection?: BrowserState["canvas"],
) {
  const dayItems = (day: string) => [
    ...eventsOn(day).map((e) => ({
      title: locale() === "en-US" ? e[3] : e[2],
      label: eventRange(e[0], e[1]),
      url: "",
      personal: false,
    })),
    ...personal
      .filter((e) => eventOnDay(e, day))
      .map((e) => ({
        title: e.title,
        label: e.all_day
          ? "Canvas · 全天"
          : "Canvas · " +
            new Date(e.start).toLocaleString(locale(), {
              timeZone: "Asia/Shanghai",
              month: "numeric",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            }),
        url: e.url,
        personal: true,
      })),
  ];
  const [year, number] = month.split("-").map(Number);
  const weekpair = `<div class="weekpair">${(["GC", "SJTU"] as const)
    .map((s) => {
      const t = termAt(s, selected);
      return `<div><b class="${t?.teaching ? "" : "term-break"}">${t?.teaching ? String(t.week).padStart(2, "0") : t ? termNames[t.name] : "未收录"}</b><span>${s}<small>${t?.teaching ? `${termNames[t.name]} · 教学周` : t ? `下一阶段 ${t.until.slice(5).replace("-", "/")}` : "仅收录 2026–2027 学年"}</small></span></div>`;
    })
    .join("")}</div>`;
  const grid = `<div class="calendar-nav"><button data-calendar-step="-1" aria-label="上个月">${icon("back")}</button><h2>${year} 年 ${number} 月</h2><button data-calendar-step="1" aria-label="下个月">${icon("forward")}</button><button class="tonal" data-calendar-today>今天</button></div><div class="month-weekdays">${(locale() === "en-US" ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["一", "二", "三", "四", "五", "六", "日"]).map((d) => `<span>${d}</span>`).join("")}</div><div class="month-grid" aria-label="${year}年${number}月日期">${monthDays(
    month,
  )
    .map((day) => {
      const items = dayItems(day),
        outside = !day.startsWith(month);
      return `<button class="month-day ${outside ? "outside" : ""} ${day === today ? "is-today" : ""}" data-calendar-day="${day}" aria-pressed="${day === selected}" aria-label="${day}${items.length ? "，" + items.map((e) => html(e.title)).join("，") : ""}" title="${items.map((e) => html(e.title)).join("；") || weekLabel("GC", day)}"><time datetime="${day}">${Number(day.slice(8))}</time>${items.length ? `<span class="event-dot" aria-hidden="true"></span>${compact ? "" : `<small>${html(items[0].title)}${items.length > 1 ? ` +${items.length - 1}` : ""}</small>`}` : ""}</button>`;
    })
    .join("")}</div>`;
  const items = dayItems(selected);
  const selectedEvents = `<section class="day-detail" aria-live="polite"><div class="calendar-selected-heading"><h3>${selected.slice(5).replace("-", " 月 ")} 日${selected === today ? " · 今天" : ""}</h3><span>${["周日", "周一", "周二", "周三", "周四", "周五", "周六"][new Date(selected + "T00:00:00Z").getUTCDay()]}</span></div>${items.length ? items.map((e) => `<div class="day-event ${e.personal ? "canvas-day-event" : ""}"><b>${e.url ? `<button data-open="${html(e.url)}">${html(e.title)} ↗</button>` : html(e.title)}</b><small>${html(e.label)}</small></div>`).join("") : `<p class="calendar-empty">${selected < "2026-09-13" || selected >= end ? "该日期尚未收录学年事件。" : "校历当天没有特别安排。"}</p>`}</section>`;
  const source = `<div class="calendar-personal-status"><span>● 学院校历</span><span>${connection?.subscribed ? "● Canvas ICS 已订阅" : "○ Canvas ICS 未接入"}${personal.length ? " · " + personal.length + " 项日程" : ""}</span><button class="textbutton" ${connection?.subscribed ? 'data-action="canvas-refresh"' : 'data-action="account"'}>${connection?.subscribed ? "刷新个人日历" : "登录后自动接入 →"}</button></div><div class="calendar-source"><span>2026–2027 学年 · 离线校历</span><button class="textbutton" data-open="${calendarSource}">学院原始校历 ↗</button></div>`;
  if (compact)
    return `${weekpair}${grid}${selectedEvents}<button class="textbutton calendar-expand" data-route="calendar">打开完整校历 →</button>${source}`;
  const upcoming = [
    ...upcomingEvents(today).map((e) => ({
      from: e[0],
      title: locale() === "en-US" ? e[3] : e[2],
      label: eventRange(e[0], e[1]),
    })),
    ...personal
      .filter(
        (e) =>
          e.done !== true &&
          (e.all_day ? e.end.slice(0, 10) > today : e.end >= today),
      )
      .map((e) => ({
        from: e.all_day
          ? e.start.slice(0, 10)
          : new Date(e.start).toLocaleDateString("sv-SE", {
              timeZone: "Asia/Shanghai",
            }),
        title: e.title,
        label:
          "Canvas · " +
          (e.all_day
            ? "全天"
            : new Date(e.start).toLocaleString(locale(), {
                timeZone: "Asia/Shanghai",
              })),
      })),
  ]
    .sort((a, b) => a.from.localeCompare(b.from))
    .slice(0, 8);
  return `<div class="pagehead"><div class="eyebrow">GC / SJTU · 2026–2027</div><h1>学院与 Canvas，一张日历。</h1><p>个人作业、课程日程与学院安排放在一起，点选日期查看详情。</p></div><div class="academic-calendar"><section class="panel calendar-month">${grid}${source}</section><aside class="calendar-agenda"><section class="panel"><p class="micro">所选日期 ${selected}</p>${weekpair}${selectedEvents}</section><section class="panel upcoming-events"><h2>接下来的安排</h2>${upcoming.length ? upcoming.map((e) => `<button data-calendar-day="${e.from <= today ? today : e.from}"><time>${e.from <= today ? "进行中" : e.from.slice(5).replace("-", "/")}</time><span>${html(e.title)}<small>${html(e.label)}</small></span></button>`).join("") : `<p class="calendar-empty">本学年已无后续事件。</p>`}</section></aside></div><p class="micro">教学周按学院校历的周一计算；假期直接显示假期名称。原始校历更新于 2026-12-11，调整安排以学院通知为准。</p>`;
}
function eventRange(from: string, until: string) {
  const last = addDays(until, -1);
  return from === last ? from : `${from} 至 ${last}`;
}
