import { mobile } from "./native";
import { transferPercent, transferStatus } from "./download-indicator";
import { readerSettings } from "./web-reader";
import { bookingPlus, bookingPreview } from "./booking-plus";
import { canvasPlus, canvasPreview } from "./canvas-plus";
import { campusScope } from "./campus-account";
import { addonSettings } from "./addons";
import { themeEditor, toolbarSettings } from "./appearance";
import { bulkActions } from "./history";
import type { BrowserState, Preferences, Link } from "./types";
import { icon, escapeHTML as esc } from "./icons";
import { t, locale, timeFormat, tr } from "./i18n";
import { builtinSearch, customSearch, searchEngineName } from "./suggestions";
import { permissionSettings } from "./extension-permissions";
export function bytes(value: unknown) {
  const n = Number(value) || 0;
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + " GB";
  return n >= 1048576
    ? (n / 1048576).toFixed(1) + " MB"
    : n >= 1024
      ? (n / 1024).toFixed(1) + " KB"
      : n + " B";
}
const toggle = (label: string, key: string, value: boolean) =>
  `<label class="browser-setting"><span>${t(label)}</span><input type="checkbox" role="switch" data-pref="${key}" ${value ? "checked" : ""}></label>`;
const row = (label: string, content: string) =>
  `<div class="browser-setting"><span>${t(label)}</span>${content}</div>`;
function fontSetting(size: number) {
  return `<div class="browser-setting font-setting">
    <label for="font-size">${t("字体大小")}</label>
    <input type="range" id="font-size" min="14" max="20" step="1" value="${size}">
    <output for="font-size" id="font-size-value">${size} px</output>
    <button class="textbutton" data-action="reset-font-size">${t("重置")}</button>
    <small>${t("调整界面和网页默认字号。网站可指定自己的字号。")}</small>
  </div>`;
}
function searchSettings(p: Preferences) {
  const builtin = builtinSearch(p.search_engine);
  const selected = builtin ? p.search_engine : "custom";
  const active = searchEngineName(p.search_engine, locale() === "en-US");
  const engines = [
    ["bing", "Bing"],
    ["google", "Google"],
    ["baidu", tr("百度", "Baidu")],
    ["custom", tr("自定义", "Custom")],
  ];
  return `${row("默认搜索", `<select id="search-engine">${engines.map(([value, name]) => `<option value="${value}" ${selected === value ? "selected" : ""}>${name}</option>`).join("")}</select>`)}
    <form id="custom-search" ${builtin ? "hidden" : ""}>
      <p class="micro" role="status">${tr("当前搜索引擎", "Current search engine")} · <bdi data-user-content>${esc(active)}</bdi></p>
      <label for="search-template">${tr("自定义搜索地址", "Custom search URL")}</label>
      <div class="search-template-row">
        <input id="search-template" dir="ltr" type="text" maxlength="2048" autocomplete="off" spellcheck="false" placeholder="https://example.org/search?q=%s" value="${customSearch(p.search_engine) ? esc(p.search_engine) : ""}" aria-describedby="search-help search-error">
        <button class="outlined" type="submit">${tr("应用", "Apply")}</button>
      </div>
      <p id="search-error" role="alert" hidden>${tr("请输入有效的 HTTPS 地址，例如 https://example.org/search?q=%s。", "Enter a valid HTTPS URL such as https://example.org/search?q=%s.")}</p>
      <p class="micro" id="search-help">${tr("只允许一个查询参数，值为 %s。请勿包含账号、密码或固定参数。点击应用后，搜索词会在提交时发给该网站，联网建议将关闭。", "Use one query parameter with %s as its value. Credentials and extra parameters are not allowed. Apply to send submitted searches to this site and disable online suggestions.")}</p>
    </form>
    ${mobile ? "" : builtin ? toggle(tr("联网搜索建议", "Online search suggestions"), "search_suggestions", p.search_suggestions) : ""}
    <p class="micro">${mobile ? tr("历史、书签和校园入口仅在本机匹配。", "History, bookmarks and campus shortcuts are matched on device.") : builtin ? tr("开启后，地址栏会将输入的搜索词发给默认搜索引擎。隐私窗口始终关闭。历史和书签仅在本机匹配。", "Send search terms to your default search engine while typing. Always off in private windows. History and bookmarks stay on this device.") : tr("自定义搜索引擎不使用联网搜索建议。历史和书签仅在本机匹配。", "Online suggestions are off for custom search engines. History and bookmarks are matched on this device.")}</p>`;
}

export function settingsView(p: Preferences, s: BrowserState, section: string) {
  const sections = [
    ["appearance", "monitor", "外观"],
    ["startup", "home", "启动时"],
    ["downloads", "download", "下载"],
    ["languages", "language", "语言"],
    ["privacy", "shield", "隐私与安全"],
    ["gc", "calendar", "GC 首页"],
    ["addons", "extensions", "内置扩展"],
    ["extensions", "external", "扩展程序"],
    ...(mobile ? [] : [["advanced", "settings", "高级设置"]]),
    ["about", "info", "关于 Gesus"],
  ];
  let content = "";
  const custom = mobile?.settings(section);
  if (custom) content = custom;
  else if (section === "appearance") {
    content = `<h2>${tr("显示", "Display")}</h2>${row(tr("明暗模式", "Mode"), `<select id="theme"><option value="system" ${p.theme === "system" ? "selected" : ""}>${t("跟随系统")}</option><option value="light" ${p.theme === "light" ? "selected" : ""}>${t("浅色")}</option><option value="dark" ${p.theme === "dark" ? "selected" : ""}>${t("深色")}</option></select>`)}${fontSetting(p.font_size)}${toggle(tr("Canvas Plus 网页配色", "Canvas Plus site colours"), "canvas_theme", p.canvas_theme)}
    ${readerSettings(s.tabs.find((tab) => tab.id === s.active)?.url === "gc://settings/appearance/reader")}`;
    if (!mobile)
      content += `<h2>${tr("工具栏与标签页", "Toolbar and tabs")}</h2>
    ${toggle("显示书签栏", "show_bookmarks_bar", p.show_bookmarks_bar)}${toolbarSettings()}<h2>${t("浏览器栏位置")}</h2>${(
      ["tabs", "toolbar", "sidebar"] as const
    )
      .map((key, i) =>
        row(
          ["标签栏", "工具栏", "侧栏"][i],
          `<select aria-label="${t(["标签栏", "工具栏", "侧栏"][i])}" data-dock="${key}">${[
            ["top", "上方"],
            ["bottom", "下方"],
            ["left", "左侧"],
            ["right", "右侧"],
          ]
            .map(
              ([v, label]) =>
                `<option value="${v}" ${p[key].edge === v ? "selected" : ""}>${t(label)}</option>`,
            )
            .join(
              "",
            )}</select><input aria-label="${t("显示") + (locale() === "en-US" ? " " : "") + t(["标签栏", "工具栏", "侧栏"][i])}" type="checkbox" role="switch" data-visible="${key}" ${p[key].visible ? "checked" : ""}>`,
        ),
      )
      .join(
        "",
      )}<button class="outlined" data-action="reset-chrome">${t("恢复默认栏布局")}</button>`;
  } else if (section === "startup")
    content = `<h2>${t("启动时")}</h2>${toggle("启动时恢复网页标签", "restore_tabs", p.restore_tabs)}${searchSettings(p)}<p class="micro">${locale() === "en-US" ? "New tabs open your GC dashboard." : "新标签页默认打开 GC 首页。"}</p><p class="micro">${locale() === "en-US" ? "Type @gc and a space to find services or a course code locally." : "在地址栏输入 @校 加空格，查找空教室、校车或课程号。校园指令仅在本机匹配。"}</p>`;
  else if (section === "downloads")
    content = `<h2>${t("下载位置")}</h2><div class="download-location"><code data-user-content>${esc(p.download_directory || (s.native ? "" : "~/Downloads"))}</code><button class="outlined" data-action="choose-download-directory">${t("更改")}</button></div>${toggle("下载前询问每个文件的保存位置", "ask_download_location", p.ask_download_location)}${toggle("下载完成后显示提示", "show_download_notice", p.show_download_notice)}<button class="textbutton" data-action="open-download-directory">${t("打开下载文件夹")}${icon("external")}</button>`;
  else if (section === "languages")
    content = `<h2>${t("浏览器语言")}</h2>${row("浏览器语言", `<select id="language" aria-label="${t("浏览器语言")}"><option lang="zh-CN" value="zh-CN" ${p.language === "zh-CN" ? "selected" : ""}>简体中文</option><option lang="en-US" value="en-US" ${p.language === "en-US" ? "selected" : ""}>English</option></select>`)}
      <p class="micro">${mobile ? tr("界面立即切换。系统对话框和隐私浏览跟随设备语言。网页、课程名称和个人内容保留原文。", "The interface changes immediately. System dialogs and private browsing follow your device language. Websites, course titles and your content keep their original language.") : tr("界面立即切换。引擎内置对话框在重启后使用所选语言。网页、课程名称和个人内容保留原文。", "The interface changes immediately. Built-in engine dialogs use this language after restarting. Websites, course titles and your own content keep their original language.")}</p>
      <p class="micro">${tr("校园日程和截止时间按上海时间（UTC+8）显示。时钟和浏览历史使用设备时区。时间采用 24 小时制。", "Campus events and deadlines use Shanghai time (UTC+8). The clock and history use your device time zone. Times use the 24-hour clock.")} · ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}</p>
      <div class="browser-setting"><span>${mobile ? "Android" : "Maple Mono NF CN"}</span><span class="micro" lang="zh-CN">Aa 中文 012345</span></div>`;
  else if (section === "privacy")
    content = `<h2>${t("隐私与安全")}</h2>${s.native ? row("校园服务", `<button class="outlined" data-action="campus-privacy">${t(p.campus_consent ? "已启用 · 管理授权" : "未启用 · 查看授权")}</button>`) : ""}<p>${t("校园会话保存在这台设备。")}</p>${campusScope()}<div class="browser-setting"><span>${t("浏览历史")}</span><button class="outlined" data-action="confirm-clear-history">${t("清除历史记录")}</button></div><p class="micro">${t("只移除本机浏览记录，保留网站登录和下载文件。")}</p><p class="micro">${locale() === "en-US" ? "Normal web pages use Chromium’s sandbox and origin protections. GC session collection is limited to SJTU domains." : "普通网页沿用 Chromium 沙箱与同源隔离，GC 会话收集仅限交大域名。"}</p>`;
  else if (section === "gc")
    content = `<h2>${t("首页组件")}</h2><p>${mobile ? tr("在首页添加组件，用箭头调整顺序。", "Add widgets and use the arrows to reorder them.") : locale() === "en-US" ? "Choose widgets, adjust their size and drag them into place on your home page." : "在首页选择组件、调整宽度和拖动排列。"}</p><div class="settings-actions"><button class="tonal" data-action="customize-home">${t("自定义首页")}</button><button class="outlined" data-action="library">${t("打开组件库")}</button><button class="outlined" data-action="presets">${t("布局预设")}</button><button class="outlined" data-action="export">${t("导出布局")}</button><label class="outlined filebutton">${t("导入布局")}<input type="file" id="import-layout" accept="application/json,.json" hidden></label></div>${toggle("自动同步 Canvas", "canvas_auto_sync", p.canvas_auto_sync)}
    <h2>${tr("本机便签与待办", "Local notes and tasks")}</h2>
    <p class="micro">${tr("单独备份为明文 JSON，不含 Canvas 数据、登录信息或布局。导入前可预览合并数量。", "A separate plain-text JSON backup excludes Canvas data, sign-in details and layout. Review the merge count before importing.")}</p>
    <div class="settings-actions"><button class="outlined" data-action="export-local">${tr("导出便签与待办", "Export notes and tasks")}</button><label class="outlined filebutton">${tr("导入备份", "Import backup")}<input type="file" id="import-local" accept="application/json,.json" hidden></label></div>`;
  else if (section === "booking") content = bookingPlus();
  else if (section === "canvas")
    content = canvasPlus(
      p,
      s.tabs.find((tab) => tab.id === s.active)?.url || "",
    );
  else if (section === "addons") content = addonSettings(p);
  else if (section === "extensions")
    content = `<button class="textbutton" data-settings-open="addons">${t("内置扩展")}${icon("chevron")}</button><h2>${t("Chrome 扩展")}</h2>
    ${s.native && !s.private ? permissionSettings() : ""}
    <p>${tr("仅从可信发布方获取扩展。安装或更新前请核对 manifest.json 中的权限、可访问的网站和内容脚本，尤其是所有网站、标签页和下载权限。", "Use trusted publishers. Before installing or updating, review permissions, site access and content scripts in manifest.json, especially access to all sites, tabs and downloads.")}</p>
    <dl class="extension-compat">
    <dt>${tr("普通标签页", "Regular tabs")}</dt><dd>${tr("网页内容脚本，受站点授权限制", "Content scripts on permitted sites")}</dd>
    <dt>${tr("兼容窗口", "Compatibility window")}</dt><dd>${tr("依赖 Chrome 工具栏或窗口 API 的扩展，具体兼容性取决于扩展", "For Chrome toolbar or window APIs. Compatibility varies by extension.")}</dd>
    <dt>${tr("隐私窗口", "Private windows")}</dt><dd>${tr("扩展停用", "Extensions disabled")}</dd>
    </dl><p>${t("在扩展管理中打开开发者模式，加载包含 manifest.json 的解压目录。")}</p><button class="filled" data-action="extensions">${t("打开扩展管理")}${icon("external")}</button><p class="micro">${t("扩展使用独立的 Gesus 配置，不会读取或修改系统 Chrome 的账号资料。")}</p><p class="micro">${t("内容脚本等可直接运行；依赖原生工具栏或窗口接口的扩展，请在扩展兼容窗口中使用。")}</p>`;
  else if (section === "advanced")
    content = `<h2>${t("高级设置")}</h2><p class="micro">${t("供需要自动化和调试的用户使用。")}</p><div class="browser-setting"><span>${t("Agent 与 MCP 接口")} · <strong>${p.mcp_enabled ? tr("已启用", "On") : tr("已关闭", "Off")}</strong></span><button class="outlined" data-open="gc://automation">${tr("权限与最近调用", "Access and recent calls")}</button></div>${p.mcp_enabled ? `<button class="tonal" data-action="stop-agent">${t("停止并关闭接口")}</button>` : ""}<p class="micro">${t("默认关闭。启用后，外部工具可调用浏览器页面操作。")}</p><button class="textbutton" data-action="devtools">${t("开发者工具")}${icon("external")}</button>`;
  else
    content = `<div class="about-brand"><img src="./gesus.svg" width="54" height="54" alt=""><div><h2>Gesus</h2><small>Powered by TechJI</small></div></div><p>${s.version === "0.0.0-dev" ? (locale() === "en-US" ? "Development build" : "开发构建") : esc(s.version)} · Chromium / CEF 158</p><div class="browser-setting"><span>${t("发布仓库")}</span><button class="textbutton" data-open="https://github.com/${esc(p.release_repository)}">${esc(p.release_repository)} ↗</button></div>${toggle("自动检查新版本", "auto_update_check", p.auto_update_check)}<button class="outlined" data-action="update">${t("检查更新")}</button><div id="update-result" role="status"></div>`;
  const addon =
    section === "canvas"
      ? "Canvas Plus"
      : section === "booking"
        ? "Booking Plus"
        : "";
  const parent = addon ? "addons" : section;
  const heading = addon
    ? `<button class="settings-back" data-settings-open="addons" aria-label="${t("内置扩展")}">${icon("back")}</button>${addon}`
    : t(sections.find((x) => x[0] === section)?.[2] || "设置");
  const compact = `<label class="settings-compact">${icon("settings")}${t("设置")}<select id="settings-section">${sections.map(([id, , label]) => `<option value="${id}" ${id === parent ? "selected" : ""}>${t(label)}</option>`).join("")}</select></label>`;
  return `<div class="browser-settings ${["canvas", "booking", "appearance"].includes(section) ? "has-editor" : ""}">${compact}<aside class="settings-nav"><h1>${icon("settings")}${t("设置")}</h1>${sections.map(([id, ico, label]) => `<button data-settings-section="${id}" aria-current="${parent === id ? "page" : "false"}" class="${parent === id ? "active" : ""}">${icon(ico)}${t(label)}</button>`).join("")}</aside><section class="settings-detail"><h1>${heading}${addon || section === "appearance" ? `<button class="textbutton" data-action="undo-settings" title="${tr("还原进入本页时的设置，不恢复图片文件", "Restore settings from when this page opened. Image files are excluded.")}">${tr("撤销本页改动", "Undo page changes")}</button>` : ""}</h1><div class="settings-card">${content}</div></section>${section === "appearance" ? themeEditor() : section === "canvas" ? canvasPreview() : section === "booking" ? bookingPreview() : ""}</div>`;
}
export function privateInfo() {
  if (mobile)
    return `<section class="private-info">
      <p>${tr("这里不记浏览历史，也不沿用普通标签页的登录状态。", "History is off. Sign-ins are separate from regular tabs.")}</p>
      <p>${tr("切回普通标签页会保留本次会话。结束隐私浏览后，临时网站数据将被清理。", "Switching back keeps this session open. Ending it schedules temporary site data for removal.")}</p>
      <p>${tr("校园同步、扩展、上传与下载已停用。网站和网络管理员仍可能看到你的访问。", "Campus sync, extensions, uploads and downloads are off. Sites and network administrators may still see your activity.")}</p>
    </section>`;
  return `<section class="private-info">
    <p>${t("本窗口不记录浏览历史，不读取普通窗口的登录状态。")}</p>
    <p>${t("临时 Cookie 和网站存储仅供本窗口使用，关窗后清除。")}</p>
    <p>${t("校园同步、扩展和 MCP 已停用。")}</p>
    <p>${t("下载的文件会保留。网站和网络管理员仍可能看到你的访问。")}</p>
  </section>`;
}

type Download = BrowserState["downloads"][number];

// cef_download_interrupt_reason_t codes are persisted with each transfer.
const unsafeDownload = (d: Download) =>
  [7, 11, 12, 14, 35, 39].includes(d.reason ?? 0);
function interruption(d: Download) {
  const code = d.reason ?? 0;
  if (unsafeDownload(d))
    return tr(
      "安全检查、证书或策略异常。请核实来源，勿打开此文件。",
      "Security, certificate or policy issue. Verify the source and do not open this file.",
    );
  if (code === 3) return tr("磁盘空间不足", "Not enough disk space");
  if (code === 2) return tr("没有文件写入权限", "File access denied");
  if (code === 5) return tr("文件名或路径过长", "File name or path too long");
  if (code === 6) return tr("文件过大", "File too large");
  if (code === 21) return tr("网络超时", "Network timed out");
  if (code === 41 || code === 50)
    return tr(
      "下载完成前浏览器已退出",
      "Browser closed before the download finished",
    );
  if ([34, 36].includes(code))
    return tr(
      "网站拒绝访问，请检查登录和权限",
      "Access denied. Check your sign-in and permissions.",
    );
  if (code > 0 && code < 20) return tr("文件写入失败", "Could not write file");
  if (code >= 20 && code < 30)
    return tr("网络请求失败", "Network request failed");
  if (code >= 30 && code < 40)
    return tr("服务器响应异常", "Server response error");
  return tr("未收到具体原因", "No reason reported");
}

function transferLabel(d: Download) {
  const parts = [transferStatus(d), bytes(d.received)];
  if (d.total > 0 && !d.complete) parts[1] += " / " + bytes(d.total);
  if (
    d.in_progress &&
    !d.paused &&
    d.speed > 0 &&
    (d.total <= 0 || d.received < d.total)
  ) {
    parts.push(bytes(d.speed) + "/s");
  }
  if (d.interrupted) parts.push(interruption(d));
  if (d.missing)
    parts.push(tr("上次检查时文件不存在", "File missing at last check"));
  return parts.join(" · ");
}

function timeLeft(d: Download) {
  if (d.paused || !d.in_progress || !(d.speed > 0) || d.total <= d.received)
    return "";
  const seconds = Math.ceil((d.total - d.received) / d.speed);
  const minutes = Math.ceil(seconds / 60);
  const en = locale() === "en-US";
  if (seconds < 60) return en ? `~${seconds}s left` : `约剩 ${seconds} 秒`;
  if (minutes < 60) return en ? `~${minutes} min left` : `约剩 ${minutes} 分钟`;
  const hours = (seconds / 3600).toFixed(1);
  return en ? `~${hours} h left` : `约剩 ${hours} 小时`;
}

function isExtensionDownload(d: Download, state: BrowserState) {
  return !mobile && state.native && !state.private && /\.crx$/i.test(d.name);
}

export function downloadNotice(state: BrowserState, id: string) {
  const d = state.downloads.find((row) => row.id === id && row.complete);
  if (!d) return "";
  const extension = isExtensionDownload(d, state);
  const label = t(extension ? "加载扩展" : "打开文件");
  const name = esc(d.name);
  const key = esc(d.id);
  return `<button class="notice-file" data-download="${extension ? "import-crx" : "open"}" data-id="${key}" title="${label} · ${esc(d.path || d.name)}" aria-label="${label} · ${name}">
    <span class="file-icon">${icon("check")}</span>
    <span class="download-details">
      <span class="file-title"><b data-user-content dir="auto">${name}</b></span>
      <small role="status">${transferLabel(d)}${extension ? " · " + label : ""}</small>
    </span>
  </button>
  <button class="iconbutton" data-download="show" data-id="${key}" title="${t("在文件夹中显示")}" aria-label="${t("在文件夹中显示")}">${icon("folder")}</button>
  <button class="iconbutton" data-cmd="close" title="${t("关闭")}" aria-label="${t("关闭")}">${icon("close")}</button>`;
}

// The shell cannot start a network download. CEF needs a web view in
// this window, including when retrying a saved failure after a restart.
function hasDownloadHost(state: BrowserState) {
  return state.tabs.some((tab) => /^https?:\/\//i.test(tab.url));
}

function downloadCards(
  rows: Download[],
  compact: boolean,
  state: BrowserState,
) {
  if (!rows.length)
    return `<div class="manager-empty">${icon("download")}<p>${t("没有下载记录")}</p></div>`;
  const hasHost = hasDownloadHost(state);
  return rows
    .map((d) => {
      const key = esc(d.id);
      const amount = transferPercent(d.received, d.total);
      const glyph =
        d.interrupted || d.missing
          ? "info"
          : d.complete
            ? "check"
            : d.canceled
              ? "close"
              : d.paused
                ? "pause"
                : "download";
      const action = (cmd: string, label: string, glyph: string) =>
        `<button data-download="${cmd}" data-id="${key}">${icon(glyph)}${t(label)}</button>`;
      const actions = d.complete
        ? (isExtensionDownload(d, state)
            ? action("import-crx", "加载扩展", "extensions")
            : action("open", "打开文件", "external")) +
          action("show", "在文件夹中显示", "folder")
        : d.in_progress
          ? (d.paused
              ? action("resume", "继续", "play")
              : action("pause", "暂停", "pause")) +
            action("cancel", "取消", "close")
          : d.interrupted && d.retryable && hasHost
            ? action("retry", tr("重新下载", "Retry download"), "reload")
            : "";
      return `<article class="download-card manager-entry" data-file-state="${glyph}" data-search="${esc(String(d.name || "").toLowerCase())}">
      <div class="file-icon">${icon(glyph)}</div>
      <div class="download-details">
        <div class="file-title"><b data-user-content dir="auto" title="${esc(d.name)}">${esc(d.name)}</b>
          ${d.in_progress ? `<strong>${amount === null ? "" : amount + "%"}</strong>` : ""}</div>
        ${!compact && d.url ? `<small data-user-content title="${esc(d.url)}">${esc(d.url)}</small>` : ""}
        ${!compact && d.complete && d.path ? `<small class="download-path" data-user-content dir="auto">${esc(d.path)}</small>` : ""}
        <p>${transferLabel(d)}</p>
        ${d.interrupted && d.retryable && !hasHost ? `<p>${tr("请在此窗口打开原网站后重试。", "Open the original site in this window, then try again.")}</p>` : ""}
        ${d.interrupted && !d.retryable && !compact && !unsafeDownload(d) ? `<p>${tr("请从原网站重新下载。", "Retry from the original website.")}</p>` : ""}
        ${d.in_progress ? `<progress aria-label="${esc(d.name)}" max="100"${amount === null ? "" : ` value="${amount}"`}></progress>` : ""}
        ${actions ? `<div class="file-actions">${actions}${d.in_progress ? `<small>${timeLeft(d)}</small>` : ""}</div>` : ""}
      </div>
      ${!d.in_progress ? `<button class="iconbutton" data-download="remove" data-id="${key}" aria-label="${t("从记录中移除")}" title="${t("从记录中移除")}">${icon("close")}</button>` : ""}
    </article>`;
    })
    .join("");
}
function visibleFiles(state: BrowserState, compact: boolean) {
  const recent = state.downloads.slice().reverse();
  // Keep long downloads reachable even after several small files finish.
  return [
    ...recent.filter((d) => d.in_progress),
    ...recent.filter((d) => !d.in_progress),
  ].slice(0, compact ? 4 : 500);
}
export function downloadRows(s: BrowserState, compact = false) {
  return `<div id="download-list" data-compact="${compact}">${downloadCards(visibleFiles(s, compact), compact, s)}</div>`;
}

// A progress tick can arrive between pointerdown and pointerup.
export function syncDownloads(previous: BrowserState, next: BrowserState) {
  const list = document.getElementById("download-list");
  if (!list) return;
  const compact = list.dataset.compact === "true";
  const before = visibleFiles(previous, compact);
  const rows = visibleFiles(next, compact);
  if (
    before.length !== rows.length ||
    (hasDownloadHost(previous) !== hasDownloadHost(next) &&
      rows.some((d) => d.interrupted && d.retryable)) ||
    rows.some((d, i) => {
      const p = before[i];
      return (
        d.id !== p.id ||
        d.name !== p.name ||
        d.url !== p.url ||
        d.path !== p.path ||
        d.reason !== p.reason ||
        d.retryable !== p.retryable ||
        d.missing !== p.missing ||
        d.in_progress !== p.in_progress ||
        d.paused !== p.paused ||
        d.canceled !== p.canceled ||
        d.complete !== p.complete ||
        d.interrupted !== p.interrupted
      );
    })
  ) {
    list.innerHTML = downloadCards(rows, compact, next);
    const filter = document.getElementById(
      "manager-search",
    ) as HTMLInputElement | null;
    if (filter) filter.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  rows.forEach((d, i) => {
    if (!d.in_progress) return;
    const card = list.children[i];
    const label = card.querySelector("p")!;
    const text = transferLabel(d);
    if (label.textContent !== text) label.textContent = text;
    const progress = card.querySelector("progress")!;
    const amount = transferPercent(d.received, d.total);
    const percent = card.querySelector("strong")!;
    const value = amount === null ? "" : amount + "%";
    if (percent.textContent !== value) percent.textContent = value;
    const remaining = card.querySelector(".file-actions small")!;
    const eta = timeLeft(d);
    if (remaining.textContent !== eta) remaining.textContent = eta;
    if (amount === null) progress.removeAttribute("value");
    else if (progress.value !== amount || !progress.hasAttribute("value"))
      progress.value = amount;
  });
}
function resultText(n: number, total: number) {
  return n === total
    ? tr(`共 ${n} 项`, `${n} ${n === 1 ? "result" : "results"}`)
    : tr(`${n} / ${total} 项`, `${n} of ${total}`);
}

export function searchField(
  id: "manager-search" | "tab-search",
  label: string,
  total: number,
) {
  return `<div class="${id === "manager-search" ? id : "surface-search"}" role="search">
    ${icon("search")}<input id="${id}" type="search" placeholder="${label}" aria-label="${label}">
    <output for="${id}">${resultText(total, total)}</output>
    <button type="button" class="iconbutton" data-clear-search="${id}" aria-label="${tr("清除搜索", "Clear search")}" hidden>${icon("close")}</button>
  </div>`;
}

export function installListSearch() {
  document.addEventListener("click", (event) => {
    const id = (event.target as Element).closest<HTMLElement>(
      "[data-clear-search]",
    )?.dataset.clearSearch;
    if (!id) return;
    const input = document.getElementById(id) as HTMLInputElement;
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  });
  document.addEventListener("input", (event) => {
    const field = event.target as HTMLInputElement;
    if (field.id !== "manager-search" && field.id !== "tab-search") return;
    const tabs = field.id === "tab-search";
    const query = field.value.trim().toLowerCase();
    const rows = document.querySelectorAll<HTMLElement>(
      tabs
        ? ".surface-tabs > [data-search]"
        : ".browser-manager .manager-entry",
    );
    let matches = 0;
    for (const row of rows) {
      row.hidden = !row.dataset.search?.includes(query);
      if (!row.hidden) matches++;
    }
    for (const day of document.querySelectorAll<HTMLDetailsElement>(
      ".history-day",
    )) {
      const count = day.querySelectorAll("article:not([hidden])").length;
      day.hidden = count === 0;
      if (query && count) day.open = true;
      day.querySelector("summary span")!.textContent = String(count);
    }
    const container = field.parentElement!;
    container.querySelector("output")!.textContent = resultText(
      matches,
      rows.length,
    );
    container.querySelector("button")!.hidden = !field.value;
    document.getElementById("manager-empty-search")!.hidden =
      !query || matches > 0;
    const empty = document.querySelector<HTMLElement>(
      ".browser-manager .manager-empty",
    );
    if (empty) empty.hidden = !!query;
  });
}

function linkEntries(entries: Link[], kind: string) {
  const history = kind === "history";
  const bookmarks = kind === "bookmarks";
  const days = new Map<string, string[]>();
  const date = new Intl.DateTimeFormat(locale(), { dateStyle: "long" });
  const time = timeFormat("device");
  const rows = entries.map((l, index) => {
    const url = esc(l.url);
    const title = esc(l.title || l.url);
    const action = bookmarks
      ? `data-edit-bookmark="${url}"`
      : history
        ? `data-delete-history="${url}" data-time="${l.time}"`
        : `data-delete-reading="${url}"`;
    const row = `<article class="link-entry manager-entry" data-search="${esc((l.title + " " + l.url).toLowerCase())}">
      ${history ? `<input type="checkbox" data-visit="${index}" aria-label="${title}">` : ""}
      <button class="entry-open" data-open="${url}" title="${title}&#10;${url}">${icon(bookmarks ? "star" : "globe")}<span data-user-content><b>${title}</b><small>${url}</small></span></button>
      ${history ? `<time>${time.format(l.time * 1000)}</time>` : ""}
      <button class="iconbutton" ${action} title="${t(bookmarks ? "编辑" : "删除")}" aria-label="${t(bookmarks ? "编辑" : "删除")} · ${title}">${icon(bookmarks ? "edit" : "trash")}</button>
    </article>`;
    if (history) {
      const day = date.format(l.time * 1000);
      if (!days.has(day)) days.set(day, []);
      days.get(day)!.push(row);
    }
    return row;
  });
  if (!history) return rows.join("");
  return [...days]
    .map(
      ([date, visits]) =>
        `<details class="history-day" open><summary>${date} · <span>${visits.length}</span></summary>${visits.join("")}</details>`,
    )
    .join("");
}

export function managerView(kind: string, s: BrowserState, folder: string) {
  const p = s.prefs;
  const bookmarks = kind === "bookmarks",
    history = kind === "history";
  const title = t(
    bookmarks
      ? "书签管理器"
      : history
        ? "浏览历史"
        : kind === "downloads"
          ? "下载"
          : "稍后阅读",
  );
  const list: Link[] =
    kind === "reading" ? p.reading : bookmarks ? p.bookmarks : p.history;
  const entries = list.filter(
    (l) => !bookmarks || folder === "*" || (l.folder || "") === folder,
  );
  return `<div class="browser-manager"><header><h1>${icon(bookmarks ? "star" : history ? "history" : kind === "reading" ? "bookmark" : "download")}${title}</h1>${searchField("manager-search", t(bookmarks ? "搜索书签" : history ? "搜索历史记录" : kind === "reading" ? "搜索稍后阅读" : "搜索下载内容"), kind === "downloads" ? visibleFiles(s, false).length : entries.length)}${kind === "downloads" && !s.private ? `<button class="iconbutton" data-settings-open="downloads" title="${t("下载位置")}">${icon("settings")}</button>` : bookmarks ? `<button class="outlined" data-action="add-bookmark">${t("添加书签")}</button><button class="iconbutton" data-action="new-bookmark-folder" title="${t("新建文件夹")}">${icon("folder")}</button>` : history ? `<button class="outlined" data-action="confirm-clear-history">${t("清除历史记录")}</button>` : ""}</header>
    <p id="manager-empty-search" role="status" class="micro" hidden>${t("没有匹配的结果")}</p>
    ${history && entries.length ? bulkActions() : ""}
    ${kind === "reading" ? `<p class="micro">${tr("打开网页，在浏览器菜单的“稍后阅读”旁点 +。仅保存本机链接，不标记已读，也不保存离线副本。", "Open a web page and click + next to Reading list in the browser menu. Only links are saved on this device. Read status and offline copies are unavailable.")}</p>` : ""}${
      kind === "downloads"
        ? `<p class="micro">${t("移除记录不会删除文件。")}</p>${downloadRows(s)}`
        : `<div class="manager-columns">${bookmarks ? `<nav class="bookmark-folders"><button data-bookmark-folder="*" class="${folder === "*" ? "active" : ""}">${icon("star")}${t("全部")}</button><button data-bookmark-folder="" class="${folder === "" ? "active" : ""}">${icon("folder")}${t("书签栏")}</button>${p.bookmark_folders.map((f) => `<button data-bookmark-folder="${esc(f)}" class="${folder === f ? "active" : ""}">${icon("folder")}<span data-user-content>${esc(f)}</span></button>`).join("")}<div class="bookmark-files"><label class="outlined filebutton">${t("导入 HTML")}<input type="file" id="import-bookmarks" accept=".html,.htm,text/html" hidden></label><button class="outlined" data-action="export-bookmarks">${t("导出 HTML")}</button></div>${folder && folder !== "*" ? `<button data-action="edit-folder">${icon("edit")}${t("编辑文件夹")}</button>` : ""}</nav>` : ""}<section class="manager-items">${
            entries.length
              ? linkEntries(entries, kind)
              : `<div class="manager-empty">${icon(history ? "history" : bookmarks ? "star" : "bookmark")}<p>${t(kind === "reading" ? "暂无稍后阅读" : history ? "没有浏览历史" : "无书签")}</p></div>`
          }</section></div>`
    }</div>`;
}
