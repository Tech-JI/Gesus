import {
  dayView,
  weekGrid,
  expandedLessons,
  weekNotes,
  timetableTools,
  type TimetableDay,
  type TimetableMode,
} from "./timetable-view";
import { lessonSource } from "./lesson-time";
import { paintSources, syncLabel } from "./sync-status";
import { studyFocus } from "./study-focus-view";
import { paintWidget } from "./dashboard-render";
import { WidgetData, objectRows } from "./widget-data";
import { campusSession, canReadCampus } from "./campus-account";
import { api } from "./native";
import { tr } from "./i18n";
import { escapeHTML as esc, icon } from "./icons";
import { calendarNotice } from "./calendar-notice";
import { teachingTerms, adjustedDay } from "./calendar-classes";
import { addDays, teachingWeekStart, shanghaiDay, termAt } from "./calendar";
import {
  audit,
  courseKey,
  groupLessons,
  semester,
  weekSet,
  type Course,
  type ClassSlot,
  type Transcript,
} from "./study";
import type { BrowserState, Preferences } from "./types";
const unit = () => tr("学分", "credits");
const today = () => shanghaiDay();
const weekday = () => ((new Date(today()).getUTCDay() + 6) % 7) + 1;
function currentWeek() {
  return teachingTerms(today())[0]?.week;
}
const nowTerm = () => {
  const t = teachingTerms(today())[0];
  return t ? { year: t.year, term: t.term } : semester(today());
};
let listOnly = false,
  weekZoom = 100;

const chip = (cmd: string, text: string, extra = "") =>
  `<button type="button" class="textbutton" data-study="${cmd}" ${extra}>${text}</button>`;
type Options = {
  state: () => BrowserState;
  prefs: () => Preferences;
  save: () => void;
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
let transcript: Transcript | undefined;
const preferredMode = (): TimetableMode =>
  options.prefs().schedule_week_view ? "week" : "day";
let mode: TimetableMode;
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
function timetable(k = key()) {
  if (!terms.has(k)) terms.set(k, new WidgetData<ClassSlot[]>());
  return terms.get(k)!;
}
function failed(id: Service) {
  return id === "schedule"
    ? timetable().failed
    : grades.failed || progress.failed;
}
function selectTerm() {
  paint("schedule");
  refreshStudy("schedule");
}
function status(id: Service) {
  const login = chip("login", tr("登录 jAccount", "Sign in to jAccount"));
  if (!canReadCampus(options.state()))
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
 ${g.done.map((c) => row(c, showGrades ? "✓ " + a.earned.get(courseKey(c))?.grade : "✓")).join("")}
 ${g.choices.length ? `<p class="micro">${tr("尚未匹配的计划课程，限选与选修无需全部修读", "Unmatched courses. Electives are options, not all required.")}</p>` : ""}
 ${g.choices.map((c) => row(c, c.type || "")).join("")}</details>`,
   )
   .join("")}
 ${a.unmatched.length ? `<details><summary>${tr("已通过 · 分类待核对", "Passed · unassigned")} · ${a.unmatched.length}</summary>${a.unmatched.map((g) => row(g, showGrades ? g.grade : "•••")).join("")}</details>` : ""}</div>`,
  );
}
function termDates() {
  const start = teachingWeekStart(term.year, term.term, 1);
  if (!start) return;
  const dates = termAt(term.term === 16 ? "GC" : "SJTU", start);
  return dates && { start, count: dates.count };
}
function weekStart() {
  if (!pinnedTerm)
    return currentWeek() ? addDays(today(), 1 - weekday()) : undefined;
  const dates = termDates();
  if (dates && week <= dates.count) return addDays(dates.start, 7 * (week - 1));
}
function extraTerms(day: string) {
  return teachingTerms(day).filter(
    (t) => t.year !== term.year || t.term !== term.term,
  );
}
export function scheduleTools() {
  return timetableTools(mode, week, tag(), termDates()?.count || 24);
}
function weekData() {
  const monday = weekStart(),
    resource = timetable(),
    rows = resource.value || [];
  let missing = false;
  const days = Array.from({ length: 7 }, (_, i): TimetableDay => {
    const date = monday ? addDays(monday, i) : "";
    const { classes, review } = date
      ? adjustedDay(rows, date, week)
      : {
          classes: rows.filter(
            (c) =>
              Number(c.day) === i + 1 &&
              (!c.weeks || weekSet(c.weeks).has(week)),
          ),
          review: [],
        };
    if (date)
      for (const extra of extraTerms(date)) {
        const other = terms.get(extra.year + "-" + extra.term);
        if (!other?.value || other.failed) missing = true;
        if (!other?.value) continue;
        const adjusted = adjustedDay(other.value, date, extra.week);
        classes.push(...adjusted.classes);
        review.push(...adjusted.review);
      }
    const notice =
      (date ? calendarNotice(date) : "") +
      (review.length
        ? `<span class="micro">${tr("归属待核对", "Check course scope")} · ${review.map((c) => esc(c.title)).join(" / ")}</span>`
        : "");
    return { ...groupLessons(classes), date, notice, today: date === today() };
  });
  const alerts: string[] = [];
  if (resource.value) {
    if (resource.failed)
      alerts.push(
        tr("刷新失败，显示上次课表", "Refresh failed · saved timetable"),
      );
    if (!monday)
      alerts.push(
        tr("周次未确认，显示原课表", "Week unconfirmed · original timetable"),
      );
    if (missing)
      alerts.push(tr("重叠学期课表待确认", "Other term unconfirmed"));
  }
  const message = alerts.length
    ? `<div class="tt-alert">${alerts.join(" · ")}</div>`
    : "";
  return { days, message, missing, ready: !!resource.value };
}
function schedule() {
  const { days, message, ready, missing } = weekData();
  const empty = ready
    ? missing
      ? tr("暂未查到课程", "No confirmed classes")
      : ""
    : status("schedule");
  const lessons = days.some((d) => d.groups.length);
  const view =
    mode === "day"
      ? dayView(days, selected, empty)
      : `<div class="study-list tt-week">${lessons ? weekGrid(days) : `<div class="campus-state">${empty || tr("本周暂无课程", "No classes this week")}</div>`}${weekNotes(days)}</div>`;
  return `<div class="study">${message}${view}</div>`;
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
    canReadCampus(options.state()) ? "" : tr("请登录", "Sign in"),
  );
}
function paint(id: Service) {
  studySources(id);
  const el = document.querySelector(`[data-widget="${id}"] .widget-body`);
  if (el) paintWidget(el, studyWidget(id));
  if (id === "schedule") {
    const tools = document.querySelector('[data-widget="schedule"] .tt-tools');
    if (tools) paintWidget(tools, scheduleTools());
    if (document.querySelector("dialog[open] .week-detail")) detail();
  }
}
function courseRow(row: Pick<Course, "title" | "code">) {
  return [row.title, row.code].some(
    (value) => typeof value === "string" && value.trim(),
  );
}
function loadTerm(target: { year: number; term: number }, force = false) {
  const k = target.year + "-" + target.term;
  const resource = timetable(k);
  const task = resource.load(
    async () => {
      const { result, checked } = await api("campus.query", {
        service: "schedule",
        year: target.year,
        term: target.term,
        force,
      });
      if (
        !objectRows(result?.classes) ||
        (result.year !== undefined && result.year !== target.year) ||
        (result.term !== undefined && result.term !== target.term) ||
        !result.classes.every((row: ClassSlot) => {
          const { day, period } = row;
          return (
            courseRow(row) &&
            (typeof day === "string"
              ? /^0*[1-7]$/.test(day)
              : Number.isInteger(day) && day >= 1 && day <= 7) &&
            (typeof period === "string"
              ? period.trim().length > 0
              : Number.isSafeInteger(period) && period > 0)
          );
        })
      )
        throw Error("Invalid timetable");
      return { result: result.classes, checked };
    },
    "daily",
    force,
  );
  if (task) studySources("schedule");
  if (task)
    void task.then(() => {
      if (resource !== terms.get(k)) return;
      window.dispatchEvent(new Event("gesus:schedule"));
      paint("schedule");
    });
}
export function refreshStudy(id: Service, force = false) {
  if (!canReadCampus(options.state())) return;
  if (id === "schedule") {
    loadTerm(term, force);
    const monday = weekStart();
    if (monday) for (const extra of extraTerms(monday)) loadTerm(extra, force);
    return;
  }
  const read = (service: string) => api("campus.query", { service, force });
  const current = grades;
  const tasks = [
    grades.load(
      async () => {
        const {
          result: data,
          checked,
        }: { result: Transcript; checked?: number } = await read("degree");
        if (
          !objectRows(data?.grades) ||
          !data.grades.every(courseRow) ||
          (data.plan != null &&
            (!objectRows(data.plan.groups) ||
              !data.plan.groups.every(
                (g) =>
                  g.courses == null ||
                  (objectRows(g.courses) && g.courses.every(courseRow)),
              )))
        )
          throw Error("Invalid grades");
        return { result: data, checked };
      },
      "daily",
      force,
    ),
    progress.load(
      async () => {
        const { result: data, checked }: { result: Report; checked?: number } =
          await read("mydegree");
        if (
          !objectRows(data?.groups) ||
          !data.groups.every(
            (g) =>
              Number.isFinite(g.counted) &&
              (g.required === null || Number.isFinite(g.required)) &&
              objectRows(g.courses) &&
              g.courses.every(courseRow) &&
              Array.isArray(g.issues) &&
              g.issues.every((x) => typeof x === "string"),
          )
        )
          throw Error("Invalid MyDegree report");
        return { result: data, checked };
      },
      "daily",
      force,
    ),
  ];
  if (tasks.some(Boolean)) studySources(id);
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
  const preferred = preferredMode();
  if (mode !== preferred) {
    mode = preferred;
    paint("schedule");
  }
  const auth = campusSession(s);
  if (auth !== session) {
    session = auth;
    showGrades = false;
    terms.clear();
    pinnedTerm = false;
    selected = weekday();
    term = nowTerm();
    week = currentWeek() || 1;
    window.dispatchEvent(new Event("gesus:schedule"));
    grades = new WidgetData<Transcript>();
    progress = new WidgetData<Report>();
    gc = transcript = undefined;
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
  if (
    lastDay !== today() ||
    (!pinnedTerm &&
      (week !== (currentWeek() || 1) || term.term !== nowTerm().term))
  ) {
    lastDay = today();
    selected = weekday();
    if (!pinnedTerm) {
      term = nowTerm();
      week = currentWeek() || 1;
    }
    paint("schedule");
  }
  if (!auth || document.hidden) return;
  for (const id of ["degree", "schedule"] as const)
    if (document.querySelector(`[data-widget="${id}"]`)) refreshStudy(id);
}
async function registration() {
  const ticket = ++logSeq;
  options.show(
    tr("GC 选课记录", "GC registration log"),
    `<section class="gc-log">${tr("正在读取…", "Loading…")}</section>`,
  );
  const el = document.querySelector(".gc-log")!;
  try {
    if (!canReadCampus(options.state())) throw Error();
    const v: Registration =
      log || (await api("campus.query", { service: "registration" })).result;
    if (logSeq !== ticket || !el.isConnected) return;
    if (
      !objectRows(v?.courses) ||
      !v.courses.every(courseRow) ||
      !objectRows(v.windows)
    )
      throw Error("Invalid registration");
    log = v;
    el.innerHTML = `<div class="study-line">${chip("expand", "← " + tr("周课表", "Week view"))}${chip("reload-log", tr("刷新", "Refresh"))}<button data-open="https://coursesel.gc.sjtu.edu.cn/" class="textbutton">${tr("选课网站", "Registration website")} ↗</button></div>
 ${v.windows.map((w) => `<p><b>${esc(w.title)}</b><br>${esc(w.start)} – ${esc(w.end)}</p>`).join("")}
 <p class="micro">${tr("以下为历史选课涉及的课程，不代表已选中或已完成。请核对实际开课时间。", "Historical registration activity does not confirm enrollment or completion.")}</p>
 ${v.courses.map((c) => `<div class="course-line"><code>${esc(c.code)}</code><span>${esc(c.title)}<small>${esc(c.room)}</small></span><small>${esc(c.term)} · ${esc(c.credits)} ${unit()}</small></div>`).join("") || tr("暂无记录", "No records")}`;
  } catch {
    if (logSeq !== ticket || !el.isConnected) return;
    el.innerHTML =
      tr("请检查 GC 登录状态。", "Check your GC login.") +
      chip("login", tr("登录", "Sign in")) +
      chip("expand", tr("返回课表", "Back"));
  }
}
function detail(target?: string) {
  const { days, message, ready } = weekData();
  const list = expandedLessons(days);
  const focus = document.activeElement?.closest<HTMLElement>(
    ".week-detail select,.week-detail [data-study]",
  );

  options.show(
    tr("每周课表", "Weekly timetable"),
    `<div class="week-detail"><div class="study-line"><select id="study-term" aria-label="${tr("学期", "Term")}">${[nowTerm().year - 1, nowTerm().year, nowTerm().year + 1].flatMap((y) => [3, 12, 16].map((t, i) => `<option value="${y}-${t}" ${y === term.year && t === term.term ? "selected" : ""}>${y}–${y + 1} · ${[tr("秋季", "Fall"), tr("春季", "Spring"), tr("夏季", "Summer")][i]}</option>`)).join("")}</select><select id="study-week" aria-label="${tr("教学周", "Week")}">${Array.from({ length: Math.max(week, termDates()?.count || 24) }, (_, i) => `<option value="${i + 1}" ${week === i + 1 ? "selected" : ""}>${tr("第", "Week ")}${i + 1}${tr("周", "")}</option>`).join("")}</select>${chip("today", tr("本周", "This week"))}
 ${chip("list", tr("仅列表", "List only"), `aria-pressed="${listOnly}"`)}<select id="study-zoom" aria-label="${tr("课表缩放", "Timetable zoom")}">${[100, 125, 150].map((z) => `<option value="${z}" ${z === weekZoom ? "selected" : ""}>${z}%</option>`).join("")}</select></div>

 <p class="micro" role="status">${ready ? tr("交大教学信息服务网课表 · GC 按院历明确的补课日期调整，本部课按校级通知调整", "SJTU timetable · GC follows explicit college make-up dates. Main campus follows SJTU notices.") : status("schedule")} · <span data-week-status>${esc(syncLabel(timetable()))}</span> · ${tr("上海时间", "Shanghai time")} (UTC+8) <button class="textbutton" data-open="${lessonSource}">${tr("节次参考", "Period times")} ↗</button></p>
 ${message}${weekNotes(days, true)}
 <div class="week-content" style="zoom:${weekZoom}%">
 ${!listOnly && days.some((d) => d.groups.length) ? weekGrid(days, true) : ""}
 ${list || (ready ? `<p>${tr("本周暂无课程", "No classes this week")}</p>` : "")}</div>
 <div class="study-line">${chip("log", tr("GC 选课记录", "GC registration log"))}${chip("retry-schedule", tr("刷新教务", "Refresh"))}<button data-open="https://coursesel.gc.sjtu.edu.cn/" class="textbutton">${tr("GC 选课", "GC registration")} ↗</button></div></div>`,
  );
  if (target) {
    showLesson(target);
  } else if (focus) {
    const selector = focus.id
      ? "#" + focus.id
      : focus.dataset.lesson
        ? `[data-lesson="${focus.dataset.lesson}"]`
        : `[data-study="${focus.dataset.study}"]`;
    document
      .querySelector<HTMLElement>(".week-detail " + selector)
      ?.focus({ preventScroll: true });
  }
}
function showLesson(id: string) {
  const row = document.getElementById(id);
  document.querySelector(".tt-target")?.classList.remove("tt-target");
  row?.classList.add("tt-target");
  row?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: "center" });
}
function showFocus(day: string, duration: number) {
  if (canReadCampus(options.state()))
    for (const target of teachingTerms(day)) loadTerm(target);
  options.show(
    tr("找自习", "Study time"),
    studyFocus(
      day,
      duration,
      canReadCampus(options.state()) ? classesOn(day) : undefined,
    ),
  );
}
function updateFocus() {
  const date = document.querySelector<HTMLInputElement>(
    "dialog[open] #focus-day",
  );
  const duration = document.querySelector<HTMLSelectElement>(
    "dialog[open] #focus-duration",
  );
  if (date && duration && date.value && date.validity.valid)
    showFocus(date.value, Number(duration.value));
}
export function installStudy(o: Options) {
  options = o;
  mode = preferredMode();
  window.addEventListener("gesus:schedule", updateFocus);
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
      !target.matches('.tt-strip [data-study="day"]')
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
    if (el.id === "focus-day" || el.id === "focus-duration") {
      updateFocus();
      return;
    }
    if (el.id === "study-zoom") {
      weekZoom = Number(el.value);
      detail();
      return;
    }
    if (el.id === "study-term") {
      const [year, t] = el.value.split("-").map(Number);
      term = { year, term: t };
      week = 1;
    } else if (el.id === "study-week") {
      week = Number(el.value);
    } else return;
    pinnedTerm = true;
    selectTerm();
  });
}
export function studyClick(b: HTMLElement) {
  const cmd = b.dataset.study!;
  if (["day", "week", "next", "previous", "today"].includes(cmd))
    document.querySelector(".study-list")?.scrollTo(0, 0);
  switch (cmd) {
    case "focus": {
      const monday = weekStart();
      const selectedDate = monday ? addDays(monday, selected - 1) : today();
      showFocus(
        selectedDate < today() ? today() : selectedDate,
        options.state().prefs.booking_duration || 60,
      );
      break;
    }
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
    case "show-slot":
      showLesson(b.dataset.lesson!);
      break;
    case "list":
      listOnly = !listOnly;
      detail();
      break;
    case "expand":
      detail(b.dataset.lesson);
      break;
    case "week":
    case "day":
      if (mode !== cmd) {
        mode = cmd;
        options.prefs().schedule_week_view = mode === "week";
        options.save();
      }
      if (b.dataset.day) selected = Number(b.dataset.day);
      paint("schedule");
      if (b.dataset.day)
        document
          .querySelector<HTMLElement>(".tt-strip [aria-pressed=true]")
          ?.focus({ preventScroll: true });
      break;
    case "previous":
    case "next":
      week += cmd === "next" ? 1 : -1;
      pinnedTerm = true;
      selectTerm();
      break;
    case "report":
      report();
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

// The mobile planner is visible even when the timetable widget is hidden.
export function requestSchedule(days: string[], force = false) {
  if (!canReadCampus(options.state())) return "signed-out";
  const targets = new Map(
    days.flatMap(teachingTerms).map((t) => [t.year + "-" + t.term, t]),
  );
  for (const t of targets.values()) loadTerm(t, force);
  const resources = [...targets.keys()].map((k) => timetable(k));
  if (resources.some((r) => r.busy)) return "loading";
  if (resources.some((r) => r.failed)) return "unavailable";
  return targets.size ? "ready" : "break";
}

export function classesOn(day: string): ClassSlot[] | undefined {
  const all: ClassSlot[] = [];
  let total = 0;
  for (const { year, term, week } of teachingTerms(day)) {
    const resource = terms.get(year + "-" + term);
    if (!resource?.value || resource.failed || resource.busy) return;
    const data = resource.value;
    if (
      data.some(
        (c) =>
          !Number.isInteger(Number(c.day)) ||
          Number(c.day) < 1 ||
          Number(c.day) > 7 ||
          !weekSet(c.weeks).size,
      )
    )
      return;
    total += data.length;
    const { classes, review } = adjustedDay(data, day, week);
    if (review.length) return;
    all.push(...classes);
  }
  return total ? all : undefined;
}
