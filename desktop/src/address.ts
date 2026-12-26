import { icon, escapeHTML as esc } from "./icons";
import { locale, t } from "./i18n";
import { api } from "./native";
import { shortcuts, shortcutIcon } from "./shortcuts";
import type { Preferences } from "./types";

type Suggestion = {
  value: string;
  title: string;
  detail: string;
  glyph: string;
};
const displayURL = (url: string) =>
  url.replace(/^https:\/\//i, "").replace(/^([^/]+)\/$/, "$1");

// Use bundled campus artwork. Typing never requests favicons from visited sites.
const campusIcons = new Map(
  shortcuts.map((site) => [new URL(site.url).origin, site.id]),
);
function suggestionIcon({ glyph, value }: Suggestion) {
  if (glyph === "history" || glyph === "star") {
    const site = campusIcons.get(value.match(/^https?:\/\/[^/]+/i)?.[0] ?? "");
    if (site) return shortcutIcon(site);
  }
  return icon(glyph);
}

function suggestions(input: string, prefs: Preferences): Suggestion[] {
  const query = input.trim().toLowerCase();
  if (!query) return [];
  const seen = new Set<string>();
  const matches = [];
  for (const links of [prefs.bookmarks, prefs.history]) {
    for (const { title, url } of links) {
      if (seen.has(url)) continue;
      const address = displayURL(url);
      const name = title.trim();
      const host = address.toLowerCase().replace(/^(http:\/\/)?(www\.)?/, "");
      const label = name.toLowerCase();
      const rank = host.startsWith(query)
        ? 0
        : label.startsWith(query)
          ? 1
          : label.includes(query)
            ? 2
            : url.toLowerCase().includes(query)
              ? 3
              : -1;
      if (rank < 0) continue;
      seen.add(url);
      const hasTitle = name && displayURL(name) !== address;
      matches.push({
        rank,
        value: url,
        title: hasTitle ? name : address,
        detail: hasTitle ? address : "",
        glyph: links === prefs.bookmarks ? "star" : "history",
      });
    }
  }
  if (!matches.length) return [];
  const direct =
    query.includes("://") ||
    (!/\s/.test(query) &&
      (query.includes(".") || query.startsWith("localhost")));
  const engine =
    prefs.search_engine === "google"
      ? "Google"
      : prefs.search_engine === "baidu"
        ? locale() === "en-US"
          ? "Baidu"
          : "百度"
        : "Bing";
  return [
    {
      value: input,
      title: input.trim(),
      detail: direct ? t("前往") : engine + " " + t("搜索"),
      glyph: direct ? "globe" : "search",
    },
    ...matches.sort((a, b) => a.rank - b.rank).slice(0, 8),
  ];
}

function highlight(text: string, query: string) {
  const at = text.toLowerCase().indexOf(query);
  if (at < 0) return esc(text);
  return (
    esc(text.slice(0, at)) +
    "<strong>" +
    esc(text.slice(at, at + query.length)) +
    "</strong>" +
    esc(text.slice(at + query.length))
  );
}

function renderRows(list: HTMLElement, rows: Suggestion[]) {
  const query = rows[0].title.toLowerCase();
  list.innerHTML = rows
    .map(
      ({ title, detail, value }, i) =>
        `<div id="address-option-${i}" role="option" aria-selected="false" data-index="${i}" title="${esc(value)}">
      ${suggestionIcon(rows[i])}<span class="suggestion-title" dir="auto">${i ? highlight(title, query) : esc(title)}</span>
      ${detail ? `<span class="suggestion-detail">${i ? highlight(detail, query) : esc(detail)}</span>` : ""}
    </div>`,
    )
    .join("");
  list.scrollTop = 0;
}

function selectRow(list: HTMLElement, index: number) {
  list
    .querySelector('[aria-selected="true"]')
    ?.setAttribute("aria-selected", "false");
  const option = list.children[index];
  option.setAttribute("aria-selected", "true");
  option.scrollIntoView({ block: "nearest" });
}

function bindList(list: HTMLElement, choose: (index: number) => void) {
  list.addEventListener("mousedown", (e) => e.preventDefault());
  list.addEventListener("click", (e) => {
    const option = (e.target as Element).closest<HTMLElement>("[data-index]");
    if (option) choose(Number(option.dataset.index));
  });
}

// A CEF webpage sits above the shell DOM. Mirror the list in a non-activating
// view on those tabs only, keeping focus and the accessible list in the shell.
function addressChannel() {
  const id = new URLSearchParams(location.search).get("window") || "1";
  return new BroadcastChannel("gesus-address-" + id);
}

export function startAddressSurface() {
  const channel = addressChannel();
  const list = document.createElement("div");
  list.id = "address-results";
  document.body.append(list);
  let revision = 0;
  bindList(list, (index) => channel.postMessage({ index, revision }));
  channel.onmessage = ({ data }) => {
    if (data.rows) {
      revision = data.revision;
      document.documentElement.dataset.theme = data.theme;
      document.documentElement.style.fontSize = data.fontSize;
      list.dataset.edge = data.edge;
      renderRows(list, data.rows);
    }
    if (data.revision === revision && list.children[data.selected])
      selectRow(list, data.selected);
  };
  channel.postMessage({ ready: true });
}

export function installAddress(
  preferences: () => Preferences,
  displayAddress: () => string,
  navigate: (url: string, newTab?: boolean) => Promise<void>,
  nativePage: () => boolean,
) {
  const input = document.querySelector<HTMLInputElement>("#address")!;
  const form = input.form!;
  const indicator = form.querySelector(".site-indicator")!;
  const list = document.createElement("div");
  list.id = "address-results";
  list.setAttribute("role", "listbox");
  list.hidden = true;
  document.body.append(list);
  let rows: Suggestion[] = [],
    selected = 0,
    revision = 0;
  let channel: BroadcastChannel | undefined;
  let pending = Promise.resolve();
  let popupBounds = "";
  function popup(method: string, rect = {}) {
    pending = pending
      .then(() => api(method, { kind: "address", ...rect }))
      .catch(() => {
        popupBounds = "";
      });
  }
  function sync() {
    channel?.postMessage({
      rows,
      selected,
      revision,
      edge: list.dataset.edge,
      theme: document.documentElement.dataset.theme,
      fontSize: document.documentElement.style.fontSize,
    });
  }
  function close() {
    if (channel) {
      channel.close();
      channel = undefined;
      popupBounds = "";
      popup("ui.popup.close");
    }
    rows = [];
    list.hidden = true;
    list.replaceChildren();
    delete form.dataset.suggestions;
    indicator.innerHTML = icon("globe");
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }
  function choose(index: number) {
    const value = rows[index]?.value.trim();
    if (!value) return;
    input.blur();
    void navigate(value);
  }
  function select(index: number) {
    selected = index;
    selectRow(list, index);
    input.setAttribute("aria-activedescendant", list.children[index].id);
    indicator.innerHTML = suggestionIcon(rows[index]);
  }
  function update() {
    if (document.activeElement !== input) return;
    const prefs = preferences();
    rows = suggestions(input.value, prefs);
    if (!rows.length) return close();
    revision++;
    const edge = prefs.toolbar.edge;
    const vertical = edge === "left" || edge === "right";
    const rect = form.getBoundingClientRect();
    const width = vertical ? Math.min(560, innerWidth - 78) : rect.width;
    const x = vertical
      ? edge === "left"
        ? rect.right + 8
        : rect.left - width - 8
      : rect.left;
    const available = vertical
      ? innerHeight - 56
      : edge === "bottom"
        ? rect.top - 8
        : innerHeight - rect.bottom - 8;
    list.dataset.edge = edge;
    list.style.width = width + "px";
    list.style.maxHeight = available + "px";
    list.hidden = false;
    renderRows(list, rows);
    const height = list.offsetHeight;
    const y = vertical
      ? Math.min(rect.top, innerHeight - height - 8)
      : edge === "bottom"
        ? rect.top - height
        : rect.bottom;
    list.style.left = x + "px";
    list.style.top = y + "px";
    form.dataset.suggestions = edge;
    input.setAttribute("aria-expanded", "true");
    select(0);
    if (!nativePage()) return;
    if (!channel) {
      channel = addressChannel();
      channel.onmessage = ({ data }) => {
        if (data.ready) sync();
        else if (revision === data.revision) choose(data.index);
      };
    }
    const bounds = {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height,
    };
    const signature = JSON.stringify(bounds);
    if (popupBounds !== signature) {
      popupBounds = signature;
      popup("ui.popup.open", bounds);
    }
    sync();
  }
  bindList(list, choose);
  input.addEventListener("focus", () => input.select());
  input.addEventListener("blur", () => {
    close();
    input.value = displayAddress();
  });
  input.addEventListener("input", (e) => {
    if ((e as InputEvent).isComposing) return close();
    update();
  });
  input.addEventListener("compositionend", update);
  input.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      input.value = rows.length ? rows[0].value : displayAddress();
      close();
      input.select();
    } else if (rows.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      select(
        (selected + (e.key === "ArrowDown" ? 1 : -1) + rows.length) %
          rows.length,
      );
      input.value = rows[selected].value;
      channel?.postMessage({ revision, selected });
    } else if (e.key === "Enter" && e.altKey) {
      e.preventDefault();
      const value = input.value.trim();
      input.blur();
      if (value) void navigate(value, true);
    }
  });
  window.addEventListener("resize", close);
  window.addEventListener("blur", close);
  return close;
}
