import { lessonLabel, lessonSource, periodBounds } from "./lesson-time";
import { campusSession, canReadCampus } from "./campus-account";
import { calendarNotice } from "./calendar-notice";
import { paintSources, syncLabel } from "./sync-status";
import { paintWidget } from "./dashboard-render";
import { WidgetData } from "./widget-data";
import { api } from "./native";
import { locale, tr } from "./i18n";
import { escapeHTML as esc, icon } from "./icons";
import { addDays, shanghaiDay, termAt, teachingWeekStart } from "./calendar";
import {
  audit,
  overlaps,
  semester,
  weekSet,
  type Course,
  type ClassSlot,
  type Transcript,
} from "./study";
import type { BrowserState } from "./types";
const unit = () => tr("学分", "credits");
const days = () =>
  locale() === "en-US"
    ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    : [..."一二三四五六日"];
const today = () => shanghaiDay(new Date());
const weekday = () => ((new Date(today()).getUTCDay() + 6) % 7) + 1;
const label = (i: number) => tr("周", "") + days()[i - 1];
const weekdayName = (i: number) =>
  tr(
    "星期" + "一二三四五六日"[i - 1],
    [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ][i - 1],
  );
const nowTerm = () => semester(today());
function currentWeek() {
  const current = termAt(nowTerm().term === 16 ? "GC" : "SJTU", today());
  return current?.teaching ? current.week : undefined;
}
function weekStart() {
  if (!pinnedTerm && !currentWeek()) return;
  return teachingWeekStart(term.year, term.term, week);
}
let listOnly = false,
  weekZoom = 100;

const cmp = (a: ClassSlot, b: ClassSlot) =>
  Number(a.day) - Number(b.day) || parseInt(a.period) - parseInt(b.period);
const chip = (cmd: string, text: string, extra = "") =>
  `<button type="button" class="textbutton" data-study="${cmd}" ${extra}>${text}</button>`;
type Options = {
  state: () => BrowserState;
  resetPlanner: () => void;
  show: (title: string, html: string) => void;
  login: () => Promise<void>;
};
let options: Options;
type ReportGroup = {
  name: string;
  required: number | null;
  counted: number;
  issues: string[];
  courses: (Course & { grade: string })[];
  sufficient: boolean;
};
type Report = { groups: ReportGroup[]; gpa?: string; updated?: string };
type Registration = {
  windows: { title: string; start: string; end: string }[];
  courses: (Course & { term: string; room: string })[];
};
let gc: Report | undefined,
  log: Registration | undefined,
  logSeq = 0;
let transcript: Transcript | undefined, slots: ClassSlot[] | undefined;
let selected = weekday(),
  term = nowTerm(),
  week = currentWeek() || 1;
let session = "",
  lastDay = today(),
  pinnedTerm = false;
const key = () => term.year + "-" + term.term;
const tag = () =>
  term.year +
  " · " +
  (term.term === 3
    ? tr("秋季", "Fall")
    : term.term === 12
      ? tr("春季", "Spring")
      : tr("夏季", "Summer"));
type Service = "degree" | "schedule";
const terms = new Map<string, WidgetData<ClassSlot[]>>();
let grades = new WidgetData<Transcript>(),
  progress = new WidgetData<Report>();
function timetable() {
  const k = key();
  if (!terms.has(k)) terms.set(k, new WidgetData<ClassSlot[]>());
  return terms.get(k)!;
}
function failed(id: Service) {
  return id === "schedule"
    ? timetable().failed
    : grades.failed || progress.failed;
}
function selectTerm() {
  slots = timetable().value;
  paint("schedule");
  refreshStudy("schedule");
}
function weekRows() {
  return (slots || [])
    .filter((x) => !x.weeks || weekSet(x.weeks).has(week))
    .sort(cmp);
}
function signed() {
  return canReadCampus(options.state());
}
function status(id: Service) {
  const login = chip("login", tr("登录 jAccount", "Sign in to jAccount"));
  if (!signed())
    return options.state().native
      ? login
      : tr("桌面版连接交大教务", "SJTU sync in desktop app");
  return failed(id)
    ? tr("教务读取失败 ", "Sync failed ") +
        chip("retry-" + id, tr("重试", "Retry")) +
        login
    : tr("正在读取交大教务…", "Reading student portal…");
}
function meter(current: number, total: number) {
  const percent = total === 0 ? 100 : total > 0 ? (100 * current) / total : 0;
  return `<div class="credit-meter"><i style="width:${Math.max(0, Math.min(100, percent))}%"></i></div>`;
}
function summary(t: Transcript) {
  const a = audit(t);
  return `<div class="credit-total"><div><strong>${a.total}</strong>${a.required ? " / " + a.required : ""} ${unit()}</div><span>${a.required ? tr("估计还差 ", "Est. remaining ") + Math.max(0, a.required - a.total) : tr("暂无培养计划", "Plan unavailable")}</span></div>${a.required ? meter(a.total, a.required) : ""}`;
}
let showGrades = false;
function gradeToggle(target: string) {
  return chip(
    "toggle-grades",
    showGrades ? tr("隐藏成绩", "Hide grades") : tr("显示成绩", "Show grades"),
    `data-target="${target}" aria-pressed="${showGrades}"`,
  );
}
function degree() {
  if (gc) {
    const counted = gc.groups.filter((g) => g.required != null);
    return `<div class="credit-widget">${gcTotal(gc)}
   <div class="credit-groups">${counted.map((g) => `<div><span title="${esc(g.name)}">${esc(g.name)}</span>${meter(g.counted, g.required!)}<b>${g.counted} / ${g.required}</b></div>`).join("")}</div>
   <div class="study-line"><span>MyDegree · ${progress.failed ? tr("上次数据", "Cached") : tr("已获与在修", "Earned + in progress")}</span>${gradeToggle("card")}${chip("report", tr("查看明细", "Details") + " →")}</div></div>`;
  }
  if (!transcript)
    return `<div class="campus-state">${icon("calendar")}${status("degree")}</div>`;
  const a = audit(transcript);
  return `<div class="credit-widget">${summary(transcript)}<div class="credit-groups">${
    a.groups
      .filter((g) => g.courses?.length)
      .sort((a, b) => b.credits - a.credits)
      .map(
        (g) =>
          `<div><span>${esc(g.name)}</span>${meter(g.credits, Number(g.required))}<b>${g.credits} / ${esc(g.required)}</b></div>`,
      )
      .join("") ||
    transcript.grades
      .map(
        (g) =>
          `<div><span>${esc(g.title)}</span><b>${showGrades ? esc(g.grade) : "•••"}</b></div>`,
      )
      .join("")
  }</div><div class="study-line">${tr("教务估算 · 按课程号匹配", "SJTU estimate · by code")}${gradeToggle("card")}${chip("report", tr("查看明细", "Details") + " →")}</div></div>`;
}
function groupMet(g: ReportGroup) {
  return g.sufficient || (g.required === 0 && g.counted === 0);
}
function gcTotal(d: Report) {
  const groups = d.groups.filter((g) => g.required != null);
  return `<div class="credit-total"><div><strong>${groups.filter(groupMet).length}</strong> / ${groups.length} ${tr("分类达标", "groups met")}</div><span>${showGrades && d.gpa ? "GPA " + esc(d.gpa) : ""}</span></div>`;
}
function issue(raw: string) {
  const pair = raw.match(
    /Only (\d+) out of at least (\d+) courses have been chosen among (.+)/i,
  );
  const list =
    pair?.[3] || raw.match(/following courses are not selected:\s*(.*)/i)?.[1];
  if (!list) return `<p>${esc(raw)}</p>`;
  const title = pair
    ? tr(
        `选修组合 · 已选 ${pair[1]}，至少需要 ${pair[2]} 门`,
        `Choose at least ${pair[2]} · ${pair[1]} selected`,
      )
    : tr("未选课程", "Missing courses");
  const codes = list
    .replace(/\.$/, "")
    .split(/,\s*/)
    .map((x) => `<code>${esc(x)}</code>`)
    .join("");
  return `<details class="course-options" ${list.length < 150 ? "open" : ""}><summary>${title}</summary>${codes}</details>`;
}
function gcReport(d: Report) {
  options.show(
    "GC MyDegree",
    `<div class="credit-report">${gcTotal(d)}${gradeToggle("gc")}<p class="micro">${tr("分类进度含在修和已获学分，达到学分数仍可能缺少必修课。展开查看具体要求。", "Figures include in-progress credits. Expand a category for unmet rules, including required courses.")} · ${esc(d.updated)}</p>
 <div class="study-line">${chip("retry-degree", tr("重新同步", "Refresh"))}${transcript ? chip("sjtu", tr("交大成绩与培养计划", "SJTU transcript and plan")) : ""}<button class="textbutton" data-open="https://degree.gc.sjtu.edu.cn/student/my_report">${tr("查看原始报告", "Original report")} ↗</button></div>
 ${d.groups
   .map(
     (
       g,
       i,
     ) => `<details ${i === 0 ? "open" : ""}><summary>${esc(g.name)} <span>${g.required === null ? "" : g.counted + " / " + g.required + " · " + (groupMet(g) ? tr("达标", "Met") : g.required > g.counted ? tr("差 ", "Need ") + Number((g.required - g.counted).toFixed(2)) : tr("仍有条件", "Check rules"))}</span></summary>
 ${g.required !== null ? meter(g.counted, g.required) : ""}
 ${g.courses.map((c) => `<div class="course-line"><code>${esc(c.code)}</code><span>${esc(c.title)}</span><small>${esc(c.credits)} ${unit()}</small><b>${showGrades ? esc(c.grade) || "—" : "•••"}</b></div>`).join("")}
 <div class="credit-rules">${g.issues
   .filter(
     (x) =>
       !/^Category requirement is /i.test(x) || g.counted >= Number(g.required),
   )
   .map(issue)
   .join("")}</div></details>`,
   )
   .join("")}</div>`,
  );
}
function report(sjtu = false) {
  if (gc && !sjtu) return gcReport(gc);
  if (!transcript) return;
  const a = audit(transcript);
  const row = (x: Course, value: string) =>
    `<div class="course-line" data-user-content><code>${esc(x.code)}</code><span>${esc(x.title)}</span><small>${esc(x.credits)} ${unit()}</small><b>${esc(value)}</b></div>`;
  options.show(
    tr("学分与课程", "Credits and courses"),
    `<div class="credit-report">${summary(transcript)}${gradeToggle("sjtu")}<p class="micro">${tr("交大教务成绩与专业培养计划 · 已通过课程按课号去重。分类独立匹配，跨组课程可能重复，未核定替代、豁免及学院认定，以 MyDegree 为准。", "SJTU grades and program plan. Passed courses count once by code. Group matches can overlap. Substitutions and waivers require official review in MyDegree.")}</p>
 <div class="study-line">${chip("retry-degree", tr("重新同步", "Refresh"))}<button class="textbutton" data-open="https://degree.gc.sjtu.edu.cn/student/my_report">MyDegree ↗</button></div>
 ${gc ? chip("report", "← GC MyDegree") : `<p class="micro">${tr("MyDegree 暂不可用，当前显示交大教务数据。", "MyDegree unavailable. Showing SJTU records.")}</p>`}
 <details open><summary>${tr("成绩单", "Transcript")} · ${transcript.grades.length}</summary>${transcript.grades.map((g) => row(g, showGrades ? g.grade : "•••")).join("")}</details>
 ${a.groups
   .map(
     (
       g,
     ) => `<details><summary>${esc(g.name)} <span>${g.courses ? `${g.credits} / ${esc(g.required)} · ${g.remaining ? tr("差 ", "Need ") + g.remaining : tr("已达到", "Met")}` : tr("未同步", "Unavailable")}</span></summary>
 ${g.done.map((c) => row(c, showGrades ? "✓ " + a.earned.get(c.code.trim().toUpperCase())?.grade : "✓")).join("")}
 ${g.choices.length ? `<p class="micro">${tr("尚未匹配的计划课程，限选与选修无需全部修读", "Unmatched courses. Electives are options, not all required.")}</p>` : ""}
 ${g.choices.map((c) => row(c, c.type || "")).join("")}</details>`,
   )
   .join("")}
 ${a.unmatched.length ? `<details><summary>${tr("已通过 · 分类待核对", "Passed · unassigned")} · ${a.unmatched.length}</summary>${a.unmatched.map((g) => row(g, showGrades ? g.grade : "•••")).join("")}</details>` : ""}</div>`,
  );
}
function atlas(code: string) {
  return code
    ? `<button class="textbutton" data-atlas="${esc(code)}" aria-label="${esc(code)} · ${tr("Atlas 评价", "Atlas reviews")}">Atlas ↗</button>`
    : "";
}
function courses(rows: ClassSlot[], expanded = false) {
  return rows
    .map((c, index) => {
      const time = lessonLabel(c.period);
      const details = [c.code, c.room, c.teacher, expanded ? c.weeks : ""]
        .filter(Boolean)
        .map(esc)
        .join(" · ");
      return `<div class="slot" ${expanded ? `id="study-slot-${index}" tabindex="-1" role="group" aria-label="${[weekdayName(Number(c.day)), esc(c.title), time, details].filter(Boolean).join(" · ")}"` : ""}><time>${expanded ? label(Number(c.day)) + " " : ""}${esc(c.period)}${tr(" 节", "")}<small>${time || tr("时间待核对", "Check time")}</small></time>
      <div data-user-content><b>${esc(c.title)}</b><small>${details}</small></div>
      ${rows.some((x) => overlaps(c, x)) ? `<strong>${tr("冲突", "Clash")}</strong>` : ""}${atlas(c.code)}</div>`;
    })
    .join("");
}
function schedule() {
  const rows = weekRows();
  const day = rows.filter((c) => Number(c.day) === selected);
  const monday = weekStart();
  const note = monday
    ? calendarNotice(addDays(monday, selected - 1))
    : tr("周次未确认，显示教务原课表", "Week unverified · original timetable");
  return `<div class="study"><div class="study-line"><span>${tag()} · ${tr("第 ", "Week ")}${week}${tr(" 周", "")}</span>${chip("week", tr("周课表", "Week view") + " →", 'aria-haspopup="dialog"')}</div><div class="week-strip" role="group" aria-label="${tr("按左右方向键选择上课日", "Choose a day with the left and right arrows")}">${days()
    .map((d, i) => {
      const date = monday ? addDays(monday, i) : "";
      const count = rows.filter((x) => Number(x.day) === i + 1).length;
      const name = [
        date,
        weekdayName(i + 1),
        slots
          ? tr(count + " 次课", count === 1 ? "1 class" : count + " classes")
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return `<button data-study="day" data-day="${i + 1}" tabindex="${i + 1 === selected ? 0 : -1}" aria-pressed="${i + 1 === selected}" aria-label="${name}" aria-controls="study-day-classes"><small>${d}</small>${date ? `<b>${Number(date.slice(-2))}</b>` : ""}<span aria-hidden="true">${"<i></i>".repeat(count)}</span></button>`;
    })
    .join("")}</div>
 <div class="study-list" id="study-day-classes" aria-live="polite">${note}${courses(day) || `<div class="campus-state">${slots ? tr("这天没有排课", "No classes on this day") : status("schedule")}</div>`}</div>
 <div class="study-line"><span>${slots ? (failed("schedule") ? tr("刷新失败，显示上次课表", "Refresh failed · saved timetable") : tr("本周课表 ", "Week total · ") + rows.length + tr(" 次课", " classes")) : ""}</span>${chip("retry-schedule", tr("刷新教务", "Refresh"))}</div></div>`;
}
export function studyWidget(id: Service) {
  return id === "schedule" ? schedule() : degree();
}
export function studySources(id: Service) {
  const sources =
    id === "schedule"
      ? [{ name: tr("交大教务", "SJTU"), ...timetable() }]
      : [
          { name: "MyDegree", ...progress },
          { name: tr("交大教务", "SJTU"), ...grades },
        ];
  if (id === "schedule") {
    const stamp = document.querySelector("[data-week-status]");
    const label = syncLabel(timetable());
    if (stamp && stamp.textContent !== label) stamp.textContent = label;
  }
  paintSources(
    id,
    sources,
    tr(
      "上海时间每日零点后刷新，手动刷新会重新访问教务。",
      "Refreshes after midnight in Shanghai. Manual refresh queries the portal.",
    ),
    signed() ? "" : tr("请登录", "Sign in"),
  );
}
function paint(id: Service) {
  studySources(id);
  const el = document.querySelector(`[data-widget="${id}"] .widget-body`);
  if (el) paintWidget(el, studyWidget(id));
  if (id === "schedule" && document.querySelector("dialog[open] .week-detail"))
    detail();
}
export function refreshStudy(id: Service, force = false) {
  if (!signed()) return;
  const read = async (service: string) => {
    const result = await api("campus.query", {
      service,
      ...(service === "schedule" ? term : {}),
      force,
    });
    return result;
  };
  if (id === "schedule") {
    const resource = timetable();
    const task = resource.load(
      async () => {
        const { result: data, checked } = await read("schedule");
        if (!Array.isArray(data?.classes)) throw Error("Missing classes");
        return { result: data.classes, checked };
      },
      "daily",
      force,
    );
    studySources(id);
    if (task)
      void task.then(() => {
        if (resource !== timetable()) return;
        slots = resource.value;
        paint("schedule");
      });
    return;
  }
  const current = grades;
  const tasks = [
    grades.load(() => read("degree"), "daily", force),
    progress.load(() => read("mydegree"), "daily", force),
  ].filter(Boolean);
  studySources(id);
  for (const task of tasks)
    void task?.then(() => {
      if (current !== grades) return;
      transcript = grades.value;
      gc = progress.value;
      paint("degree");
    });
}
export function syncStudy() {
  const s = options.state();
  const auth = campusSession(s);
  if (auth !== session) {
    session = auth;
    showGrades = false;
    terms.clear();
    grades = new WidgetData<Transcript>();
    progress = new WidgetData<Report>();
    slots = gc = transcript = undefined;
    options.resetPlanner();
    log = undefined;
    logSeq++;
    document
      .querySelector<HTMLDialogElement>(
        "dialog[open]:has(.credit-report,.gc-log,.week-detail)",
      )
      ?.close();
    paint("schedule");
    paint("degree");
  }
  if (lastDay !== today()) {
    lastDay = today();
    selected = weekday();
    if (!pinnedTerm) {
      term = nowTerm();
      week = currentWeek() || 1;
      slots = timetable().value;
    }
    paint("schedule");
  }
  if (!auth || document.hidden) return;
  for (const id of ["degree", "schedule"] as const)
    if (document.querySelector(`[data-widget="${id}"]`)) refreshStudy(id);
}
function matrix(rows: ClassSlot[], monday?: string) {
  const spans = rows.map((x, index) => ({
    ...x,
    index,
    bounds: periodBounds(x.period),
  }));
  const count = Math.max(12, ...spans.map((x) => x.bounds?.end || 0));
  let body = "";
  for (let n = 1; n <= count; n++) {
    const time = lessonLabel(String(n));
    body += `<tr><th scope="row">${n}<small>${time}</small></th>`;
    for (let d = 1; d <= 7; d++) {
      const inSlot = spans.filter(
        (x) =>
          Number(x.day) === d &&
          x.bounds &&
          x.bounds.start <= n &&
          n <= x.bounds.end,
      );
      if (!inSlot.length) {
        body += '<td class="free"></td>';
        continue;
      }
      const buttons = inSlot.map((x) => {
        const text =
          n === x.bounds!.start
            ? x.code || x.title
            : x.room || x.code || x.title;
        const title = [
          x.code,
          x.title,
          x.room,
          weekdayName(d),
          monday && addDays(monday, d - 1),
          tr(`第 ${n} 节`, `Period ${n}`),
          time,
          inSlot.length > 1 ? tr("冲突", "Clash") : "",
        ]
          .filter(Boolean)
          .map(esc)
          .join(" · ");
        return chip(
          "show-slot",
          (inSlot.length > 1 ? "! " : "") + esc(text),
          `data-index="${x.index}" data-period="${n}" title="${title}" aria-label="${title}" aria-controls="study-slot-${x.index}"`,
        );
      });
      body += `<td class="registered">${buttons.join("")}</td>`;
    }
    body += "</tr>";
  }
  return `<div class="week-scroll"><table class="week-matrix" aria-label="${tr("每周课表", "Weekly timetable")}"><thead><tr><th scope="col">${tr("节次", "Period")}</th>${days()
    .map(
      (d, i) =>
        `<th scope="col">${d}${monday ? `<small>${addDays(monday, i).slice(5)}</small>` : ""}</th>`,
    )
    .join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
}
async function registration() {
  const ticket = ++logSeq;
  options.show(
    tr("GC 选课记录", "GC registration log"),
    `<section class="gc-log">${tr("正在读取…", "Loading…")}</section>`,
  );
  const el = document.querySelector(".gc-log")!;
  try {
    if (!signed()) throw Error();
    const v: Registration =
      log || (await api("campus.query", { service: "registration" })).result;
    if (logSeq !== ticket || !el.isConnected || !v) return;
    log = v;
    el.innerHTML = `<div class="study-line">${chip("week", "← " + tr("周课表", "Week view"))}${chip("reload-log", tr("刷新", "Refresh"))}<button data-open="https://coursesel.gc.sjtu.edu.cn/" class="textbutton">${tr("选课网站", "Registration website")} ↗</button></div>
 ${v.windows.map((w) => `<p><b>${esc(w.title)}</b><br>${esc(w.start)} – ${esc(w.end)}</p>`).join("")}
 <p class="micro">${tr("以下为历史选课涉及的课程，不代表已选中或已完成。请核对实际开课时间。", "Historical registration activity does not confirm enrollment or completion.")}</p>
 ${v.courses.map((c) => `<div class="course-line"><code>${esc(c.code)}</code><span>${esc(c.title)}<small>${esc(c.room)}</small></span><small>${esc(c.term)} · ${esc(c.credits)} ${unit()}</small>${atlas(c.code)}</div>`).join("") || tr("暂无记录", "No records")}`;
  } catch {
    el.innerHTML =
      tr("请检查 GC 登录状态。", "Check your GC login.") +
      chip("login", tr("登录", "Sign in")) +
      chip("week", tr("返回课表", "Back"));
  }
}
function detail() {
  const rows = weekRows();
  const monday = weekStart();
  const focus = document.activeElement?.closest<HTMLElement>(
    ".week-detail select,.week-detail [data-study]",
  );
  const notices = monday
    ? days()
        .map((_, i) => {
          const date = addDays(monday, i);
          const notice = calendarNotice(date);
          return notice
            ? `<div class="week-notice"><time>${date}</time>${notice}</div>`
            : "";
        })
        .join("")
    : `<p class="micro">${tr("周次日期未确认，显示教务原课表。", "Week dates unverified. Showing the original timetable.")}</p>`;
  options.show(
    tr("每周课表", "Weekly timetable"),
    `<div class="week-detail"><div class="study-line"><select id="study-term" aria-label="${tr("学期", "Term")}">${[nowTerm().year - 1, nowTerm().year, nowTerm().year + 1].flatMap((y) => [3, 12, 16].map((t, i) => `<option value="${y}-${t}" ${y === term.year && t === term.term ? "selected" : ""}>${y}–${y + 1} · ${[tr("秋季", "Fall"), tr("春季", "Spring"), tr("夏季", "Summer")][i]}</option>`)).join("")}</select><select id="study-week" aria-label="${tr("教学周", "Week")}">${Array.from({ length: 24 }, (_, i) => `<option value="${i + 1}" ${week === i + 1 ? "selected" : ""}>${tr("第", "Week ")}${i + 1}${tr("周", "")}</option>`).join("")}</select>${chip("today", tr("本周", "This week"))}
 ${chip("list", tr("仅列表", "List only"), `aria-pressed="${listOnly}"`)}<select id="study-zoom" aria-label="${tr("课表缩放", "Timetable zoom")}">${[100, 125, 150].map((z) => `<option value="${z}" ${z === weekZoom ? "selected" : ""}>${z}%</option>`).join("")}</select></div>
 <p class="micro" role="status">${tr("交大教学信息服务网", "SJTU teaching portal")} · <span data-week-status>${esc(syncLabel(timetable()))}</span> · ${tr("上海时间", "Shanghai time")} (UTC+8) ${slots ? "" : status("schedule")}</p>
 <p class="micro">${tr("按教务原始周次显示，停调课以学校通知为准。点击课程查看详情，叹号表示节次冲突。", "Original teaching weeks. Check official notices for changes. Select a class for details. An exclamation mark indicates a clash.")} <button class="textbutton" data-open="${lessonSource}">${tr("节次参考", "Period times")} ↗</button></p>
 ${notices}
 ${slots ? `<div class="week-content" style="zoom:${weekZoom}%">${listOnly ? "" : matrix(rows, monday)}${courses(rows, true) || `<p>${tr("本周暂无课程", "No classes this week")}</p>`}</div>` : ""}
 <div class="study-line">${chip("log", tr("GC 选课记录", "GC registration log"))}${chip("retry-schedule", tr("刷新教务", "Refresh"))}<button data-open="https://coursesel.gc.sjtu.edu.cn/" class="textbutton">${tr("GC 选课", "GC registration")} ↗</button></div></div>`,
  );
  if (focus) {
    const selector = focus.id
      ? "#" + focus.id
      : focus.dataset.study === "show-slot"
        ? `[data-index="${focus.dataset.index}"][data-period="${focus.dataset.period}"]`
        : `[data-study="${focus.dataset.study}"]`;
    document
      .querySelector<HTMLElement>(".week-detail " + selector)
      ?.focus({ preventScroll: true });
  }
}
export function installStudy(o: Options) {
  options = o;
  document.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const target = event.target;
    if (
      !(target instanceof HTMLElement) ||
      !target.matches('.week-strip [data-study="day"]')
    )
      return;
    const day = Number(target.dataset.day);
    let next;
    switch (event.key) {
      case "ArrowLeft":
        next = day === 1 ? 7 : day - 1;
        break;
      case "ArrowRight":
        next = day === 7 ? 1 : day + 1;
        break;
      case "Home":
        next = 1;
        break;
      case "End":
        next = 7;
        break;
      default:
        return;
    }
    event.preventDefault();
    target.parentElement
      ?.querySelector<HTMLElement>(`[data-day="${next}"]`)
      ?.click();
  });
  document.addEventListener("change", (e) => {
    const el = e.target as HTMLSelectElement;
    if (el.id === "study-zoom") {
      weekZoom = Number(el.value);
      detail();
      return;
    }
    if (el.id === "study-term") {
      const [year, t] = el.value.split("-").map(Number);
      term = { year, term: t };
      week = 1;
      pinnedTerm = true;
      selectTerm();
      return;
    } else if (el.id === "study-week") {
      week = Number(el.value);
      pinnedTerm = true;
    } else return;
    paint("schedule");
  });
}
export function studyClick(b: HTMLElement) {
  const cmd = b.dataset.study!;
  switch (cmd) {
    case "toggle-grades":
      showGrades = !showGrades;
      paint("degree");
      if (b.dataset.target !== "card") report(b.dataset.target === "sjtu");
      document
        .querySelector<HTMLElement>(
          `[data-study="toggle-grades"][data-target="${b.dataset.target}"]`,
        )
        ?.focus();
      break;
    case "sjtu":
      report(true);
      break;
    case "log":
      void registration();
      break;
    case "reload-log":
      log = undefined;
      void registration();
      break;
    case "login":
      void options.login();
      break;
    case "show-slot": {
      const slot = document.getElementById("study-slot-" + b.dataset.index);
      slot?.focus();
      slot?.scrollIntoView({ block: "center" });
      break;
    }
    case "list":
      listOnly = !listOnly;
      detail();
      break;
    case "week":
      detail();
      break;
    case "report":
      report();
      break;
    case "day":
      selected = Number(b.dataset.day);
      paint("schedule");
      document
        .querySelector<HTMLElement>(".week-strip [aria-pressed=true]")
        ?.focus({ preventScroll: true });
      break;
    case "today":
      term = nowTerm();
      week = currentWeek() || 1;
      pinnedTerm = false;
      selected = weekday();
      selectTerm();
      break;
    case "retry-degree":
    case "retry-schedule": {
      const id = cmd.slice(6) as Service;
      if (id === "degree") document.querySelector("dialog")?.close();
      refreshStudy(id, true);
      break;
    }
  }
}
