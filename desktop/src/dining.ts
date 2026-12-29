import { api } from "./native";
import { escapeHTML as esc, icon } from "./icons";
import { tr } from "./i18n";
import { offHours, type Hall, type Floors, type Rate } from "./study";
import { paintWidget } from "./dashboard-render";
import { paintSources } from "./sync-status";
import { minute, nextRead, failureReason } from "./widget-data";
const details = new Map<
  number,
  { value: Floors; until: number; checked: number; retryAt: number }
>();
let halls: Hall[] = [],
  floors: Floors | undefined,
  selected = 100,
  midnight = nextRead(Date.now(), "daily"),
  checked = 0,
  next = 0,
  serial = 0,
  busy = false,
  hallError = "",
  floorError = "",
  hallExpiry = 0,
  loadingHalls = false;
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
  const error = !!(hallError || floorError);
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
 <div class="meal-meta"><strong>${off ? tr("非用餐时段", "Between meals") : best ? name(best, true) + tr("读数最低", " · lowest reading") : tr("暂无客流数据", "No live readings")}</strong><button class="textbutton" data-meal="refresh">${error ? tr("上次成功", "Last update") : tr("拥挤度", "Occupancy")} · ${clock(checked)} ${icon("reload")}</button></div>
 <div class="meal-halls ${off ? "between" : ""}">${halls.map((h) => `<button data-meal="${h.id}" aria-pressed="${h.id === selected}" title="${esc(name(h))} · ${meter(h.rate, h.isOpen, off)}"><span>${name(h, true)}</span>${off ? (h.isOpen === 1 ? "" : " ×") : `<b>${meter(h.rate, h.isOpen, false)}</b><i style="--fill:${Math.min(100, Math.max(0, Number(h.rate) || 0))}%"></i>`}</button>`).join("")}</div>
 <div class="meal-meta meal-caption"><span>${name(hall, true)} · ${floor ? esc(floor.name) + " · " + tr("昨日", "Yesterday") : tr("楼层信息", "Floors")}</span><button class="textbutton" data-action="dining">${tr("全部楼层", "All floors")} →</button></div>
 ${floor ? chart(floor.yesterday!) : `<div class="meal-fallback">${floors ? floors.subs.map((f) => `<span>${esc(f.name)} · ${meter(f.latest?.rate ?? null, f.isOpen, off)}</span>`).join("") || tr("原站未返回楼层读数", "No floor readings returned") : error ? tr("暂无楼层数据", "No floor data") : tr("读取楼层数据…", "Loading floors…")}</div>`}</div>`;
}
export function diningSources() {
  const floor = details.get(selected);
  paintSources(
    "dining",
    [
      {
        name: tr("交大校园生活", "SJTU Campus Life"),
        updatedAt: checked,
        expiresAt: hallExpiry,
        busy: loadingHalls,
        failed: !!hallError,
        reason: hallError,
      },
      {
        name: tr("楼层", "Floors"),
        updatedAt: floor?.checked,
        expiresAt: floor?.until,
        busy: busy && !loadingHalls,
        failed: !!floorError,
        reason: floorError,
      },
    ],
    tr(
      "百分比为上次读取的食堂拥挤度，折线为昨日同一餐段。用餐时约每 2 分钟刷新，其他时间约每 10 分钟刷新。",
      "Percentages show the last occupancy readings. The chart covers yesterday’s corresponding meal. Refreshes about every 2 minutes at meals and 10 minutes otherwise.",
    ),
  );
}
function paint() {
  diningSources();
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
  // Graphs are labelled “yesterday”. Invalidate every hall, including
  // in-flight requests, when the Shanghai date rolls over.
  if (Date.now() >= midnight) {
    midnight = nextRead(Date.now(), "daily");
    details.clear();
    floors = undefined;
    halls = [];
    serial++;
    checked = hallExpiry = next = 0;
    busy = loadingHalls = false;
    hallError = floorError = "";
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
  loadingHalls = !switching || !halls.length;
  try {
    if (switching) {
      selected = Number(action);
      const cached = details.get(selected);
      floors = cached?.value;
      floorError = "";
      if (cached && cached.retryAt > Date.now()) return;
    }
    paint();
    if (loadingHalls) {
      const v = await api("dining.query");
      if (ticket !== serial || Date.now() >= midnight) return;
      if (
        !Array.isArray(v.result) ||
        !v.result.length ||
        !v.result.every(
          (h: Hall) =>
            Number.isInteger(h?.id) &&
            h.id >= 100 &&
            h.id <= 800 &&
            h.id % 100 === 0,
        )
      )
        throw Error();
      halls = v.result;
      if (!halls.some((h) => h.id === selected)) {
        selected = halls[0].id;
        floors = details.get(selected)?.value;
      }
      checked = v.checked || Date.now();
      hallError = "";
      loadingHalls = false;
      hallExpiry = checked + (offHours(halls) ? 10 : 2) * minute;
      paint();
    }
    const response = await api("dining.query", { id: selected });
    if (ticket !== serial || Date.now() >= midnight) return;
    if (
      !Array.isArray(response.result?.subs) ||
      !response.result.subs.every(
        (floor: Floors["subs"][number]) =>
          floor &&
          typeof floor.name === "string" &&
          (floor.yesterday == null ||
            (Array.isArray(floor.yesterday) &&
              floor.yesterday.every(
                (point) => typeof point?.time === "string",
              ))),
      )
    )
      throw Error();
    floors = response.result;
    floorError = "";
    const interval = (offHours(halls, floors) ? 10 : 2) * minute;
    if (!switching) hallExpiry = checked + interval;
    const floorChecked = response.checked || Date.now();
    const until = floorChecked + interval;
    // An upstream cache may return an old sample. Keep its original age on
    // screen without repeatedly polling it when switching between halls.
    const retryAt = Date.now() + interval;
    details.set(selected, {
      value: response.result,
      until,
      checked: floorChecked,
      retryAt,
    });
    // Switching halls must not postpone the refresh of the overall readings.
    next = switching ? Math.min(retryAt, next) : retryAt;
  } catch (error) {
    if (ticket !== serial) return;
    if (loadingHalls) hallError = failureReason(error);
    else floorError = failureReason(error);
    next = Date.now() + 2 * minute;
  } finally {
    if (ticket === serial) {
      loadingHalls = busy = false;
      paint();
    }
  }
}
