import { tr, t, locale } from "../../desktop/src/i18n";
import { icon, escapeHTML as esc } from "../../desktop/src/icons";
import { extensionList, showAddonStatus } from "../../desktop/src/addons";
import { mountMedia } from "../../desktop/src/media";
import "@material/web/labs/navigationbar/navigation-bar.js";
import "@material/web/labs/navigationtab/navigation-tab.js";
import type { BrowserState } from "../../desktop/src/types";
import { pluginSettings, userScripts } from "./plugins";
import { installHome } from "./home";
import { installSearch } from "./search";
import { installOverview } from "./overview";
import { pullDown, swipe } from "./swipe";
import { incognito } from "./session";
import { notify, send } from "./bridge";

let state: BrowserState, run: (method: string, p?: object) => Promise<any>;
let panel: HTMLDialogElement, nav: HTMLElement;
let overview: ReturnType<typeof installOverview>;
const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const active = () => state.tabs.find((x) => x.id === state.active)!;
const go = (url: string, create = false) =>
  run(create ? "browser.tabs" : "browser.navigate", {
    action: create ? "create" : undefined,
    url,
  });
const btn = (cmd: string, glyph: string, label: string) =>
  `<button data-phone-cmd="${cmd}">${icon(glyph)}<span>${label}</span></button>`;
function portals() {
  return [
    [tr("交大教务", "Academics"), "https://i.sjtu.edu.cn/"],
    [tr("学院选课", "Registration"), "https://coursesel.gc.sjtu.edu.cn/"],
    ["MyDegree", "https://degree.gc.sjtu.edu.cn/"],
    [tr("二课成绩单", "Transcript"), "https://dektcjd.sjtu.edu.cn/"],
    [
      tr("校园卡", "Card"),
      "https://weixin.sjtu.edu.cn/xxzx/sjtu-net/ecard/ecardbalance.php",
    ],
    [tr("交大邮箱", "Mail"), "https://mail.sjtu.edu.cn/"],
  ];
}
let previous = "",
  scheduleOpen = false;
export function viewport(force = false) {
  if (!nav) return;
  const tab = active();
  const visible =
    !scheduleOpen &&
    tab.url.startsWith("https://") &&
    !tab.crashed &&
    !document.querySelector("dialog[open],#address:focus");
  const bounds = $("#content").getBoundingClientRect();
  const params = {
    id: tab.id,
    visible,
    back: tab.back,
    forward: tab.forward,
    overview: !!overview?.dialog.open,
    top: bounds.top,
    bottom: innerHeight - bounds.bottom,
    dark: document.documentElement.dataset.theme === "dark",
  };
  if (force || previous !== JSON.stringify(params)) {
    previous = JSON.stringify(params);
    send("viewport", params);
  }
}
let navKey = "";
function selectDestination() {
  const index =
    incognito || overview?.dialog.open
      ? 1
      : panel?.open
        ? panel.dataset.profile === "true"
          ? 2
          : 1
        : scheduleOpen
          ? 0
          : 1;
  (nav as HTMLElement & { activeIndex: number }).activeIndex = index;
}
export function update(snapshot: BrowserState) {
  const tab = snapshot.tabs.find((t) => t.id === snapshot.active)!;
  scheduleOpen = tab.url === "gc://calendar";
  const key = [snapshot.tabs.length, locale()].join();
  if (navKey !== key) {
    navKey = key;
    const item = (cmd: string, label: string, glyph: string) =>
      `<md-navigation-tab data-nav="${cmd}" label="${label}"><span slot="inactive-icon">${glyph}</span><span slot="active-icon">${glyph}</span></md-navigation-tab>`;
    nav.innerHTML = [
      incognito
        ? item("regular", tr("普通浏览", "Regular"), icon("restore"))
        : item("agenda", tr("效率", "Plan"), icon("calendar")),
      item(
        "tabs",
        incognito ? tr("隐私标签", "Private") : tr("标签页", "Tabs"),
        `<b>${snapshot.tabs.length > 99 ? "99+" : snapshot.tabs.length}</b>`,
      ),
      incognito
        ? item("end", tr("结束", "End"), icon("exit"))
        : item("profile", tr("我的", "Me"), icon("user")),
    ].join("");
    const label = tr("搜索或输入网址", "Search or enter URL");
    $("#address").setAttribute("placeholder", label);
    $("#phone-prompt").innerHTML = icon("search") + label;
  }
  overview?.sync();
  selectDestination();
  $("#toolbar").classList.toggle("loading", tab.loading);
  $("#address-form").classList.toggle(
    "internal",
    !tab.url.startsWith("https://"),
  );
  viewport();
}
export function closePanel() {
  if (overview?.dialog.open) return overview.back();
  if (panel?.open) {
    panel.close();
    return true;
  }
  return false;
}
export function showOverview(open: boolean) {
  if (!overview) return;
  if (open) overview.open();
  else if (overview.dialog.open) overview.dialog.close();
  viewport(true);
}
function sheet(title: string, html: string) {
  panel.innerHTML = `<header><h2 id="sheet-title">${title}</h2><button class="iconbutton" data-phone-cmd="close" aria-label="${t("关闭")}">${icon("close")}</button></header>${html}`;
  panel.dataset.profile = String(!!panel.querySelector(".phone-profile"));
  if (!panel.open) panel.showModal();
  selectDestination();
  panel.scrollTop = 0;
  viewport();
}

export function popup(kind: string) {
  const tab = active(),
    p = state.prefs;
  const web = !scheduleOpen && tab.url.startsWith("https://");
  if (kind === "tabs") return overview.open();
  if (incognito) {
    if (kind === "end")
      sheet(
        tr("结束隐私浏览？", "End private browsing?"),
        `<p>${tr("这将关闭所有隐私标签页。要保留它们，请切回普通浏览。", "All private tabs will close. Switch to regular browsing to keep them.")}</p>
      <div class="tab-actions">${btn("close", "back", tr("取消", "Cancel"))}${btn("end", "exit", tr("结束会话", "End session"))}</div>`,
      );
    return;
  }
  if (kind === "extensions") {
    const list = web ? userScripts(new URL(tab.url).origin) : [];
    sheet(
      t("扩展程序"),
      `<div class="phone-extensions">${extensionList(p, tab.url)}
    ${list.map((item) => `<p>${esc(item.name)} · ${esc(item.origin)}</p>`).join("")}</div>
    <div class="tab-actions">${btn("addons", "settings", t("内置扩展"))}${btn("extensions", "external", tr("站点脚本", "Scripts"))}</div>`,
    );
    if (web) {
      const root = $(".phone-extensions"),
        target = { ...tab };
      void import("./addons")
        .then((m) => m.checkAddons(target, p))
        .then((report) => {
          if (root.isConnected && target.url === active().url)
            showAddonStatus(root, report);
        })
        .catch(() => {
          /* The selected tab changed during the check. */
        });
    }
  } else if (kind === "media") {
    sheet(t("媒体工具"), '<div id="phone-media"></div>');
    mountMedia($("#phone-media"), state, { ...tab });
  } else if (kind === "bookmark") {
    const link = p.bookmarks.find((b) => b.url === tab.url);
    sheet(
      t(link ? "编辑书签" : "添加书签"),
      `<form id="phone-bookmark">
      <label>${t("名称")}<input required maxlength="500" name="title" value="${esc(link?.title || tab.title)}"></label>
      <label>${t("文件夹")}<input maxlength="120" name="folder" value="${esc(link?.folder || "")}"></label>
      <small>${esc(tab.url)}</small><div class="tab-actions">${link ? btn("remove", "close", t("删除")) : ""}<button class="filled" type="submit">${t("保存")}</button></div></form>`,
    );
    $("#phone-bookmark").onsubmit = (event) => {
      event.preventDefault();
      const data = new FormData(event.target as HTMLFormElement);
      closePanel();
      void run("browser.bookmarks", {
        action: "save",
        url: tab.url,
        ...Object.fromEntries(data),
      });
    };
  } else if (kind === "account") {
    sheet(
      esc(state.auth?.name || "jAccount"),
      `<div class="phone-menu">${btn("sync", "reload", tr("立即同步", "Sync now"))}${btn("login", "user", tr("重新登录", "Sign in"))}${btn("privacy", "shield", t("隐私与安全"))}</div>
      <p class="micro">${tr("其他服务需分别登录。登录后回到首页，刷新对应组件。", "Sign in to each service, then refresh its home widget.")}</p>
      <div class="phone-menu">${portals()
        .map(([name], i) => btn("portal-" + i, "external", name))
        .join("")}</div>`,
    );
  } else if (kind === "find") {
    send("find", { id: tab.id, text: "" });
    const bar = $("#findbar");
    const label = t("在网页中查找");
    const command = (cmd: string, glyph: string, name: string) =>
      `<button data-phone-cmd="${cmd}" aria-label="${name}">${icon(glyph)}</button>`;
    bar.innerHTML = `<input type="search" placeholder="${label}" aria-label="${label}">
      ${command("prev", "back", tr("上一个匹配项", "Previous match"))}
      ${command("next", "forward", tr("下一个匹配项", "Next match"))}
      ${command("done", "close", t("关闭"))}`;
    bar.hidden = false;
    $("#findbar input").focus();
  } else if (kind === "downloads") void go("gc://downloads");
  else {
    const entries = [
      btn("bookmarks", "star", t("书签")),
      btn("history", "history", t("历史")),
      btn("downloads", "download", t("下载")),
      btn("reading", "bookmark", t("稍后阅读")),
    ];
    const tools = web
      ? [
          btn("bookmark", "star", tr("收藏", "Bookmark")),
          btn("read", "bookmark", tr("稍后读", "Read later")),
          btn("share", "external", tr("分享", "Share")),
          btn("find", "search", tr("查找", "Find")),
        ]
      : [];
    const connected = state.auth?.status === "connected";
    const row = (cmd: string, glyph: string, label: string, note: string) =>
      `<button class="profile-row" data-phone-cmd="${cmd}">${icon(glyph)}<span>${label}<small>${note}</small></span>${icon("chevron")}</button>`;
    sheet(
      tr("我的", "Me"),
      `<div class="phone-profile">
      <button data-phone-cmd="account" class="profile-login"><span>${icon("user")}</span><span><b>${connected ? esc(state.auth?.name || "jAccount") : tr("交我办登录", "Sign in with My SJTU")}</b>
      <small>${connected ? tr("管理校园服务与同步", "Campus services and sync") : tr("也可使用 jAccount 网页登录", "Or use jAccount on the web")}</small></span>${icon("chevron")}</button>
      <div class="phone-menu">${entries.join("")}</div>
      <md-outlined-segmented-button-set class="phone-themes" aria-label="${t("外观")}">
        ${[
          ["system", "monitor", tr("跟随系统", "Auto")],
          ["light", "sun", tr("浅色", "Light")],
          ["dark", "moon", tr("深色", "Dark")],
        ]
          .map(
            ([mode, glyph, label]) =>
              `<md-outlined-segmented-button data-mode="${mode}" label="${label}" ${p.theme === mode ? "selected" : ""}><span slot="icon">${icon(glyph)}</span></md-outlined-segmented-button>`,
          )
          .join("")}
      </md-outlined-segmented-button-set>
      ${row("tools", "extensions", tr("扩展", "Extensions"), tr("内置工具和站点脚本", "Built-ins and site scripts"))}
      ${row("settings", "settings", t("设置"), tr("外观、首页与隐私", "Appearance, home and privacy"))}
      ${web ? `<div class="phone-menu web-actions">${tools.join("")}</div>` : ""}
      ${!scheduleOpen && tab.url !== "gc://home" ? `<div class="tab-actions">${btn("back", "back", t("后退"))}${btn("forward", "forward", t("前进"))}</div>` : ""}
    </div>`,
    );
  }
}
export function settings(section: string) {
  if (section === "extensions") return pluginSettings();
  if (section === "downloads")
    return `<h2>${t("下载位置")}</h2>
    <p>${tr("保存文件时，使用系统文件选择器选择位置。下载列表只记录本次运行。", "Choose a destination in the Android file picker. The list covers this session.")}</p>
    <button data-action="open-download-directory" class="outlined">${t("打开下载文件夹")}</button>
    <label class="browser-setting">${t("下载完成后显示提示")}<input data-pref="show_download_notice" type="checkbox" role="switch" ${state.prefs.show_download_notice ? "checked" : ""}></label>`;
  if (section === "about")
    return `<div class="about-brand"><img src="./gesus.svg" alt="" width="52"><h2>Gesus</h2></div><p>${esc(state.version)} · Android System WebView</p><button data-open="https://github.com/Tech-JI/Gesus" class="textbutton">Tech-JI/Gesus ↗</button>`;
}

async function action(cmd: string) {
  const { url, title, id } = active();
  closePanel();
  if (cmd.startsWith("portal-"))
    return go(portals()[Number(cmd.slice(7))][1], true);
  switch (cmd) {
    case "close":
      return;
    case "end":
      if (incognito) send("private.end");
      return;
    case "account":
      if (state.prefs.campus_consent && state.auth?.status !== "connected")
        return run("auth.open");
      $("#account-button").click();
      return;
    case "login":
      return run("auth.open");
    case "sync":
      return run("campus.refresh", { interactive: true, service: "canvas" });
    case "tools":
    case "extension-list":
      return popup("extensions");
    case "canvas-plus":
      return go("gc://settings/canvas");
    case "booking-plus":
      return go("gc://settings/booking");
    case "project-plus":
      return go("https://make.sjtu.edu.cn/", true);
    case "media":
    case "bookmark":
    case "find":
      return popup(cmd);
    case "remove":
      return run("browser.bookmarks", { action: "delete", url });
    case "share":
      send("share", { url });
      return;
    case "read": {
      const items = state.prefs.reading.filter((x) => x.url !== url);
      await run("preferences.patch", {
        reading: [{ url, title, time: Date.now() / 1000 }, ...items],
      });
      notify(tr("已加入稍后阅读", "Added to reading list"));
      return;
    }
    case "back":
    case "forward":
    case "reload":
      return run("browser.navigate", { action: cmd, tab_id: id });
    case "addons":
    case "extensions":
    case "privacy":
      return go("gc://settings/" + cmd);
    case "settings":
    case "downloads":
    case "bookmarks":
    case "reading":
    case "history":
      return go("gc://" + cmd);
  }
}

function installPullGestures(reload: HTMLButtonElement) {
  const content = $("#content");
  const hint = document.createElement("span");
  hint.id = "pull-hint";
  hint.setAttribute("aria-hidden", "true");
  hint.innerHTML = icon("reload");
  $("#app").append(hint);
  pullDown(
    content,
    (target) => {
      if (
        content.scrollTop > 0 ||
        hint.hasAttribute("data-refreshing") ||
        !target.closest(".home-content,.phone-agenda") ||
        target.closest(
          "input,textarea,select,[contenteditable],[draggable=true]",
        ) ||
        document.querySelector(
          "dialog[open],.widget-grid.editing,input:focus,textarea:focus,select:focus,[contenteditable]:focus",
        )
      )
        return false;
      for (
        let el: Element | null = target;
        el && el !== content;
        el = el.parentElement
      ) {
        if (
          el.scrollHeight > el.clientHeight &&
          /scroll|auto/.test(getComputedStyle(el).overflowY)
        )
          return false;
      }
      return true;
    },
    (progress) => hint.style.setProperty("--pull", String(progress)),
    () => {
      hint.setAttribute("data-refreshing", "");
      window.setTimeout(() => hint.removeAttribute("data-refreshing"), 550);
      reload.click();
    },
  );
  pullDown(
    panel,
    (target) =>
      panel.open &&
      panel.dataset.profile === "true" &&
      !!target.closest("#phone-panel > header") &&
      !target.closest("button"),
    (progress) =>
      (panel.style.transform = progress
        ? `translateY(${progress * 62}px)`
        : ""),
    () => panel.close(),
  );
}

export function mount(
  model: BrowserState,
  command: typeof run,
  directions: () => { back: boolean; forward: boolean },
) {
  state = model;
  run = command;
  nav = document.createElement("md-navigation-bar");
  nav.id = "phone-nav";
  $("#app").append(nav);
  panel = document.createElement("dialog");
  panel.id = "phone-panel";
  panel.setAttribute("aria-labelledby", "sheet-title");
  document.body.append(panel);
  panel.addEventListener("close", () => {
    selectDestination();
    viewport();
  });
  overview = installOverview(
    state,
    run,
    directions,
    () => {
      selectDestination();
      viewport();
    },
    () => popup("end"),
  );
  panel.addEventListener("segmented-button-set-selection", (e) => {
    const mode = (e as CustomEvent).detail.button?.dataset.mode;
    if (mode && mode !== state.prefs.theme)
      void run("preferences.patch", { theme: mode });
  });
  nav.addEventListener("navigation-tab-interaction", (e) => {
    const dest = (e.target as HTMLElement).dataset.nav;
    if (dest === "regular") {
      selectDestination();
      send("private.return");
    } else if (dest === "end") popup("end");
    else if (dest === "agenda") {
      if (scheduleOpen) $("#content").scrollTo({ top: 0, behavior: "smooth" });
      else void go("gc://calendar");
    } else if (dest === "tabs") popup("tabs");
    else if (dest === "profile") popup("profile");
  });
  const prompt = document.createElement("span");
  prompt.id = "phone-prompt";
  const reload = $<HTMLButtonElement>("#reload");
  reload.type = "button";
  $("#address-form").append(prompt, reload);
  const address = $<HTMLInputElement>("#address");
  address.enterKeyHint = "go";
  address.inputMode = "url";
  address.autocapitalize = "off";
  const bar = document.createElement("div");
  bar.id = "findbar";
  bar.hidden = true;
  nav.before(bar);
  bar.oninput = () =>
    send("find", {
      id: active().id,
      text: $<HTMLInputElement>("#findbar input").value,
    });
  bar.onclick = (e) => {
    const cmd = (e.target as HTMLElement).closest<HTMLElement>("button")
      ?.dataset.phoneCmd;
    if (!cmd) return;
    if (cmd === "done") {
      bar.hidden = true;
      send("find", { id: active().id, text: "" });
    } else send("next", { id: active().id, forward: cmd === "next" });
  };
  document.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target === panel && e.clientY < panel.getBoundingClientRect().top) {
      closePanel();
      return;
    }
    const button = target.closest("button");
    if (!button || button.closest("#findbar")) return;
    const { phoneCmd, cmd } = button.dataset;
    if (!phoneCmd && !panel.contains(button)) return;
    if (phoneCmd || cmd) {
      e.preventDefault();
      void action(phoneCmd || cmd!);
    }
  });
  document.addEventListener(
    "click",
    (e) => {
      if (!state.prefs.campus_consent || state.auth?.status !== "connected")
        return;
      const login = (e.target as HTMLElement).closest(
        "[data-study=login],[data-action=activity-login],[data-action=service-login]",
      );
      if (!login) return;
      e.preventDefault();
      e.stopPropagation();
      login.closest("dialog")?.close();
      popup("account");
    },
    true,
  );
  // Use either edge on internal pages and the unfocused address bar on
  // external pages. Web content itself has a native gesture recogniser.
  const hint = document.createElement("span");
  hint.id = "history-hint";
  hint.setAttribute("aria-hidden", "true");
  $("#toolbar").append(hint);
  const preview = (dx: number) => {
    const action = dx > 0 ? "back" : "forward";
    if (!dx || !directions()[action]) {
      hint.removeAttribute("data-direction");
      return;
    }
    if (hint.dataset.direction !== action) {
      hint.innerHTML = icon(action);
      hint.dataset.direction = action;
    }
    hint.style.setProperty(
      "--progress",
      String(Math.min(1, Math.abs(dx) / 54)),
    );
  };
  const navigate = (dx: number) => {
    const action = dx > 0 ? "back" : "forward";
    if (directions()[action])
      void run("browser.navigate", { action, tab_id: active().id });
  };
  swipe($("#toolbar"), () => !address.matches(":focus"), navigate, preview);
  swipe(
    $("#content"),
    (event) => !!(event.target as Element).closest(".plan-dates"),
    (dx) =>
      $<HTMLButtonElement>(
        `[data-calendar-step="${dx < 0 ? 1 : -1}"]`,
      )?.click(),
  );
  swipe(
    $("#content"),
    (e) => {
      const edge = Math.min(e.clientX, innerWidth - e.clientX);
      if (
        edge > 56 ||
        (e.target as Element).closest(
          ".plan-dates,.editing,input,textarea,select,[contenteditable]",
        )
      )
        return false;
      for (
        let el = e.target as Element;
        el && el.id !== "content";
        el = el.parentElement!
      ) {
        if (
          el.scrollWidth > el.clientWidth &&
          /scroll|auto/.test(getComputedStyle(el).overflowX)
        )
          return false;
      }
      return true;
    },
    navigate,
    preview,
  );
  const track = () => viewport();
  const observer = new MutationObserver(track);
  observer.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ["open", "data-theme"],
  });
  new ResizeObserver(track).observe($("#content"));
  address.addEventListener("focus", track);
  address.addEventListener("blur", () => requestAnimationFrame(track));
  if (!incognito) {
    installHome();
    installPullGestures(reload);
  }
  installSearch(() => state.prefs.quick_links);
}
