import { shanghaiDay, weekLabel } from "../../desktop/src/calendar";
import { escapeHTML as esc, icon } from "../../desktop/src/icons";
import { t, tr } from "../../desktop/src/i18n";
import { shortcutIcon, shortcuts } from "../../desktop/src/shortcuts";
import type { BrowserState, Tab } from "../../desktop/src/types";
import { send, request } from "./bridge";
import { incognito } from "./session";
import { swipe } from "./swipe";

const glasses =
  '<svg viewBox="0 0 32 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h26M8 12l3-8 5 1 5-1 3 8M13 18q3-3 6 0"/><circle cx="9" cy="18" r="4"/><circle cx="23" cy="18" r="4"/></svg>';
const routes: Record<string, [string, string]> = {
  home: ["学院首页", "home"],
  campus: ["学院首页", "home"],
  downloads: ["下载", "download"],
  bookmarks: ["书签", "star"],
  reading: ["稍后阅读", "bookmark"],
  history: ["历史", "history"],
  settings: ["设置", "settings"],
};

function describe(tab: Tab) {
  const url = new URL(tab.url);
  if (url.protocol === "gc:") {
    const [name, glyph] = routes[url.host] || ["Gesus", "globe"];
    return {
      label: t(incognito ? "隐私浏览" : name),
      symbol: incognito ? glasses : icon(glyph),
      detail: "Gesus",
      home: !incognito && glyph === "home",
    };
  }
  const site = shortcuts.find((s) => new URL(s.url).origin === url.origin);
  return {
    label:
      tab.title && !/^https?:\/\//i.test(tab.title)
        ? tab.title
        : site
          ? t(site.label)
          : url.hostname,
    symbol: site ? shortcutIcon(site.id) : icon("globe"),
    detail: url.host,
    home: false,
  };
}

function startPreview(state: BrowserState) {
  const today = shanghaiDay();
  const name = tr("你好，", "Hello, ");
  return `<span class="tab-mini"><span>${icon("search")}${tr("搜索或输入网址", "Search or enter URL")}</span>
    <strong>${name}<em>GCer</em></strong>
    <span class="mini-apps">${state.prefs.quick_links.slice(0, 8).map(shortcutIcon).join("")}</span>
    <span class="mini-day">${icon("calendar")}<span>${today.replaceAll("-", " / ")}<br>SJTU · ${esc(t(weekLabel("SJTU", today)))}</span></span>
    </span>`;
}

function card(state: BrowserState, tab: Tab) {
  const { symbol, label, detail, home } = describe(tab);
  return `<article class="tab-card">
    <button data-activate-id="${tab.id}" aria-current="${tab.id === state.active}" aria-label="${esc(label)}">
      <span class="tab-title">${symbol}<span><b dir="auto">${esc(label)}</b><small dir="ltr">${esc(detail)}</small></span></span>
      <span class="tab-preview" aria-hidden="true">${
        home
          ? startPreview(state)
          : `<span class="tab-site">${symbol}<small dir="ltr">${esc(detail)}</small></span>`
      }</span>
    </button>
    <button data-close-id="${tab.id}" aria-label="${t("关闭")} ${esc(label)}">${icon("close")}</button>
  </article>`;
}

// Android also checks the exact committed URL against a small allowlist.
// Keep pixels in the open dialog only. No remote favicon lookups.
function previewable(url: string) {
  return (
    !incognito &&
    /^https:\/\/(?:(?:www\.sjtu|gc\.sjtu|jwc\.sjtu)\.edu\.cn\/[^?#]*|github\.com\/Tech-JI\/Gesus)$/.test(
      url,
    )
  );
}

export function installOverview(
  state: BrowserState,
  run: (method: string, params: object) => Promise<unknown>,
  directions: () => { back: boolean; forward: boolean },
  changed: () => void,
  confirmEnd: () => void,
) {
  const dialog = document.createElement("dialog");
  dialog.id = "tab-overview";
  document.body.append(dialog);
  const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
    dialog.querySelector<T>(selector)!;
  const canSwitch = incognito || !!window.Gesus?.canPrivate?.();
  let list = !incognito && localStorage.getItem("gesus-tab-layout") === "list";
  let signature = "",
    switching = false;
  const previews = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting || !entry.target.isConnected) continue;
      previews.unobserve(entry.target);
      const id = Number((entry.target as HTMLElement).dataset.activateId);
      const tab = state.tabs.find((x) => x.id === id);
      if (!tab || !previewable(tab.url)) continue;
      const url = tab.url;
      void request("thumbnail", { id, url })
        .then((src) => {
          if (
            !dialog.open ||
            tab.url !== url ||
            !entry.target.isConnected ||
            typeof src !== "string" ||
            !src.startsWith("data:image/jpeg;base64,")
          )
            return;
          const img = new Image();
          img.alt = "";
          img.src = src;
          entry.target.querySelector(".tab-preview")!.replaceChildren(img);
        })
        .catch(() => {
          /* Keep the site mark if WebView has no committed frame. */
        });
    }
  });

  function sync(force = false) {
    if (!dialog.open) return;
    const { back, forward } = directions();
    get<HTMLButtonElement>('[data-op="back"]').disabled = !back;
    get<HTMLButtonElement>('[data-op="forward"]').disabled = !forward;
    const key = JSON.stringify([
      state.active,
      state.tabs.map((x) => [x.id, x.title, x.url, x.loading]),
    ]);
    if (!force && signature === key) return;
    signature = key;
    const count = state.tabs.length;
    get(".regular-count").textContent = incognito
      ? tr("普通", "Regular")
      : tr(count + " 个标签", count + (count === 1 ? " Tab" : " Tabs"));
    get(".private-count").textContent = incognito
      ? tr("隐私 " + count, String(count))
      : tr("隐私", "Private");
    get('[data-op="layout"]').innerHTML =
      icon(list ? "restore" : "menu") +
      tr(list ? "网格视图" : "列表视图", list ? "Grid view" : "List view");
    if (!incognito)
      get<HTMLButtonElement>('[data-op="restore"]').disabled =
        !state.recently_closed?.length;
    const term = get<HTMLInputElement>("input").value.trim().toLowerCase();
    const tabs = state.tabs.filter(
      (tab) =>
        !term ||
        (describe(tab).label + " " + tab.url).toLowerCase().includes(term),
    );
    const deck = get(".tab-deck");
    deck.classList.toggle("list", list);
    deck.classList.toggle("single", tabs.length === 1);
    previews.disconnect();
    deck.innerHTML =
      tabs.map((tab) => card(state, tab)).join("") ||
      `<p class="tab-empty">${icon("search")}${tr("没有匹配的标签页", "No matching tabs")}</p>`;
    if (!list && !incognito)
      for (const tab of tabs)
        if (!tab.loading && previewable(tab.url))
          previews.observe(get('[data-activate-id="' + tab.id + '"]'));
  }
  function menu(show: boolean) {
    get(".overview-menu").hidden = !show;
    get('[data-op="more"]').setAttribute("aria-expanded", String(show));
  }
  function search(show: boolean) {
    get(".overview-tools").hidden = show;
    get(".overview-filter").hidden = !show;
    const input = get<HTMLInputElement>("input");
    input.value = "";
    if (show) input.focus();
    else {
      sync(true);
      get('[data-op="filter"]').focus();
    }
  }
  function back() {
    if (!get(".overview-menu").hidden) menu(false);
    else if (!get(".overview-filter").hidden) search(false);
    else dialog.close();
    return true;
  }
  function resetSwitch() {
    switching = false;
    dialog.classList.remove("switching");
  }
  document.addEventListener("visibilitychange", resetSwitch);
  function switchMode() {
    if (switching || !canSwitch) return;
    switching = true;
    dialog.classList.add("switching");
    window.setTimeout(
      () => {
        if (!switching || !dialog.open) return;
        // Keep the current site covered during the Android activity transition.
        send(incognito ? "private.return" : "private.open", { overview: true });
        // Reset only after the window has gone into the background.
        window.setTimeout(resetSwitch, 750);
      },
      matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : 180,
    );
  }
  function open() {
    resetSwitch();
    if (dialog.open) {
      menu(false);
      if (!get(".overview-filter").hidden) search(false);
      sync();
      return;
    }
    const button = (op: string, glyph: string, label: string) =>
      `<button data-op="${op}" aria-label="${label}">${icon(glyph)}</button>`;
    dialog.setAttribute("aria-label", tr("标签页总览", "Tab overview"));
    dialog.innerHTML = `<header class="overview-tools">
      ${button("filter", "search", t("搜索标签页"))}
      <div class="tab-switch" role="group" aria-label="${tr("浏览模式", "Browsing mode")}">
        <button data-op="private" aria-pressed="${incognito}" aria-label="${t("隐私浏览")}" ${canSwitch ? "" : "disabled"}>${glasses}<span class="private-count"></span></button>
        <button data-op="regular" aria-pressed="${!incognito}"><span class="regular-count"></span></button>
      </div>
      ${button("more", "menu", tr("标签页选项", "Tab options"))}
      <div class="overview-menu" hidden>
        <button data-op="layout"></button>
        ${
          incognito
            ? `<button data-op="end">${icon("exit")}${tr("结束隐私浏览", "End private session")}</button>`
            : `<button data-op="restore">${icon("history")}${tr("恢复刚关闭的标签页", "Reopen closed tab")}</button>`
        }
      </div></header>
      <header class="overview-filter" hidden><label>${icon("search")}<input id="tab-filter" type="search" autocomplete="off" aria-label="${t("搜索标签页")}" placeholder="${t("搜索标签页")}"></label>${button("cancel", "close", tr("取消", "Cancel"))}</header>
      <div class="tab-scroll" tabindex="-1" autofocus>${canSwitch ? "" : `<p class="micro">${tr("隐私浏览需 Android 9 或更高版本", "Private browsing requires Android 9 or later")}</p>`}
      <div class="tab-deck"></div></div>
      <div class="overview-actions">
        <div>${button("back", "back", t("后退"))}${button("forward", "forward", t("前进"))}</div>
        <button data-phone-cmd="new" aria-label="${t("新建标签页")}">${icon("plus")}</button>
        <button data-op="done">${icon("check")}${tr("完成", "Done")}</button>
      </div>`;
    menu(false);
    get("input").oninput = () => sync(true);
    dialog.showModal();
    sync(true);
    get('[aria-current="true"]').scrollIntoView({ block: "nearest" });
    changed();
  }
  dialog.oncancel = (e) => {
    e.preventDefault();
    back();
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    previews.disconnect();
    resetSwitch();
    dialog.replaceChildren();
    changed();
  };
  dialog.onclick = async (event) => {
    event.stopPropagation();
    const target = (event.target as Element).closest("button");
    const op = target?.dataset.op;
    if (op === "more") return menu(!!get(".overview-menu").hidden);
    if (!get(".overview-menu").hidden) {
      menu(false);
      if (!target?.closest(".overview-menu")) return;
    }
    if (!target || switching) return;
    if (op === "filter" || op === "cancel") return search(op === "filter");
    if (op === "regular" || op === "private") {
      if ((op === "private") !== incognito) switchMode();
      return;
    }
    if (op === "layout") {
      list = !list;
      if (!incognito)
        localStorage.setItem("gesus-tab-layout", list ? "list" : "grid");
      sync(true);
      return;
    }
    const { closeId, activateId, phoneCmd } = target.dataset;
    if (closeId) {
      await run("browser.tabs", { action: "close", tab_id: Number(closeId) });
      sync();
      return;
    }
    dialog.close();
    if (op === "end") return confirmEnd();
    if (op === "back" || op === "forward")
      return run("browser.navigate", { action: op, tab_id: state.active });
    if (phoneCmd === "new" || op === "restore")
      return run("browser.tabs", { action: op || "create" });
    return run("browser.tabs", {
      action: "activate",
      tab_id: Number(activateId || state.active),
    });
  };
  let sliderDrag = false;
  swipe(
    dialog,
    (e) => {
      sliderDrag = !!(e.target as Element).closest(".tab-switch");
      return (
        canSwitch &&
        !switching &&
        get(".overview-menu").hidden &&
        get(".overview-filter").hidden &&
        !(e.target as Element).closest(
          ".overview-actions,[data-op=more],[data-op=filter]",
        )
      );
    },
    (dx) => {
      if ((sliderDrag ? dx < 0 : dx > 0) !== incognito) switchMode();
    },
    (dx) => {
      const slider = get(".tab-switch");
      const limit = slider.clientWidth / 2 - 4;
      const offset = Math.min(
        limit,
        Math.max(0, (incognito ? 0 : limit) + (sliderDrag ? dx : -dx)),
      );
      slider.style.setProperty("--drag", dx ? offset + "px" : "");
      slider.classList.toggle("dragging", dx !== 0);
    },
  );
  return { dialog, open, back, sync };
}
