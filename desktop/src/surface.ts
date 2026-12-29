import { readerItem, readerHost } from "./web-reader";
import { panelSize } from "./popup-layout";
import { followTheme } from "./theme";
import { tabTitle } from "./tab-strip";
import { mountMedia } from "./media";
import { currentCourse, extensionList, showAddonStatus } from "./addons";
import { api, closeTargets, pageSignal, pollState, readState } from "./native";
import { startAddressSurface } from "./address";
import { icon, escapeHTML as esc } from "./icons";
import { t, setLanguage, accountStatus, shortcutLabel, tr } from "./i18n";
import {
  downloadNotice,
  downloadRows,
  syncDownloads,
  searchField,
  installListSearch,
} from "./browser-pages";
import type { BrowserState } from "./types";
const query = new URLSearchParams(location.search);
export const surfaceKind = query.get("surface") || "";
const targetID = Number(query.get("tab"));
const downloadID = query.get("download_id");
const item = (
  ico: string,
  label: string,
  cmd: string,
  shortcut = "",
  disabled = false,
) =>
  `<button class="menu-item" data-cmd="${cmd}"${disabled ? " disabled" : ""}>${icon(ico)}<span>${t(label)}</span>${shortcut ? `<kbd>${shortcutLabel(shortcut)}</kbd>` : ""}</button>`;
let state: BrowserState;
function showError(error: unknown) {
  const app =
    document.querySelector("#browser-menu") ?? document.querySelector("#app")!;
  let message = document.querySelector(".surface-error");
  if (!message) {
    message = document.createElement("p");
    message.className = "surface-error";
    app.append(message);
  }
  message.textContent = String(error);
}

const target = () =>
  state.tabs.find((t) => t.id === (targetID || state.active)) ||
  state.tabs.find((t) => t.id === state.active)!;
function profileView() {
  const a = state.auth,
    connected =
      a && ["connected", "checking", "saved", "offline"].includes(a.status);
  return `<div class="profile-heading"><div class="profile-avatar">${connected ? esc((a.name || "GC").slice(0, 1)) : icon("user")}</div><h2 data-user-content>${esc(connected ? a.name : "jAccount")}</h2><p>${accountStatus(a?.status)}</p></div><section class="menu-group">${connected ? item("reload", "立即同步", "sync") + item("user", "重新登录", "login") : item("user", "登录校园账号", "login")}${item("calendar", "GC 首页", "home")}${item("settings", "设置", "settings")}</section><p class="profile-note">${t("校园会话保存在这台设备。")}</p>`;
}
function menuView() {
  const tab = target();
  const group = (...rows: string[]) => rows.join("");
  const sections = (...groups: string[]) => groups.join("<hr>");
  const create = group(
    item("plus", "新建标签页", "new", "Ctrl+T"),
    state.private ? "" : item("monitor", "新建窗口", "new-window", "Ctrl+N"),
    state.native
      ? item("shield", "新建隐私窗口", "new-private", "Ctrl+Shift+N")
      : "",
  );
  const tabs = item("search", "搜索标签页", "tabs", "Ctrl+Shift+A");
  const downloads = item("download", "下载", "downloads", "Ctrl+J");
  const zoom = `<div class="menu-zoom"><span>${t("缩放")}</span>
    <button class="iconbutton" data-cmd="zoom-out" aria-label="${t("缩小")}">${icon("minus")}</button>
    <button data-cmd="zoom-reset" id="zoom-value">${tab.zoom || 100}%</button>
    <button class="iconbutton" data-cmd="zoom-in" aria-label="${t("放大")}">${icon("plus")}</button>
    <button class="iconbutton" data-cmd="fullscreen" title="${t("全屏")}">${icon("fullscreen")}</button></div>`;
  const find = item("search", "在网页中查找", "find", "Ctrl+F");
  const print = item("print", "打印", "print", "Ctrl+P");
  const devtools = item("monitor", "开发者工具", "devtools");
  if (state.private)
    return sections(
      create,
      tabs + downloads,
      zoom + find + print + devtools,
      item("exit", "关闭隐私窗口", "exit"),
    );
  const reading = `<div class="menu-reading">${item("bookmark", "稍后阅读", "reading")}${
    tab.url.startsWith("gc://")
      ? ""
      : `<button class="iconbutton" data-cmd="reading-add" title="${t("加入稍后阅读")}" aria-label="${t("加入稍后阅读")}">${icon("plus")}</button>`
  }</div>`;
  const main = sections(
    create,
    group(
      item("history", "浏览历史", "history", "Ctrl+H"),
      downloads,
      item("star", "书签管理器", "bookmarks"),
      reading,
    ),
    group(
      zoom,
      readerItem(state.prefs, tab.url),
      find,
      `<button class="menu-item" data-cmd="more" aria-controls="menu-tools" aria-expanded="false">${icon("extensions")}<span>${t("更多工具")}</span>${icon("chevron")}</button>`,
    ),
    item("settings", "设置", "settings") + item("exit", "退出", "exit"),
  );
  const more = sections(
    item("back", "返回主菜单", "menu-back"),
    tabs +
      (state.recently_closed?.length
        ? item("history", "重新打开关闭的标签", "restore", "Ctrl+Shift+T")
        : ""),
    item("user", "校园账号", "account") + item("calendar", "校历", "calendar"),
    group(
      print,
      item("extensions", "扩展程序", "extension-list"),
      item("settings", "管理 Chrome 扩展", "extensions"),
      /^https?:\/\//.test(tab.url)
        ? item("external", "在扩展兼容窗口打开", "compatible")
        : "",
      devtools,
    ),
    item("info", "关于 Gesus", "about"),
  );
  return `<section id="menu-main">${main}</section><section id="menu-tools" hidden>${more}</section>`;
}
function switchMenu(more: boolean) {
  document.getElementById("menu-main")!.hidden = more;
  document.getElementById("menu-tools")!.hidden = !more;
  const trigger =
    document.querySelector<HTMLButtonElement>('[data-cmd="more"]')!;
  trigger.setAttribute("aria-expanded", String(more));
  (more
    ? document.querySelector<HTMLButtonElement>('[data-cmd="menu-back"]')
    : trigger
  )?.focus();
}
function bookmarkView() {
  const tab = target(),
    link = state.prefs.bookmarks.find((b) => b.url === tab.url);
  return `<div class="surface-heading"><h2>${t(link ? "编辑书签" : "添加书签")}</h2><button class="iconbutton" data-cmd="close" aria-label="${t("关闭")}">${icon("close")}</button></div><form id="bookmark-form"><input type="hidden" name="old_url" value="${esc(link?.url || "")}"><label>${t("名称")}<input name="title" required maxlength="500" value="${esc(link?.title || tab.title)}"></label><label>${t("网址")}<input name="url" required value="${esc(link?.url || tab.url)}"></label><label>${t("文件夹")}<select name="folder"><option value="">${t("书签栏")}</option>${state.prefs.bookmark_folders.map((f) => `<option value="${esc(f)}" ${link?.folder === f ? "selected" : ""}>${esc(f)}</option>`).join("")}</select></label><div class="surface-actions">${link ? `<button type="button" class="textbutton" data-cmd="delete-bookmark">${t("删除")}</button>` : ""}<button type="button" class="textbutton" data-cmd="bookmarks">${t("书签管理器")}</button><button class="filled" type="submit">${t("保存")}</button></div></form>`;
}
function tabView() {
  const tab = target();
  const group = (...items: string[]) =>
    `<section class="menu-group">${items.join("")}</section>`;
  return (
    group(
      item("reload", "刷新", "reload"),
      item(
        "copy",
        "复制标签页",
        "duplicate",
        "",
        tab.url.startsWith("chrome://extensions/"),
      ),
      state.private ? "" : item("external", "移至新窗口", "detach"),
      item("pin", tab.pinned ? "取消固定" : "固定标签页", "pin"),
      item(
        tab.muted ? "volume" : "mute",
        tab.muted ? "取消静音" : "静音标签页",
        "mute",
      ),
    ) +
    group(
      item("close", "关闭标签页", "close-tab", "Ctrl+W"),
      item(
        "close",
        "关闭其他标签页",
        "close-others",
        "",
        !closeTargets(state.tabs, tab.id, false).length,
      ),
      item(
        "close",
        "关闭右侧标签页",
        "close-right",
        "",
        !closeTargets(state.tabs, tab.id, true).length,
      ),
      state.recently_closed?.length
        ? item("history", "重新打开关闭的标签", "restore", "Ctrl+Shift+T")
        : "",
    )
  );
}
function tabList() {
  return `<div class="surface-heading"><h2>${t("搜索标签页")}</h2><button class="iconbutton" data-cmd="close">${icon("close")}</button></div>${searchField("tab-search", t("搜索标签页"), state.tabs.length)}<p id="manager-empty-search" role="status" class="micro" hidden>${t("没有匹配的标签页")}</p><div class="surface-tabs">${state.tabs.map((tab) => `<button data-activate="${tab.id}" data-search="${esc((tabTitle(tab, state.private) + " " + tab.title + " " + tab.url).toLowerCase())}">${icon(tab.url.startsWith("gc://") ? "home" : "globe")}<span data-user-content><b>${esc(tabTitle(tab, state.private))}</b><small>${state.private && tab.url === "gc://home" ? "" : esc(tab.url)}</small></span></button>`).join("")}</div>`;
}

function showExtensions(app: HTMLElement) {
  const tab = target();
  const web = /^https?:\/\//.test(tab.url);
  app.innerHTML = `<div class="surface-heading"><h2>${t("扩展程序")}</h2>
    <button class="iconbutton" data-cmd="close" aria-label="${t("关闭")}">${icon("close")}</button></div>
    <div class="extension-list">${extensionList(state.prefs, tab.url)}<div id="chrome-extensions"></div></div>
    <section class="menu-group extension-actions">
      ${item("settings", "管理内置扩展", "addons")}
      ${state.native ? item("extensions", "管理 Chrome 扩展", "extensions") : ""}
      ${state.native ? item("download", "从本地加载 CRX…", "import-crx") : ""}
      ${state.native && web ? item("external", "在扩展兼容窗口打开", "compatible") : ""}
    </section>`;
  if (state.native) void loadChromeExtensions(app);
  if (web && state.native && !state.private) {
    const list = app.querySelector<HTMLElement>(".extension-list")!;
    const rows = list.querySelectorAll<HTMLElement>("[data-addon]");
    if (!rows.length) return;
    showAddonStatus(
      list,
      Object.fromEntries(
        [...rows].map((row) => [row.dataset.addon, "loading"]),
      ),
    );
    // Read only while this popup is open. A same-document navigation or
    // an asynchronous mount can change the result without changing the tab.
    let timer: number | undefined;
    pageSignal.addEventListener("abort", () => clearTimeout(timer), {
      once: true,
    });
    const check = async () => {
      if (!list.isConnected || pageSignal.aborted) return;
      if (document.hidden) {
        document.addEventListener("visibilitychange", check, {
          once: true,
          signal: pageSignal,
        });
        return;
      }
      const response = await api(
        "ui.addons.status",
        { tab_id: tab.id },
        pageSignal,
      ).catch(() => null);
      if (!list.isConnected || pageSignal.aborted) return;
      showAddonStatus(list, response?.result);
      timer = window.setTimeout(check, 1200);
    };
    void check();
  }
}

async function loadChromeExtensions(app: HTMLElement) {
  const list = app.querySelector<HTMLElement>("#chrome-extensions")!;
  try {
    const { result } = await api("ui.extensions.list", {}, pageSignal);
    if (!Array.isArray(result)) throw Error();
    for (const entry of result) {
      if (typeof entry?.name !== "string" || !/^[a-p]{32}$/.test(entry.id))
        continue;
      const button = document.createElement("button");
      button.className = "extension-row";
      button.dataset.cmd = "extensions";
      button.dataset.extensionId = entry.id;
      button.innerHTML = `<span class="addon-icon">${icon("extensions")}</span><span><b data-user-content>${esc(entry.name)}</b><small>${tr("Chrome 扩展详情", "Chrome extension details")}</small></span>${icon("chevron")}`;
      list.append(button);
    }
  } catch {
    if (pageSignal.aborted) return;
    list.className = "extension-empty";
    list.textContent = tr(
      "Chrome 扩展列表暂时不可用",
      "Chrome extensions unavailable",
    );
  }
  if (!list.isConnected) return;
  const height = panelSize("extensions", state).height + list.offsetHeight;
  if (height === innerHeight) return;
  void api("ui.popup.fit", { kind: "extensions", height }).catch(showError);
}

function render() {
  const app = document.querySelector<HTMLElement>("#app")!;
  setLanguage(state.prefs.language);
  document.documentElement.toggleAttribute("data-private", !!state.private);
  followTheme(state.prefs, state.private);
  if (surfaceKind === "download-notice") {
    app.innerHTML = downloadNotice(state, downloadID || "");
    if (!app.childElementCount) return void close();
    const dismiss = () => window.setTimeout(() => void close(), 5000);
    let timer = dismiss();
    pageSignal.addEventListener("abort", () => clearTimeout(timer), {
      once: true,
    });
    app.addEventListener("pointerenter", () => clearTimeout(timer));
    app.addEventListener("pointerleave", () => {
      clearTimeout(timer);
      timer = dismiss();
    });
    return;
  }
  if (surfaceKind === "addons") {
    mountMedia(app, state, target());
    return;
  }
  if (surfaceKind === "extensions") {
    showExtensions(app);
    return;
  }
  app.innerHTML =
    surfaceKind === "menu"
      ? `<div id="browser-menu">${menuView()}</div>`
      : surfaceKind === "account"
        ? profileView()
        : surfaceKind === "bookmark"
          ? bookmarkView()
          : surfaceKind === "tab"
            ? tabView()
            : surfaceKind === "tabs"
              ? tabList()
              : surfaceKind === "downloads"
                ? `<div class="surface-heading"><h2>${t("下载")}</h2><button class="textbutton" data-cmd="downloads">${t("全部")}</button></div>${downloadRows(state, true)}`
                : `<form id="find-form"><input id="find-text" autocomplete="off" placeholder="${t("在网页中查找")}"><span id="find-count" role="status" aria-live="polite">0/0</span><button class="iconbutton" type="button" data-cmd="find-prev" aria-label="${tr("上一个匹配项", "Previous match")}" title="Shift+Enter">${icon("back")}</button><button class="iconbutton" type="submit" aria-label="${tr("下一个匹配项", "Next match")}" title="Enter">${icon("forward")}</button><button class="iconbutton" type="button" data-cmd="close" aria-label="${t("关闭")}">${icon("close")}</button></form>`;
}
export function showMainMenu(
  current: BrowserState,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  state = current;
  const panel = document.createElement("div");
  panel.id = "browser-menu";
  panel.popover = "auto";
  panel.tabIndex = -1;
  panel.setAttribute("aria-label", t("浏览器菜单"));
  Object.assign(panel.style, {
    left: x + "px",
    top: y + "px",
    width: width + "px",
    height: height + "px",
  });
  panel.innerHTML = menuView();
  panel.addEventListener("beforetoggle", (event) => {
    if (event.newState === "closed") panel.remove();
  });
  bindActions(panel);
  document.body.append(panel);
  panel.showPopover();
  panel.focus();
}
async function close() {
  if (!surfaceKind) {
    document.getElementById("browser-menu")?.hidePopover();
    return;
  }
  if (surfaceKind === "find")
    await api("browser.find", { stop: true, tab_id: target().id });
  void api("ui.popup.close", {
    kind: surfaceKind,
    download_id: downloadID,
  }).catch(() => {});
}
async function open(kind: string) {
  if (!surfaceKind) {
    await close();
    return window.__GC_OPEN_POPUP__?.(kind);
  }
  await api("ui.popup.open", {
    kind,
    ...panelSize(kind, state),
    tab_id: target().id,
  });
}
async function find(forward = true) {
  const text = (document.querySelector("#find-text") as HTMLInputElement).value;
  await api("browser.find", {
    tab_id: target().id,
    text,
    stop: !text,
    // CEF restarts on a changed query. findNext=false only highlights matches.
    next: true,
    forward,
  });
}
export async function startSurface() {
  if (surfaceKind === "address") return startAddressSurface();
  document.body.dataset.surface = surfaceKind;
  state = await api("state");
  if (pageSignal.aborted) return;
  if (surfaceKind === "tab" && !state.tabs.some((t) => t.id === targetID)) {
    await close();
    return;
  }
  render();
  document
    .querySelector<HTMLInputElement>(
      "#find-text,#tab-search,#bookmark-form input[name=title]",
    )
    ?.focus();
  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    if (form.id === "find-form") {
      await find();
      return;
    }
    if (form.id === "bookmark-form") {
      const values = Object.fromEntries(new FormData(form));
      await api("browser.bookmarks", { action: "save", ...values });
      await close();
    }
  };
  document.addEventListener("submit", (e) => {
    void handleSubmit(e).catch((error) => showError(error));
  });

  if (surfaceKind === "tabs") installListSearch();
  document.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === "find-text") void find().catch(showError);
  });
  bindActions(document.body);
  if (surfaceKind !== "find" && surfaceKind !== "downloads") return;
  pollState(refreshSurface, () => 500);
}

// A user action can finish while a background read is still in flight.
let requested = 0,
  applied = 0;
async function refreshSurface() {
  const ticket = ++requested;
  const next = await readState(state);
  if (pageSignal.aborted || ticket < applied) return;
  applied = ticket;
  if (surfaceKind === "downloads") syncDownloads(state, next);
  state = next;
  if (surfaceKind === "find") {
    const result = document.querySelector("#find-count")!;
    const { active = 0, count = 0 } = state.find || {};
    const value = `${active}/${count}`;
    if (result.textContent !== value) {
      result.textContent = value;
      result.setAttribute(
        "aria-label",
        tr(`第 ${active} 项，共 ${count} 项`, `Match ${active} of ${count}`),
      );
    }
  }
}

function bindActions(root: HTMLElement) {
  root.addEventListener("keydown", (e) => {
    if (!surfaceKind || ["menu", "tab", "extensions"].includes(surfaceKind)) {
      if (
        e.key === "ArrowLeft" &&
        document.querySelector("#menu-tools:not([hidden])")
      ) {
        e.preventDefault();
        switchMenu(false);
        return;
      }
      if (
        e.key === "ArrowRight" &&
        document.activeElement?.matches('[data-cmd="more"]')
      ) {
        e.preventDefault();
        switchMenu(true);
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const buttons = [
          ...root.querySelectorAll<HTMLButtonElement>("button"),
        ].filter((b) => b.offsetHeight && !b.disabled);
        const current = buttons.findIndex((b) => b === document.activeElement);
        const index =
          e.key === "ArrowDown"
            ? current + 1
            : (current < 0 ? buttons.length : current) - 1;
        buttons[(index + buttons.length) % buttons.length]?.focus();
        return;
      }
    }
    if (
      surfaceKind === "tabs" &&
      !document.activeElement?.matches(
        '[data-clear-search], [data-cmd="close"]',
      ) &&
      ["ArrowDown", "ArrowUp", "Enter"].includes(e.key)
    ) {
      const rows = [
        ...document.querySelectorAll<HTMLButtonElement>(
          ".surface-tabs>button:not([hidden])",
        ),
      ];
      if (rows.length) {
        e.preventDefault();
        let index = rows.findIndex((row) => row === document.activeElement);
        if (e.key === "Enter") {
          rows[Math.max(0, index)].click();
        } else {
          index =
            (index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) %
            rows.length;
          rows[index].focus();
        }
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      void close();
    }
    if (e.key === "Enter" && e.shiftKey && surfaceKind === "find") {
      e.preventDefault();
      void find(false);
    }
  });
  root.addEventListener("click", async (e) => {
    if (!surfaceKind) e.stopPropagation();
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!b) return;
    try {
      if (b.dataset.activate) {
        await api("browser.tabs", {
          action: "activate",
          tab_id: Number(b.dataset.activate),
        });
        await close();
        return;
      }
      if (
        b.dataset.download === "import-crx" ||
        b.dataset.cmd === "import-crx"
      ) {
        await api("ui.extensions.import", { id: b.dataset.id });
        return;
      }
      if (b.dataset.download) {
        await api("browser.downloads", {
          action: b.dataset.download,
          id: b.dataset.id,
        });
        if (surfaceKind === "download-notice") return void close();
        await refreshSurface();
        return;
      }
      const cmd = b.dataset.cmd;
      if (!cmd) return;
      if (cmd === "more" || cmd === "menu-back") {
        switchMenu(cmd === "more");
        return;
      }
      if (surfaceKind === "tab") {
        state = await api("state");
        if (!state.tabs.some((t) => t.id === targetID)) return void close();
      }
      const tab = target();
      if (["menu", "account", "bookmark", "tabs", "find"].includes(cmd)) {
        await open(cmd);
        return;
      }
      if (cmd === "new-window" || cmd === "new-private") {
        await api(cmd === "new-private" ? "window.private" : "window.new");
        await close();
        return;
      }
      if (cmd === "detach") {
        await api("browser.tabs", { action: "detach", tab_id: tab.id });
        await close();
        return;
      }
      if (cmd === "close") {
        await close();
        return;
      }
      if (cmd.startsWith("zoom-")) {
        await api("browser.zoom", {
          tab_id: tab.id,
          delta: cmd === "zoom-in" ? 1 : -1,
          reset: cmd === "zoom-reset",
        });
        state = await api("state");
        document.querySelector("#zoom-value")!.textContent =
          (target().zoom || 100) + "%";
        return;
      }
      if (cmd === "find-prev") {
        await find(false);
        return;
      }
      if (cmd === "extension-list" || cmd === "media") {
        await open(cmd === "media" ? "addons" : "extensions");
        return;
      }
      if (cmd === "reader-site" && !state.private) {
        state = await api("state");
        const host = readerHost(target().url);
        const reader = state.prefs.web_reader;
        if (!host || host !== b.dataset.site || reader.mode === "off")
          return void close();
        if (
          !Object.hasOwn(reader.sites, host) &&
          Object.keys(reader.sites).length >= 256
        ) {
          showError(
            tr(
              "已达 256 条网站例外，请先删除旧规则。",
              "Remove a site rule before adding another (256 maximum).",
            ),
          );
          return;
        }
        const sites = { ...reader.sites, [host]: b.dataset.enable === "true" };
        await api("preferences.patch", { web_reader: { ...reader, sites } });
        await close();
        return;
      }
      if (
        cmd === "addons" ||
        cmd === "canvas-plus" ||
        cmd === "project-plus" ||
        cmd === "booking-plus" ||
        cmd === "reader-settings"
      ) {
        const course = currentCourse(tab.url);
        const url =
          cmd === "reader-settings"
            ? "gc://settings/appearance/reader"
            : cmd === "addons"
              ? "gc://settings/addons"
              : cmd === "project-plus"
                ? "https://make.sjtu.edu.cn/"
                : cmd === "booking-plus"
                  ? "gc://settings/booking"
                  : "gc://settings/canvas" + (course ? "/" + course : "");
        const existing = state.tabs.find((row) => row.url === url);
        if (existing)
          await api("browser.tabs", {
            action: "activate",
            tab_id: existing.id,
          });
        else if (tab.url === "gc://home")
          await api("browser.navigate", { url });
        else await api("browser.tabs", { action: "create", url });
        await close();
        return;
      }
      if (cmd === "extensions" || cmd === "compatible") {
        await api(
          cmd === "extensions"
            ? "ui.extensions.open"
            : "ui.extensions.compatible",
          { tab_id: tab.id, id: b.dataset.extensionId },
        );
        await close();
        return;
      }
      if (cmd === "login") {
        void api("auth.open", { fresh: true }).catch(showError);
        return;
      }
      if (cmd === "sync") {
        await api("campus.refresh", { service: "canvas", interactive: true });
        await close();
        return;
      }
      if (cmd === "reading-add") {
        await api("preferences.patch", {
          reading: [
            {
              title: tab.title,
              url: tab.url,
              time: Math.floor(Date.now() / 1000),
              folder: "",
            },
            ...state.prefs.reading.filter((link) => link.url !== tab.url),
          ],
        });
        await close();
        return;
      }
      if (cmd === "delete-bookmark") {
        await api("browser.bookmarks", { action: "delete", url: tab.url });
        await close();
        return;
      }
      if (
        ["new", "restore", "duplicate", "pin", "mute", "close-tab"].includes(
          cmd,
        )
      ) {
        await api("browser.tabs", {
          action: {
            new: "create",
            restore: "restore",
            duplicate: "duplicate",
            pin: "pin",
            mute: "mute",
            "close-tab": "close",
          }[cmd],
          tab_id: tab.id,
          url: "gc://home",
        });
      } else if (cmd === "close-others" || cmd === "close-right") {
        await api("browser.tabs", { action: cmd, tab_id: tab.id });
      } else if (["print", "devtools"].includes(cmd))
        await api("browser." + cmd, { tab_id: tab.id });
      else if (cmd === "reload")
        await api("browser.navigate", { action: "reload", tab_id: tab.id });
      else if (cmd === "fullscreen") await api("window.fullscreen");
      else if (cmd === "exit") {
        if (!surfaceKind) await close();
        await api(state.private ? "window.close" : "window.quit");
        return;
      } else if (
        [
          "home",
          "history",
          "downloads",
          "bookmarks",
          "reading",
          "calendar",
          "settings",
          "about",
        ].includes(cmd)
      )
        await api("browser.navigate", {
          url: cmd === "about" ? "gc://settings/about" : "gc://" + cmd,
        });
      await close();
    } catch (error) {
      showError(error);
    }
  });
}
