import { incognito } from "./session";
import { installMobile, localApi } from "../../desktop/src/native";
import type { BrowserState, Tab } from "../../desktop/src/types";
import { searchURL } from "../../desktop/src/suggestions";
import { tr } from "../../desktop/src/i18n";
import { send, reply, notify } from "./bridge";

import { agenda } from "./agenda";
import { bindPlugins } from "./plugins";
import { Campus, campusScope } from "./campus";
import {
  mount,
  update,
  popup,
  settings,
  closePanel,
  viewport,
  showOverview,
} from "./shell";

const web = (url: string) => url.startsWith("https://");
const home = "gc://home";
let showSchedule = false;
let systemDark = window.Gesus?.isDark?.();
const current = () => state.tabs.find((t) => t.id === state.active)!;
const loaded = new Map<
  number,
  { url: string; back: boolean; forward: boolean }
>();
let refresh = async () => {};
let flush = async (): Promise<unknown> => undefined;
const state = installMobile({
  api,
  systemDark: () => systemDark,
  popup,
  update,
  settings,
  scope: campusScope,
  agenda,
  mount(onRefresh, onFlush) {
    refresh = onRefresh;
    flush = onFlush;
    mount(state, run, directions);
    if (window.Gesus?.startInOverview?.()) showOverview(true);
    if (!incognito) {
      bindPlugins();
      campus.start();
    }
    load(current());
  },
  download(name, type, contents) {
    if (!incognito) send("save", { name, type, contents });
  },
});
state.native = true;
if (incognito) {
  state.private = true;
  state.prefs.theme = "dark";
  state.prefs.restore_tabs = false;
  state.prefs.campus_consent = false;
}
state.prefs.campus_consent ??= false;
state.version = "Android · " + (window.Gesus?.version?.() || "0.1.0-dev");
state.prefs.search_suggestions = false;
state.prefs.tabs.visible = false;
state.prefs.sidebar.visible = false;
state.prefs.toolbar.visible = true;
state.prefs.toolbar.edge = "top";
state.prefs.show_bookmarks_bar = false;
const campus = new Campus(state, () => refresh());

function directions() {
  const tab = current(),
    live = web(tab.url) ? loaded.get(tab.id) : undefined;
  return {
    back: showSchedule || tab.back || !!live?.back,
    forward: !showSchedule && (tab.forward || !!live?.forward),
  };
}

function address(raw: string) {
  const value = raw.trim();
  if (
    (!incognito || value === home) &&
    /^gc:\/\/(?:home|campus|calendar|bookmarks|history|reading|downloads|settings)(?:\/[\w/-]*)?$/.test(
      value,
    )
  )
    return value;
  const url = new URL(
    value.includes("://")
      ? value
      : !value.includes(" ") && value.includes(".")
        ? "https://" + value
        : searchURL(value, state.prefs.search_engine) || "",
  );
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hostname.replace(/\.$/, "") === "gesus.invalid"
  )
    throw Error(tr("仅支持 HTTPS 网页", "Only HTTPS pages are supported"));
  return url.href;
}
function recordable(href: string) {
  if (!web(href)) return false;
  const u = new URL(href);
  return (
    u.hostname.replace(/\.$/, "") !== "jaccount.sjtu.edu.cn" &&
    !u.pathname.startsWith("/feeds/") &&
    !/(?:[?#&])(?:code|ticket|(?:access_|refresh_|id_)?token|authenticity_token|password|session|signature)=/i.test(
      u.search + u.hash,
    )
  );
}
function saveSession() {
  if (incognito) return;
  const saved = state.prefs.restore_tabs
    ? state.tabs.filter((t) => recordable(t.url)).slice(0, 32)
    : [];
  localStorage.setItem("gesus-tabs", JSON.stringify(saved.map((t) => t.url)));
  localStorage.setItem("gesus-active", String(saved.indexOf(current())));
}

async function run(method: string, params: object = {}) {
  try {
    await flush();
    const result = await api(method, params);
    await refresh();
    return result;
  } catch (error) {
    notify(String(error));
  }
}

function load(tab: Tab, mySjtu = false) {
  if (!web(tab.url) || loaded.get(tab.id)?.url === tab.url) return;
  tab.loading = true;
  tab.crashed = false;
  loaded.set(tab.id, { url: tab.url, back: false, forward: false });
  send("load", { id: tab.id, url: tab.url, mySjtu });
}
function apply(tab: Tab, initial: boolean) {
  if (incognito || !web(tab.url) || tab.loading) return;
  const url = tab.url;
  const prefs = state.prefs;
  void import("./addons")
    .then(({ applyAddons }) => {
      if (tab.url === url && loaded.has(tab.id))
        return applyAddons(
          tab,
          prefs.theme === "system" && systemDark !== undefined
            ? { ...prefs, theme: systemDark ? "dark" : "light" }
            : prefs,
          initial,
        );
    })
    .catch(() => {
      // Redirects and closed tabs invalidate pending script deliveries.
      if (current() === tab && !tab.loading)
        notify(tr("扩展未加载，请刷新网页", "Reload to retry the extension"));
    });
}

async function api(method: string, params: unknown = {}): Promise<any> {
  const p = { ...(params as Record<string, any>) };
  if (incognito) {
    if (
      ![
        "state",
        "browser.navigate",
        "browser.tabs",
        "overlay",
        "tabs.geometry",
        "ui.popup.close",
        "ui.site_info",
        "ui.suggest",
      ].includes(method)
    )
      return {};
    if (method === "browser.tabs" && p.action === "restore") return {};
    if (
      method === "browser.tabs" &&
      p.action === "close" &&
      state.tabs.length === 1 &&
      p.tab_id === state.active
    ) {
      send("private.end");
      return {};
    }
  }
  if (method === "state" && showSchedule) {
    // The planner is a destination in its own right. It does not replace the
    // current tab, add a history entry or discard an in-progress web form.
    const snapshot = structuredClone(state);
    Object.assign(snapshot.tabs.find((t) => t.id === state.active)!, {
      url: "gc://calendar",
      loading: false,
      crashed: false,
    });
    return snapshot;
  }
  if (method === "auth.open") {
    if (!state.prefs.campus_consent) return { login_required: true };
    await api("browser.tabs", {
      action: "create",
      url: "https://oc.sjtu.edu.cn/login/openid_connect",
      mySjtu: true,
    });
    campus.login = true;
    return { login_open: true };
  }
  if (method === "browser.tabs" || method === "browser.navigate") {
    if (p.url) p.url = address(p.url);
    if (p.url === "gc://calendar") {
      showSchedule = true;
      return { ok: true };
    }
    if (showSchedule && method === "browser.navigate" && !p.url) {
      if (p.action === "back") showSchedule = false;
      if (p.action === "reload")
        document.dispatchEvent(new Event("gesus:agenda-refresh"));
      return { ok: true };
    }
    if (!p.background) showSchedule = false;
    const tab = current(),
      id = tab.id,
      live = loaded.get(id);
    if (method === "browser.navigate" && web(tab.url)) {
      if (p.action === "reload" || p.action === "stop") {
        if (!live) load(tab);
        else send(p.action, { id });
        if (p.action === "stop") tab.loading = false;
        return { ok: true };
      }
      if (
        (p.action === "back" && live?.back) ||
        (p.action === "forward" && live?.forward)
      ) {
        send(p.action, { id });
        return { ok: true };
      }
      if (p.url === tab.url && live) {
        send("reload", { id });
        return { ok: true };
      }
      // WebView owns navigation within one website tab, including redirects.
      // The shared stack tracks transitions to and from internal pages.
      if (p.url && web(p.url)) {
        if (tab.forward)
          await localApi("browser.navigate", {
            action: "clear-forward",
            tab_id: id,
          });
        tab.url = p.url;
        tab.title = p.url;
        load(tab);
        return { ok: true };
      }
    }
    const wasWeb = web(tab.url);
    const result = await localApi(method, p);
    if (incognito) state.recently_closed = [];
    for (const key of loaded.keys())
      if (!state.tabs.some((t) => t.id === key)) {
        loaded.delete(key);
        send("close", { id: key });
      }
    // Keep a settled WebView parked when crossing an internal page on the
    // history stack. A fresh URL must not inherit that parked page's history.
    if (method === "browser.navigate" && live) {
      const returning =
        !wasWeb && web(tab.url) && !p.url && tab.url === live.url;
      if (
        (!wasWeb && (p.url || web(tab.url)) && !returning) ||
        (wasWeb && !web(tab.url) && (tab.loading || (p.url && live.forward)))
      ) {
        loaded.delete(id);
        send("close", { id });
      }
    }
    if (!web(current().url)) {
      current().loading = false;
      current().crashed = false;
    }
    load(current(), p.mySjtu === true && p.action === "create");
    saveSession();
    viewport(true);
    return result;
  }
  if (method === "preferences.patch" || method === "preferences.save") {
    const result = await localApi(method, p);
    if ("restore_tabs" in p) saveSession();
    if ("mail_unread" in p) void campus.summary("mail");
    if ("card_spending" in p) void campus.summary("card");
    if (
      Object.keys(p).some((k) =>
        /^(theme|web_reader|accent_color|appearance_style|language|background|canvas_|booking_|project_|media_|quick_)/.test(
          k,
        ),
      )
    )
      for (const tab of state.tabs) apply(tab, false);
    return result;
  }
  if (method === "ui.media" && state.prefs.media_tools)
    return (await import("./addons")).media({ ...current() }, p);
  if (method === "ui.downloads.open_folder") {
    send("downloads");
    return {};
  }
  if (method === "browser.downloads") {
    if (p.action === "open") send("open", { token: p.id });
    if (p.action === "show") send("downloads");
    if (p.action === "remove")
      state.downloads = state.downloads.filter((d) => d.id !== p.id);
    return {};
  }
  if (
    method === "overlay" ||
    method === "tabs.geometry" ||
    method === "ui.popup.close"
  )
    return {};
  if (method === "ui.site_info") {
    const tab = current();
    if (p.tab_id !== tab.id || !web(tab.url)) return null;
    return {
      origin: new URL(tab.url).origin,
      permissions: {
        camera: "block",
        microphone: "block",
        notifications: "block",
      },
    };
  }
  if (method === "ui.suggest") return { terms: [] };
  if (
    /^(auth\.|campus\.|canvas\.|academicCalendar\.|dining\.|ui\.(atlas|services))/.test(
      method,
    )
  ) {
    const result = await campus.api(method, p);
    if (method === "auth.consent")
      for (const tab of state.tabs) apply(tab, false);
    return result;
  }
  return localApi(method, p);
}

window.phonePause = () => {
  void flush();
  saveSession();
};
window.phoneBack = () => {
  if (closePanel()) return true;
  const find = document.querySelector<HTMLButtonElement>(
    "#findbar:not([hidden]) [data-phone-cmd=done]",
  );
  if (find) {
    find.click();
    return true;
  }
  const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
  if (dialog) {
    if (dialog.requestClose) dialog.requestClose();
    else if (dialog.dispatchEvent(new Event("cancel", { cancelable: true })))
      dialog.close();
    return true;
  }
  if (document.activeElement?.id === "address") {
    (document.activeElement as HTMLElement).blur();
    return true;
  }
  if (document.querySelector(".home-content .widget-grid.editing")) {
    document
      .querySelector<HTMLButtonElement>(".hero [data-action=edit]")
      ?.click();
    return true;
  }
  const tab = current();
  if (directions().back) void run("browser.navigate", { action: "back" });
  else if (state.tabs.length > 1)
    void run("browser.tabs", { action: "close", tab_id: tab.id });
  else if (incognito) send("private.return");
  else return false;
  return true;
};
window.phoneEvent = (event, value) => {
  if (event === "reply") return reply(value);
  if (event === "overview") return showOverview(!!value.open);
  if (event === "appearance") {
    if (systemDark === !!value.dark) return;
    systemDark = !!value.dark;
    if (state.prefs.theme === "system") {
      void refresh();
      for (const tab of state.tabs) apply(tab, false);
    }
    return;
  }
  if (event === "gesture") {
    const action = value.action;
    if (
      value.id === state.active &&
      !showSchedule &&
      web(current().url) &&
      !document.querySelector(
        "dialog[open],input:focus,#findbar:not([hidden])",
      ) &&
      (action === "back" || action === "forward") &&
      directions()[action as "back" | "forward"]
    )
      void run("browser.navigate", { action, tab_id: value.id });
    return;
  }
  if (event === "download" && !incognito) {
    state.downloads.push({
      id: value.id,
      name: value.name,
      received: Math.max(0, value.size),
      total: value.size,
      speed: 0,
      url: "",
      percent: 100,
      complete: true,
      canceled: false,
      interrupted: false,
      paused: false,
      in_progress: false,
    });
    if (state.prefs.show_download_notice)
      notify(tr("已保存 ", "Saved ") + value.name);
    void refresh();
    return;
  }
  const tab = state.tabs.find((t) => t.id === value.id);
  if (!tab) return;
  if (event === "crash") {
    loaded.delete(tab.id);
    tab.loading = false;
    tab.crashed = web(tab.url);
  } else if (event === "page" && web(value.url)) {
    const live = loaded.get(tab.id);
    if (!live) return;
    if (!web(tab.url)) {
      if (value.url !== live.url) {
        loaded.delete(tab.id);
        send("close", { id: tab.id });
      }
      return;
    }
    Object.assign(live, {
      url: value.url,
      back: value.back,
      forward: value.forward,
    });
    if (
      value.event === "start" &&
      tab.forward &&
      value.back &&
      tab.url !== value.url
    )
      void localApi("browser.navigate", {
        action: "clear-forward",
        tab_id: tab.id,
      });
    tab.url = value.url;
    tab.title = value.title || value.url;
    if (value.event === "start") {
      tab.loading = true;
      tab.revision++;
    }
    if (value.event === "finish") {
      tab.loading = false;
      if (incognito) return void refresh();
      apply(tab, true);
      const url = new URL(tab.url);
      if (
        url.hostname === "oc.sjtu.edu.cn" &&
        !url.pathname.startsWith("/login") &&
        state.prefs.campus_consent
      )
        campus.visited();
      if (url.hostname === "mail.sjtu.edu.cn") void campus.summary("mail");
      if (recordable(tab.url)) {
        const history = state.prefs.history;
        if (history[0]?.url !== tab.url)
          history.unshift({
            url: tab.url,
            title: tab.title,
            time: Date.now() / 1000,
          });
        else history[0].title = tab.title;
        history.splice(1000);
        localStorage.setItem("gesus-preview", JSON.stringify(state.prefs));
      }
      saveSession();
    }
  }
  void refresh();
};

async function start() {
  if (state.prefs.restore_tabs) {
    try {
      const urls: string[] = JSON.parse(
        localStorage.getItem("gesus-tabs") || "[]",
      );
      const index = Number(localStorage.getItem("gesus-active"));
      for (const [i, url] of urls.slice(0, 32).entries()) {
        if (!recordable(url)) continue;
        if (i === 0 && index >= 0) {
          current().url = address(url);
          current().title = url;
        } else
          await localApi("browser.tabs", {
            action: "create",
            url: address(url),
            background: i !== index,
          });
      }
    } catch {
      /* An invalid saved URL should never block startup. */
    }
  }
  await import("../../desktop/src/main");
  await import("./mobile.css");
  document.documentElement.setAttribute("data-ready", "");
}
void start();
