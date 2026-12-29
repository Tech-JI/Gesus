import { api } from "./native";
import { escapeHTML as esc, icon } from "./icons";
import { tr } from "./i18n";
import { offHours, type Hall, type Floors, type Rate } from "./study";
import { paintWidget } from "./dashboard-render";
import { minute, nextRead, objectRows } from "./widget-data";
const details = new Map<number, { value: Floors; until: number }>();
let halls: Hall[] = [],
  floors: Floors | undefined,
  selected = 100,
  checked = 0,
  midnight = nextRead(Date.now(), "daily"),
  next = 0,
  serial = 0,
  busy = false,
  error = false;
const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
  });
function name(h: Hall, short = false) {
  const n = Number(h.id) / 100;
  return n === 8
    ? tr("哈乐", "Ha Le")
    : tr(
        "一二三四五六七"[n - 1] + (short ? "餐" : "餐饮大楼"),
        (short ? "#" : "Canteen ") + n,
      );
}
function meter(rate: number | null, open: number, off: boolean) {
  if (open !== 1) return tr("暂停营业", "Closed");
  if (off) return tr("非用餐时段", "Between meals");
  return rate == null || !Number.isFinite(rate)
    ? tr("暂无读数", "No reading")
    : rate.toFixed(1) + "%";
}
function chart(data: Rate[]) {
  const points = data.filter((p) => p.time && Number.isFinite(p.rate));
  if (!points.length) return "";
  const max = Math.max(...points.map((p) => p.rate), 1);
  const line = points
    .map(
      (p, i) =>
        `${((i * 480) / Math.max(1, points.length - 1)).toFixed(1)},${(58 - (51 * p.rate) / max).toFixed(2)}`,
    )
    .join(" ");
  const peak = points.reduce((a, b) => (a.rate >= b.rate ? a : b));
  return `<div class="meal-plot"><svg viewBox="0 0 480 60" preserveAspectRatio="none" role="img" aria-label="${tr("昨日拥挤度", "Yesterday’s occupancy")}"><path d="M0 12H480 M0 35H480 M0 58H480" stroke="var(--edge)" stroke-dasharray="3 4"/><polygon points="0,60 ${line} 480,60" fill="currentColor" opacity=".13"/><polyline points="${line}" stroke="currentColor" stroke-width="1.7" vector-effect="non-scaling-stroke" stroke-linejoin="round" fill="none"/></svg><small><span>${esc(points[0].time.slice(11, 16))}</span><b>${peak.rate > 0 ? tr("峰值 ", "Peak ") + esc(peak.time.slice(11, 16)) + " · " + peak.rate.toFixed(1) + "%" : tr("昨日无客流记录", "No recorded traffic")}</b><span>${esc(points.at(-1)!.time.slice(11, 16))}</span></small></div>`;
}
export function diningBody(native: boolean) {
  if (!native)
    return `<div class="campus-state">${icon("globe")}${tr("桌面版自动显示闵行食堂实况", "Open Gesus to see live Minhang occupancy")}</div>`;
  if (!halls.length)
    return `<div class="campus-state">${error ? tr("校园生活服务暂不可用", "Dining service unavailable") : `<span class="reading-line"></span>`}${error ? `<button class="textbutton" data-meal="refresh">${tr("重新连接", "Retry")}</button>` : tr("正在获取食堂实况", "Reading dining occupancy")}</div>`;
  const off = offHours(halls, floors);
  const hall = halls.find((h) => h.id === selected) || halls[0];
  const floor =
    floors?.subs.find(
      (f) => f.isOpen === 1 && f.yesterday?.some((p) => p.rate > 0),
    ) || floors?.subs.find((f) => f.yesterday?.length);
  const best = halls
    .filter((h) => h.isOpen === 1 && typeof h.rate === "number")
    .sort((a, b) => Number(a.rate) - Number(b.rate))[0];
  return `<div class="meal">
 <div class="meal-meta"><strong>${off ? tr("非用餐时段", "Between meals") : best ? name(best, true) + tr("当前最空闲", " · quietest") : tr("暂无客流数据", "No live readings")}</strong><button class="textbutton" data-meal="refresh">${error ? tr("上次成功", "Last update") : tr("闵行", "Minhang")} · ${clock(checked)} ${icon("reload")}</button></div>
 <div class="meal-halls ${off ? "between" : ""}">${halls.map((h) => `<button data-meal="${h.id}" aria-pressed="${h.id === selected}" title="${esc(name(h))} · ${meter(h.rate, h.isOpen, off)}"><span>${name(h, true)}</span>${off ? (h.isOpen === 1 ? "" : " ×") : `<b>${meter(h.rate, h.isOpen, false)}</b><i style="--fill:${Math.min(100, Math.max(0, Number(h.rate) || 0))}%"></i>`}</button>`).join("")}</div>
 <div class="meal-meta meal-caption"><span>${name(hall, true)} · ${floor ? esc(floor.name) + " · " + tr("昨日", "Yesterday") : tr("楼层信息", "Floors")}</span><button class="textbutton" data-action="dining">${tr("全部楼层", "All floors")} →</button></div>
 ${floor ? chart(floor.yesterday!) : `<div class="meal-fallback">${floors ? floors.subs.map((f) => `<span>${esc(f.name)} · ${meter(f.latest?.rate ?? null, f.isOpen, off)}</span>`).join("") : error ? tr("暂无楼层数据", "No floor data") : '<span class="reading-line"></span>'}</div>`}</div>`;
}
function paint() {
  const el = document.querySelector("[data-widget=dining] .widget-body");
  if (el) paintWidget(el, diningBody(true));
  const modal = document.querySelector("#dining-result");
  if (!modal || !modal.closest("dialog[open]")) return;
  const off = offHours(halls, floors);
  modal.innerHTML =
    diningBody(true) +
    (floors
      ? `<div class="dining-list">${floors.subs.map((f) => `<div class="dining-floor-row"><b>${esc(f.name)}</b><span>${meter(f.latest?.rate ?? null, f.isOpen, off)}</span></div>`).join("")}</div><p class="micro">${tr("交大校园生活 · 折线为昨日同一供餐时段记录", "SJTU Campus Life · The chart shows yesterday’s corresponding meal")}</p>`
      : "");
}
export function openDining(
  show: (title: string, html: string) => void,
  native: boolean,
) {
  show(
    tr("闵行食堂", "Minhang dining"),
    `<div id="dining-result">${diningBody(native)}</div>`,
  );
  if (native) {
    paint();
    void updateDining();
  }
}
export async function updateDining(action?: string) {
  const switching = !!action && action !== "refresh";
  // Each floor's graph is relative to yesterday in Shanghai. Discard the
  // entire day's graphs, including inactive halls and any late responses.
  if (Date.now() >= midnight) {
    midnight = nextRead(Date.now(), "daily");
    details.clear();
    floors = undefined;
    halls = [];
    serial++;
    next = 0;
    busy = error = false;
    paint();
  }
  if (
    !action &&
    (document.hidden ||
      Date.now() < next ||
      !document.querySelector(
        "[data-widget=dining],dialog[open] #dining-result",
      ))
  )
    return;
  if (busy && (!switching || Number(action) === selected)) return;
  const ticket = ++serial;
  busy = true;
  try {
    if (switching) {
      selected = Number(action);
      const cached = details.get(selected);
      floors = cached?.value;
      error = false;
      paint();
      if (cached && cached.until > Date.now()) return;
    }
    if (!switching || !halls.length) {
      const v = await api("dining.query");
      if (ticket !== serial || Date.now() >= midnight) return;
      if (
        !objectRows(v.result) ||
        !v.result.length ||
        !v.result.every(
          ({ id }: Hall) =>
            Number.isInteger(id) && id >= 100 && id <= 800 && id % 100 === 0,
        ) ||
        !Number.isFinite(v.checked)
      )
        throw Error();
      halls = v.result;
      if (!halls.some((h) => h.id === selected)) {
        selected = halls[0].id;
        floors = details.get(selected)?.value;
      }
      checked = v.checked;
    }
    const { result }: { result: Floors } = await api("dining.query", {
      id: selected,
    });
    if (ticket !== serial || Date.now() >= midnight) return;
    if (
      !objectRows(result?.subs) ||
      !result.subs.every(
        (floor) =>
          floor.yesterday == null ||
          (objectRows(floor.yesterday) &&
            floor.yesterday.every((point) => typeof point.time === "string")),
      )
    )
      throw Error();
    floors = result;
    error = false;
    const until = Date.now() + (offHours(halls, floors) ? 10 : 2) * minute;
    details.set(selected, { value: result, until });
    // Switching halls must not postpone the refresh of the overall readings.
    next = switching ? Math.min(until, next) : until;
  } catch {
    if (ticket !== serial) return;
    error = true;
    next = Date.now() + 2 * minute;
  } finally {
    if (ticket === serial) busy = false;
  }
  paint();
}
