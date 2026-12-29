import { icon } from "./icons";
import { tr } from "./i18n";
import type { Preferences } from "./types";

const providers = [
  ["degree", "MyDegree", "MyDegree"],
  ["bpm", "及时办与 GC APPs", "Just in Time and GC APPs"],
  ["canvas", "Canvas", "Canvas"],
  ["academics", "交大教务", "SJTU Academics"],
  ["latex", "LaTeX 文档助手", "SJTU LaTeX"],
  ["atlas", "Atlas · 问卷登录", "Atlas · Questionnaire"],
  ["other", "其他交大站点", "Other SJTU sites"],
] as const;

export function syncAddonSettings(p: Preferences) {
  const sites = document.querySelector<HTMLFieldSetElement>("#login-sites");
  if (sites) sites.disabled = !p.quick_login;
  const submit = document.querySelector<HTMLInputElement>(
    '[data-pref="atlas_auto_submit"]',
  );
  if (submit)
    submit.disabled = !p.quick_login || !p.quick_login_sites.includes("atlas");
  for (const input of document.querySelectorAll<HTMLInputElement>(
    ".addon input[data-pref], #login-sites input, [data-pref='canvas_plus']",
  )) {
    const site = input.dataset.loginSite;
    const checked = site
      ? p.quick_login_sites.includes(site)
      : p[input.dataset.pref as keyof Preferences] === true;
    if (input.checked !== checked) input.checked = checked;
  }
}
export function addonSettings(p: Preferences) {
  const toggle = (
    key: "media_tools" | "quick_login" | "project_plus" | "atlas_auto_submit",
    name: string,
    desc: string,
    ico: string,
  ) =>
    `<label class="browser-setting addon"><span class="addon-icon">${icon(ico)}</span><span><b>${name}</b><small>${desc}</small></span>
    <input type="checkbox" role="switch" data-pref="${key}" ${p[key] ? "checked" : ""} ${key === "atlas_auto_submit" && (!p.quick_login || !p.quick_login_sites.includes("atlas")) ? "disabled" : ""}></label>`;
  return `<h2>${tr("课程与学习", "Courses")}</h2>
    <div class="browser-setting addon addon-detail">
    <button data-settings-open="canvas"><span class="addon-icon">${icon("courses")}</span><span><b>Canvas Plus</b><small>${tr("课程总览、待办、等级线与外观", "Dashboard, tasks, grading scale and appearance")}</small></span>${icon("chevron")}</button>
    <input aria-label="Canvas Plus" type="checkbox" role="switch" data-pref="canvas_plus" ${p.canvas_plus ? "checked" : ""}></div>
    <div class="browser-setting addon addon-detail">
    <button data-settings-open="booking"><span class="addon-icon">${icon("calendar")}</span><span><b>Booking Plus</b><small>${tr("学院会议室、实验室与交大图书馆座位", "GC meeting rooms, labs and SJTU library seats")}</small></span>${icon("chevron")}</button>
    <input aria-label="Booking Plus" type="checkbox" role="switch" data-pref="booking_plus" ${p.booking_plus ? "checked" : ""}></div>
    ${toggle("project_plus", "Project Plus", tr("工导项目助手，记录加工进度、借还和工位安排", "Workshop checklists for fabrication, equipment loans and lab bookings."), "workshop")}
    <h2>${tr("网页媒体", "Web media")}</h2>
    ${toggle("media_tools", tr("媒体工具", "Media tools"), tr("管理网页音视频、播放速度、下载与定时抽帧", "Use the puzzle icon for playback speed, downloads and frame exports."), "media")}
    <h2>jAccount · Atlas</h2>
    ${toggle("quick_login", tr("快捷登录", "Quick sign-in"), tr("在所选站点使用 jAccount。Atlas 通过问卷登录后返回课程。", "Use jAccount on selected sites. Atlas uses a questionnaire and returns to your course."), "user")}
    <fieldset id="login-sites" ${p.quick_login ? "" : "disabled"} aria-label="${tr("使用快捷登录的站点", "Quick sign-in sites")}">
      ${providers.map(([site, zh, en]) => `<label><input type="checkbox" data-login-site="${site}" ${p.quick_login_sites.includes(site) ? "checked" : ""}><span>${tr(zh, en)}</span></label>`).join("")}
    </fieldset>
    ${toggle("atlas_auto_submit", tr("自动提交 Atlas 登录问卷", "Submit Atlas login questionnaire"), tr("勾选 Atlas 后可用。Cloudflare 验证通过后自动填入并提交随机码。扫码或交互验证需本人完成。", "Requires Atlas above. Submit the code after Cloudflare verification. Complete any interactive checks yourself."), "key")}
    <div class="addon-note">${icon("info")}<span>${tr("首次用 jAccount 登录 LaTeX 可能使原密码失效。其他交大站点仅匹配 HTTPS 登录页上明确标注的站内 jAccount 链接。", "First-time jAccount sign-in to LaTeX may disable the old password. Other SJTU sites require a labeled, same-site jAccount link on an HTTPS login page.")}</span></div>
    <p class="micro">${tr("内置扩展仅在普通窗口中可用。", "Built-ins are available in regular windows only.")}</p>`;
}

export function currentCourse(url: string) {
  return url.match(
    /^https:\/\/oc\.sjtu\.edu\.cn\/courses\/(\d+)(?:[/?#]|$)/,
  )?.[1];
}
export function extensionList(p: Preferences, url: string) {
  const web = /^https?:\/\//.test(url);
  const items: string[] = [];
  function row(
    key: string,
    glyph: string,
    title: string,
    note: string,
    cmd?: string,
  ) {
    const body = `<span class="addon-icon">${icon(glyph)}</span><span><b>${title}</b><small>${note}</small></span>`;
    items.push(
      cmd
        ? `<button class="extension-row" data-addon="${key}" data-cmd="${cmd}">${body}${icon("chevron")}</button>`
        : `<div class="extension-row" data-addon="${key}">${body}</div>`,
    );
  }
  if (web && p.media_tools)
    row(
      "media_tools",
      "media",
      tr("媒体工具", "Media tools"),
      tr(
        "检测、倍速、下载和抽帧",
        "Scan, change speed, download or export frames",
      ),
      "media",
    );
  if (p.canvas_plus)
    row(
      "canvas_plus",
      "courses",
      "Canvas Plus",
      tr("总览、待办、等级线与外观", "Courses, tasks, grades & style"),
      "canvas-plus",
    );
  if (p.booking_plus)
    row(
      "booking_plus",
      "calendar",
      "Booking Plus",
      tr("会议室、实验室与图书馆座位", "Book rooms, labs and library seats"),
      "booking-plus",
    );
  if (p.project_plus)
    row(
      "project_plus",
      "workshop",
      "Project Plus",
      tr("打开工导项目助手", "Open the workshop"),
      "project-plus",
    );
  if (!web && p.media_tools)
    row(
      "media_tools",
      "media",
      tr("媒体工具", "Media tools"),
      tr("打开网页后可用", "Available on web pages"),
    );
  if (p.quick_login) {
    const sites = providers
      .filter(([id]) => p.quick_login_sites.includes(id))
      .map(([, zh, en]) => tr(zh, en));
    row(
      "quick_login",
      "user",
      tr("快捷登录", "Quick sign-in"),
      sites.join(" · ") || tr("未选择站点", "No sites selected"),
    );
  }
  return (
    items.join("") ||
    `<p class="extension-empty">${tr("没有启用的内置扩展", "No built-ins enabled")}</p>`
  );
}
