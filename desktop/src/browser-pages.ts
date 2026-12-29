import { transferPercent, transferStatus } from "./download-indicator";
import { readerSettings } from "./web-reader";
import { bookingPlus, bookingPreview } from "./booking-plus";
import { canvasPlus, canvasPreview } from "./canvas-plus";
import { addonSettings } from "./addons";
import { themeEditor, toolbarSettings } from "./appearance";
import { bulkActions } from "./history";
import type { BrowserState, Preferences, Link } from "./types";
import { icon, escapeHTML as esc } from "./icons";
import { t, locale, tr } from "./i18n";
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
    ["advanced", "settings", "高级设置"],
    ["about", "info", "关于 Gesus"],
  ];
  let content = "";
  if (section === "appearance")
    content = `<h2>${tr("显示", "Display")}</h2>${row(tr("明暗模式", "Mode"), `<select id="theme"><option value="system" ${p.theme === "system" ? "selected" : ""}>${t("跟随系统")}</option><option value="light" ${p.theme === "light" ? "selected" : ""}>${t("浅色")}</option><option value="dark" ${p.theme === "dark" ? "selected" : ""}>${t("深色")}</option></select>`)}${fontSetting(p.font_size)}${toggle(tr("Canvas Plus 网页配色", "Canvas Plus site colours"), "canvas_theme", p.canvas_theme)}
    ${readerSettings(s.tabs.find((tab) => tab.id === s.active)?.url === "gc://settings/appearance/reader")}<h2>${tr("工具栏与标签页", "Toolbar and tabs")}</h2>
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
  else if (section === "startup")
    content = `<h2>${t("启动时")}</h2>${toggle("启动时恢复网页标签", "restore_tabs", p.restore_tabs)}${row(
      "默认搜索",
      `<select id="search-engine">${[
        ["bing", "Bing"],
        ["google", "Google"],
        ["baidu", "百度"],
      ]
        .map(
          ([v, label]) =>
            `<option value="${v}" ${p.search_engine === v ? "selected" : ""}>${label}</option>`,
        )
        .join("")}</select>`,
    )}${toggle(tr("联网搜索建议", "Online search suggestions"), "search_suggestions", p.search_suggestions)}<p class="micro">${tr("开启后，地址栏会将输入的搜索词发给默认搜索引擎。隐私窗口始终关闭。历史和书签仅在本机匹配。", "Send search terms to your default search engine while typing. Always off in private windows. History and bookmarks stay on this device.")}</p><p class="micro">${locale() === "en-US" ? "Type @gc and a space to find services or a course code locally." : "在地址栏输入 @校 加空格，查找空教室、校车或课程号。校园指令仅在本机匹配。"}</p>`;
  else if (section === "downloads")
    content = `<h2>${t("下载位置")}</h2><div class="download-location"><code data-user-content>${esc(p.download_directory || (s.native ? "" : "~/Downloads"))}</code><button class="outlined" data-action="choose-download-directory">${t("更改")}</button></div>${toggle("下载前询问每个文件的保存位置", "ask_download_location", p.ask_download_location)}${toggle("下载完成后显示提示", "show_download_notice", p.show_download_notice)}<button class="textbutton" data-action="open-download-directory">${t("打开下载文件夹")}${icon("external")}</button>`;
  else if (section === "languages")
    content = `<h2>${t("浏览器语言")}</h2>${row("浏览器语言", `<select id="language"><option value="zh-CN" ${p.language === "zh-CN" ? "selected" : ""}>简体中文</option><option value="en-US" ${p.language === "en-US" ? "selected" : ""}>English</option></select>`)}<p class="micro">${locale() === "en-US" ? "Interface changes immediately. Built-in engine dialogs use this language after restarting. Website content is not translated." : "界面立即切换。引擎内置对话框在重启后使用所选语言，不翻译网页内容。"}</p><div class="browser-setting"><span>Maple Mono NF CN</span><span class="micro">Aa 中文 012345</span></div>`;
  else if (section === "privacy")
    content = `<h2>${t("隐私与安全")}</h2>${s.native ? row("校园服务", `<button class="outlined" data-action="campus-privacy">${t(p.campus_consent ? "已启用 · 管理授权" : "未启用 · 查看授权")}</button>`) : ""}<p>${t("校园会话保存在这台设备。")}</p><div class="browser-setting"><span>${t("浏览历史")}</span><button class="outlined" data-action="confirm-clear-history">${t("清除历史记录")}</button></div><p class="micro">${t("只移除本机浏览记录，保留网站登录和下载文件。")}</p><p class="micro">${locale() === "en-US" ? "Normal web pages use Chromium’s sandbox and origin protections. GC session collection is limited to SJTU domains." : "普通网页沿用 Chromium 沙箱与同源隔离，GC 会话收集仅限交大域名。"}</p>`;
  else if (section === "gc")
    content = `<h2>${t("首页组件")}</h2><p>${locale() === "en-US" ? "Choose widgets, adjust their size and drag them into place on your home page." : "在首页选择组件、调整宽度和拖动排列。"}</p><div class="settings-actions"><button class="tonal" data-action="customize-home">${t("自定义首页")}</button><button class="outlined" data-action="library">${t("打开组件库")}</button><button class="outlined" data-action="presets">${t("布局预设")}</button><button class="outlined" data-action="export">${t("导出布局")}</button><label class="outlined filebutton">${t("导入布局")}<input type="file" id="import-layout" accept="application/json,.json" hidden></label></div>${toggle("自动同步 Canvas", "canvas_auto_sync", p.canvas_auto_sync)}`;
  else if (section === "booking") content = bookingPlus();
  else if (section === "canvas")
    content = canvasPlus(
      p,
      s.tabs.find((tab) => tab.id === s.active)?.url || "",
    );
  else if (section === "addons") content = addonSettings(p);
  else if (section === "extensions")
    content = `<button class="textbutton" data-settings-open="addons">${t("内置扩展")}${icon("chevron")}</button><h2>${t("Chrome 扩展")}</h2><p>${t("在扩展管理中打开开发者模式，加载包含 manifest.json 的解压目录。")}</p><button class="filled" data-action="extensions">${t("打开扩展管理")}${icon("external")}</button><p class="micro">${t("扩展使用独立的 Gesus 配置，不会读取或修改系统 Chrome 的账号资料。")}</p><p class="micro">${t("内容脚本等可直接运行；依赖原生工具栏或窗口接口的扩展，请在扩展兼容窗口中使用。")}</p>`;
  else if (section === "advanced")
    content = `<h2>${t("高级设置")}</h2><p class="micro">${t("供需要自动化和调试的用户使用。")}</p><div class="browser-setting"><span>${t("Agent 与 MCP 接口")}</span><button class="outlined" data-open="gc://automation">${t("设置")}</button></div><p class="micro">${t("默认关闭。启用后，外部工具可调用浏览器页面操作。")}</p><button class="textbutton" data-action="devtools">${t("开发者工具")}${icon("external")}</button>`;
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
  return `<div class="browser-settings ${["canvas", "booking", "appearance"].includes(section) ? "has-editor" : ""}">${compact}<aside class="settings-nav"><h1>${icon("settings")}${t("设置")}</h1>${sections.map(([id, ico, label]) => `<button data-settings-section="${id}" aria-current="${parent === id ? "page" : "false"}" class="${parent === id ? "active" : ""}">${icon(ico)}${t(label)}</button>`).join("")}</aside><section class="settings-detail"><h1>${heading}</h1><div class="settings-card">${content}</div></section>${section === "appearance" ? themeEditor() : section === "canvas" ? canvasPreview() : section === "booking" ? bookingPreview() : ""}</div>`;
}
type Download = BrowserState["downloads"][number];

function transferLabel(d: Download) {
  const parts = [transferStatus(d), bytes(d.received)];
  if (d.total > 0 && !d.complete) parts[1] += " / " + bytes(d.total);
  if (d.in_progress && !d.paused && d.speed > 0) {
    parts.push(bytes(d.speed) + "/s");
  }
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
  return state.native && !state.private && /\.crx$/i.test(d.name);
}

export function downloadNotice(state: BrowserState, id: string) {
  const d = state.downloads.find((row) => row.id === id && row.complete);
  if (!d) return "";
  const extension = isExtensionDownload(d, state);
  const label = t(extension ? "加载扩展" : "打开文件");
  const name = esc(d.name);
  const key = esc(d.id);
  return `<button class="notice-file" data-download="${extension ? "import-crx" : "open"}" data-id="${key}" title="${label} · ${name}" aria-label="${label} · ${name}">
    <span class="file-icon">${icon("check")}</span>
    <span class="download-details">
      <span class="file-title"><b data-user-content dir="auto">${name}</b></span>
      <small role="status">${transferLabel(d)}${extension ? " · " + label : ""}</small>
    </span>
  </button>
  <button class="iconbutton" data-download="show" data-id="${key}" title="${t("在文件夹中显示")}" aria-label="${t("在文件夹中显示")}">${icon("folder")}</button>
  <button class="iconbutton" data-cmd="close" title="${t("关闭")}" aria-label="${t("关闭")}">${icon("close")}</button>`;
}

function downloadCards(
  rows: Download[],
  compact: boolean,
  state: BrowserState,
) {
  if (!rows.length)
    return `<div class="manager-empty">${icon("download")}<p>${t("没有下载记录")}</p></div>`;
  return rows
    .map((d) => {
      const key = esc(d.id);
      const amount = transferPercent(d.received, d.total);
      const glyph = d.complete
        ? "check"
        : d.interrupted
          ? "info"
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
          : "";
      return `<article class="download-card manager-entry" data-file-state="${glyph}" data-search="${esc(String(d.name || "").toLowerCase())}">
      <div class="file-icon">${icon(glyph)}</div>
      <div class="download-details">
        <div class="file-title"><b data-user-content dir="auto" title="${esc(d.name)}">${esc(d.name)}</b>
          ${d.in_progress ? `<strong>${amount === null ? "" : amount + "%"}</strong>` : ""}</div>
        ${!compact ? `<small data-user-content>${esc(d.url)}</small>` : ""}
        <p>${transferLabel(d)}</p>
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
    rows.some((d, i) => {
      const p = before[i];
      return (
        d.id !== p.id ||
        d.name !== p.name ||
        d.url !== p.url ||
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
    if (filter?.value)
      filter.dispatchEvent(new Event("input", { bubbles: true }));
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
  return `<div class="browser-manager"><header><h1>${icon(bookmarks ? "star" : history ? "history" : kind === "reading" ? "bookmark" : "download")}${title}</h1><label class="manager-search">${icon("search")}<input id="manager-search" placeholder="${t(bookmarks ? "搜索书签" : history ? "搜索历史记录" : kind === "reading" ? "搜索稍后阅读" : "搜索下载内容")}"></label>${kind === "downloads" && !s.private ? `<button class="iconbutton" data-settings-open="downloads" title="${t("下载位置")}">${icon("settings")}</button>` : bookmarks ? `<button class="outlined" data-action="add-bookmark">${t("添加书签")}</button><button class="iconbutton" data-action="new-bookmark-folder" title="${t("新建文件夹")}">${icon("folder")}</button>` : history ? `<button class="outlined" data-action="confirm-clear-history">${t("清除历史记录")}</button>` : ""}</header>${history && entries.length ? bulkActions() : ""}${
    kind === "downloads"
      ? `<p class="micro">${t("移除记录不会删除文件。")}</p>${downloadRows(s)}`
      : `<div class="manager-columns">${bookmarks ? `<nav class="bookmark-folders"><button data-bookmark-folder="*" class="${folder === "*" ? "active" : ""}">${icon("star")}${t("全部")}</button><button data-bookmark-folder="" class="${folder === "" ? "active" : ""}">${icon("folder")}${t("书签栏")}</button>${p.bookmark_folders.map((f) => `<button data-bookmark-folder="${esc(f)}" class="${folder === f ? "active" : ""}">${icon("folder")}<span data-user-content>${esc(f)}</span></button>`).join("")}<div class="bookmark-files"><label class="outlined filebutton">${t("导入 HTML")}<input type="file" id="import-bookmarks" accept=".html,.htm,text/html" hidden></label><button class="outlined" data-action="export-bookmarks">${t("导出 HTML")}</button></div>${folder && folder !== "*" ? `<button data-action="edit-folder">${icon("edit")}${t("编辑文件夹")}</button>` : ""}</nav>` : ""}<section class="manager-items">${
          entries.length
            ? entries
                .map(
                  (l, index) =>
                    `<article class="link-entry manager-entry" data-search="${esc((l.title + " " + l.url).toLowerCase())}">${history ? `<input type="checkbox" data-visit="${index}" aria-label="${esc(l.title || l.url)}">` : ""}<button class="entry-open" data-open="${esc(l.url)}">${icon(bookmarks ? "star" : "globe")}<span data-user-content><b>${esc(l.title || l.url)}</b><small>${esc(l.url)}</small></span></button>${history ? `<time>${new Date(l.time * 1000).toLocaleString(locale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</time>` : ""}<button class="iconbutton" ${bookmarks ? `data-edit-bookmark="${esc(l.url)}"` : kind === "reading" ? `data-delete-reading="${esc(l.url)}"` : `data-delete-history="${esc(l.url)}" data-time="${l.time}"`} title="${t(bookmarks ? "编辑" : "删除")}">${icon(bookmarks ? "edit" : "trash")}</button></article>`,
                )
                .join("")
            : `<div class="manager-empty">${icon("star")}<p>${t(kind === "reading" ? "暂无稍后阅读" : history ? "没有浏览历史" : "无书签")}</p></div>`
        }</section></div>`
  }<p id="manager-empty-search" class="micro" hidden>${t("没有匹配的结果")}</p></div>`;
}
