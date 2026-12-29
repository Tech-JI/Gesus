import { locale, t as translate } from "./i18n";
import { escapeHTML as esc } from "./icons";
import {
  termAt,
  calendarAt,
  terms,
  termNames,
  upcomingEvents,
  addDays,
  weekLabel,
} from "./calendar";
import { eventDays, type CanvasEvent } from "./canvas-data";
export function teachingWeeks(day: string) {
  const bundled = calendarAt(day)?.terms === terms;
  return `<div class="teaching-weeks">${(["GC", "SJTU"] as const)
    .map((s) => {
      const t = termAt(s, day);
      if (!t)
        return `<div class="teaching-row"><strong>${s}</strong><span>暂无本学年数据</span></div>`;
      return `<div class="teaching-row"><strong>${s}</strong><span>${termNames[t.name]}</span><div class="teaching-track" role="img" aria-label="${s} ${translate(weekLabel(s, day))}">${Array.from({ length: Math.max(1, t.count) }, (_, i) => `<i class="${i < t.week ? "is-filled" : ""}"></i>`).join("")}</div><b>${t.teaching ? "第 " + t.week + " 周" : "至 " + addDays(t.until, -1).slice(5).replace("-", "/")}</b></div>`;
    })
    .join(
      "",
    )}</div><button class="textbutton section-link" data-route="calendar">查看完整日历 →${bundled ? `<span class="widget-marker">${locale() === "en-US" ? "Offline calendar" : "内置校历"} · 2026-12-11</span>` : ""}</button>`;
}
export function upcomingView(day: string, personal: CanvasEvent[]) {
  const list = [
    ...upcomingEvents(day).map((e) => ({
      day: e[0],
      title: locale() === "en-US" ? e[3] : e[2],
      url: "",
      source: translate("学院"),
    })),
    ...personal
      .filter((event) => event.done !== true)
      .map((event) => ({ ...event, ...eventDays(event) }))
      .filter((e) => e.last >= day)
      .map((e) => ({
        day: e.from,
        title: e.title,
        url: e.url,
        source: "Canvas",
      })),
  ]
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(0, 12);
  return `<div class="upcoming-list">${
    list
      .map((e) => {
        const days = Math.round(
          (Date.parse(e.day) - Date.parse(day)) / 86400000,
        );
        return `<button title="${esc(e.title)}" ${e.url ? `data-open="${esc(e.url)}"` : `data-event-day="${esc(e.day < day ? day : e.day)}"`}><time>${e.day.slice(5).replace("-", "/")}</time><span data-user-content>${esc(e.title)}<small>${e.source}</small></span><b>${days > 0 ? days + " 天后" : days === 0 ? "今天" : "进行中"}</b></button>`;
      })
      .join("") || '<p class="micro">暂时没有近期安排</p>'
  }</div><button class="textbutton section-link" data-route="calendar">全部日程 →</button>`;
}
