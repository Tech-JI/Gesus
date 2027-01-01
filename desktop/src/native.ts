import { defaults } from "./model";
import type { BrowserState } from "./types";
export function closeTargets(
  tabs: BrowserState["tabs"],
  id: number,
  right: boolean,
) {
  const index = tabs.findIndex((t) => t.id === id);
  if (index < 0) return [];
  return tabs.filter(
    (t, i) => !t.pinned && t.id !== id && (!right || i > index),
  );
}
// Shell and popup documents have separate lifetimes. A cached page may be
// restored by Chromium, so dispose only when the document is actually leaving.
const page = new AbortController();
export const pageSignal = page.signal;
window.addEventListener(
  "pagehide",
  (event) => {
    if (!event.persisted) page.abort();
  },
  { signal: pageSignal },
);

export function pollState(
  refresh: () => Promise<void>,
  interval: () => number,
  initialDelay = interval(),
) {
  if (pageSignal.aborted) return;
  const poll = async () => {
    try {
      await refresh();
    } catch {
      // A transient local bridge failure can be retried on the next tick.
    }
    if (!pageSignal.aborted) timer = window.setTimeout(poll, interval());
  };
  let timer = window.setTimeout(poll, initialDelay);
  pageSignal.addEventListener("abort", () => clearTimeout(timer), {
    once: true,
  });
}

const boot = window.__GC_BOOT__;
// The Android shell shares the local profile and tab model. Only the trusted
// UI installs a host, before main.ts starts. Site WebViews never load this.
export interface MobileHost {
  api: typeof api;
  systemDark(): boolean | undefined;
  mount(refresh: () => Promise<void>, flush: () => Promise<unknown>): void;
  update(state: BrowserState): void;
  popup(kind: string): void;
  settings(section: string): string | undefined;
  scope(): string;
  agenda(
    model: import("./calendar-view").CalendarState,
    today: string,
    state: BrowserState,
    prefs: BrowserState["prefs"],
  ): string;
  download(name: string, type: string, contents: string): void;
}
export let mobile: MobileHost | undefined;
export function installMobile(host: MobileHost) {
  mobile = host;
  return preview;
}
let preview: BrowserState = {
  version: "0.0.0-dev",
  prefs: defaults(),
  tabs: [
    {
      id: 1,
      url: "gc://home",
      title: "学院首页",
      loading: false,
      back: false,
      forward: false,
      revision: 0,
    },
  ],
  active: 1,
  native: false,
  downloads: [],
  recently_closed: [],
  events: [],
};
// Android's default resources are English, with a Chinese translation.
// Seed the new profile before merging the user's saved language below.
if (!boot && window.document?.documentElement?.hasAttribute("data-phone")) {
  if (!/^zh(?:-|$)/i.test(navigator.language)) {
    preview.prefs.language = "en-US";
    const academics = preview.prefs.bookmarks.find(
      (link) => link.url === "https://i.sjtu.edu.cn/",
    );
    if (academics) academics.title = "SJTU Academics";
  }
}
if (
  !boot &&
  !window.document?.documentElement?.hasAttribute("data-incognito")
) {
  try {
    preview.photo_id = localStorage.getItem("gesus-photo-id") || "";
    preview.prefs = {
      ...preview.prefs,
      ...JSON.parse(
        localStorage.getItem("gesus-preview") ||
          localStorage.getItem("gc-browser-preview") ||
          "{}",
      ),
    };
  } catch {
    /* A damaged preview preference must not prevent opening the UI. */
  }
}
preview.prefs.release_repository ||= "Tech-JI/Gesus";
const navigation = new Map<number, { back: string[]; forward: string[] }>();
let nextTabId = 2;
// Keep the snapshot paired with its request. A concurrent refresh can finish
// while this one is in flight, including after another window edited settings.
export async function readState(previous: BrowserState): Promise<BrowserState> {
  const next = await api("state", {
    prefs_revision: previous.prefs_revision,
    history_patch: true,
    campus_revision: previous.campus_revision,
  });
  if (next.prefs === null) {
    if (previous.prefs_revision == null)
      throw Error("Missing browser preferences");
    if (next.prefs_revision === previous.prefs_revision) {
      next.prefs = previous.prefs;
    } else {
      // Insertions and title updates only change a prefix. The previous
      // snapshot may still be in use by another request.
      const { entries, skip, length } = next.history_patch ?? {};
      const old = previous.prefs.history;
      if (
        !(next.prefs_revision > previous.prefs_revision) ||
        !Array.isArray(entries) ||
        !Number.isSafeInteger(skip) ||
        skip < 0 ||
        skip > entries.length ||
        !Number.isSafeInteger(length) ||
        length < entries.length ||
        length > entries.length + old.length - skip
      )
        throw Error("Missing browser preferences");
      next.prefs = {
        ...previous.prefs,
        history: entries.concat(
          old.slice(skip, skip + length - entries.length),
        ),
      };
      delete next.history_patch;
    }
  }
  if (next.campus === null) {
    if (
      previous.campus_revision == null ||
      next.campus_revision !== previous.campus_revision
    )
      throw Error("Missing campus snapshot");
    next.campus = previous.campus;
  }
  return next;
}

export async function api(
  method: string,
  params: unknown = {},
  signal?: AbortSignal,
): Promise<any> {
  if (mobile) return mobile.api(method, params, signal);
  if (
    !boot &&
    window.parent !== window &&
    window.parent.location.origin === location.origin &&
    window.parent.__GC_PREVIEW_API__
  )
    return window.parent.__GC_PREVIEW_API__(method, params);
  if (boot) {
    // The native command waits up to 20 seconds. Also bound obtaining and
    // consuming its HTTP response so one stalled read cannot stop all polling.
    const deadline = [
      "state",
      "campus.query",
      "dining.query",
      "canvas.source",
    ].includes(method)
      ? new AbortController()
      : undefined;
    const timer =
      deadline &&
      window.setTimeout(
        () => deadline.abort(Error("本机浏览器连接超时")),
        25_000,
      );
    try {
      const r = await fetch(boot.endpoint + "/api", {
        method: "POST",
        signal: deadline
          ? AbortSignal.any([signal ?? pageSignal, deadline.signal])
          : signal,
        headers: {
          "Content-Type": "application/json",
          "X-GC-Token": boot.token,
        },
        body: JSON.stringify({
          method,
          params: {
            ...(params as Record<string, unknown>),
            window_id:
              Number(new URLSearchParams(location.search).get("window")) || 1,
          },
        }),
      });
      if (!r.ok) throw Error("本机浏览器连接失败");
      const v = await r.json();
      if (
        v.error &&
        ["campus.query", "dining.query"].includes(method) &&
        ["timeout", "offline", "needs_login"].includes(v.status)
      )
        throw Error(v.status);
      if (v.error)
        throw Error(
          typeof v.error === "string" ? v.error : JSON.stringify(v.error),
        );
      if (method === "campus.query" && v.status) throw Error(v.status);
      return v;
    } finally {
      clearTimeout(timer);
    }
  }
  return localApi(method, params);
}

export async function localApi(
  method: string,
  params: unknown = {},
): Promise<any> {
  if (method === "state") return structuredClone(preview);
  const p = params as Record<string, any>;
  if (method === "ui.popup.open") {
    await window.__GC_OPEN_POPUP__?.(p.kind, undefined, p.tab_id);
    return { ok: true };
  }
  if (method === "ui.popup.close") {
    document.getElementById("preview-popup")?.remove();
    return { ok: true };
  }
  if (method === "appearance.photo") {
    if (typeof p.data === "string") {
      const id = p.data ? crypto.randomUUID() : "";
      localStorage.setItem("gesus-photo", p.data);
      localStorage.setItem("gesus-photo-id", id);
      preview.photo_id = id;
    }
    return {
      photo_id: preview.photo_id,
      data: localStorage.getItem("gesus-photo") || "",
    };
  }
  if (method === "preferences.patch") {
    Object.assign(preview.prefs, structuredClone(p));
    localStorage.setItem("gesus-preview", JSON.stringify(preview.prefs));
    return { ok: true, prefs: structuredClone(preview.prefs) };
  }
  if (method === "browser.bookmarks") {
    if (["rename-folder", "delete-folder", "folder"].includes(p.action)) {
      const name = String(p.name || "").trim(),
        deleting = p.action === "delete-folder";
      if (
        !deleting &&
        (!name ||
          name === "*" ||
          preview.prefs.bookmark_folders.some(
            (f) => f === name && f !== p.old_name,
          ))
      )
        throw Error("文件夹名称重复或无效");
      if (p.old_name) {
        preview.prefs.bookmark_folders = preview.prefs.bookmark_folders.filter(
          (f) => f !== p.old_name,
        );
        for (const link of preview.prefs.bookmarks)
          if (link.folder === p.old_name) link.folder = deleting ? "" : name;
      }
      if (!deleting) preview.prefs.bookmark_folders.push(name);
    } else if (p.action === "save") {
      preview.prefs.bookmarks = preview.prefs.bookmarks.filter(
        (b) => b.url !== p.url && b.url !== p.old_url,
      );
      preview.prefs.bookmarks.push({
        title: p.title,
        url: p.url,
        folder: p.folder || "",
        time: Date.now() / 1000,
      });
      if (p.folder && !preview.prefs.bookmark_folders.includes(p.folder))
        preview.prefs.bookmark_folders.push(p.folder);
    } else if (p.action === "delete")
      preview.prefs.bookmarks = preview.prefs.bookmarks.filter(
        (b) => b.url !== p.url,
      );
    localStorage.setItem("gesus-preview", JSON.stringify(preview.prefs));
    return { ok: true };
  }
  if (method === "browser.history") {
    if (p.action === "clear") preview.prefs.history = [];
    else if (p.action === "range")
      preview.prefs.history = preview.prefs.history.filter(
        (l) => l.time < p.from || l.time >= p.until,
      );
    else if (p.action === "batch") {
      const chosen = new Set<number>();
      for (const v of p.selection) {
        const l = preview.prefs.history[v.index];
        if (!l || l.url !== v.url || l.time !== v.time)
          throw Error("History changed");
        chosen.add(v.index);
      }
      preview.prefs.history = preview.prefs.history.filter(
        (_, i) => !chosen.has(i),
      );
    } else if (p.action === "delete") {
      const index = preview.prefs.history.findIndex(
        (l) => l.url === p.url && l.time === p.time,
      );
      if (index >= 0) preview.prefs.history.splice(index, 1);
    }
    localStorage.setItem("gesus-preview", JSON.stringify(preview.prefs));
    return { ok: true };
  }
  if (method === "browser.zoom") {
    const tab = preview.tabs.find((t) => t.id === preview.active)!;
    tab.zoom = p.reset ? 100 : (tab.zoom || 100) * Math.pow(1.2, p.delta || 0);
    return { zoom: tab.zoom };
  }
  if (method === "browser.find") return { ok: true };
  if (method === "preferences.save") {
    preview.prefs = structuredClone(p) as BrowserState["prefs"];
    localStorage.setItem("gesus-preview", JSON.stringify(p));
    return { ok: true, prefs: p };
  }
  if (method === "browser.tabs" && p.action === "restore") {
    const url = preview.recently_closed?.shift();
    if (!url) throw Error("没有可恢复的标签页");
    return api("browser.tabs", { action: "create", url });
  }
  if (method === "browser.tabs") {
    if (p.action === "create") {
      const id = nextTabId++;
      preview.tabs.push({
        id,
        url: p.url || "gc://home",
        title: p.url?.startsWith("gc://") ? "学院首页" : p.url || "学院首页",
        loading: false,
        back: false,
        forward: false,
        revision: 0,
      });
      if (!p.background) preview.active = id;
      return { tab_id: id };
    }
    if (
      ["activate", "pin", "mute", "duplicate", "close"].includes(p.action) &&
      !preview.tabs.some((t) => t.id === p.tab_id)
    )
      throw Error("标签页不存在");
    if (p.action === "activate") preview.active = p.tab_id;
    if (p.action === "previous" || p.action === "next") {
      const count = preview.tabs.length;
      const i = preview.tabs.findIndex((t) => t.id === preview.active);
      preview.active =
        preview.tabs[
          (i + (p.action === "previous" ? count - 1 : 1)) % count
        ].id;
    }
    if (p.action === "duplicate") {
      const row = preview.tabs.find((t) => t.id === p.tab_id)!;
      return api("browser.tabs", { action: "create", url: row.url });
    }
    if (p.action === "pin" || p.action === "mute") {
      const row = preview.tabs.find((t) => t.id === p.tab_id)!;
      if (p.action === "pin") {
        row.pinned = !row.pinned;
        preview.tabs.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
      } else row.muted = !row.muted;
    }
    if (p.action === "reorder") {
      if (
        !Array.isArray(p.order) ||
        new Set(p.order).size !== preview.tabs.length ||
        p.order.length !== preview.tabs.length ||
        preview.tabs.some((t) => !p.order.includes(t.id))
      )
        throw Error("标签顺序无效");
      preview.tabs = (p.order as number[])
        .map((id) => preview.tabs.find((t) => t.id === id)!)
        .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    }
    if (p.action === "close-others" || p.action === "close-right") {
      for (const tab of closeTargets(
        preview.tabs,
        p.tab_id,
        p.action === "close-right",
      ))
        await api("browser.tabs", { action: "close", tab_id: tab.id });
    }
    if (p.action === "close") {
      const closed = preview.tabs.find((t) => t.id === p.tab_id);
      if (closed) preview.recently_closed?.unshift(closed.url);
      if (preview.recently_closed)
        preview.recently_closed.length = Math.min(
          30,
          preview.recently_closed.length,
        );
      const index = preview.tabs.findIndex((t) => t.id === p.tab_id);
      navigation.delete(p.tab_id);
      preview.tabs = preview.tabs.filter((t) => t.id !== p.tab_id);
      if (!preview.tabs.length)
        preview.tabs = [
          {
            id: nextTabId++,
            url: "gc://home",
            title: "学院首页",
            loading: false,
            back: false,
            forward: false,
            revision: 0,
          },
        ];
      if (preview.active === p.tab_id)
        preview.active =
          preview.tabs[Math.min(index, preview.tabs.length - 1)].id;
    }
    return { tabs: preview.tabs };
  }
  if (method === "browser.navigate") {
    const tab = preview.tabs.find(
      (t) => t.id === (p.tab_id ?? preview.active),
    )!;
    if (!tab) throw Error("标签页不存在");
    const stack = navigation.get(tab.id) ?? { back: [], forward: [] };
    navigation.set(tab.id, stack);
    if (p.action === "clear-forward") {
      stack.forward = [];
    } else if (p.action === "back" && stack.back.length) {
      stack.forward.push(tab.url);
      tab.url = stack.back.pop()!;
    } else if (p.action === "forward" && stack.forward.length) {
      stack.back.push(tab.url);
      tab.url = stack.forward.pop()!;
    } else if (p.url && p.url !== tab.url) {
      stack.back.push(tab.url);
      stack.forward = [];
      tab.url = p.url;
    }
    tab.back = !!stack.back.length;
    tab.forward = !!stack.forward.length;
    tab.revision++;
    tab.title = tab.url.startsWith("gc://") ? "学院首页" : tab.url;
    return { ok: true };
  }
  if (method === "campus.services") return { services: [] };
  if (["viewport", "overlay", "browser.navigate"].includes(method))
    return { ok: true };
  throw Error("请在桌面应用中使用此功能，网页模式只预览本机布局");
}
if (!boot) window.__GC_PREVIEW_API__ = api;
