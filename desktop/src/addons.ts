import { icon } from "./icons";
import { locale } from "./i18n";
import type { Preferences } from "./types";

export const tr = (zh: string, en: string) => (locale() === "en-US" ? en : zh);
const providers = [
  ["degree", "MyDegree", "MyDegree"],
  ["bpm", "及时办", "Just in Time"],
  ["canvas", "Canvas", "Canvas"],
  ["academics", "交大教务", "SJTU Academics"],
  ["latex", "LaTeX 文档助手", "SJTU LaTeX"],
  ["other", "其他交大站点", "Other SJTU sites"],
] as const;

export function syncAddonSettings(p: Preferences) {
  const sites = document.querySelector<HTMLFieldSetElement>("#login-sites");
  if (!sites) return;
  sites.disabled = !p.quick_login;
  for (const input of document.querySelectorAll<HTMLInputElement>(
    ".addon input[data-pref], #login-sites input",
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
    key: "canvas_dashboard" | "canvas_grades" | "quick_login",
    name: string,
    desc: string,
    ico: string,
  ) =>
    `<label class="browser-setting addon"><span class="addon-icon">${icon(ico)}</span><span><b>${name}</b><small>${desc}</small></span>
    <input type="checkbox" role="switch" data-pref="${key}" ${p[key] ? "checked" : ""}></label>`;
  return `<h2>Canvas</h2>
    ${toggle("canvas_dashboard", tr("课程总览", "Course dashboard"), tr("在 Canvas 首页搜索、置顶课程，查看本周计划和最近反馈。", "Search and pin courses, review the week and see recent feedback on Canvas."), "courses")}
    ${toggle("canvas_grades", tr("等级线与成绩试算", "Grading scale & estimates"), tr("在成绩页列出课程提供的等级线，计算离上一档还差多少。", "See published cutoffs and the gap to the next grade on each Grades page."), "grade")}
    ${p.campus_consent === false ? `<button class="textbutton" data-action="campus-privacy">${tr("启用校园服务以读取课程总览", "Enable campus services for the course dashboard")}${icon("chevron")}</button>` : ""}
    <h2>jAccount</h2>
    ${toggle("quick_login", tr("自动选择 jAccount", "Choose jAccount automatically"), tr("下次访问时点击所选网站的登录入口。验证和授权仍由你完成。", "Select the sign-in link on your next visit. You still complete verification and consent."), "user")}
    <fieldset id="login-sites" ${p.quick_login ? "" : "disabled"} aria-label="${tr("使用快捷登录的站点", "Quick sign-in sites")}">
      ${providers.map(([site, zh, en]) => `<label><input type="checkbox" data-login-site="${site}" ${p.quick_login_sites.includes(site) ? "checked" : ""}><span>${tr(zh, en)}</span></label>`).join("")}
    </fieldset>
    <div class="addon-note">${icon("info")}<span>${tr("首次用 jAccount 登录 LaTeX 可能使原密码失效。其他交大站点仅匹配 HTTPS 登录页上明确标注的站内 jAccount 链接。", "First-time jAccount sign-in to LaTeX may disable the old password. Other SJTU sites require a labeled, same-site jAccount link on an HTTPS login page.")}</span></div>
    <p class="micro">${tr("内置扩展仅在普通窗口中可用。", "Built-ins are available in regular windows only.")}</p>`;
}
