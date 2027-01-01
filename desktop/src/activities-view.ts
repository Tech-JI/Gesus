import { classesOn } from "./study-view";
import {
  recommend,
  initialInterests,
  type Activity,
  type Interests,
} from "./activities";
import { paintSources, type SyncState } from "./sync-status";
import { paintWidget } from "./dashboard-render";
import { WidgetData, minute, objectRows } from "./widget-data";
import { campusSession, canReadCampus } from "./campus-account";
import { api, mobile } from "./native";
import { tr } from "./i18n";
import { escapeHTML as esc } from "./icons";
import type { BrowserState, Preferences } from "./types";
import "./activities.css";
type Report = {
  hours: number;
  count: number;
  records: {
    title: string;
    category: string;
    date: string;
    hours: number | null;
  }[];
  sections: Record<string, number | null>;
};
type Feed = { items: Activity[]; partial: boolean };
let session = "",
  paintAt = 0;
let events = new WidgetData<Feed>(),
  gc = new WidgetData<Feed>(),
  hours = new WidgetData<Report>();
const colors = ["var(--accent)", "#158678", "#c77b39", "#8967c1", "#6886ac"];
function chart(d: Report, full = false) {
  const groups = new Map<string, number>();
  for (const row of d.records)
    if (row.hours != null) {
      const label = row.category || tr("未分类", "Other");
      groups.set(label, (groups.get(label) || 0) + row.hours);
    }
  const sorted = [...groups].sort((a, b) => b[1] - a[1]);
  return `<div class="labor-graph"><div><strong>${d.hours}</strong> ${tr("劳动学时", "labor hours")}<small>${esc(String(d.count ?? d.records.length))} ${tr("条记录", "records")}</small></div>
 <div class="hours-bar" role="img" aria-label="${esc(sorted.map(([k, n]) => k + " " + n).join(", "))}">${sorted.map(([k, n], i) => `<i style="background:${colors[i % colors.length]};width:${d.hours ? Math.min(100, (n * 100) / d.hours) : 0}%" title="${esc(k)} · ${n}"></i>`).join("")}</div>
 ${full ? `<div class="hours-key">${sorted.map(([k, n], i) => `<span><i style="background:${colors[i % colors.length]}"></i>${esc(k)} <b>${n}</b></span>`).join("")}</div>` : ""}</div>`;
}
function transcript(d: Report) {
  const labels: Record<string, string> = {
    lectures: tr("讲坛讲座", "Lectures"),
    culture: tr("文体活动", "Arts and sports"),
    volunteer: tr("志愿公益", "Volunteering"),
    practice: tr("社会实践", "Field work"),
    scholarships: tr("奖学金", "Scholarships"),
    awards: tr("科创奖励", "Innovation awards"),
  };
  return `<section class="activity-report">${chart(d, true)}
 <div class="activity-stats">${Object.entries(labels)
   .map(
     ([k, label]) =>
       `<div>${label}<b>${esc(String(d.sections?.[k] ?? "—"))}</b></div>`,
   )
   .join("")}</div>
 <h3>${tr("劳动教育明细", "Labor education")}</h3>
 ${d.records.map((row) => `<article data-user-content><span>${esc(row.title)}<small>${esc(row.category)} · ${esc(row.date?.slice(0, 10))}</small></span><b>${row.hours ?? "—"}</b></article>`).join("")}
 <button class="textbutton" data-open="https://dektcjd.sjtu.edu.cn/">${tr("打开完整成绩单", "Open full transcript")} ↗</button></section>`;
}
const button = (action: string, title: string) =>
  `<button class="textbutton" data-action="activity-${action}">${title}</button>`;
function dates(v?: string | null) {
  if (!v) return "—";
  if (/(Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)))
    v = new Date(Date.parse(v) + 8 * 3600000).toISOString();
  return esc(v.slice(5, 16).replace("T", " "));
}
function rows(p: Interests, full = false) {
  const feed = events.value;
  if (!feed && !gc.value)
    return events.busy || gc.busy
      ? tr("读取近期活动…", "Loading events…")
      : tr("活动暂不可用", "Events unavailable");
  const list = recommend(
    [...(feed?.items ?? []), ...(gc.value?.items ?? [])],
    p,
    Date.now(),
    classesOn,
  );
  const statuses = [
    ["SJTU", events],
    ["GC", gc],
  ] as const;
  const degraded = statuses
    .map(([label, store]) =>
      store.failed
        ? label +
          (store.value
            ? tr(" · 上次结果", " · cached")
            : tr(" · 暂不可用", " · unavailable"))
        : store.value?.partial
          ? label + tr(" · 部分结果", " · partial")
          : "",
    )
    .filter(Boolean);
  const times: Record<string, string> = {
    conflict: tr("课表冲突", "Clash"),
    close: tr("赶场", "Tight gap"),
    unknown: tr("核对时间或加载课表", "Check time or load schedule"),
    free: tr("无冲突", "No clash"),
  };
  return `<div class="activity-list">${
    (full ? list : list.slice(0, 8))
      .map((a) => {
        const label =
          a.state === "closed"
            ? tr("已截止", "Closed")
            : a.state === "soon"
              ? dates(a.window[0]) + tr(" 开放", " opens")
              : a.state === "full"
                ? tr("已满", "Full")
                : a.state === "open"
                  ? a.remaining == null
                    ? tr("可报名", "Open")
                    : tr("余 ", "Left ") + a.remaining
                  : tr("查看详情", "Details");
        return `<button data-open="${a.url}" title="${esc(a.name)}"><time>${dates(a.time?.[0])}</time><span data-user-content><b>${esc(a.name)}</b><small>${a.source === "gc" ? "GC" : "SJTU"} · ${a.timing ? `<strong class="${a.timing}">${times[a.timing]}</strong> · ` : ""}${esc([a.place, a.sponsor].filter(Boolean).join(" · "))}</small>
 ${full ? `<small>${tr("报名", "Signup")} ${dates(a.window?.[0])} – ${dates(a.window?.[1])}${a.matches.length ? " · " + tr("匹配 ", "Matched ") + esc(a.matches.join(" / ")) : ""}</small>` : ""}</span><em class="${a.state}">${label}</em></button>`;
      })
      .join("") ||
    `<p class="micro">${tr("近期无匹配活动，试试放宽筛选条件。", "No matches. Try broader preferences.")}</p>`
  }</div>${degraded.length ? `<small>${degraded.join(" / ")}</small>` : ""}`;
}
// GC events are public. A signed-out session must not retain grades or SJTU events.
function activitySession(s: BrowserState) {
  if (!s.native || s.private || !s.prefs.campus_consent || s.auth?.login_open)
    return "";
  return campusSession(s) || "public";
}
export function activityBody(s: BrowserState, p: Preferences) {
  if (!session || session !== activitySession(s))
    return `<div class="campus-state">${tr("近期活动与劳动教育成绩", "Events and labor education")}${s.native ? button("login", tr("登录 jAccount", "Sign in")) : tr(" · 桌面版", " · Desktop app")}</div>`;
  const report = hours.value;
  return `<section class="activity-card">${!canReadCampus(s) ? button("login", tr("登录查看校级活动与学时", "Sign in for SJTU events and hours")) : report ? `<button data-action="activity-report">${chart(report)}<span>${tr("成绩单", "Transcript")} →</span></button>` : `<small>${hours.busy ? tr("读取劳动学时…", "Loading hours…") : tr("成绩单暂不可用", "Transcript unavailable")}</small>`}
 ${rows(p.activity_filters)}<div class="activity-actions">${mobile ? `<button class="textbutton" data-open="https://activity.sjtu.edu.cn/">${tr("校级活动", "SJTU events")} ↗</button>` : ""}${button("list", mobile ? tr("学院活动", "GC events") : tr("近期活动", "Browse events") + " ↗")}${events.failed || hours.failed ? button("login", tr("重新登录", "Sign in")) : ""}${button("refresh", gc.busy || events.busy || hours.busy ? tr("更新中…", "Loading…") : tr("刷新", "Refresh"))}</div></section>`;
}
type Host = {
  state: () => BrowserState;
  prefs: () => Preferences;
  show: (title: string, body: string) => void;
  save: () => void;
  login: () => Promise<void>;
};
let host: Host;
export function activitySources() {
  const sources: (SyncState & { name: string })[] = [
    { name: tr("GC 活动", "GC events"), ...gc, partial: gc.value?.partial },
  ];
  if (canReadCampus(host.state())) {
    if (!mobile)
      sources.unshift({
        name: tr("交大活动", "SJTU events"),
        ...events,
        partial: events.value?.partial,
      });
    sources.push({ name: tr("二课成绩单", "Transcript"), ...hours });
  }
  paintSources(
    "activities",
    sources,
    mobile
      ? tr(
          "GC 活动每 15 分钟刷新，二课成绩单每日更新。校级活动与报名请到原站查看。",
          "GC events refresh every 15 minutes and transcripts daily. Visit the SJTU site to browse and register.",
        )
      : tr(
          "交大与 GC 活动列表每 15 分钟刷新。劳动学时为二课成绩单每日总览中的官方合计，分布按记录分类，报名请到原站。",
          "SJTU and GC events refresh every 15 minutes. The daily transcript supplies total labor hours. Categories sum individual records. Register on the official site.",
        ),
    activitySession(host.state()) ? "" : tr("请登录", "Sign in"),
  );
}
function paint() {
  activitySources();
  const body = document.querySelector<HTMLElement>(
    '[data-widget="activities"] .widget-body',
  );
  if (body) paintWidget(body, activityBody(host.state(), host.prefs()));
}
export function syncActivity(force = false) {
  const s = host.state(),
    key = activitySession(s);
  if (key !== session) {
    session = key;
    events = new WidgetData<Feed>();
    gc = new WidgetData<Feed>();
    hours = new WidgetData<Report>();
    paintAt = 0;
    document
      .querySelector<HTMLDialogElement>(
        "dialog[open]:has(.activity-report,.activity-browse)",
      )
      ?.close();
    paint();
  }
  if (
    !key ||
    document.hidden ||
    !document.querySelector('[data-widget="activities"]')
  )
    return;
  const current = events;
  const read = async (service: string) => {
    const { result, checked } = await api("campus.query", { service, force });
    if (service !== "second_class") {
      if (
        !objectRows(result?.items) ||
        !result.items.every(
          (row: Activity) =>
            (Number.isSafeInteger(row.id) ||
              (typeof row.id === "string" && /^[1-9]\d{0,29}$/.test(row.id))) &&
            typeof row.name === "string" &&
            row.name.trim(),
        )
      )
        throw Error("Invalid events");
    } else if (
      !Number.isFinite(result?.hours) ||
      !objectRows(result.records) ||
      !result.records.every(
        (row: Report["records"][number]) =>
          (row.hours == null || Number.isFinite(row.hours)) &&
          (row.date == null || typeof row.date === "string"),
      )
    )
      throw Error("Invalid transcript");
    return { result, checked };
  };
  const tasks = [gc.load(() => read("gc_events"), 15 * minute, force)];
  if (canReadCampus(s)) {
    if (!mobile)
      tasks.push(events.load(() => read("activities"), 15 * minute, force));
    tasks.push(hours.load(() => read("second_class"), "daily", force));
  }
  if (!tasks.some(Boolean)) {
    if (Date.now() >= paintAt && (events.value || gc.value)) {
      paintAt = Date.now() + minute;
      paint();
    }
    return;
  }
  paint();
  for (const task of tasks)
    void task?.then(() => {
      if (current !== events || key !== activitySession(host.state())) return;
      paintAt = Date.now() + minute;
      paint();
    });
}
export function installActivity(options: Host) {
  host = options;
  window.addEventListener("gesus:schedule", paint);
  document.addEventListener("click", (e) => {
    const action = (e.target as Element).closest<HTMLElement>("[data-action]")
      ?.dataset.action;
    if (!action?.startsWith("activity-")) return;
    const p = host.prefs().activity_filters;
    if (action === "activity-report" && hours.value)
      host.show(
        tr("第二课堂成绩单", "Second classroom transcript"),
        transcript(hours.value),
      );
    if (action === "activity-login") void host.login();
    if (action === "activity-refresh") syncActivity(true);
    if (action === "activity-list")
      host.show(
        tr("近期活动", "Recent activities"),
        `<section class="activity-browse">${button("settings", tr("筛选偏好", "Preferences"))}<button class="textbutton" data-open="https://activity.sjtu.edu.cn/">${tr("全部活动", "All events")} ↗</button><button class="textbutton" data-open="https://events.gc.sjtu.edu.cn/">GC ↗</button>${rows(p, true)}</section>`,
      );
    if (action === "activity-settings") {
      host.show(
        tr("第二课堂偏好", "Activity preferences"),
        `<form id="activity-settings">
 <label>${tr("兴趣关键词 · 逗号分隔", "Interests · comma separated")}<input name="include" maxlength="250" value="${esc(p.include)}" placeholder="${tr("音乐，科创，讲座", "Music, workshops")}"></label>
 <label>${tr("排除关键词", "Exclude")}<input name="exclude" maxlength="250" value="${esc(p.exclude)}"></label>
 <label>${tr("活动时间", "Upcoming")}<select name="days">${[7, 14, 30, 90].map((d) => `<option value="${d}" ${d === p.days ? "selected" : ""}>${d} ${tr("天", "days")}</option>`).join("")}</select></label>
 <label><input type="checkbox" name="strict" ${p.strict ? "checked" : ""}> ${tr("只看兴趣匹配", "Only matching events")}</label><label><input type="checkbox" name="open" ${p.open ? "checked" : ""}> ${tr("仅显示当前可报名", "Open for registration now")}</label>
 <label>${tr("课表冲突", "Class conflicts")}<select name="conflict"><option value="warn">${tr("提示并保留", "Flag and keep")}</option><option value="hide" ${p.conflict === "hide" ? "selected" : ""}>${tr("隐藏冲突活动", "Hide clashes")}</option><option value="off" ${p.conflict === "off" ? "selected" : ""}>${tr("关闭提示", "Off")}</option></select></label>
 <small>${tr("按已加载的课表比对，间隔不足 15 分钟提示赶场。时间不明的活动始终保留。", "Uses loaded classes. Gaps under 15 min are flagged. Uncertain matches stay visible.")}</small>
 <p class="micro">${tr("优先展示标题、主办方和地点匹配的活动，再按报名状态、截止日期和活动时间排序。仅保存在本机。", "Matches in title, host or venue rank first, followed by availability, deadlines and date. Saved locally.")}</p>
 <div><button class="filled">${tr("保存", "Save")}</button> <button type="button" class="textbutton" id="activity-reset">${tr("恢复默认", "Reset")}</button></div></form>`,
      );
      const form =
        document.querySelector<HTMLFormElement>("#activity-settings")!;
      const apply = (v: Interests) => {
        host.prefs().activity_filters = v;
        host.save();
        document.querySelector("dialog")?.close();
        paint();
      };
      form.onsubmit = (e) => {
        e.preventDefault();
        const data = new FormData(form);
        apply({
          include: String(data.get("include")).trim(),
          exclude: String(data.get("exclude")).trim(),
          conflict: data.get("conflict") as Interests["conflict"],
          strict: data.has("strict"),
          open: data.has("open"),
          days: Number(data.get("days")),
        });
      };
      form.querySelector<HTMLButtonElement>("#activity-reset")!.onclick = () =>
        apply({ ...initialInterests });
    }
  });
}
