import { tr } from "./i18n";
import { icon } from "./icons";
import { canvasDefaults } from "./model";
import type { Preferences } from "./types";
import palette from "./palette.js";

type Design = Preferences["canvas_design"];
type Option = [string, string, string];
const themes: Option[] = [
  ["browser", "随浏览器", "Browser"],
  ["sage", "青苔", "Moss"],
  ["apricot", "杏茶", "Apricot"],
  ["iris", "鸢尾", "Iris"],
];

export function canvasPlus(p: Preferences, url: string) {
  const course = url.match(/^gc:\/\/settings\/canvas\/(\d+)$/)?.[1];
  const select = (key: keyof Design, title: string, options: Option[]) =>
    `<label class="browser-setting"><span>${title}</span><select data-design="${key}">${options.map(([id, zh, en]) => `<option value="${id}">${tr(zh, en)}</option>`).join("")}</select></label>`;
  const toggle = (key: string, label: string, desc = "") =>
    `<label class="browser-setting"><span>${label}${desc ? `<small>${desc}</small>` : ""}</span><input type="checkbox" role="switch" data-${key.startsWith("canvas_") ? "pref" : "design"}="${key}"></label>`;
  return `<div id="canvas-options">
    <div class="extension-actions"><button class="outlined" data-open="https://oc.sjtu.edu.cn/">${tr("打开 Canvas", "Open Canvas")}${icon("external")}</button>
    ${course ? `<button class="textbutton" data-open="https://oc.sjtu.edu.cn/courses/${course}/grades">${tr("本课成绩", "Course grades")}${icon("grade")}</button>` : ""}</div>
    ${toggle("canvas_plus", tr("启用 Canvas Plus", "Enable Canvas Plus"), tr("仅作用于交大 Canvas，关闭后保留以下设置。", "Only for SJTU Canvas. Your preferences are kept when disabled."))}
    <fieldset id="canvas-features">
    <h2>${tr("外观", "Appearance")}</h2>
    ${toggle("canvas_theme", tr("为整个 Canvas 网页配色", "Theme the entire Canvas site"), tr("明暗模式与浏览器同步。关闭后只为增强组件配色。", "Follows the browser’s light or dark mode. When off, only added tools are styled."))}
    <div class="canvas-swatches" role="group" aria-label="${tr("配色", "Palette")}">${themes.map(([id, zh, en]) => `<button data-canvas-accent="${id}"><span>${icon("check")}</span>${tr(zh, en)}</button>`).join("")}</div>
    <h2>${tr("课程总览", "Dashboard")}</h2>
    ${toggle("canvas_dashboard", tr("在首页启用课程总览与待办", "Dashboard and planner"))}
    ${p.campus_consent === false ? `<button class="textbutton" data-action="campus-privacy">${tr("需先启用校园服务", "Enable campus services to use the dashboard")}${icon("chevron")}</button>` : ""}
    <fieldset id="canvas-dashboard-settings">
    ${select("cover", tr("课程封面", "Course covers"), [
      ["course", "课程图片优先", "Course images"],
      ["pattern", "几何纹样", "Patterns"],
      ["compact", "紧凑色条", "Compact"],
    ])}
    ${toggle("search", tr("课程搜索", "Course search"))}
    ${select("grades", tr("总览成绩与反馈", "Dashboard grades and feedback"), [
      ["always", "有成绩时显示", "When available"],
      ["hover", "悬停或聚焦时", "On hover or focus"],
      ["hidden", "隐藏", "Hidden"],
    ])}
    <p class="micro">${tr("隐藏时也收起总览的最近反馈。原版 Canvas 仍显示原站内容。", "Hidden also conceals recent feedback on the dashboard. Original Canvas follows the site’s own display settings.")}</p>
    ${toggle("card_tasks", tr("卡片下方显示待交作业", "Upcoming work on cards"))}
    <h2>${tr("待办计划", "Planner")}</h2>
    ${toggle("course_plan", tr("显示本课待办", "Show course tasks"), tr("仅在课程首页、作业、测验和成绩页显示，点击展开。", "Expand the task list on Home, Assignments, Quizzes and Grades."))}
    ${select("progress", tr("完成进度", "Progress"), [
      ["ring", "圆环", "Ring"],
      ["bar", "进度条", "Bar"],
      ["text", "仅文字", "Text only"],
    ])}
    ${select("outer_progress", tr("进度外圈", "Outer ring"), [
      ["off", "关闭", "Off"],
      ["month", "月度进度", "Calendar month"],
      ["all", "所有任务", "All tasks"],
    ])}
    <p class="micro">${tr("外圈用于首页和 Canvas 的圆环。选择全部时，首页统计已同步和本机任务，Canvas 查询今年及前后各十年。", "The outer ring applies to Home and to ring mode on Canvas. All tasks includes synced and local tasks on Home, and up to ten years either side of this year on Canvas.")}</p>
    ${select("week_start", tr("每周起点", "Start of week"), [
      ["monday", "周一", "Monday"],
      ["sunday", "周日", "Sunday"],
      ["rolling", "从今天起七天", "Next seven days"],
    ])}
    ${toggle("group_dates", tr("按日期分组", "Group by date"))}
    </fieldset>
    <h2>${tr("课程文件", "Course files")}</h2>
    ${toggle("file_archive", tr("打包下载 ZIP", "Download as ZIP"), tr("在课程文件页打包，或右键点击文件夹链接。需启用校园服务。单包上限 512 MiB、10000 项。", "Use the Files page or right-click a folder link. Requires campus services. Up to 512 MiB and 10,000 entries per ZIP."))}
    <h2>${tr("成绩页", "Grades page")}</h2>
    ${toggle("canvas_grades", tr("等级线与成绩试算", "Grading scale and estimates"), tr("仅在 Canvas 显示总评等级并提供对应等级线时可用。只有百分数时不推算等级。", "Available when Canvas shows a course grade and its matching scale. A percentage alone never determines a grade."))}
    </fieldset>
  </div>`;
}
export function canvasPreview() {
  return `<aside class="canvas-editor"><div class="theme-title"><h2>${tr("效果预览", "Preview")}</h2><button class="textbutton" data-reset-canvas>${tr("重置样式", "Reset style")}</button></div>
    <div class="canvas-preview" id="canvas-preview"></div>
    <p>${tr("预览使用示例课程。更改会自动应用到已打开的 Canvas 页面。", "The preview uses sample courses. Open Canvas pages update automatically.")}</p></aside>`;
}

function preview(p: Preferences) {
  const d = p.canvas_design;
  if (!p.canvas_plus)
    return `<div class="canvas-off">${icon("courses")}${tr("Canvas Plus 已关闭", "Canvas Plus is off")}</div>`;
  return `<div class="cp-top">${icon("courses")} Canvas <span>${p.canvas_theme ? tr("全站配色", "Site theme") : tr("组件配色", "Tools only")}</span></div>
    ${
      p.canvas_dashboard
        ? `<div class="cp-tools"><b>${tr("课程总览", "Courses")}</b>${d.search ? `<span>${icon("search")}${tr("搜索", "Search")}</span>` : ""}</div>
    <div class="cp-cards">${[
      tr("离散数学", "Discrete Math"),
      tr("大学物理", "Physics"),
    ]
      .map(
        (
          title,
          i,
        ) => `<div class="cp-card"><div class="cp-cover">${d.grades !== "hidden" ? `<b>${i ? 92 : 86}%</b>` : ""}${icon("pin")}</div>
    <strong>${title}</strong><small>${i ? "PHYS 2500" : "MATH 2030"}</small>
    ${d.card_tasks ? `<span>${i ? tr("实验报告", "Lab report") : tr("习题集", "Problem set")}</span>` : ""}</div>`,
      )
      .join("")}</div>
    <div class="cp-plan"><div class="cp-gauge ${d.outer_progress !== "off" ? "double" : ""}">50%</div><div><b>${tr("全部待办", "All tasks")}</b><small>${tr("已完成", "Done")} 1 / 2</small>${d.outer_progress !== "off" && d.progress === "ring" ? `<small>${d.outer_progress === "month" ? tr("本月", "Month") : tr("全部", "All")} · 3 / 8</small>` : ""}</div></div>
    ${d.group_dates ? `<small>${tr("今天", "Today")}</small>` : ""}
    <div class="cp-task"><i></i>${tr("实验报告", "Lab report")}</div>
    <div class="cp-task">${icon("check")}<s>${tr("课堂笔记", "Lecture notes")}</s></div>`
        : ""
    }
    ${p.canvas_grades ? `<div class="cp-grade">${icon("grade")} ${tr("总评等级公布后显示等级线", "Scale after grade publication")}</div>` : ""}`;
}

export function syncCanvas(p: Preferences) {
  const root = document.querySelector<HTMLElement>("#canvas-options");
  const panel = document.querySelector<HTMLElement>("#canvas-preview");
  if (!root || !panel) return;
  const dark = document.documentElement.dataset.theme === "dark";
  const d = p.canvas_design;
  const key = JSON.stringify([
    p.canvas_plus,
    p.canvas_dashboard,
    p.canvas_grades,
    p.canvas_theme,
    p.accent_color,
    p.appearance_style,
    d,
    dark,
    p.language,
  ]);
  if (panel.dataset.current === key) return;
  panel.dataset.current = key;
  root.querySelector<HTMLFieldSetElement>("#canvas-features")!.disabled =
    !p.canvas_plus;
  root.querySelector<HTMLFieldSetElement>(
    "#canvas-dashboard-settings",
  )!.disabled = !p.canvas_dashboard;
  for (const input of root.querySelectorAll<HTMLInputElement>(
    "input[data-pref]",
  ))
    input.checked = p[input.dataset.pref as keyof Preferences] === true;
  for (const control of root.querySelectorAll<
    HTMLInputElement | HTMLSelectElement
  >("[data-design]")) {
    const value = d[control.dataset.design as keyof Design];
    if (control instanceof HTMLSelectElement) control.value = String(value);
    else control.checked = !!value;
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>(
    "[data-canvas-accent]",
  )) {
    const accent = button.dataset.canvasAccent!;
    const colors = palette(
      accent === "browser" ? p.accent_color : accent,
      dark,
      p.appearance_style,
    );
    button.setAttribute("aria-pressed", String(d.accent === accent));
    button.style.setProperty("--sample", colors.accent);
    button.style.setProperty("--sample-bg", colors.soft);
    if (d.accent === accent)
      for (const name of [
        "bg",
        "card",
        "soft",
        "accent",
        "ink",
        "edge",
        "muted",
        "green",
      ])
        panel.style.setProperty("--cp-" + name, colors[name]);
  }
  panel.dataset.cover = d.cover;
  panel.dataset.progress = d.progress;
  panel.dataset.grades = d.grades;
  panel.innerHTML = preview(p);
}

export function installCanvas(prefs: () => Preferences, commit: () => void) {
  document.addEventListener("change", (event) => {
    const el = event.target;
    if (
      !(el instanceof HTMLInputElement || el instanceof HTMLSelectElement) ||
      !el.dataset.design
    )
      return;
    const name = el.dataset.design;
    if (!Object.hasOwn(canvasDefaults, name)) return;
    const value = el instanceof HTMLInputElement ? el.checked : el.value;
    prefs().canvas_design = { ...prefs().canvas_design, [name]: value };
    commit();
  });
  document.addEventListener("click", (event) => {
    const el = (event.target as Element).closest<HTMLElement>(
      "[data-canvas-accent],[data-reset-canvas]",
    );
    if (!el) return;
    if (el.hasAttribute("data-reset-canvas"))
      prefs().canvas_design = { ...canvasDefaults };
    else {
      const accent = el.dataset.canvasAccent as Design["accent"];
      prefs().canvas_design = { ...prefs().canvas_design, accent };
    }
    commit();
  });
}
