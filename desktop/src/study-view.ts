import { api } from "./native";
import { locale } from "./i18n";
import { escapeHTML as esc, icon } from "./icons";
import { addDays, shanghaiDay, termAt } from "./calendar";
import {
  audit,
  overlaps,
  semester,
  weekSet,
  type Course,
  type Draft,
  type ClassSlot,
  type Transcript,
} from "./study";
import type { Preferences, BrowserState } from "./types";
const tr = (zh: string, en: string) => (locale() === "en-US" ? en : zh);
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
  prefs: () => Preferences;
  save: () => void;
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
const requests = {
  schedule: { next: 0, seq: 0, error: false },
  degree: { next: 0, seq: 0, error: false },
};
type Service = keyof typeof requests;
function clear(id: Service) {
  requests[id].seq++;
  requests[id].next = 0;
  requests[id].error = false;
  if (id === "schedule") slots = undefined;
  else {
    transcript = undefined;
    gc = undefined;
  }
}
function drafts() {
  return options.prefs().course_drafts.filter((x) => x.term === key());
}
function all() {
  return [...(slots || []), ...drafts()].sort(cmp);
}
function weekRows() {
  return all().filter((x) => !x.weeks || weekSet(x.weeks).has(week));
}
function signed() {
  return options.state().native && !!options.state().auth?.cookie_count;
}
function status(id: Service) {
  const login = chip("login", tr("登录 jAccount", "Sign in to jAccount"));
  if (!signed())
    return options.state().native
      ? login
      : tr("桌面版连接交大教务", "SJTU sync in desktop app");
  return requests[id].error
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
   <div class="study-line"><span>MyDegree · ${tr("已获与在修", "Earned + in progress")}</span>${chip("report", tr("查看明细", "Details") + " →")}</div></div>`;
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
function courses(rows: ClassSlot[], expanded = false) {
  return rows
    .map(
      (c) =>
        `<div class="slot ${c.id ? "draft" : ""}"><time>${expanded ? label(Number(c.day)) + " " : ""}${esc(c.period)}${tr(" 节", "")}</time><div><b data-user-content>${esc(c.title)}</b><small>${[c.code, c.room, c.teacher, expanded ? c.weeks : ""].filter(Boolean).map(esc).join(" · ")}</small></div>${rows.some((x) => overlaps(c, x)) ? `<strong>${tr("冲突", "Clash")}</strong>` : ""}${c.id ? chip("draft", tr("模拟", "Draft") + " ✎", `data-id="${esc(c.id)}"`) : ""}</div>`,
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
          .map((x) => `<i class="${x.id ? "draft" : ""}"></i>`)
          .join("")}</span></button>`,
    )
    .join("")}</div>
 <div class="study-list">${courses(day) || `<div class="campus-state">${slots ? tr("这天没有排课", "No classes on this day") : status("schedule")}</div>`}</div>
 <div class="study-line"><span>${slots ? tr("本周 ", "This week · ") + rows.length + tr(" 次课", " classes") : tr("本机模拟排课", "Local planning")}</span>${chip("draft", "＋ " + tr("模拟排课", "Plan class"))}</div></div>`;
}
export function studyWidget(id: Service) {
  return id === "schedule" ? schedule() : degree();
}
function paint(id: Service) {
  const el = document.querySelector(`[data-widget="${id}"] .widget-body`);
  if (el) el.innerHTML = studyWidget(id);
  if (id === "schedule" && document.querySelector("dialog[open] .week-detail"))
    detail();
}
async function load(id: Service) {
  const item = requests[id],
    seq = ++item.seq;
  item.next = Date.now() + 1800000;
  item.error = false;
  if (!signed()) return;
  try {
    const [v, report] = await Promise.all([
      api("campus.query", { service: id, ...term }).catch(() => null),
      id === "degree"
        ? api("campus.query", { service: "mydegree" }).catch(() => null)
        : null,
    ]);
    if (!v && !report) throw Error();
    if (seq !== item.seq) return;
    if (id === "schedule") slots = v.result.classes;
    else {
      gc = report?.result;
      transcript = v?.result;
      if (!gc && !transcript) throw Error();
    }
  } catch {
    if (seq !== item.seq) return;
    item.error = true;
    item.next = Date.now() + 180000;
  }
  paint(id);
}
export function syncStudy() {
  const s = options.state();
  const auth = JSON.stringify([
    s.campus?.canvas?.data.user_id,
    !!s.auth?.cookie_count,
    s.auth?.status === "needs_login",
    s.auth?.login_open,
  ]);
  if (auth !== session) {
    session = auth;
    clear("degree");
    clear("schedule");
    catalogTicket++;
    results = [];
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
      clear("schedule");
    }
    paint("schedule");
  }
  if (!signed() || document.hidden || s.auth?.login_open) return;
  for (const id of ["degree", "schedule"] as const)
    if (
      Date.now() > requests[id].next &&
      document.querySelector(`[data-widget="${id}"]`)
    )
      void load(id);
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
      const name = `${label(d)} · ${n} · ${title || tr("模拟排课", "Plan class")}`;
      cells += x
        ? `<span class="${x.id ? "planned" : "registered"}" title="${title}">${n === x.lo ? esc(x.code || x.title) : esc(x.room)}</span>`
        : `<button data-study="cell" data-day="${d}" data-period="${n}" aria-label="${name}" title="${name}">+</button>`;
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
 ${v.courses.map((c, i) => `<div class="course-line"><code>${esc(c.code)}</code><span>${esc(c.title)}<small>${esc(c.room)}</small></span><small>${esc(c.term)} · ${esc(c.credits)} ${unit()}</small>${chip("reuse", tr("模拟", "Plan"), `data-index="${i}"`)}</div>`).join("") || tr("暂无记录", "No records")}`;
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
    `<div class="week-detail"><div class="study-line"><select id="study-term" aria-label="${tr("学期", "Term")}">${[nowTerm().year - 1, nowTerm().year, nowTerm().year + 1].flatMap((y) => [3, 12, 16].map((t, i) => `<option value="${y}-${t}" ${y === term.year && t === term.term ? "selected" : ""}>${y}–${y + 1} · ${[tr("秋季", "Fall"), tr("春季", "Spring"), tr("夏季", "Summer")][i]}</option>`)).join("")}</select><select id="study-week" aria-label="${tr("教学周", "Week")}">${Array.from({ length: 24 }, (_, i) => `<option value="${i + 1}" ${week === i + 1 ? "selected" : ""}>${tr("第", "Week ")}${i + 1}${tr("周", "")}</option>`).join("")}</select>${chip("today", tr("本周", "This week"))}${chip("draft", "＋ " + tr("模拟排课", "Plan class"))}</div>
 <p class="micro">${slots ? tr("交大教学信息服务网 · 按原始周次显示，调休以教务通知为准", "SJTU teaching weeks · Check official notices for exceptions") : status("schedule")}</p>
 ${matrix(rows)}
 ${courses(rows, true) || `<p>${tr("本周暂无课程", "No classes this week")}</p>`}
 ${
   drafts().some((x) => !rows.includes(x))
     ? `<details><summary>${tr("其他周的模拟课程", "Drafts in other weeks")}</summary>${courses(
         drafts().filter((x) => !rows.includes(x)),
         true,
       )}</details>`
     : ""
 }
 <div class="study-line">${chip("log", tr("GC 选课记录", "GC registration log"))}${chip("retry-schedule", tr("刷新教务", "Refresh"))}<button data-open="https://coursesel.gc.sjtu.edu.cn/" class="textbutton">${tr("GC 选课", "GC registration")} ↗</button></div></div>`,
  );
}
let results: Course[] = [],
  catalogTicket = 0;
function editor(id?: string, day = selected) {
  const row = drafts().find((c) => c.id === id);
  const [start, end = start] = (row?.period || "1-2").split("-");
  options.show(
    tr("模拟排课", "Plan a class"),
    `<form id="study-search"><input name="search" placeholder="${tr("按课号或名称搜索 GC 课程目录", "Search GC by course code or name")}" maxlength="38" required><button class="tonal">${tr("搜索", "Search")}</button></form><div id="catalog-results" role="status"></div>
 <form id="study-form" data-id="${esc(id)}"><label>${tr("课程", "Class")}<input required name="title" maxlength="125" value="${esc(row?.title)}"></label><label>${tr("课号", "Code")}<input name="code" maxlength="40" value="${esc(row?.code)}"></label>
 <label>${tr("上课地点", "Room")}<input name="room" maxlength="60" value="${esc(row?.room)}"></label>
 <label>${tr("星期", "Day")}<select name="day">${days()
   .map(
     (d, i) =>
       `<option value="${i + 1}" ${(row?.day || day) === i + 1 ? "selected" : ""}>${d}</option>`,
   )
   .join("")}</select></label>
 <label>${tr("开始节次", "First period")}<input name="start" type="number" min="1" max="16" required value="${esc(start)}"></label><label>${tr("结束节次", "Last period")}<input name="end" type="number" min="1" max="16" required value="${esc(end)}"></label>
 <label>${tr("周次", "Weeks")}<input name="weeks" required maxlength="60" value="${esc(row?.weeks || "1-16")}"></label>
 <div class="study-line">${row ? chip("remove", tr("删除", "Delete"), `data-id="${esc(row.id)}"`) : ""}<button type="submit" class="filled">${tr("保存", "Save")}</button></div>
 <p class="micro">${tag()} · ${tr("仅保存在本机，不提交选课。请核对实际开课时间。", "Local only. Check actual times before registration.")}</p><p id="study-warning" role="status"></p></form>`,
  );
}
async function search(text: string, start = 0) {
  const out = document.querySelector<HTMLElement>("#catalog-results")!,
    ticket = ++catalogTicket;
  out.textContent = tr("正在查询…", "Searching…");
  try {
    if (!signed()) throw Error();
    const { result } = await api("campus.query", {
      service: "catalog",
      search: text.trim(),
      start,
    });
    if (ticket !== catalogTicket || !out.isConnected) return;
    results = result.courses;
    out.innerHTML =
      results
        .map((c, i) =>
          chip(
            "choose",
            `${esc(c.code)} · ${esc(c.title)} · ${esc(c.credits)} ${unit()}`,
            `data-index="${i}"`,
          ),
        )
        .join("") || tr("没有匹配课程", "No matches");
    for (const idx of [start - 20, start + 20])
      if (idx >= 0 && idx < result.total)
        out.insertAdjacentHTML(
          "beforeend",
          chip(
            "page",
            idx < start ? "←" : "→",
            `data-index="${idx}" data-search="${esc(text)}"`,
          ),
        );
  } catch {
    out.textContent = tr(
      "请检查 GC 登录。也可以直接填写课程。",
      "Check your GC login or enter details manually.",
    );
  }
}
function save(form: HTMLFormElement) {
  const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
  const warnings = form.querySelector<HTMLElement>("#study-warning")!;
  if (
    !f.title.trim() ||
    Number(f.start) > Number(f.end) ||
    !f.weeks.split(/[,，]/).every((v) => {
      const m = v.trim().match(/^(\d+)(?:-(\d+))?$/);
      return (
        m &&
        +m[1] > 0 &&
        Number(m[2] || m[1]) >= +m[1] &&
        Number(m[2] || m[1]) <= 24
      );
    })
  ) {
    warnings.textContent = tr(
      "请检查课程、节次与周次，如 1-8,10,12。",
      "Check the title, periods and weeks, e.g. 1-8,10,12.",
    );
    return;
  }
  if (!form.dataset.id && options.prefs().course_drafts.length >= 250) {
    warnings.textContent = tr(
      "最多保存 250 条模拟排课",
      "Limit of 250 local drafts",
    );
    return;
  }
  const row: Draft = {
    id: form.dataset.id || crypto.randomUUID(),
    title: f.title.trim(),
    code: f.code.trim(),
    room: f.room.trim(),
    day: +f.day,
    period: f.start + "-" + f.end,
    weeks: f.weeks,
    term: key(),
  };
  const conflict = all().find(
    (c) => (!c.id || c.id !== row.id) && overlaps(row, c),
  );
  if (conflict) {
    warnings.textContent =
      tr("与以下课程冲突，请调整时间 · ", "Time conflict · ") + conflict.title;
    return;
  }
  const prefs = options.prefs();
  prefs.course_drafts = [
    ...prefs.course_drafts.filter((c) => c.id !== row.id),
    row,
  ];
  options.save();
  selected = row.day;
  if (!weekSet(row.weeks).has(week)) week = Number([...weekSet(row.weeks)][0]);
  paint("schedule");
  detail();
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
      clear("schedule");
      void load("schedule");
    } else if (el.id === "study-week") {
      week = Number(el.value);
      pinnedTerm = true;
    } else return;
    paint("schedule");
  });
  document.addEventListener("submit", (e) => {
    const form = e.target as HTMLFormElement;
    if (!["study-form", "study-search"].includes(form.id)) return;
    e.preventDefault();
    if (form.id === "study-form") save(form);
    else void search(String(new FormData(form).get("search")));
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
    case "cell": {
      editor(undefined, Number(b.dataset.day));
      const form = document.querySelector<HTMLFormElement>("#study-form")!;
      for (const key of ["start", "end"])
        form.querySelector<HTMLInputElement>("[name=" + key + "]")!.value =
          b.dataset.period!;
      form.querySelector<HTMLInputElement>("[name=weeks]")!.value =
        String(week);
      break;
    }
    case "reuse": {
      const row = log?.courses[Number(b.dataset.index)];
      if (!row) break;
      editor();
      document.querySelector<HTMLInputElement>(
        "#study-form [name=title]",
      )!.value = String(row.title || row.code).slice(0, 125);
      document.querySelector<HTMLInputElement>(
        "#study-form [name=code]",
      )!.value = String(row.code || "").slice(0, 40);
      break;
    }
    case "login":
      void options.login();
      break;
    case "draft":
      editor(b.dataset.id);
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
      clear("schedule");
      paint("schedule");
      void load("schedule");
      break;
    case "page":
      void search(b.dataset.search!, Number(b.dataset.index));
      break;
    case "choose": {
      const c = results[Number(b.dataset.index)];
      document.querySelector<HTMLInputElement>(
        "#study-form [name=title]",
      )!.value = c.title.slice(0, 125);
      document.querySelector<HTMLInputElement>(
        "#study-form [name=code]",
      )!.value = c.code.slice(0, 40);
      document.querySelector("#catalog-results")!.replaceChildren();
      break;
    }
    case "remove":
      options.prefs().course_drafts = options
        .prefs()
        .course_drafts.filter((c) => c.id !== b.dataset.id);
      options.save();
      paint("schedule");
      detail();
      break;
    case "retry-degree":
    case "retry-schedule": {
      const id = cmd.slice(6) as Service;
      if (id === "degree") document.querySelector("dialog")?.close();
      clear(id);
      paint(id);
      void load(id);
      break;
    }
  }
}
