import { paintWidget } from "./dashboard-render";
import { WidgetData } from "./widget-data";
import { api } from "./native";
import { locale, tr } from "./i18n";
import { escapeHTML as esc, icon } from "./icons";
import { addDays, shanghaiDay, termAt } from "./calendar";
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
const nowTerm = () => semester(today());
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
  week = termAt("SJTU", today())?.week || 1;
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
  load("schedule");
}
function weekRows() {
  return (slots || [])
    .filter((x) => !x.weeks || weekSet(x.weeks).has(week))
    .sort(cmp);
}
function signed() {
  const s = options.state();
  return (
    s.native &&
    !s.private &&
    s.prefs.campus_consent === true &&
    !!s.auth?.cookie_count &&
    !s.auth?.login_open &&
    s.auth?.status !== "signed_out"
  );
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
function degree() {
  if (gc) {
    const counted = gc.groups.filter((g) => g.required != null);
    return `<div class="credit-widget">${gcTotal(gc)}
   <div class="credit-groups">${counted.map((g) => `<div><span title="${esc(g.name)}">${esc(g.name)}</span>${meter(g.counted, g.required!)}<b>${g.counted} / ${g.required}</b></div>`).join("")}</div>
   <div class="study-line"><span>MyDegree · ${progress.failed ? tr("上次数据", "Cached") : tr("已获与在修", "Earned + in progress")}</span>${chip("report", tr("查看明细", "Details") + " →")}</div></div>`;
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
        (g) => `<div><span>${esc(g.title)}</span><b>${esc(g.grade)}</b></div>`,
      )
      .join("")
  }</div><div class="study-line">${tr("教务估算 · 按课程号匹配", "SJTU estimate · by code")}${chip("report", tr("查看明细", "Details") + " →")}</div></div>`;
}
function groupMet(g: ReportGroup) {
  return g.sufficient || (g.required === 0 && g.counted === 0);
}
function gcTotal(d: Report) {
  const groups = d.groups.filter((g) => g.required != null);
  return `<div class="credit-total"><div><strong>${groups.filter(groupMet).length}</strong> / ${groups.length} ${tr("分类达标", "groups met")}</div><span>${d.gpa ? "GPA " + esc(d.gpa) : ""}</span></div>`;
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
    `<div class="credit-report">${gcTotal(d)}<p class="micro">${tr("分类进度含在修和已获学分，达到学分数仍可能缺少必修课。展开查看具体要求。", "Figures include in-progress credits. Expand a category for unmet rules, including required courses.")} · ${esc(d.updated)}</p>
 <div class="study-line">${chip("retry-degree", tr("重新同步", "Refresh"))}${transcript ? chip("sjtu", tr("交大成绩与培养计划", "SJTU transcript and plan")) : ""}<button class="textbutton" data-open="https://degree.gc.sjtu.edu.cn/student/my_report">${tr("查看原始报告", "Original report")} ↗</button></div>
 ${d.groups
   .map(
     (
       g,
       i,
     ) => `<details ${i === 0 ? "open" : ""}><summary>${esc(g.name)} <span>${g.required === null ? "" : g.counted + " / " + g.required + " · " + (groupMet(g) ? tr("达标", "Met") : g.required > g.counted ? tr("差 ", "Need ") + Number((g.required - g.counted).toFixed(2)) : tr("仍有条件", "Check rules"))}</span></summary>
 ${g.required !== null ? meter(g.counted, g.required) : ""}
 ${g.courses.map((c) => `<div class="course-line"><code>${esc(c.code)}</code><span>${esc(c.title)}</span><small>${esc(c.credits)} ${unit()}</small><b>${esc(c.grade) || "—"}</b></div>`).join("")}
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
    `<div class="credit-report">${summary(transcript)}<p class="micro">${tr("交大教务成绩与专业培养计划 · 已通过课程按课号去重。分类独立匹配，跨组课程可能重复，未核定替代、豁免及学院认定，以 MyDegree 为准。", "SJTU grades and program plan. Passed courses count once by code. Group matches can overlap. Substitutions and waivers require official review in MyDegree.")}</p>
 <div class="study-line">${chip("retry-degree", tr("重新同步", "Refresh"))}<button class="textbutton" data-open="https://degree.gc.sjtu.edu.cn/student/my_report">MyDegree ↗</button></div>
 ${gc ? chip("report", "← GC MyDegree") : `<p class="micro">${tr("MyDegree 暂不可用，当前显示交大教务数据。", "MyDegree unavailable. Showing SJTU records.")}</p>`}
 <details open><summary>${tr("成绩单", "Transcript")} · ${transcript.grades.length}</summary>${transcript.grades.map((g) => row(g, g.grade)).join("")}</details>
 ${a.groups
   .map(
     (
       g,
     ) => `<details><summary>${esc(g.name)} <span>${g.courses ? `${g.credits} / ${esc(g.required)} · ${g.remaining ? tr("差 ", "Need ") + g.remaining : tr("已达到", "Met")}` : tr("未同步", "Unavailable")}</span></summary>
 ${g.done.map((c) => row(c, "✓ " + a.earned.get(c.code.trim().toUpperCase())?.grade)).join("")}
 ${g.choices.length ? `<p class="micro">${tr("尚未匹配的计划课程，限选与选修无需全部修读", "Unmatched courses. Electives are options, not all required.")}</p>` : ""}
 ${g.choices.map((c) => row(c, c.type || "")).join("")}</details>`,
   )
   .join("")}
 ${a.unmatched.length ? `<details><summary>${tr("已通过 · 分类待核对", "Passed · unassigned")} · ${a.unmatched.length}</summary>${a.unmatched.map((g) => row(g, g.grade)).join("")}</details>` : ""}</div>`,
  );
}
function atlas(code: string) {
  return code
    ? `<button class="textbutton" data-atlas="${esc(code)}" aria-label="${esc(code)} · ${tr("Atlas 评价", "Atlas reviews")}">Atlas ↗</button>`
    : "";
}
function courses(rows: ClassSlot[], expanded = false) {
  return rows
    .map(
      (c) =>
        `<div class="slot"><time>${expanded ? label(Number(c.day)) + " " : ""}${esc(c.period)}${tr(" 节", "")}</time><div><b data-user-content>${esc(c.title)}</b><small>${[c.code, c.room, c.teacher, expanded ? c.weeks : ""].filter(Boolean).map(esc).join(" · ")}</small></div>${rows.some((x) => overlaps(c, x)) ? `<strong>${tr("冲突", "Clash")}</strong>` : ""}${atlas(c.code)}</div>`,
    )
    .join("");
}
function schedule() {
  const rows = weekRows();
  const day = rows.filter((c) => Number(c.day) === selected);
  const active =
    key() === nowTerm().year + "-" + nowTerm().term &&
    termAt("SJTU", today())?.week === week;
  const monday = addDays(today(), 1 - weekday());
  return `<div class="study"><div class="study-line"><span>${tag()} · ${tr("第 ", "Week ")}${week}${tr(" 周", "")}</span>${chip("week", tr("周课表", "Week view") + " →")}</div><div class="week-strip">${days()
    .map(
      (d, i) =>
        `<button data-study="day" data-day="${i + 1}" aria-pressed="${i + 1 === selected}"><small>${d}</small>${active ? `<b>${Number(addDays(monday, i).slice(-2))}</b>` : ""}<span>${rows
          .filter((x) => Number(x.day) === i + 1)
          .map(() => "<i></i>")
          .join("")}</span></button>`,
    )
    .join("")}</div>
 <div class="study-list">${courses(day) || `<div class="campus-state">${slots ? tr("这天没有排课", "No classes on this day") : status("schedule")}</div>`}</div>
 <div class="study-line"><span>${slots ? (failed("schedule") ? tr("刷新失败，显示上次课表", "Refresh failed · saved timetable") : tr("本周 ", "This week · ") + rows.length + tr(" 次课", " classes")) : ""}</span>${chip("retry-schedule", tr("刷新教务", "Refresh"))}</div></div>`;
}
export function studyWidget(id: Service) {
  return id === "schedule" ? schedule() : degree();
}
function paint(id: Service) {
  const el = document.querySelector(`[data-widget="${id}"] .widget-body`);
  if (el) paintWidget(el, studyWidget(id));
  if (id === "schedule" && document.querySelector("dialog[open] .week-detail"))
    detail();
}
function load(id: Service, force = false) {
  if (!signed()) return;
  const read = async (service: string) => {
    const result = await api("campus.query", {
      service,
      ...(service === "schedule" ? term : {}),
      force,
    });
    return result.result;
  };
  if (id === "schedule") {
    const resource = timetable();
    const task = resource.load(
      async () => {
        const data = await read("schedule");
        if (!Array.isArray(data?.classes)) throw Error("Missing classes");
        return data.classes;
      },
      "daily",
      force,
    );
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
  if (tasks.length)
    void Promise.all(tasks).then(() => {
      if (current !== grades) return;
      transcript = grades.value;
      gc = progress.value;
      paint("degree");
    });
}
export function syncStudy() {
  const s = options.state();
  const auth = JSON.stringify([
    s.campus?.canvas?.data.user_id,
    s.prefs.campus_consent,
    !!s.auth?.cookie_count,
    s.auth?.status === "signed_out",
    s.auth?.login_open,
  ]);
  if (auth !== session) {
    session = auth;
    terms.clear();
    grades = new WidgetData<Transcript>();
    progress = new WidgetData<Report>();
    slots = gc = transcript = undefined;
    options.resetPlanner();
    log = undefined;
    logSeq++;
    if (document.querySelector("dialog[open] :is(.credit-report,.gc-log)"))
      document.querySelector("dialog")?.close();
    paint("schedule");
    paint("degree");
  }
  if (lastDay !== today()) {
    lastDay = today();
    selected = weekday();
    if (!pinnedTerm) {
      term = nowTerm();
      week = termAt("SJTU", today())?.week || 1;
      slots = timetable().value;
    }
    paint("schedule");
  }
  if (!signed() || document.hidden || s.auth?.login_open) return;
  for (const id of ["degree", "schedule"] as const)
    if (document.querySelector(`[data-widget="${id}"]`)) load(id);
}
function matrix(rows: ClassSlot[]) {
  const spans = rows.map((x) => {
    const [lo, hi = lo] = String(x.period || "")
      .split("-")
      .map(Number);
    return { ...x, lo, hi };
  });
  const count = Math.min(16, Math.max(12, ...spans.map((x) => x.hi || 0)));
  let cells = "";
  for (let n = 1; n <= count; n++) {
    cells += `<time>${n}</time>`;
    for (let d = 1; d <= 7; d++) {
      const inSlot = spans.filter(
        (x) => Number(x.day) === d && x.lo <= n && n <= x.hi,
      );
      const x = inSlot[0],
        title = esc(
          inSlot.map((x) => x.title + " · " + (x.room || "")).join(" / "),
        );
      cells += x
        ? `<span class="registered" title="${title}">${n === x.lo ? esc(x.code || x.title) : esc(x.room)}</span>`
        : '<span class="free" aria-hidden="true"></span>';
    }
  }
  return `<div class="week-matrix"><span></span>${days()
    .map((d) => `<b>${d}</b>`)
    .join("")}${cells}</div>`;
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
  options.show(
    tr("每周课表", "Weekly timetable"),
    `<div class="week-detail"><div class="study-line"><select id="study-term" aria-label="${tr("学期", "Term")}">${[nowTerm().year - 1, nowTerm().year, nowTerm().year + 1].flatMap((y) => [3, 12, 16].map((t, i) => `<option value="${y}-${t}" ${y === term.year && t === term.term ? "selected" : ""}>${y}–${y + 1} · ${[tr("秋季", "Fall"), tr("春季", "Spring"), tr("夏季", "Summer")][i]}</option>`)).join("")}</select><select id="study-week" aria-label="${tr("教学周", "Week")}">${Array.from({ length: 24 }, (_, i) => `<option value="${i + 1}" ${week === i + 1 ? "selected" : ""}>${tr("第", "Week ")}${i + 1}${tr("周", "")}</option>`).join("")}</select>${chip("today", tr("本周", "This week"))}</div>
 <p class="micro">${slots ? tr("交大教学信息服务网 · 按原始周次显示，调休以教务通知为准", "SJTU teaching weeks · Check official notices for exceptions") : status("schedule")}</p>
 ${matrix(rows)}
 ${courses(rows, true) || `<p>${tr("本周暂无课程", "No classes this week")}</p>`}
 <div class="study-line">${chip("log", tr("GC 选课记录", "GC registration log"))}${chip("retry-schedule", tr("刷新教务", "Refresh"))}<button data-open="https://coursesel.gc.sjtu.edu.cn/" class="textbutton">${tr("GC 选课", "GC registration")} ↗</button></div></div>`,
  );
}
export function installStudy(o: Options) {
  options = o;
  document.addEventListener("change", (e) => {
    const el = e.target as HTMLSelectElement;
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
    case "week":
      detail();
      break;
    case "report":
      report();
      break;
    case "day":
      selected = Number(b.dataset.day);
      paint("schedule");
      break;
    case "today":
      term = nowTerm();
      week = termAt("SJTU", today())?.week || 1;
      pinnedTerm = false;
      selected = weekday();
      selectTerm();
      break;
    case "retry-degree":
    case "retry-schedule": {
      const id = cmd.slice(6) as Service;
      if (id === "degree") document.querySelector("dialog")?.close();
      load(id, true);
      break;
    }
  }
}
