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
const boot = window.__GC_BOOT__;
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
if (!boot) {
  try {
    preview.prefs = {
      ...defaults(),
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
export async function api(method: string, params: unknown = {}): Promise<any> {
  if (
    !boot &&
    window.parent !== window &&
    window.parent.location.origin === location.origin &&
    window.parent.__GC_PREVIEW_API__
  )
    return window.parent.__GC_PREVIEW_API__(method, params);
  if (boot) {
    const r = await fetch(boot.endpoint + "/api", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-GC-Token": boot.token },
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
    if (v.error)
      throw Error(
        typeof v.error === "string" ? v.error : JSON.stringify(v.error),
      );
    return v;
  }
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
      const id = Date.now();
      preview.tabs.push({
        id,
        url: p.url || "gc://home",
        title: p.url?.startsWith("gc://") ? "学院首页" : p.url || "学院首页",
        loading: false,
        back: false,
        forward: false,
        revision: 0,
      });
      preview.active = id;
      return { tab_id: id };
    }
    if (p.action === "activate") preview.active = p.tab_id;
    if (p.action === "duplicate") {
      const row = preview.tabs.find((t) => t.id === p.tab_id)!;
      const id = Date.now();
      preview.tabs.push({ ...structuredClone(row), id });
      preview.active = id;
      return { tab_id: id };
    }
    if (p.action === "pin" || p.action === "mute") {
      const row = preview.tabs.find((t) => t.id === p.tab_id)!;
      if (p.action === "pin") row.pinned = !row.pinned;
      else row.muted = !row.muted;
    }
    if (p.action === "reorder")
      preview.tabs = (p.order as number[]).map(
        (id) => preview.tabs.find((t) => t.id === id)!,
      );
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
      const index = preview.tabs.findIndex((t) => t.id === p.tab_id);
      navigation.delete(p.tab_id);
      preview.tabs = preview.tabs.filter((t) => t.id !== p.tab_id);
      if (!preview.tabs.length)
        preview.tabs = [
          {
            id: 1,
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
    const stack = navigation.get(tab.id) ?? { back: [], forward: [] };
    navigation.set(tab.id, stack);
    if (p.action === "back" && stack.back.length) {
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
