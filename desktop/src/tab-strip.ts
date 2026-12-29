import { icon, escapeHTML as esc } from "./icons";
import { t, locale, shortcutLabel } from "./i18n";
import type { BrowserState, Tab } from "./types";

const internalTitles: Record<string, string> = {
  home: "学院首页",
  settings: "设置",
  calendar: "校历",
  bookmarks: "书签管理器",
  history: "浏览历史",
  downloads: "下载",
  automation: "高级设置",
  reading: "稍后阅读",
};
export function tabTitle(tab: Tab, privateWindow = false) {
  if (!tab.url.startsWith("gc://")) {
    if (tab.loading)
      return (locale() === "en-US" ? "Loading · " : "正在加载 · ") + tab.url;
    return tab.title || tab.url;
  }
  const route = tab.url.slice(5).split("/")[0];
  return t(
    privateWindow && route === "home"
      ? "隐私浏览"
      : internalTitles[route] || tab.title,
  );
}

// Reserve the vacated space until the user finishes a run of closes. Keeping
// the scroll range also prevents an overflowing strip from jumping left.
let closing: { timer: number; before: number; after: number } | undefined;
export function releaseTabWidths(strip: HTMLElement) {
  if (!closing) return;
  clearTimeout(closing.timer);
  closing = undefined;
  strip.removeAttribute("data-closing");
  for (const key of ["--close-width", "--close-before", "--close-after"])
    strip.style.removeProperty(key);
}

function keepCloseTarget(
  strip: HTMLElement,
  rows: Map<number, HTMLElement>,
  tabs: Tab[],
  resized: () => void,
) {
  if (!closing && rows.size <= tabs.length) return;
  const old = [...rows.values()];
  const kept = new Set(tabs.map((t) => t.id));
  const removed = old.filter((el) => !kept.has(Number(el.dataset.tab)));
  const sameOrder = old.filter((el) => kept.has(Number(el.dataset.tab)));
  if (
    strip.getAttribute("aria-orientation") !== "horizontal" ||
    sameOrder.length !== tabs.length ||
    sameOrder.some(
      (el, i) =>
        Number(el.dataset.tab) !== tabs[i].id ||
        el.classList.contains("pinned") !== !!tabs[i].pinned,
    ) ||
    !tabs.some((t) => !t.pinned) ||
    removed.length > 1 ||
    removed[0]?.classList.contains("pinned")
  )
    return releaseTabWidths(strip);
  if (!removed.length) return;
  const width = removed[0].getBoundingClientRect().width;
  if (
    !width ||
    (!closing && width >= parseFloat(getComputedStyle(removed[0]).flexBasis))
  )
    return;
  const gap = parseFloat(getComputedStyle(strip).columnGap) || 0;
  closing ??= { timer: 0, before: 0, after: 0 };
  // When closing the rightmost tab, bring the previous X under the pointer.
  if (removed[0] === old.at(-1)) closing.before += width + gap;
  else closing.after += width + gap;
  strip.setAttribute("data-closing", "");
  strip.style.setProperty("--close-width", width + "px");
  strip.style.setProperty("--close-before", closing.before + "px");
  strip.style.setProperty("--close-after", closing.after + "px");
  clearTimeout(closing.timer);
  closing.timer = window.setTimeout(() => {
    releaseTabWidths(strip);
    resized();
  }, 500);
}

// Replacing a dragged tab breaks pointer capture.
export function updateTabs(
  strip: HTMLElement,
  state: BrowserState,
  resized: () => void,
) {
  const current = strip.querySelector<HTMLElement>(".active");
  const rows = new Map(
    [...strip.querySelectorAll<HTMLElement>("[data-tab]")].map((el) => [
      Number(el.dataset.tab),
      el,
    ]),
  );
  keepCloseTarget(strip, rows, state.tabs, resized);
  let add = strip.querySelector<HTMLButtonElement>(".newtab");
  if (!add) {
    add = document.createElement("button");
    add.className = "newtab iconbutton";
    add.dataset.action = "new";
    add.innerHTML = icon("plus");
    strip.append(add);
  }
  add.setAttribute("aria-label", t("新建标签页"));
  add.title = t("新建标签页") + " (" + shortcutLabel("Ctrl+T") + ")";
  let active: HTMLElement | undefined;
  for (const [index, tab] of state.tabs.entries()) {
    let el = rows.get(tab.id);
    if (!el) {
      el = document.createElement("div");
      el.className = "tab";
      el.dataset.tab = String(tab.id);
      el.setAttribute("role", "tab");
      el.draggable = false;
      el.innerHTML = `<span class="favicon"></span><span class="tab-title" data-user-content></span><span class="tab-muted" hidden>${icon("mute")}</span><button data-close="${tab.id}" tabindex="-1">${icon("close")}</button>`;
    }
    rows.delete(tab.id);
    if (strip.children[index] !== el)
      strip.insertBefore(el, strip.children[index]);
    const selected = state.active === tab.id;
    const title = tabTitle(tab, state.private);
    el.classList.toggle("active", selected);
    el.classList.toggle("pinned", !!tab.pinned);
    el.setAttribute("aria-selected", String(selected));
    el.tabIndex = selected ? 0 : -1;
    if (selected) active = el;
    if (el.title !== title) {
      el.title = title;
      el.querySelector(".tab-title")!.textContent = title;
    }
    el.setAttribute(
      "aria-label",
      tab.muted
        ? title + (locale() === "en-US" ? " · Muted" : " · 已静音")
        : title,
    );
    el.querySelector("button")!.setAttribute(
      "aria-label",
      t("关闭") + " " + title,
    );
    el.querySelector<HTMLElement>(".tab-muted")!.hidden = !tab.muted;
    const mark = el.querySelector<HTMLElement>(".favicon")!;
    const internal = tab.url.startsWith("gc://");
    const next = tab.loading
      ? "reload"
      : state.private
        ? internal
          ? "shield"
          : "globe"
        : internal
          ? "home"
          : tab.favicon || "globe";
    if (mark.dataset.source !== next) {
      mark.dataset.source = next;
      mark.classList.toggle("is-loading", tab.loading);
      mark.innerHTML =
        next === "home"
          ? '<img src="./gesus-small.svg" alt="">'
          : /^https?:\/\//.test(next)
            ? `<img referrerpolicy="no-referrer" src="${esc(next)}" alt="">`
            : icon(next);
      mark.querySelector("img")?.addEventListener(
        "error",
        () => {
          if (mark.dataset.source === next) mark.innerHTML = icon("globe");
        },
        { once: true },
      );
    }
  }
  for (const el of rows.values()) el.remove();
  if (active && active !== current && (!closing || current?.isConnected))
    active.scrollIntoView({ block: "nearest", inline: "nearest" });
}
export function bindTabStrip(
  strip: HTMLElement,
  activate: (tab: number, close: boolean) => Promise<unknown>,
) {
  strip.setAttribute("role", "tablist");
  strip.addEventListener(
    "wheel",
    (e) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        Math.abs(e.deltaX) >= Math.abs(e.deltaY) ||
        strip.scrollWidth <= strip.clientWidth
      )
        return;
      e.preventDefault();
      strip.scrollLeft +=
        e.deltaY *
        (e.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 32
          : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? strip.clientWidth
            : 1);
    },
    { passive: false },
  );
  strip.addEventListener("keydown", (e) => {
    if (
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      !(e.target as HTMLElement).matches("[data-tab]")
    )
      return;
    const tabs = [...strip.querySelectorAll<HTMLElement>("[data-tab]")];
    const index = tabs.indexOf(e.target as HTMLElement);
    if (index < 0) return;
    const vertical = ["left", "right"].includes(strip.dataset.edge ?? "");
    const keys: Record<string, number> = {
      [vertical ? "ArrowUp" : "ArrowLeft"]:
        (index + tabs.length - 1) % tabs.length,
      [vertical ? "ArrowDown" : "ArrowRight"]: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
      Delete: index,
    };
    if (!Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    const tab = tabs[keys[e.key]];
    const close = e.key === "Delete";
    if (!close) tab.focus();
    void activate(Number(tab.dataset.tab), close).then(() => {
      if (close) strip.querySelector<HTMLElement>(".active")?.focus();
    });
  });
}
