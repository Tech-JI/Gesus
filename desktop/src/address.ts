import { campusOnly, campusRows } from "./campus-search";
import { icon, escapeHTML as esc } from "./icons";
import { locale } from "./i18n";
import { api, pageSignal } from "./native";
import { shortcuts, shortcutIcon } from "./shortcuts";
import { applyTheme, appearance } from "./theme";
import { suggest, onlineCandidate, type Suggestion } from "./suggestions";
import type { BrowserState, Preferences } from "./types";

// Use bundled campus artwork. Typing never requests favicons from visited sites.
const campusIcons = new Map(
  shortcuts.map((site) => [new URL(site.url).origin, site.id]),
);
function suggestionIcon({ glyph, value }: Suggestion) {
  if (glyph === "history" || glyph === "star" || glyph === "courses") {
    const site = campusIcons.get(value.match(/^https?:\/\/[^/]+/i)?.[0] ?? "");
    if (site) return shortcutIcon(site);
  }
  return icon(glyph);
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

function renderRows(
  list: HTMLElement,
  rows: Suggestion[],
  input: string,
  en: boolean,
) {
  const query = input.trim().toLowerCase();
  list.innerHTML = rows
    .map(
      ({ title, detail, value, tab, visit, completion }, i) =>
        `<div id="address-option-${i}" role="option" aria-selected="false" data-index="${i}" title="${esc(value)}">
      ${suggestionIcon(rows[i])}<span class="suggestion-title" dir="auto">${i || completion ? highlight(title, query) : esc(title)}</span>
      ${detail ? `<span class="suggestion-detail">${i ? highlight(detail, query) : esc(detail)}</span>` : ""}
      ${tab ? `<button type="button" tabindex="-1" data-activate>${en ? "Switch to tab" : "切换到标签页"}</button>` : visit ? `<button type="button" tabindex="-1" data-forget title="${en ? "Remove visit" : "删除这条记录"}" aria-label="${en ? "Remove visit" : "删除这条记录"}">${icon("close")}</button>` : ""}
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

type Action = "open" | "activate" | "forget" | "background" | "foreground";
function bindList(
  list: HTMLElement,
  choose: (index: number, action: Action) => void,
) {
  list.addEventListener("mousedown", (e) => e.preventDefault());
  const press = (e: MouseEvent) => {
    if (e.button > 1) return;
    const target = e.target as Element;
    const option = target.closest<HTMLElement>("[data-index]");
    if (option)
      choose(
        Number(option.dataset.index),
        target.closest("[data-activate]")
          ? "activate"
          : target.closest("[data-forget]")
            ? "forget"
            : e.button === 1 || e.ctrlKey || e.metaKey
              ? e.shiftKey
                ? "foreground"
                : "background"
              : "open",
      );
  };
  list.addEventListener("click", press);
  list.addEventListener("auxclick", press);
}

// A CEF webpage sits above the shell DOM. Mirror the list in a non-activating
// view on those tabs only, keeping focus and the accessible list in the shell.
function addressChannel() {
  const id = new URLSearchParams(location.search).get("window") || "1";
  return new BroadcastChannel("gesus-address-" + id);
}

export function startAddressSurface() {
  const channel = addressChannel();
  pageSignal.addEventListener("abort", () => channel.close(), { once: true });
  const list = document.createElement("div");
  list.id = "address-results";
  document.body.append(list);
  let revision = 0;
  bindList(list, (index, action) =>
    channel.postMessage({ index, action, revision }),
  );
  channel.onmessage = ({ data }) => {
    if (data.rows) {
      revision = data.revision;
      applyTheme(data.appearance);
      list.dataset.edge = data.edge;
      renderRows(list, data.rows, data.input, data.en);
    }
    if (data.revision === revision && list.children[data.selected])
      selectRow(list, data.selected);
  };
  channel.postMessage({ ready: true });
}

export function installAddress(
  preferences: () => Preferences,
  displayAddress: () => string,
  navigate: (
    url: string,
    newTab?: boolean,
    background?: boolean,
  ) => Promise<void>,
  browser: () => BrowserState,
  command: (method: string, params: unknown) => Promise<unknown>,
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
    revision = 0,
    typed = "",
    composing = false,
    debounce = 0;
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
      input: typed,
      en: locale() === "en-US",
      appearance: appearance(preferences()),
    });
  }
  function close() {
    clearTimeout(debounce);
    revision++;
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
  function choose(index: number, action: Action = "open") {
    const row = rows[index];
    if (action === "forget" && row?.visit) {
      const stamp = revision;
      void command("browser.history", { action: "delete", ...row.visit }).then(
        () => {
          if (stamp === revision && document.activeElement === input) {
            input.value = typed;
            update(false);
          }
        },
      );
      return;
    }
    if (action === "activate" && row?.tab) {
      input.blur();
      void command("browser.tabs", { action: "activate", tab_id: row.tab });
      return;
    }
    const fallback =
      !row && campusOnly(input.value)
        ? campusRows(input.value, locale() === "en-US")[0]?.url
        : undefined;
    const value = (row?.url ?? row?.value ?? fallback ?? input.value).trim();
    if (!value) return;
    input.blur();
    void navigate(
      value,
      action === "background" || action === "foreground",
      action === "background",
    );
  }
  function select(index: number) {
    selected = index;
    selectRow(list, index);
    input.setAttribute("aria-activedescendant", list.children[index].id);
    indicator.innerHTML = suggestionIcon(rows[index]);
  }
  function update(inline: boolean) {
    if (document.activeElement !== input || browser().private) return close();
    typed = input.value;
    if (!typed.trim()) return close();
    clearTimeout(debounce);
    const prefs = preferences();
    const { active, tabs } = browser();
    const visible = tabs.filter((t) => t.id !== active);
    const stamp = ++revision;
    rows = suggest(typed, prefs, visible, [], inline);
    if (rows[0]?.completion) {
      input.value = rows[0].value;
      input.setSelectionRange(typed.length, input.value.length, "forward");
    }
    show();
    if (
      !prefs.search_suggestions ||
      !browser().native ||
      !onlineCandidate(typed)
    )
      return;
    const engine = prefs.search_engine;
    const query = typed;
    debounce = window.setTimeout(async () => {
      if (
        !preferences().search_suggestions ||
        preferences().search_engine !== engine ||
        stamp !== revision
      )
        return;
      try {
        const { terms } = await api("ui.suggest", { query });
        if (
          stamp !== revision ||
          selected !== 0 ||
          document.activeElement !== input ||
          composing ||
          browser().active !== active ||
          !preferences().search_suggestions ||
          preferences().search_engine !== engine ||
          !Array.isArray(terms) ||
          !terms.length
        )
          return;
        rows = suggest(query, preferences(), visible, terms, inline);
        revision++;
        show();
      } catch {
        /* A slow or offline provider never blocks local matches. */
      }
    }, 180);
  }
  function show(index = 0) {
    const edge = preferences().toolbar.edge;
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
    renderRows(list, rows, typed, locale() === "en-US");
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
    select(index);
    if (!nativePage()) return;
    if (!channel) {
      channel = addressChannel();
      channel.onmessage = ({ data }) => {
        if (data.ready) sync();
        else if (revision === data.revision && rows[data.index])
          choose(data.index, data.action);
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
  input.addEventListener("compositionstart", () => {
    composing = true;
    close();
  });
  input.addEventListener("input", (e) => {
    const event = e as InputEvent;
    if (event.isComposing || composing) return close();
    update(
      event.inputType === "insertText" &&
        input.selectionStart === input.value.length &&
        input.selectionEnd === input.value.length,
    );
  });
  input.addEventListener("compositionend", () => {
    composing = false;
    update(false);
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing || composing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      input.value = rows.length ? typed : displayAddress();
      close();
      input.select();
    } else if (
      rows.length &&
      e.shiftKey &&
      e.key === "Delete" &&
      rows[selected].visit
    ) {
      e.preventDefault();
      choose(selected, "forget");
    } else if (rows.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      select(
        (selected + (e.key === "ArrowDown" ? 1 : -1) + rows.length) %
          rows.length,
      );
      input.value = rows[selected].value;
      if (rows[selected].completion)
        input.setSelectionRange(typed.length, input.value.length);
      channel?.postMessage({ revision, selected });
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(
        selected,
        e.metaKey
          ? e.shiftKey
            ? "foreground"
            : "background"
          : e.altKey
            ? "foreground"
            : "open",
      );
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!composing) choose(selected);
  });
  window.addEventListener("blur", close, { signal: pageSignal });
  pageSignal.addEventListener(
    "abort",
    () => {
      clearTimeout(debounce);
      revision++;
      channel?.close();
      channel = undefined;
    },
    { once: true },
  );
  return {
    close,
    resize() {
      // Resize events can arrive after the first keystroke. Re-anchor the
      // open list after the docks move, preserving the query and highlighted row.
      if (!rows.length || document.activeElement !== input) return false;
      show(selected);
      return true;
    },
  };
}
