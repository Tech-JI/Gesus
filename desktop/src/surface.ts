import { api } from "./native";
import { icon, escapeHTML as esc } from "./icons";
import { t, setLanguage, locale, accountStatus } from "./i18n";
import { downloadRows } from "./browser-pages";
import type { BrowserState, Tab } from "./types";
export const surfaceKind =
  new URLSearchParams(location.search).get("surface") || "";
const targetID = Number(new URLSearchParams(location.search).get("tab"));
const item = (ico: string, label: string, cmd: string, shortcut = "") =>
  `<button class="menu-item" data-cmd="${cmd}">${icon(ico)}<span>${t(label)}</span>${shortcut ? `<kbd>${shortcut}</kbd>` : ""}</button>`;
let state: BrowserState;
function showError(error: unknown) {
  const app = document.querySelector("#app")!;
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
  const tools = `<section class="menu-group"><div class="menu-zoom"><span>${t("缩放")}</span><button class="iconbutton" data-cmd="zoom-out" aria-label="${t("缩小")}">${icon("minus")}</button><button data-cmd="zoom-reset" id="zoom-value">${tab.zoom || 100}%</button><button class="iconbutton" data-cmd="zoom-in" aria-label="${t("放大")}">${icon("plus")}</button><button class="iconbutton" data-cmd="fullscreen" title="${t("全屏")}">${icon("fullscreen")}</button></div>${item("print", "打印", "print", "Ctrl+P")}${item("search", "在网页中查找", "find", "Ctrl+F")}${item("monitor", "开发者工具", "devtools")}</section>`;
  const privateWindow = state.native
    ? item("shield", "新建隐私窗口", "new-private", "Ctrl+Shift+N")
    : "";
  if (state.private)
    return `<section class="menu-group">${item("plus", "新建标签页", "new", "Ctrl+T")}${privateWindow}${item("search", "搜索标签页", "tabs", "Ctrl+Shift+A")}${item("download", "下载", "downloads", "Ctrl+J")}</section>${tools}<section class="menu-group">${item("exit", "关闭隐私窗口", "exit")}</section>`;
  return `<section class="menu-group">${item("plus", "新建标签页", "new", "Ctrl+T")}${item("monitor", "新建窗口", "new-window", "Ctrl+N")}${privateWindow}${state.recently_closed?.length ? item("history", "重新打开关闭的标签", "restore", "Ctrl+Shift+T") : ""}${item("search", "搜索标签页", "tabs", "Ctrl+Shift+A")}</section><section class="menu-group">${item("user", "校园账号", "account")}${item("history", "浏览历史", "history", "Ctrl+H")}${item("download", "下载", "downloads", "Ctrl+J")}${item("star", "书签管理器", "bookmarks")}${item("bookmark", "稍后阅读", "reading")}${!tab.url.startsWith("gc://") ? item("bookmark", "加入稍后阅读", "reading-add") : ""}${item("extensions", "扩展程序", "extensions")}${/^https?:\/\//.test(tab.url) ? item("external", "在扩展兼容窗口打开", "compatible") : ""}${item("calendar", "校历", "calendar")}</section>${tools}<section class="menu-group">${item("settings", "设置", "settings")}${item("info", "关于 Gesus", "about")}${item("exit", "退出", "exit")}</section>`;
}
function bookmarkView() {
  const tab = target(),
    link = state.prefs.bookmarks.find((b) => b.url === tab.url);
  return `<div class="surface-heading"><h2>${t(link ? "编辑书签" : "添加书签")}</h2><button class="iconbutton" data-cmd="close" aria-label="${t("关闭")}">${icon("close")}</button></div><form id="bookmark-form"><input type="hidden" name="old_url" value="${esc(link?.url || "")}"><label>${t("名称")}<input name="title" required maxlength="500" value="${esc(link?.title || tab.title)}"></label><label>${t("网址")}<input name="url" required value="${esc(link?.url || tab.url)}"></label><label>${t("文件夹")}<select name="folder"><option value="">${t("书签栏")}</option>${state.prefs.bookmark_folders.map((f) => `<option value="${esc(f)}" ${link?.folder === f ? "selected" : ""}>${esc(f)}</option>`).join("")}</select></label><div class="surface-actions">${link ? `<button type="button" class="textbutton" data-cmd="delete-bookmark">${t("删除")}</button>` : ""}<button type="button" class="textbutton" data-cmd="bookmarks">${t("书签管理器")}</button><button class="filled" type="submit">${t("保存")}</button></div></form>`;
}
function tabView() {
  const tab = target();
  return `<section class="menu-group">${item("reload", "刷新", "reload")}${item("copy", "复制标签页", "duplicate")}${state.private ? "" : item("external", "移至新窗口", "detach")}${item("pin", tab.pinned ? "取消固定" : "固定标签页", "pin")}${item(tab.muted ? "volume" : "mute", tab.muted ? "取消静音" : "静音标签页", "mute")}</section><section class="menu-group">${item("close", "关闭标签页", "close-tab", "Ctrl+W")}${item("close", "关闭其他标签页", "close-others")}${item("close", "关闭右侧标签页", "close-right")}${state.recently_closed?.length ? item("history", "重新打开关闭的标签", "restore", "Ctrl+Shift+T") : ""}</section>`;
}
function tabTitle(tab: Tab) {
  if (!tab.url.startsWith("gc://")) return tab.title;
  const titles: Record<string, string> = {
    home: state.private ? "空白页" : "学院首页",
    calendar: "校历",
    settings: "设置",
    bookmarks: "书签管理器",
    history: "浏览历史",
    downloads: "下载",
    reading: "稍后阅读",
    automation: "高级设置",
  };
  return t(titles[tab.url.slice(5).split("/")[0]] || tab.title);
}
function tabList() {
  return `<div class="surface-heading"><h2>${t("搜索标签页")}</h2><button class="iconbutton" data-cmd="close">${icon("close")}</button></div><label class="surface-search">${icon("search")}<input id="tab-search" placeholder="${t("搜索标签页")}"></label><div class="surface-tabs">${state.tabs.map((tab) => `<button data-activate="${tab.id}" data-search="${esc((tabTitle(tab) + " " + tab.title + " " + tab.url).toLowerCase())}">${icon(tab.url.startsWith("gc://") ? "home" : "globe")}<span data-user-content><b>${esc(tabTitle(tab))}</b><small>${state.private && tab.url === "gc://home" ? "" : esc(tab.url)}</small></span></button>`).join("")}</div>`;
}
function render() {
  const app = document.querySelector<HTMLElement>("#app")!;
  setLanguage(state.prefs.language);
  document.documentElement.style.fontSize = state.prefs.font_size + "px";
  document.documentElement.toggleAttribute("data-private", !!state.private);
  document.documentElement.dataset.theme =
    state.prefs.theme === "system"
      ? matchMedia("(prefers-color-scheme:dark)").matches
        ? "dark"
        : "light"
      : state.prefs.theme;
  app.innerHTML =
    surfaceKind === "menu"
      ? menuView()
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
                : `<form id="find-form"><input id="find-text" autocomplete="off" placeholder="${t("在网页中查找")}"><span id="find-count">0/0</span><button class="iconbutton" type="button" data-cmd="find-prev" title="Shift+Enter">${icon("back")}</button><button class="iconbutton" type="submit" title="Enter">${icon("forward")}</button><button class="iconbutton" type="button" data-cmd="close">${icon("close")}</button></form>`;
}
async function close() {
  if (surfaceKind === "find")
    await api("browser.find", { stop: true, tab_id: target().id });
  void api("ui.popup.close").catch(() => {});
}
async function open(kind: string, height = 480, width = 360) {
  void api("ui.popup.open", {
    kind,
    width,
    height,
    y: 88,
    tab_id: target().id,
  }).catch(showError);
}
async function find(next = false, forward = true) {
  const text = (document.querySelector("#find-text") as HTMLInputElement).value;
  await api("browser.find", {
    tab_id: target().id,
    text,
    stop: !text,
    next,
    forward,
  });
}
export async function startSurface() {
  document.body.dataset.surface = surfaceKind;
  state = await api("state");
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
      await find(true);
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

  document.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === "find-text") void find().catch(showError);
    if (el.id === "tab-search")
      for (const row of document.querySelectorAll<HTMLElement>("[data-search]"))
        row.hidden = !row.dataset.search?.includes(el.value.toLowerCase());
  });
  document.addEventListener("keydown", (e) => {
    if (
      surfaceKind === "tabs" &&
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
      void find(true, false);
    }
  });
  document.addEventListener("click", async (e) => {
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
      if (b.dataset.download) {
        await api("browser.downloads", {
          action: b.dataset.download,
          id: b.dataset.id,
        });
        state = await api("state");
        render();
        return;
      }
      const cmd = b.dataset.cmd;
      if (!cmd) return;
      const tab = target();
      if (["menu", "account", "bookmark", "tabs", "find"].includes(cmd)) {
        await open(
          cmd,
          cmd === "find"
            ? 62
            : cmd === "account"
              ? 340
              : cmd === "bookmark"
                ? 340
                : cmd === "tabs"
                  ? 450
                  : 660,
          cmd === "find" ? 430 : 360,
        );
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
        await find(true, false);
        return;
      }
      if (cmd === "extensions" || cmd === "compatible") {
        await api(
          cmd === "extensions"
            ? "ui.extensions.open"
            : "ui.extensions.compatible",
          { tab_id: tab.id },
        );
        await close();
        return;
      }
      if (cmd === "login") {
        void api("auth.open").catch(showError);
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
        const index = state.tabs.findIndex((t) => t.id === tab.id);
        for (const row of state.tabs.filter(
          (r, i) =>
            !r.pinned &&
            r.id !== tab.id &&
            (cmd === "close-others" || i > index),
        ))
          await api("browser.tabs", { action: "close", tab_id: row.id });
      } else if (["print", "devtools"].includes(cmd))
        await api("browser." + cmd, { tab_id: tab.id });
      else if (cmd === "reload")
        await api("browser.navigate", { action: "reload", tab_id: tab.id });
      else if (cmd === "fullscreen") await api("window.fullscreen");
      else if (cmd === "exit") {
        await api("window.close");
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
      const app = document.querySelector("#app")!;
      let el = document.querySelector(".surface-error");
      if (!el) {
        el = document.createElement("p");
        el.className = "surface-error";
        app.append(el);
      }
      el.textContent = String(error);
    }
  });
  setInterval(async () => {
    try {
      const next = await api("state");
      const downloadsChanged =
        surfaceKind === "downloads" &&
        JSON.stringify(state.downloads) !== JSON.stringify(next.downloads);
      state = next;
      if (downloadsChanged) render();
      if (surfaceKind === "find") {
        document.querySelector("#find-count")!.textContent =
          `${state.find?.active || 0}/${state.find?.count || 0}`;
      }
    } catch {}
  }, 500);
}
