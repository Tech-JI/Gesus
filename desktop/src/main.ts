import { syncReader, installReader } from "./web-reader";
import sizes from "./dock-sizes.json";
import { bindExtensionImport } from "./extension-import";
import { bindPermissionChecks } from "./extension-permissions";
import { downloadIndicator } from "./download-indicator";
import { panelSize, positionPanel } from "./popup-layout";
import { updateTabs, bindTabStrip, releaseTabWidths } from "./tab-strip";
import {
  serviceWidget,
  importStatement,
  servicePref,
  serviceOptions,
  cardReport,
} from "./service-summary";
import { syncAddonSettings } from "./addons";
import {
  askCampusConsent,
  campusScope,
  campusSession,
  displayLogin,
  publishLoginBounds,
} from "./campus-account";
import { installAddress, addressStatus, siteInformation } from "./address";
import { builtinSearch, customSearch } from "./suggestions";
import { installHistory } from "./history";
import { installPointerTabs } from "./pointer-tabs";
import { TAB_MIME, parseTabDrag, legacyTabMarker } from "./tab-drag";
import "./style.css";
import "./browser.css";
import { icon, escapeHTML as esc } from "./icons";
import { localBackup, mergeBackup } from "./local-backup";
import { downloadText, exportBookmarks, readBookmarks } from "./bookmark-files";
import {
  t,
  tr,
  setLanguage,
  timeFormat,
  localize,
  locale,
  accountStatus,
  shortcutLabel,
} from "./i18n";
import {
  settingsView,
  managerView,
  installListSearch,
  privateInfo,
  downloadRows,
  syncDownloads,
} from "./browser-pages";
import { surfaceKind, startSurface, showMainMenu } from "./surface";
import { api, mobile, readState, pageSignal, pollState } from "./native";
import {
  availableWidget,
  catalog,
  defaults,
  reorder,
  sanitizeLayout,
} from "./model";
import { shanghaiDay, addDays, shiftMonth, calendarMove } from "./calendar";
import {
  calendarView,
  stepCalendar,
  updateCalendarAge,
  type CalendarState,
} from "./calendar-view";
import { syncCalendar } from "./calendar-update";
import { todoView, type TodoViewState } from "./canvas-view";
import { periodRange, type CanvasData } from "./canvas-data";
let todoState: TodoViewState = {
  day: shanghaiDay(),
  mode: "week",
  tab: "tasks",
  adding: false,
};
let canvasSourceRevision = -1,
  canvasJob: { revision: number; controller: AbortController } | undefined,
  canvasParseFailed = false,
  campusSignature = "",
  servicesSignature = "",
  campusRenderPending = false;

import { updateDashboard, updateWidget } from "./dashboard-render";
import { teachingWeeks, upcomingView } from "./dashboard";
import { shortcuts, shortcutIcon } from "./shortcuts";
import { mountHall } from "./hall";
import { pack } from "./layout";
import { installWidgetGestures } from "./widget-gestures";
import { limits, sizeWidget } from "./model";
import "./dashboard.css";
import "./campus.css";
import "./controls.css";
import "./appearance.css";
import "./canvas-plus.css";
import "./booking-plus.css";
import { syncBooking } from "./booking-plus";
import { installCanvas, syncCanvas } from "./canvas-plus";
import { appearance, applyPhoto, applyTheme } from "./theme";
import {
  installAppearance,
  optionalTools,
  syncAppearance,
  syncToolbar,
} from "./appearance";
import { installNotices, syncNotices, noticeView } from "./notices-view";
import {
  installActivity,
  activityBody,
  syncActivity,
  activitySources,
} from "./activities-view";
import { diningBody, openDining, updateDining, diningSources } from "./dining";
import { canvasSources, paintSources, sourceDialog } from "./sync-status";
import { courseEntry } from "./course-entry";
import {
  installStudy,
  studyClick,
  studyWidget,
  syncStudy,
  scheduleTools,
  studySources,
  refreshStudy,
} from "./study-view";
const planner = courseEntry({
  state: () => state,
  prefs: () => prefs,
  save,
  show: showDialog,
  login: openLogin,
  open: (url) => {
    document.querySelector<HTMLDialogElement>("#dialog[open]")?.close();
    void navigate(url, true);
  },
});
const sourceWidgets = [
  "schedule",
  "degree",
  "activities",
  "dining",
  "assignments",
  "upcoming",
  "connections",
];
function needsLogin(id: string) {
  return (
    id !== "dining" &&
    (!prefs.campus_consent ||
      !state.auth?.cookie_count ||
      ["needs_login", "signed_out"].includes(state.auth?.status || ""))
  );
}
function connectionDetails() {
  const saved = state.auth?.saved_at;
  const lastCopy = saved
    ? timeFormat("campus", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(saved * 1000)
    : tr("暂无记录", "No record");
  const rows = ["connections", "schedule", "degree", "activities", "dining"]
    .filter((id) => document.querySelector(`[data-sync-info="${id}"]`))
    .map(
      (id) =>
        `<section><h3>${id === "connections" ? "Canvas" : t(catalog[id].title)}</h3>${sourceDialog(id, needsLogin(id))}</section>`,
    );
  return `<section class="connection-details">
    <h3>jAccount · ${accountStatus(state.auth?.status)}</h3>
    <p>${tr("最近保存登录副本（上海时间）", "Last session copy (Shanghai time)")} · ${lastCopy}</p>
    <p class="micro">${tr("副本时间不能证明登录仍有效。下方列出 Canvas 和已添加组件的读取状态。", "A saved session can expire. Below are the last reads for Canvas and enabled widgets.")}</p>
    ${campusScope()}${rows.join("")}</section>`;
}
function calendarConnection(): BrowserState["canvas"] {
  const meta = state.canvas;
  if (!meta) return;
  return {
    ...meta,
    ics_updated_at: canvasSources(state)[1].updatedAt,
    status: canvasParseFailed
      ? "parse_failed"
      : canvasJob
        ? "syncing"
        : meta.status,
  };
}
function updateSources() {
  if (!state.native) return;
  activitySources();
  diningSources();
  studySources("schedule");
  studySources("degree");
  const sources = canvasSources(state);
  if (canvasJob || canvasParseFailed) {
    for (const source of sources) {
      source.busy = !!canvasJob;
      source.failed = canvasParseFailed;
    }
  }
  const note = tr(
    "自动同步开启时约每 5 分钟读取一次。",
    "Auto-sync checks about every five minutes.",
  );
  for (const id of ["assignments", "upcoming", "connections"]) {
    const scope =
      id === "assignments"
        ? tr(
            "圆环统计所选时段的 Canvas 和本机待办，包括无截止日的任务。切换列表不改变进度。本机勾选不会提交作业。",
            "Progress includes Canvas and local tasks in this period, including undated tasks. Filters do not change it. Checking local tasks never submits work.",
          )
        : id === "upcoming"
          ? tr(
              "学院校历变更请以学院通知为准。",
              "Check official notices for changes to GC dates.",
            )
          : "";
    paintSources(
      id,
      sources,
      scope + " " + note,
      !prefs.campus_consent
        ? tr("未授权", "Off")
        : !state.campus?.canvas && needsLogin(id)
          ? tr("请登录", "Sign in")
          : "",
    );
  }
}
function updateCampus() {
  if (state.private) return;
  if (!["home", "campus"].includes(route)) return;
  if (state.native && !document.hidden) void updateDining();
  syncStudy();
  void planner.check();
  syncActivity();
  syncNotices();
  updateSources();
}
let disposeHall: (() => void) | undefined;
let widgetBusy = () => false;
let focusEnd = 0,
  focusMinutes = 25,
  focusNotify = true;
import type { BrowserState, Preferences, Edge, Widget } from "./types";
let noticeRevision = 0;
let calendarRevision = 0;
const calendar: CalendarState = {
  selected: shanghaiDay(),
  view: mobile ? "week" : "month",
  filter: "",
  zoom: 100,
};
function updateCalendar(selector: string) {
  const scroll = $("#content").scrollTop;
  render();
  $("#content").scrollTop = scroll;
  const target = document.querySelector<HTMLElement>(
    (mobile ? ".phone-agenda " : ".calendar-month ") + selector,
  );
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
let state: BrowserState,
  prefs: Preferences,
  editing = false,
  route = "",
  tabSignature = "",
  saveTimer: ReturnType<typeof setTimeout>,
  focusSeconds = 1500,
  focusRunning = false;
let isPointerTabDrag = () => false;
let updateDownloads: ReturnType<typeof downloadIndicator>;
let extensionPage: ReturnType<typeof bindPermissionChecks> | undefined;
let tabBoundsSignature = "",
  bookmarkSignature = "",
  toolbarLanguage = "",
  geometryFrame = 0;
function queueTabBounds() {
  if (geometryFrame) return;
  geometryFrame = requestAnimationFrame(() => {
    geometryFrame = 0;
    publishTabBounds();
  });
}
let localNow = new Date();
let dashboardDay = shanghaiDay(localNow);
let settingsSection = "appearance",
  bookmarkFolder = "*";
let renderedRevision = 0;
let renderedTab = 0;
let renderedCrash = false;
let renderedURL = "",
  chromeSignature = "";
let basePrefs: Preferences,
  dirtyPrefs = new Set<keyof Preferences>();
let saveQueue: Promise<unknown> = Promise.resolve();
let toastTimer: number | undefined;
const $ = (s: string) => document.querySelector<HTMLElement>(s)!;
function toast(s: string) {
  if (pageSignal.aborted) return;
  clearTimeout(toastTimer);
  $("#toast").textContent = t(s);
  $("#toast").classList.add("show");
  toastTimer = window.setTimeout(
    () => $("#toast").classList.remove("show"),
    3500,
  );
}
async function command(method: string, params: unknown = {}) {
  try {
    if (
      method === "window.close" ||
      (method === "browser.tabs" &&
        (params as { action?: string }).action === "close")
    )
      await flush();
    const v = await api(method, params);
    await refresh();
    if (
      method === "browser.tabs" &&
      (params as { action?: string }).action === "create" &&
      v.tab_id === state.active &&
      current().url === "gc://home" &&
      !mobile &&
      prefs.toolbar.visible
    ) {
      const address = $("#address") as HTMLInputElement;
      address.focus();
      address.select();
    }
    return v;
  } catch (e) {
    toast(String(e));
    return null;
  }
}
function save() {
  clearTimeout(saveTimer);
  for (const key of Object.keys(prefs) as (keyof Preferences)[]) {
    if (
      key !== "history" &&
      JSON.stringify(prefs[key]) !== JSON.stringify(basePrefs?.[key])
    )
      dirtyPrefs.add(key);
  }
  saveTimer = setTimeout(flush, 200);
}
function flush() {
  clearTimeout(saveTimer);
  if (!dirtyPrefs.size) return saveQueue;
  const patch = Object.fromEntries(
    [...dirtyPrefs].map((key) => [key, structuredClone(prefs[key])]),
  );
  saveQueue = saveQueue.then(async () => {
    try {
      const result = await api("preferences.patch", patch);
      for (const [key, value] of Object.entries(patch)) {
        if (
          JSON.stringify(prefs[key as keyof Preferences]) ===
          JSON.stringify(value)
        ) {
          dirtyPrefs.delete(key as keyof Preferences);
          (basePrefs as any)[key] = structuredClone(result.prefs[key]);
        }
      }
    } catch (e) {
      toast(tr("保存失败，", "Could not save. ") + t(String(e)));
    }
  });
  return saveQueue;
}
const themeChannel = surfaceKind
  ? undefined
  : new BroadcastChannel("gesus-appearance");
pageSignal.addEventListener(
  "abort",
  () => {
    themeChannel?.close();
    disposeHall?.();
    cancelAnimationFrame(geometryFrame);
    clearTimeout(toastTimer);
  },
  { once: true },
);
function theme() {
  setLanguage(prefs.language);
  if (applyTheme(prefs, state.private) && !state.private)
    themeChannel?.postMessage(appearance(prefs));
  if (!state.private) {
    applyPhoto(
      prefs.background === "photo" || route === "settings"
        ? state.photo_id
        : "",
    );
    syncAppearance(prefs, state.photo_id);
    syncCanvas(prefs);
    syncBooking(prefs);
    syncReader(prefs.web_reader);
  }
  const slider = document.querySelector<HTMLInputElement>("#font-size");
  if (slider && slider.valueAsNumber !== prefs.font_size) {
    slider.valueAsNumber = prefs.font_size;
  }
  const output = document.querySelector<HTMLOutputElement>("#font-size-value");
  if (output && output.value !== prefs.font_size + " px")
    output.value = prefs.font_size + " px";
}
function current() {
  return state.tabs.find((t) => t.id === state.active) || state.tabs[0];
}
async function navigate(url: string, newTab = false, background = false) {
  const method = newTab ? "browser.tabs" : "browser.navigate";
  await command(
    method,
    newTab
      ? { action: "create", url, background }
      : { url, tab_id: state.active },
  );
}
function dismissPanels() {
  document.getElementById("browser-menu")?.hidePopover();
  document.getElementById("preview-popup")?.remove();
  if (state.native) void api("ui.popup.close").catch(() => {});
}
function placeDocks() {
  if (!prefs) return;
  if (mobile) return mobile.update(state);
  const rect = {
    x: 0,
    y: sizes.title,
    width: innerWidth,
    height: innerHeight - sizes.title,
  };
  document.documentElement.dataset.tabsEdge = prefs.tabs.visible
    ? prefs.tabs.edge
    : "hidden";
  for (const key of ["tabs", "toolbar", "sidebar"] as const) {
    const d = prefs[key],
      el = $("#" + key);
    if (key === "tabs" && (!d.visible || el.dataset.edge !== d.edge))
      releaseTabWidths(el);
    el.hidden = !d.visible;
    if (!d.visible) continue;
    el.dataset.edge = d.edge;
    if (key === "tabs")
      el.setAttribute(
        "aria-orientation",
        ["left", "right"].includes(d.edge) ? "vertical" : "horizontal",
      );
    if (key === "tabs" && d.edge === "top") {
      Object.assign(el.style, {
        left: "44px",
        top: "0",
        width: Math.max(80, innerWidth - 188) + "px",
        height: sizes.title + "px",
      });
      continue;
    }
    const vertical = d.edge === "left" || d.edge === "right";
    const compact =
      key === "tabs" && vertical && innerWidth < sizes.compactTabs.below;
    el.toggleAttribute("data-compact-tabs", compact);
    const thickness = compact
      ? sizes.compactTabs.width
      : vertical
        ? sizes[key].width
        : sizes[key].height;
    let x = rect.x,
      y = rect.y,
      w = rect.width,
      h = rect.height;
    if (vertical) {
      w = thickness;
      if (d.edge === "right") x += rect.width - w;
      else rect.x += w;
      rect.width -= w;
    } else {
      h = thickness;
      if (d.edge === "bottom") y += rect.height - h;
      else rect.y += h;
      rect.height -= h;
    }
    Object.assign(el.style, {
      left: x + "px",
      top: y + "px",
      width: w + "px",
      height: h + "px",
    });
  }
  const bookmarks = $("#bookmark-bar");
  bookmarks.hidden = !prefs.show_bookmarks_bar;
  if (prefs.show_bookmarks_bar) {
    Object.assign(bookmarks.style, {
      left: rect.x + "px",
      top: rect.y + "px",
      width: rect.width + "px",
      height: sizes.bookmarks + "px",
    });
    rect.y += sizes.bookmarks;
    rect.height -= sizes.bookmarks;
  }
  const content = $("#content");
  Object.assign(content.style, {
    left: rect.x + "px",
    top: rect.y + "px",
    width: Math.max(0, rect.width) + "px",
    height: Math.max(0, rect.height) + "px",
  });
  void api("viewport", rect).catch(() => {});
  const page = content.firstElementChild as HTMLElement | null;
  if (page) page.style.zoom = String((current()?.zoom || 100) / 100);

  publishLoginBounds();
  queueTabBounds();
}
function publishTabBounds() {
  const bar = $("#tabs").getBoundingClientRect();
  const payload = {
    address: $("#address").getBoundingClientRect().toJSON(),
    bar: { x: bar.x, y: bar.y, width: bar.width, height: bar.height },
    tabs: [...document.querySelectorAll<HTMLElement>("#tabs [data-tab]")].map(
      (el) => ({
        id: Number(el.dataset.tab),
        ...el.getBoundingClientRect().toJSON(),
      }),
    ),
  };
  const signature = JSON.stringify(payload);
  if (signature === tabBoundsSignature) return;
  tabBoundsSignature = signature;
  void api("tabs.geometry", payload).catch(() => {});
}
function displayAddress() {
  const url = current()?.url || "gc://home";
  if (mobile && url.startsWith("gc://")) return "";
  return state.private && url === "gc://home" ? "" : url;
}
function chrome() {
  if (isPointerTabDrag()) return;
  mobile?.update(state);
  chromeSignature = JSON.stringify([
    state.tabs,
    state.active,
    state.auth,
    state.services?.mail,
    prefs.show_bookmarks_bar,
    prefs.toolbar_buttons,
    prefs.bookmarks,
    prefs.search_engine,
    prefs.search_suggestions,
    prefs.language,
  ]);
  const tab = current();
  if (toolbarLanguage !== prefs.language) {
    toolbarLanguage = prefs.language;
    $("#sidebar").innerHTML = [
      ["home", "home", "首页"],
      ["calendar", "calendar", "校历"],
      ["bookmarks", "star", "书签"],
      ["history", "history", "历史"],
      ["downloads", "download", "下载"],
      ["settings", "settings", "设置"],
    ]
      .map(
        ([id, ico, label]) =>
          `<button data-route="${id}" title="${t(label)}">${icon(ico)}<small>${t(label)}</small></button>`,
      )
      .join("");
    for (const [selector, label] of [
      ['.title-actions [data-action="minimize"]', "最小化"],
      ['.title-actions [data-action="maximize"]', "最大化"],
      ['.title-actions [data-action="close"]', "关闭"],
      ['#dialog [data-action="dialog-close"]', "关闭"],
      ["#back", "后退"],
      ["#forward", "前进"],
      ["#reload", "刷新"],
      ["#bookmark-button", "收藏当前页面"],
      ['[data-action="menu"]', "浏览器菜单"],
      [".tab-search", "搜索标签页"],
      ["#addons-button", "扩展程序"],
    ]) {
      const button = $(selector);
      button.title = t(label);
      button.setAttribute("aria-label", t(label));
    }
    $("#address").setAttribute("aria-label", t("网址或搜索"));
    $("#toolbar [data-route=home]").title = t(
      state.private ? "隐私浏览" : "学院首页",
    );
    localize($("#toolbar"));
    updateDownloads(state.downloads);
  }
  if (!state.private) syncToolbar(prefs);
  addressStatus(tab, prefs, state.private);
  updateTabs($("#tabs"), state, queueTabBounds);
  const bookmarks = JSON.stringify([prefs.bookmarks, prefs.language]);
  if (bookmarks !== bookmarkSignature) {
    bookmarkSignature = bookmarks;
    const manager = t("书签管理器");
    $("#bookmark-bar").innerHTML =
      `<div class="bookmark-links">${prefs.bookmarks
        .filter((b) => !b.folder)
        .map(
          (b) =>
            `<button data-open="${esc(b.url)}" title="${esc(b.url)}">${icon("globe")}<span data-user-content>${esc(b.title)}</span></button>`,
        )
        .join("")}</div>` +
      `<button class="all-bookmarks" data-route="bookmarks" aria-label="${manager}" title="${manager}">${icon("folder")}<span>${manager}</span></button>`;
  }
  $("#bookmark-button").classList.toggle(
    "is-bookmarked",
    prefs.bookmarks.some((b) => b.url === tab?.url),
  );
  if (document.activeElement?.id !== "address")
    ($("#address") as HTMLInputElement).value = displayAddress();
  ($("#back") as HTMLButtonElement).disabled = !tab?.back;
  ($("#forward") as HTMLButtonElement).disabled = !tab?.forward;
  const reloadIcon = tab?.loading ? "close" : "reload";
  if ($("#reload").dataset.icon !== reloadIcon) {
    $("#reload").dataset.icon = reloadIcon;
    $("#reload").innerHTML = icon(reloadIcon);
  }
  $("#reload").title = t(tab?.loading ? "停止加载" : "刷新");
  $("#reload").setAttribute("aria-label", $("#reload").title);
  document
    .querySelectorAll("[data-route]")
    .forEach((e) =>
      e.classList.toggle("selected", e.getAttribute("data-route") === route),
    );
  const account = $("#account-button");
  if (state.private) {
    account.title = t("隐私浏览");
  } else {
    account.dataset.status = state.auth?.status || "signed_out";
    account.title = `${state.auth?.name || "jAccount"} · ${accountStatus(state.auth?.status)}`;
  }
  const unread = state.services?.mail;
  if (
    !state.private &&
    prefs.mail_unread &&
    unread?.status === "ready" &&
    unread.unread &&
    unread.unread > 0
  ) {
    account.dataset.unread = unread.unread > 99 ? "99+" : String(unread.unread);
    account.title += tr(" · 未读邮件 ", " · Unread mail ") + unread.unread;
  } else delete account.dataset.unread;
  account.setAttribute("aria-label", account.title);
  $("#status").textContent = t(
    state.native ? "本机配置 · Chromium" : "网页预览 · 未连接桌面引擎",
  );
  $("#currentpage").textContent = tab?.loading
    ? t("正在加载…")
    : tab?.url.startsWith("gc://")
      ? "Gesus"
      : tab?.url || "";
  queueTabBounds();
}
function widgetSettings(id: string) {
  const buttons: Record<string, [string, string, string]> = {
    card: ["card-settings", "校园卡设置", "Campus card settings"],
    mail: ["mail-settings", "交大邮箱设置", "Mail settings"],
    calendar: ["calendar-refresh", "核对最新院历", "Refresh college calendar"],
    assignments: ["canvas-settings", "待办设置", "Task settings"],
    notices: ["notice-settings", "通知设置", "Notification settings"],
    activities: ["activity-settings", "第二课堂偏好", "Activity preferences"],
    links: ["edit-shortcuts", "自定义入口", "Edit shortcuts"],
  };
  const option = buttons[id];
  if (!option) return "";
  const label = option[locale() === "en-US" ? 2 : 1];
  return `<button class="widget-settings" data-action="${option[0]}" title="${label}" aria-label="${label}">${icon(id === "calendar" ? "reload" : "settings")}</button>`;
}
function widgetHead(w: Widget) {
  const l = limits(w.id);
  return `<div class="widget-head"><h2>${catalog[w.id].title}</h2>${
    editing
      ? `<div class="widget-controls">${widgetSettings(w.id)}<button class="drag-handle" title="拖拽组件排序" aria-label="拖拽组件排序">⠿</button><button data-move="${w.id}" data-direction="-1" title="向前移动">←</button><button data-move="${w.id}" data-direction="1" title="向后移动">→</button><select data-width="${w.id}" aria-label="组件宽度">${[
          1, 2, 3,
        ]
          .slice(0, l.width)
          .map(
            (n) =>
              `<option value="${n}" ${w.width === n ? "selected" : ""}>${["紧凑", "宽", "整行"][n - 1]}</option>`,
          )
          .join(
            "",
          )}</select><select data-height="${w.id}" aria-label="组件高度">${Array.from(
          { length: l.max - l.min + 1 },
          (_, i) => l.min + i,
        )
          .map(
            (n) =>
              `<option value="${n}" ${w.height === n ? "selected" : ""}>${n * 60 - 12}px</option>`,
          )
          .join(
            "",
          )}</select></div><button class="widget-remove" data-hide="${w.id}" title="隐藏组件" aria-label="${t("隐藏组件")} · ${t(catalog[w.id].title)}">${icon("close")}</button>`
      : ["card", "mail", "notices", "calendar"].includes(w.id)
        ? widgetSettings(w.id)
        : w.id === "todos"
          ? `<span class="widget-marker">${tr("仅本机 · 不提交到 Canvas", "Local only · No Canvas submission")}</span>`
          : w.id === "bookmarks"
            ? `<span class="widget-marker">${tr("本机书签", "Local bookmarks")}</span>`
            : w.id === "activities"
              ? `<button class="textbutton" data-action="activity-settings" aria-label="${locale() === "en-US" ? "Activity preferences" : "第二课堂偏好"}">${icon("settings")}</button>`
              : w.id === "planner"
                ? `<button class="textbutton" data-planner-open aria-haspopup="dialog">${locale() === "en-US" ? "Open planner" : "打开排课"} ↗</button>`
                : w.id === "schedule"
                  ? `<div class="tt-tools">${scheduleTools()}</div>`
                  : w.id === "links"
                    ? `<button class="textbutton" data-action="edit-shortcuts">自定义入口</button>`
                    : w.id === "notes"
                      ? `<span class="widget-marker">${tr("仅本机 · 自动保存", "Local · Autosaved")}</span>`
                      : ""
  }</div>`;
}
function renderWidget(id: string): string {
  const day = dashboardDay;
  switch (id) {
    case "calendar":
      return teachingWeeks(day);
    case "upcoming":
      return upcomingView(day, state.campus?.canvas?.data?.events || []);
    case "notices":
      return noticeView(state, prefs);
    case "assignments":
      return todoView(state, prefs, todoState);
    case "activities":
      return activityBody(state, prefs);
    case "dining":
      return diningBody(state.native);
    case "planner":
      return planner.widget();
    case "schedule":
    case "degree":
      return studyWidget(id);
    case "links":
      return `<div class="shortcut-row">${
        prefs.quick_links
          .map((id) => shortcuts.find((s) => s.id === id))
          .filter(Boolean)
          .map(
            (s) =>
              `<button ${s!.id === "jwb-dining" ? 'data-action="dining"' : `data-open="${s!.url}"`} title="${s!.label}">${shortcutIcon(s!.id)}<span>${s!.label}</span></button>`,
          )
          .join("") || '<button data-action="edit-shortcuts">添加入口</button>'
      }</div>`;
    case "notes":
      return `<textarea id="notes" aria-label="本机便签" placeholder="想法、备忘、下一件小事…">${esc(prefs.notes)}</textarea>`;
    case "todos":
      return `<div class="todos">${prefs.todos.length ? "" : `<p class="micro">${tr("例如：归还图书。添加后也会出现在任务与通知中。", "Try “Return library books”. Added tasks also appear in Tasks & announcements.")}</p>`}${prefs.todos.map((t) => `<div><label><input type="checkbox" data-todo="${esc(t.id)}" ${t.done ? "checked" : ""}><span data-user-content class="${t.done ? "done" : ""}">${esc(t.text)}</span></label><button data-edit-todo="${esc(t.id)}" title="编辑">${icon("edit")}</button><button data-delete-todo="${esc(t.id)}" aria-label="删除待办">×</button></div>`).join("")}</div><form id="todo-form"><input id="todo-text" placeholder="添加一件小事…" aria-label="新待办" maxlength="300"><button aria-label="添加待办">＋</button></form>`;
    case "clock":
      return `<div class="clock" id="clock">${timeFormat("device").format(localNow)}</div><p class="micro">${localNow.toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric" })} · ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}</p>`;
    case "focus":
      return `<div class="clock" id="focus-time">${timeText()}</div><div class="focus-actions"><button class="filled" data-action="focus">${focusRunning ? "暂停" : "开始专注"}</button><button class="tonal" data-action="focus-reset">重置</button></div><div class="focus-options"><select aria-label="${tr("专注时长", "Focus duration")}" id="focus-duration" ${focusRunning ? "disabled" : ""}>${[5, 15, 25, 45, 60].map((n) => `<option value="${n}" ${n === focusMinutes ? "selected" : ""}>${n} ${tr("分钟", "min")}</option>`).join("")}</select><label><input id="focus-notify" type="checkbox" ${focusNotify ? "checked" : ""}> ${tr("到时提示", "Show alert")}</label></div><p class="micro">${tr("切换标签继续计时，关闭窗口后结束。", "Continues across tabs. Ends when this window closes.")}</p>`;
    case "countdown": {
      const delta = Math.round(
        (Date.parse(prefs.countdown_date) - Date.parse(day)) / 86400000,
      );
      const description = !Number.isFinite(delta)
        ? tr("选择日期", "Choose a date")
        : delta === 0
          ? tr("今天", "Today")
          : delta < 0
            ? tr("已过 " + -delta + " 天", -delta + "d ago")
            : tr(delta + " 天后", "In " + delta + "d");
      return `<div class="countdown">${description}</div><small>${tr("上海时间", "Shanghai time")}</small><input class="minimal" id="countdown-title" placeholder="期待的日子" value="${esc(prefs.countdown_title)}"><input type="date" id="countdown-date" aria-label="倒计时日期" value="${esc(prefs.countdown_date)}"><button class="textbutton" data-action="clear-countdown">清空倒计时</button>`;
    }
    case "bookmarks":
      return (
        `<small>${tr("本机书签", "Local bookmarks")} · ${Math.min(prefs.bookmarks.length, 12)} / ${prefs.bookmarks.length}</small>` +
        linkList(prefs.bookmarks.slice(0, 12)) +
        `<button class="textbutton section-link" data-route="bookmarks">书签管理器</button>`
      );
    case "reading":
      return (
        `<small>${tr("仅在本机保存链接，不记录已读状态。离线阅读需另存网页。", "Local links only. Read status is unavailable. Save pages separately for offline use.")}</small>` +
        linkList(
          prefs.reading.slice(0, 12),
          "在网页菜单中选择“加入稍后阅读”。",
        ) +
        `<button class="textbutton section-link" data-route="reading">${t("全部")}</button>`
      );
    case "downloads":
      return (
        downloadRows(state, true) +
        `<button class="textbutton section-link" data-route="downloads">${t("全部")}</button>`
      );
    case "card":
    case "mail":
      return serviceWidget(id, prefs, state.services);
    case "connections":
      return `<div class="service-status"><div><span>jAccount</span><small>${accountStatus(state.auth?.status)}</small></div><div><span>Canvas ICS</span><small>${state.canvas?.subscribed ? t("● ICS 已接入") : t("○ ICS 未接入")}</small></div></div><button class="tonal" data-action="account">${t("校园账号")}</button>`;
    case "search":
      return `<form class="widget-search" id="widget-search"><input placeholder="搜索，或输入网址" aria-label="首页搜索"><button class="filled">搜索 ↗</button></form>`;
    default:
      return "";
  }
}
function linkList(
  links: { title: string; url: string }[],
  text = "收藏的网页会显示在这里。",
) {
  return links.length
    ? `<div class="linklist">${links.map((l) => `<button data-open="${esc(l.url)}"><span data-user-content title="${esc(l.title)}">${esc(l.title)}</span><span>${icon("external")}</span></button>`).join("")}</div>`
    : `<p class="micro">${text}</p>`;
}
// Data-backed widgets update themselves when their own request completes.
function widgetInputs(id: string) {
  const day = dashboardDay;
  const canvas = state.campus?.canvas?.data;
  switch (id) {
    case "calendar":
      return [day, calendarRevision];
    case "upcoming":
      return [
        day,
        calendarRevision,
        state.campus_revision,
        canvas?.normalized_at,
        canvas?.user_id,
      ];
    case "assignments":
      return [
        day,
        todoState,
        state.canvas,
        state.campus_revision,
        canvas?.normalized_at,
        canvas?.user_id,
        prefs.todos,
        prefs.canvas_design.grades,
        prefs.canvas_design.outer_progress,
      ];
    case "notices":
      return [
        prefs.campus_consent,
        state.campus_revision,
        canvas?.normalized_at,
        canvas?.user_id,
        canvas?.announcements_updated_at,
        state.canvas?.status,
        prefs.dismissed_announcements,
        prefs.notice_filters,
        noticeRevision,
      ];
    case "activities":
      return prefs.activity_filters;
    case "links":
      return prefs.quick_links;
    case "notes":
      return prefs.notes;
    case "todos":
      return prefs.todos;
    case "clock":
      return [day, localNow.toDateString()];
    case "focus":
      return [focusRunning, focusEnd, focusMinutes, focusNotify];
    case "countdown":
      return [day, prefs.countdown_title, prefs.countdown_date];
    case "bookmarks":
      return [prefs.bookmarks.length, prefs.bookmarks.slice(0, 12)];
    case "reading":
      return prefs.reading.slice(0, 12);
    case "connections":
      return [state.auth?.status, state.canvas?.subscribed];
    case "card":
    case "mail":
      return [
        prefs.campus_consent,
        prefs[servicePref(id)],
        state.services?.[id],
      ];
    default:
      return null;
  }
}
function home() {
  const positioned = pack(prefs.widgets);
  return `<div class="hero"><div><div class="eyebrow">${localNow.toLocaleDateString(locale(), { year: "numeric", month: "2-digit", day: "2-digit", weekday: "long" })}</div><h1>${locale() === "en-US" ? "Hello, " : "你好，"}<em>GCer</em>${locale() === "en-US" ? "." : "。"}</h1><div class="hero-actions"><button class="${editing ? "filled" : "tonal"}" data-action="edit">${editing ? "完成布局" : "自定义首页"}</button>${editing ? '<button class="outlined" data-action="library">添加组件 ＋</button>' : `<button class="theme-shortcut" data-settings-open="appearance" title="${t("外观")}" aria-label="${t("外观")}">${icon("palette")}</button>`}</div></div><div class="hall"><canvas aria-hidden="true"></canvas><span>龙宾楼 / LONGBIN HALL <button id="motion" type="button"></button></span></div></div>${editing ? `<div class="edit-notice">${mobile ? tr("用箭头调整组件顺序。", "Use the arrows to reorder widgets.") : "拖动标题调整位置，拖到底部红框移除，拉动边框调整大小。Esc 取消。"}<button class="textbutton" data-action="presets">选择布局预设</button>${beforeEdit ? `<button class="textbutton" data-action="undo-edit">${tr("撤销本次布局编辑", "Undo layout edits")}</button>` : ""}</div>` : ""}<div class="widget-grid ${editing ? "editing" : ""}">${prefs.widgets
    .filter((w) => w.enabled && availableWidget(w.id))
    .map(sizeWidget)
    .map(
      (w) =>
        `<section class="widget" data-widget="${w.id}" data-width="${w.width}" style="--rows:${w.height};--col:${positioned.get(w.id)!.x};--row:${positioned.get(w.id)!.y};--split:${w.split || 24}%">${widgetHead(w)}${state.native && sourceWidgets.includes(w.id) ? `<button type="button" data-sync-info="${w.id}" aria-haspopup="dialog"></button>` : ""}<div class="widget-body"></div>${["e", "s", "se"].map((edge) => `<i aria-hidden="true" data-resize="${edge}"></i>`).join("")}</section>`,
    )
    .join(
      "",
    )}</div>${!prefs.widgets.some((w) => w.enabled && availableWidget(w.id)) ? '<div class="empty-large"><h2>留一点空间给自己。</h2><p>从组件库中选择需要的信息。</p><button class="filled" data-action="library">添加组件</button></div>' : ""}`;
}
// Scope undo to the current editor. Never roll back unrelated settings,
// account consent, downloads, local content, or the image file itself.
function editorSnapshot(section: string): Partial<Preferences> {
  const keys: Record<string, (keyof Preferences)[]> = {
    appearance: [
      "theme",
      "font_size",
      "accent_color",
      "appearance_style",
      "background",
      "canvas_theme",
      "canvas_photo",
      "toolbar_buttons",
      "sidebar",
      "toolbar",
      "tabs",
      "show_bookmarks_bar",
      "web_reader",
    ],
    canvas: [
      "canvas_plus",
      "canvas_dashboard",
      "canvas_design",
      "canvas_grades",
      "canvas_theme",
    ],
    booking: [
      "booking_plus",
      "booking_rooms",
      "booking_labs",
      "booking_library",
      "booking_duration",
      "booking_only_free",
      "booking_stars_first",
    ],
  };
  return structuredClone(
    Object.fromEntries((keys[section] || []).map((key) => [key, prefs[key]])),
  );
}
let beforeSettings: Partial<Preferences> = {};
function settings() {
  return settingsView(prefs, state, settingsSection);
}
function automation() {
  const access = `<label class="setting-row"><span>${tr("网页权限", "Browser access")}<small>${tr("所有连接的 MCP 客户端共用所选权限。标签列表包含标题和网址。", "Applies to all connected MCP clients. The tab list includes titles and URLs.")}</small></span>
    <select id="mcp-access">
      ${[
        ["tabs", tr("仅列出标签", "List tabs only")],
        ["read", tr("读取网页及下载记录", "Read pages and download history")],
        ["control", tr("读取并操作网页", "Read and control pages")],
      ]
        .map(
          ([key, label]) =>
            `<option value="${key}" ${prefs.mcp_browser_access === key ? "selected" : ""}>${label}</option>`,
        )
        .join("")}
    </select></label>
    <label class="setting-row"><span>${tr("允许查询和刷新校园接口", "Allow campus queries and refreshes")}<small>${tr("可读取成绩与课表等个人数据。该开关仅限制校园接口，网页权限另行生效。", "Can read personal records, including grades and schedules. Page access applies separately.")}</small></span>
      <input type="checkbox" role="switch" data-pref="mcp_campus_access" ${prefs.mcp_campus_access ? "checked" : ""}></label>`;

  return `<div class="pagehead"><div class="eyebrow">SETTINGS / ADVANCED</div><h1>外部工具，连接这里。</h1><p>浏览器提供接口，由你选择的客户端调用。</p></div><section class="panel"><div class="setting-row"><span>MCP 控制接口<small>仅本机连接，默认关闭</small></span><input type="checkbox" role="switch" aria-label="MCP" data-pref="mcp_enabled" ${prefs.mcp_enabled ? "checked" : ""}></div>${access}<p>安装目录中的 gesus-mcp 通过标准输入输出连接当前本机配置。</p>${state.mcp_path ? `<pre id="mcp-config">${esc(JSON.stringify({ mcpServers: { gesus: { command: state.mcp_path, args: ["--profile", state.profile_dir] } } }, null, 2))}</pre><button class="tonal" data-action="copy-mcp">${locale() === "en-US" ? "Copy configuration" : "复制客户端配置"}</button>` : `<p>${locale() === "en-US" ? "Install gesus-mcp alongside the desktop executable." : "请将 gesus-mcp 安装在浏览器可执行文件旁。"}</p>`}<p class="micro">${locale() === "en-US" ? "Only connect trusted clients. Page reading includes screenshots, source and resources, even on signed-in campus sites. Control allows actions on your behalf." : "仅连接可信客户端。读取网页包括截屏、源码和资源，也可能读到已登录的校园网页。允许操作后，客户端能以你的身份操作网站。"}</p><button class="outlined" data-action="stop-agent">停止并关闭接口</button></section><section class="panel"><h2>最近调用</h2>${
    state.events.length
      ? state.events
          .slice(-12)
          .reverse()
          .map(
            (e) =>
              `<div class="logrow"><time>${timeFormat("device", { second: "2-digit" }).format(e.time * 1000)}</time><code>${esc(e.method)}</code><span>${e.denied ? tr("权限拒绝 · ", "Denied · ") : ""}${tr("标签", "Tab")} ${e.tab_id}</span></div>`,
          )
          .join("")
      : '<p class="micro">尚无外部调用。</p>'
  }</section>`;
}
function listPage(kind: string) {
  return managerView(kind, { ...state, prefs }, bookmarkFolder);
}
function render() {
  campusRenderPending = false;
  const tab = current();
  const switched = renderedTab !== tab.id;
  renderedTab = tab.id;
  renderedCrash = !!tab.crashed;
  renderedRevision = tab?.revision;
  renderedURL = tab?.url || "";
  const next = tab?.url.startsWith("gc://")
    ? tab.url.slice(5).split("/")[0]
    : "web";
  const changed = next !== route || switched;
  if (changed) document.getElementById("browser-menu")?.hidePopover();
  route = next;
  $("#content").dataset.route = route;
  const previousSection = settingsSection;
  if (route === "settings")
    settingsSection = current().url.split("/")[3] || "appearance";
  if (changed || previousSection !== settingsSection)
    beforeSettings =
      route === "settings" ? editorSnapshot(settingsSection) : {};
  const content = $("#content");
  const dashboard = !state.private && (route === "home" || route === "campus");
  if (!dashboard) {
    disposeHall?.();
    disposeHall = undefined;
  }
  const managerFilter = !changed
    ? document.querySelector<HTMLInputElement>("#manager-search")?.value
    : "";
  if (state.private && route !== "web" && route !== "downloads") {
    content.innerHTML = `<section class="private-start"><h1>${icon("shield")}${t("隐私浏览")}</h1>${privateInfo()}</section>`;
    if (changed && !mobile) $("#address").focus();
  } else if (route === "web" && tab.crashed) {
    content.innerHTML = `<div class="empty-large" role="alert"><h1>${tr("此页面已崩溃", "This page crashed")}</h1><button class="filled" data-action="reload">${t("刷新")}</button></div>`;
  } else if (route === "web") {
    content.innerHTML = state.native
      ? ""
      : `<div class="empty-large"><h1>真实网页由桌面引擎加载。</h1><p>${esc(tab.url)}</p><p class="micro">此处是布局预览，桌面版使用独立 Chromium 网页视图。</p></div>`;
  } else if (dashboard)
    updateDashboard(
      content,
      [editing, localNow.toDateString(), prefs.widgets],
      home,
      widgetInputs,
      renderWidget,
    );
  else if (route === "calendar" && mobile)
    content.innerHTML = mobile.agenda(
      calendar,
      shanghaiDay(localNow),
      state,
      prefs,
    );
  else if (route === "calendar")
    content.innerHTML = `<div class="page-content calendar-page">${calendarView(calendar, shanghaiDay(localNow), state.campus?.canvas?.data?.events || [], calendarConnection())}</div>`;
  else if (route === "settings")
    content.innerHTML = `<div class="page-content">${settings()}</div>`;
  else if (route === "automation")
    content.innerHTML = `<div class="page-content automation-page">${automation()}</div>`;
  else content.innerHTML = `<div class="page-content">${listPage(route)}</div>`;
  if (changed || previousSection !== settingsSection) content.scrollTop = 0;
  chrome();
  if (!dashboard) localize(content);
  if (route === "settings") theme();
  extensionPage?.(tab.url);
  placeDocks();
  const canvas = content.querySelector<HTMLCanvasElement>(".hall canvas");
  if (canvas && !disposeHall) disposeHall = mountHall(canvas, content);
  updateCampus();
  const filter = content.querySelector<HTMLInputElement>("#manager-search");
  if (filter && managerFilter) {
    filter.value = managerFilter;
    filter.dispatchEvent(new Event("input", { bubbles: true }));
  }
}
function library() {
  showDialog(
    "组件库",
    `<p class="dialog-intro">${mobile ? tr("添加组件后，用箭头调整顺序。", "Add widgets and use the arrows to reorder them.") : "选择你需要的信息，添加后可以拖动排列。"}</p><div class="catalog">${Object.entries(
      catalog,
    )
      .filter(([id]) => availableWidget(id))
      .map(([id, c]) => {
        const w = prefs.widgets.find((w) => w.id === id);
        return `<button class="catalog-card ${w?.enabled ? "enabled" : ""}" data-toggle-widget="${id}" aria-pressed="${!!w?.enabled}"><span>${icon(w?.enabled ? "check" : "plus")}</span><div><b>${c.title}</b><small>${t(c.description)}</small><small class="widget-access">${["schedule", "degree", "activities", "planner", "connections", "card", "mail"].includes(id) ? tr("需授权 · jAccount", "Requires campus consent and jAccount") : ["assignments", "upcoming"].includes(id) ? tr("本机 · 可选 Canvas 授权", "Local · Optional Canvas sync") : id === "notices" ? tr("公开通知 · 可选 Canvas 授权", "Public notices · Optional Canvas sync") : id === "dining" ? tr("校园生活 · 公开数据", "Campus Life · Public data") : id === "search" ? tr("默认搜索引擎", "Default search engine") : tr("本机", "On device")}</small></div></button>`;
      })
      .join("")}</div>`,
  );
}
let beforeEdit: Widget[] | undefined;
let beforePreset: Widget[] | undefined;
function presetWidgets(id: string): Widget[] {
  const sets: Record<string, [string, number, number][]> = {
    study: [
      ["links", 3, 2],
      ["assignments", 2, 6],
      ["schedule", 2, 6],
      ["planner", 1, 4],
      ["degree", 2, 5],
      ["todos", 2, 5],
    ],
    overview: [
      ["links", 3, 2],
      ["calendar", 2, 3],
      ["upcoming", 2, 3],
      ["notices", 2, 5],
      ["schedule", 2, 5],
      ["dining", 2, 5],
    ],
    focus: [
      ["focus", 1, 5],
      ["notes", 1, 5],
      ["reading", 1, 5],
    ],
    blank: [],
  };

  if (id === "restore" && beforePreset) return structuredClone(beforePreset);
  if (id === "default") return defaults().widgets;
  return sets[id].map(([id, width, height]) => ({
    id,
    width,
    height,
    enabled: true,
  }));
}
function presetPreview(id: string) {
  const cells = pack(presetWidgets(id));
  const labels = [...cells.keys()].map((key) => t(catalog[key].title));
  return `<span class="preset-preview" role="img" aria-label="${esc(labels.join(" · ") || tr("空白", "Empty"))}">${[...cells.values()].map((c) => `<i style="grid-column:${c.x} / span ${c.span};grid-row:${c.y} / span ${c.rows}"></i>`).join("")}</span>`;
}
function presets() {
  showDialog(
    "选择首页布局",
    `<div class="presets">${[
      ...(beforePreset
        ? [["restore", "恢复上一布局", "撤销上次布局切换"]]
        : []),
      ["default", "默认布局", "课表与校园生活"],
      ["study", "学习日", "作业、课表、学分与待办"],
      ["overview", "校园总览", "教学周、近期安排、食堂与快捷入口"],
      ["focus", "专注时刻", "专注计时、便签与稍后阅读"],
      ["blank", "从空白开始", "自己选择每一块内容"],
    ]
      .map(
        ([id, n, t]) =>
          `<button data-preset="${id}">${presetPreview(id)}<b>${n}</b><small>${t}</small></button>`,
      )
      .join("")}</div>`,
  );
}
async function openLogin() {
  if (!state.native) {
    showDialog(
      "校园账号登录",
      "<p>请在桌面浏览器中登录，网页预览不会保存登录凭证。</p>",
    );
    return;
  }
  if (!prefs.campus_consent) {
    requestConsent(true);
    return;
  }
  ($("#dialog") as HTMLDialogElement).close();
  const result = await command("auth.open");
  if (result?.login_in_tab) toast("请在当前标签页完成登录");
}
async function refreshCanvas() {
  if (state.native && !prefs.campus_consent) {
    requestConsent(true);
    return;
  }
  toast("正在同步 Canvas 日历与待办…");
  const range =
    route === "calendar"
      ? periodRange(
          calendar.selected,
          calendar.view === "week" || calendar.view === "schedule"
            ? "week"
            : "month",
        )
      : periodRange(todoState.day, todoState.mode);
  const v = await command("campus.refresh", {
    service: "canvas",
    interactive: true,
    start_date: addDays(range.start, -7),
    end_date: addDays(range.end, 35),
  });
  if (v) {
    render();
    if (v.login_open) return;
    if (v.login_in_tab) toast("请在当前标签页完成登录");
    else if (v.login_required) await openLogin();
    else if (v.syncing) toast("已开始后台同步");
    else if (
      state.canvas?.status === "ready" &&
      !canvasParseFailed &&
      !canvasJob &&
      !state.canvas.warnings?.length
    )
      toast("Canvas 同步完成");
  }
}
function requestConsent(login = false) {
  askCampusConsent(prefs.campus_consent, async (allowed) => {
    await refresh();
    // Consent can finish saving while a dashboard input has focus.
    if (route === "settings" || route === "home" || route === "campus")
      render();
    if (allowed && login) await openLogin();
  });
}
function showDialog(title: string, body: string) {
  void api("overlay", { visible: true }).catch(() => {});
  $("#dialog-title").textContent = t(title);
  $("#dialog-body").innerHTML = body;
  localize($("#dialog"));
  const dialog = $("#dialog") as HTMLDialogElement;
  dialog.showModal();
  dialog.scrollTop = $("#dialog-body").scrollTop = 0;
}
let requestSequence = 0,
  appliedSequence = 0,
  appliedPrefs: Preferences | undefined;
async function refresh() {
  const sequence = ++requestSequence;
  try {
    const next = await readState(state);
    if (
      pageSignal.aborted ||
      sequence < appliedSequence ||
      (next.prefs_revision ?? 0) < (state.prefs_revision ?? 0) ||
      (next.campus_revision ?? 0) < (state.campus_revision ?? 0)
    )
      return;
    appliedSequence = sequence;
    const samePrefs = next.prefs === appliedPrefs;
    if (
      state.active !== next.active &&
      document.activeElement?.id === "address"
    )
      $("#address").blur();
    syncDownloads(state, next);
    const sessionChanged = campusSession(next) !== campusSession(state);
    const canvasOwnerChanged =
      next.prefs.campus_consent !== state.prefs.campus_consent ||
      next.campus?.canvas?.data?.user_id !==
        state.campus?.canvas?.data?.user_id;
    if (canvasOwnerChanged) {
      canvasSourceRevision = -1;
      canvasParseFailed = false;
    }
    state = next;
    displayLogin(next.auth);
    void processCanvasSource();
    const campusNext = JSON.stringify([
      next.campus_revision,
      next.canvas?.revision,
      next.canvas?.status,
      next.auth?.status,
      next.auth?.revision,
      next.auth?.login_open,
      next.prefs.campus_consent,
      next.campus?.canvas?.data?.normalized_at,
      next.campus?.canvas?.data?.user_id,
      !!next.auth?.cookie_count,
      next.prefs.bookmarks,
      next.prefs.bookmark_folders,
      next.prefs.reading,
      route === "history" ? next.prefs.history : undefined,
      route === "automation" ? next.events : undefined,
      next.prefs.show_bookmarks_bar,
      next.prefs.language,
      next.prefs.mcp_enabled,
      next.prefs.mcp_browser_access,
      next.prefs.mcp_campus_access,
    ]);
    const campusChanged = campusNext !== campusSignature;
    syncCalendar(next, dashboardDay, () => {
      calendarRevision++;
      campusRenderPending = true;
    });
    campusRenderPending ||= campusChanged;
    campusSignature = campusNext;
    const layoutChanged =
      !samePrefs &&
      (
        [
          "tabs",
          "toolbar",
          "toolbar_buttons",
          "sidebar",
          "show_bookmarks_bar",
        ] as const
      ).some(
        (k) =>
          !dirtyPrefs.has(k) &&
          JSON.stringify(prefs[k]) !== JSON.stringify(next.prefs[k]),
      );
    for (const key of (samePrefs
      ? []
      : Object.keys(next.prefs)) as (keyof Preferences)[]) {
      if (!dirtyPrefs.has(key)) {
        if (key === "history") {
          prefs.history = basePrefs.history = next.prefs.history;
          continue;
        }
        if (
          Object.is(prefs[key], next.prefs[key]) &&
          Object.is(basePrefs[key], next.prefs[key])
        )
          continue;
        if (
          [
            "activity_filters",
            "notice_filters",
            "canvas_design",
            "widgets",
            "todos",
            "quick_links",
            "dismissed_announcements",
            "notes",
            "countdown_title",
            "countdown_date",
          ].includes(key) &&
          JSON.stringify(prefs[key]) !== JSON.stringify(next.prefs[key])
        )
          campusRenderPending = true;
        (prefs as any)[key] = structuredClone(next.prefs[key]);
        (basePrefs as any)[key] = structuredClone(next.prefs[key]);
      }
    }
    // A snapshot received during a local save can include a later edit by
    // another window. Revisit the keys we skipped after the save completes.
    if (!samePrefs) appliedPrefs = dirtyPrefs.size ? undefined : next.prefs;
    // A focused editor may defer render indefinitely. Retire data from the
    // previous account, including any pending reads and open reports, now.
    if (sessionChanged) {
      syncStudy();
      syncActivity();
      void planner.check();
    }
    if (canvasOwnerChanged) syncNotices();
    if (canvasOwnerChanged && (route === "home" || route === "campus")) {
      const draft = document.getElementById("canvas-add-task");
      const field = document.activeElement;
      for (const widget of document.querySelectorAll<HTMLElement>(
        '.widget:is([data-widget="assignments"],[data-widget="upcoming"],[data-widget="notices"])',
      ))
        updateWidget(widget, widgetInputs, renderWidget);
      // Keep the local form, including unsaved text, selection and date.
      if (draft && !draft.isConnected) {
        document.getElementById("canvas-add-task")?.replaceWith(draft);
        if (field instanceof HTMLElement && draft.contains(field))
          field.focus({ preventScroll: true });
      }
      updateSources();
    }
    if (route === "settings" && settingsSection === "addons")
      syncAddonSettings(prefs);
    const servicesNext = JSON.stringify([
      next.services,
      prefs.card_spending,
      prefs.mail_unread,
      prefs.campus_consent,
      prefs.language,
    ]);
    if (servicesNext !== servicesSignature) {
      servicesSignature = servicesNext;
      // A focused notes editor must not defer clearing another account's data.
      for (const widget of document.querySelectorAll<HTMLElement>(
        '.widget:is([data-widget="card"],[data-widget="mail"])',
      )) {
        updateWidget(widget, widgetInputs, renderWidget);
      }
      const report = document.querySelector<HTMLElement>(
        "#dialog[open] .ss-report",
      );
      if (report) {
        const restoreFocus = report
          .querySelector(":focus")
          ?.getAttribute("data-action");
        report.innerHTML = cardReport(prefs, next.services);
        if (restoreFocus === "services-refresh")
          report
            .querySelector<HTMLElement>(".ss-refresh")
            ?.focus({ preventScroll: true });
      }
      const serviceInput = document.querySelector<HTMLInputElement>(
        "#dialog[open] .ss-options[data-options] input[data-pref]",
      );
      if (serviceInput)
        serviceInput.checked =
          !!prefs[serviceInput.dataset.pref as keyof Preferences];
    }
    theme();
    updateDownloads(next.downloads);
    if (layoutChanged) {
      dismissPanels();
      placeDocks();
    }
    const chromeChanged =
      chromeSignature !==
      JSON.stringify([
        next.tabs,
        next.active,
        next.auth,
        next.services?.mail,
        prefs.show_bookmarks_bar,
        prefs.toolbar_buttons,
        prefs.bookmarks,
        prefs.search_engine,
        prefs.search_suggestions,
        prefs.language,
      ]);
    const signature = JSON.stringify([next.tabs, next.active]);
    if (signature !== tabSignature) {
      const oldRoute = route;
      tabSignature = signature;
      const newRoute = current()?.url.startsWith("gc://")
        ? current().url.slice(5).split("/")[0]
        : "web";
      if (
        newRoute !== oldRoute ||
        current().id !== renderedTab ||
        !!current().crashed !== renderedCrash ||
        (!next.native && current().url !== renderedURL) ||
        (current()?.url.startsWith("gc://") &&
          (current().url !== renderedURL ||
            renderedRevision !== current().revision))
      )
        render();
      else {
        const page = $("#content").firstElementChild as HTMLElement | null;
        if (page) page.style.zoom = String((current()?.zoom || 100) / 100);
        chrome();
      }
    } else if (
      campusRenderPending &&
      !widgetBusy() &&
      !document.querySelector("#canvas-add-task") &&
      !isPointerTabDrag() &&
      [
        "home",
        "calendar",
        "campus",
        "downloads",
        "reading",
        "automation",
        "bookmarks",
        "history",
      ].includes(route) &&
      !(
        !(canvasOwnerChanged && route === "calendar") &&
        $("#content").contains(document.activeElement) &&
        document.activeElement?.matches(
          "input,textarea,select,[contenteditable]",
        )
      )
    ) {
      const scroll = $("#content").scrollTop;
      render();
      $("#content").scrollTop = scroll;
    } else if (chromeChanged) chrome();
  } catch (e) {
    if (!state) throw e;
  }
}
async function processCanvasSource() {
  if (canvasJob) {
    if (
      !state.prefs.campus_consent ||
      state.canvas?.revision !== canvasJob.revision
    )
      canvasJob.controller.abort();
    return;
  }
  if (
    pageSignal.aborted ||
    !state.native ||
    !state.canvas ||
    !state.prefs.campus_consent ||
    canvasSourceRevision === state.canvas.revision ||
    !["ready", "cached"].includes(state.canvas.status)
  )
    return;
  canvasParseFailed = false;
  const requested = state.canvas.revision;
  const controller = new AbortController();
  canvasJob = { revision: requested, controller };
  const signal = AbortSignal.any([pageSignal, controller.signal]);
  const current = () =>
    !signal.aborted &&
    state.prefs.campus_consent &&
    state.canvas?.revision === requested;
  try {
    const { source, revision } = await api("canvas.source", {}, signal);
    if (!current() || revision !== requested || !source?.user_id) return;
    const worker = new Worker(new URL("./canvas-worker.ts", import.meta.url), {
      type: "module",
    });
    let timer: number | undefined;
    let onAbort: () => void;
    const data = await new Promise<CanvasData>((resolve, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      timer = window.setTimeout(
        () => reject(Error("Canvas 数据解析超时")),
        12000,
      );
      worker.onmessage = (e) => {
        e.data.error ? reject(Error(e.data.error)) : resolve(e.data.data);
      };
      worker.onerror = () => reject(Error("Canvas 解析器未能启动"));
      worker.postMessage({
        source,
        today: shanghaiDay(localNow),
        origin: source.origin || "https://oc.sjtu.edu.cn",
      });
    }).finally(() => {
      signal.removeEventListener("abort", onAbort);
      clearTimeout(timer);
      worker.terminate();
    });
    if (!current()) return;
    const saved = await api("canvas.store", { revision, data });
    if (!saved.stale && current()) canvasSourceRevision = revision;
  } catch (e) {
    if (current()) {
      canvasParseFailed = true;
      toast(String(e));
      canvasSourceRevision = requested;
    }
  } finally {
    canvasJob = undefined;
    if (!current()) void processCanvasSource();
    if (!pageSignal.aborted && ["campus", "home"].includes(route))
      updateSources();
  }
}
function timeText() {
  return (
    String(Math.floor(focusSeconds / 60)).padStart(2, "0") +
    ":" +
    String(focusSeconds % 60).padStart(2, "0")
  );
}
async function openPopup(
  kind: string,
  anchor?: HTMLElement,
  tab_id?: number,
  download_id?: string,
) {
  if (mobile) {
    await flush();
    return mobile.popup(kind);
  }
  if (
    ["tab", "tabs", "downloads", "extensions"].includes(kind) ||
    (kind === "menu" && state.native && route !== "web")
  ) {
    await refresh();
    if (anchor && !anchor.isConnected) return;
  }
  if (!anchor && kind === "tabs") anchor = $(".tab-search");
  if (!anchor && ["extensions", "addons"].includes(kind))
    anchor = $("#addons-button");
  if (!anchor && kind === "account") anchor = $("#account-button");
  if (!anchor && kind === "find") anchor = $('#toolbar [data-action="menu"]');
  const dock = anchor?.closest<HTMLElement>(".dock");
  const rect = anchor?.offsetWidth ? anchor.getBoundingClientRect() : undefined;
  const edge =
    dock?.id === "tabs"
      ? prefs.tabs.edge
      : dock?.id === "toolbar"
        ? prefs.toolbar.edge
        : "top";
  const { x, y, width, height } = positionPanel(
    panelSize(kind, { ...state, prefs }),
    { width: innerWidth, height: innerHeight },
    rect,
    edge,
    kind === "tab" || kind === "tabs",
  );
  if (kind === "menu" && route !== "web" && route !== "extensions") {
    showMainMenu({ ...state, prefs }, x, y, width, height);
    return;
  }
  if (!download_id) await flush();
  if (state.native) {
    await api("ui.popup.open", {
      kind,
      width,
      height,
      x,
      y,
      ...(tab_id ? { tab_id } : {}),
      ...(download_id ? { download_id } : {}),
    });
    return;
  }
  document.getElementById("preview-popup")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "preview-popup";
  frame.title = t("浏览器菜单");
  frame.src =
    location.pathname + "?surface=" + kind + "&tab=" + (tab_id || state.active);
  if (download_id)
    frame.src += "&download_id=" + encodeURIComponent(download_id);
  Object.assign(frame.style, {
    position: "fixed",
    left: x + "px",
    top: y + "px",
    width: width + "px",
    height: height + "px",
  });
  document.body.append(frame);
}
function editBookmark(url = "") {
  const link = prefs.bookmarks.find((b) => b.url === url);
  showDialog(
    link ? "编辑书签" : "添加书签",
    `<form id="bookmark-manager-form"><input type="hidden" name="old_url" value="${esc(url)}"><label class="field-label">${t("名称")}<input name="title" required maxlength="500" value="${esc(link?.title || "")}"></label><label class="field-label">${t("网址")}<input name="url" required value="${esc(link?.url || "")}"></label><label class="field-label">${t("文件夹")}<select name="folder"><option value="">${t("书签栏")}</option>${prefs.bookmark_folders.map((f) => `<option value="${esc(f)}" ${link?.folder === f ? "selected" : ""}>${esc(f)}</option>`).join("")}</select></label><div class="surface-actions">${link ? `<button type="button" class="textbutton" data-delete-bookmark="${esc(url)}">${t("删除")}</button>` : ""}<button class="filled">${t("保存")}</button></div></form>`,
  );
}
async function start() {
  state = await api("state");
  if (pageSignal.aborted) return;
  appliedPrefs = state.prefs;
  // History is edited through browser.history. Only editable preferences
  // need a separate working copy, just as in subsequent state refreshes.
  const { history, ...editable } = state.prefs;
  prefs = { ...structuredClone(editable), history };
  basePrefs = { ...state.prefs };
  theme();
  const action = (name: string, ico: string, label: string, id = "") =>
    `<button type="button" ${id ? `id="${id}"` : ""} class="iconbutton" data-action="${name}" aria-label="${t(label)}" title="${t(label)}">${icon(ico)}</button>`;
  $("#app").innerHTML =
    `<div class="titlebar"><button class="tab-search iconbutton" data-action="search-tabs" title="${t("搜索标签页")} (${shortcutLabel("Ctrl+Shift+A")})" aria-haspopup="dialog">${icon("down")}</button><div class="window-drag"><span>Gesus</span></div><div class="title-actions">${action("minimize", "minus", "最小化")}${action("maximize", "maximize", "最大化")}${action("close", "close", "关闭")}</div></div><div id="tabs" class="dock"></div><div id="toolbar" class="dock">${action("back", "back", "后退", "back")}${action("forward", "forward", "前进", "forward")}${action("reload", "reload", "刷新", "reload")}<button class="iconbutton" data-route="home" title="${t("学院首页")}">${icon("home")}</button><form id="address-form"><button type="button" class="site-indicator" data-action="site-info" aria-haspopup="dialog">${icon("globe")}</button><input id="address" role="combobox" aria-autocomplete="both" aria-expanded="false" aria-controls="address-results" aria-describedby="address-provider" autocomplete="off" spellcheck="false" aria-label="${t("网址或搜索")}"><span id="address-provider"></span><button type="button" data-action="retry-page" id="slow-reload" hidden></button>${action("bookmark", "star", "收藏当前页面", "bookmark-button")}</form>${optionalTools()}${action("addons", "extensions", "扩展程序", "addons-button")}${action("downloads-popup", "download", "下载")}<button id="account-button" class="account-button iconbutton" data-action="account" aria-label="${t("校园登录状态")}">${icon("user")}</button>${action("menu", "menu", "浏览器菜单")}</div><nav id="bookmark-bar"></nav><nav id="sidebar" class="dock"></nav><main id="content"></main><footer hidden><span id="status"></span><span id="currentpage"></span></footer><dialog id="dialog" aria-labelledby="dialog-title" closedby="any"><div class="dialog-head"><h2 id="dialog-title"></h2><button class="iconbutton" data-action="dialog-close" aria-label="${t("关闭")}">${icon("close")}</button></div><div id="dialog-body"></div></dialog><div id="toast" role="status"></div>`;
  if (state.private) {
    document.documentElement.setAttribute("data-private", "");
    document.title = "Gesus · " + t("隐私浏览");
    const badge = $("#account-button");
    badge.dataset.action = "privacy-info";
    badge.innerHTML = icon("shield") + `<span>${t("隐私浏览")}</span>`;
    $("#bookmark-button").hidden = true;
    $("#addons-button").hidden = true;
    $("#toolbar [data-route=home]").title = t("隐私浏览");
    ($("#address") as HTMLInputElement).placeholder = t("网址或搜索");
  }
  const saveWidgetSettings = () => {
    save();
    void flush();
  };
  installNotices({
    state: () => state,
    prefs: () => prefs,
    show: showDialog,
    save: saveWidgetSettings,
    paint: () => {
      noticeRevision++;
      campusRenderPending = true;
      if (
        (route === "home" || route === "campus") &&
        !widgetBusy() &&
        !document.querySelector("#canvas-add-task")
      )
        render();
    },
  });
  installActivity({
    state: () => state,
    prefs: () => prefs,
    show: showDialog,
    login: openLogin,
    save: saveWidgetSettings,
  });
  installStudy({
    state: () => state,
    prefs: () => prefs,
    save,
    resetPlanner: planner.reset,
    show: showDialog,
    login: openLogin,
  });
  updateDownloads = downloadIndicator($('[data-action="downloads-popup"]'));
  $("#addons-button").setAttribute("aria-haspopup", "dialog");
  window.__GC_OPEN_POPUP__ = openPopup;
  mobile?.mount(refresh, flush);
  render();
  bind();
  if (
    state.native &&
    !state.private &&
    !mobile &&
    prefs.campus_consent == null &&
    (state.window_id ?? 1) === 1
  )
    requestConsent();
  installListSearch();
  installHistory(
    () => prefs.history,
    showDialog,
    async () => {
      await refresh();
      render();
    },
    toast,
  );
  pollState(refresh, () => (document.hidden ? 2500 : mobile ? 3000 : 700));
  if (state.private) return;
  // Campus reads have individual deadlines. Only a running focus timer
  // writes to the DOM every second.
  function tickClock() {
    const now = new Date();
    if (
      Math.floor(now.getTime() / 60000) ===
      Math.floor(localNow.getTime() / 60000)
    )
      return;
    localNow = now;
    if (route === "calendar") updateCalendarAge(calendarConnection());
    const yesterday = dashboardDay;
    dashboardDay = shanghaiDay(now);
    if (dashboardDay !== yesterday) {
      if (todoState.day === yesterday) todoState.day = dashboardDay;
      if (calendar.selected === yesterday) calendar.selected = dashboardDay;
      campusRenderPending = true;
    }
    const clock = document.getElementById("clock");
    if (clock) clock.textContent = timeFormat("device").format(now);
  }
  const campusTimer = setInterval(updateCampus, 30_000);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden) {
        tickClock();
        updateCampus();
      }
    },
    { signal: pageSignal },
  );
  const clockTimer = setInterval(() => {
    if (!document.hidden) tickClock();
    if (!focusRunning) return;
    focusSeconds = Math.max(0, Math.ceil((focusEnd - Date.now()) / 1000));
    if (!focusSeconds) {
      focusRunning = false;
      if (focusNotify) toast("这一轮专注完成，休息一下。");
      const duration =
        document.querySelector<HTMLSelectElement>("#focus-duration");
      if (duration) duration.disabled = false;
      const action = document.querySelector('[data-action="focus"]');
      if (action) action.textContent = t("开始专注");
    }
    const f = document.getElementById("focus-time");
    if (f && f.textContent !== timeText()) f.textContent = timeText();
  }, 1000);
  let updateTimer: number | undefined;
  pageSignal.addEventListener(
    "abort",
    () => {
      releaseTabWidths($("#tabs"));
      clearInterval(campusTimer);
      clearInterval(clockTimer);
      clearTimeout(updateTimer);
    },
    { once: true },
  );
  if (
    !mobile &&
    prefs.auto_update_check &&
    prefs.release_repository &&
    state.native
  )
    updateTimer = window.setTimeout(
      () =>
        void api("updates.check", { repository: prefs.release_repository })
          .then((v) => {
            if (v.available)
              toast(
                tr(
                  `发现新版本 ${v.version}，可在设置中查看。`,
                  `Version ${v.version} is available. See Settings.`,
                ),
              );
          })
          .catch(() => {}),
      12000,
    );
}
function bind() {
  if (mobile) {
    document.addEventListener("segmented-button-set-selection", (e) => {
      const view = (e as CustomEvent).detail.button?.dataset.view;
      if (
        route !== "calendar" ||
        !["week", "month", "schedule"].includes(view) ||
        calendar.view === view
      )
        return;
      calendar.view = view;
      render();
      $("#content").scrollTop = 0;
    });
    window.addEventListener("gesus:schedule", () => {
      if (route === "calendar")
        queueMicrotask(() => {
          if (route === "calendar") render();
        });
    });
  }
  if (!mobile && state.native && !state.private) {
    bindExtensionImport(showDialog);
    extensionPage = bindPermissionChecks(showDialog);
    extensionPage(current().url);
  }
  installReader(
    () => prefs,
    () => {
      save();
      void flush();
    },
  );
  installCanvas(
    () => prefs,
    () => {
      syncCanvas(prefs);
      save();
      void flush();
    },
  );
  installAppearance(
    () => state,
    () => prefs,
    () => {
      theme();
      syncToolbar(prefs);
      save();
    },
    toast,
  );
  window.addEventListener("gesus:open", (event) => {
    const url = (event as CustomEvent<string>).detail;
    if (!state.private && url.startsWith("gc://")) void navigate(url);
  });
  window.addEventListener("gesus:paste-go", (event) => {
    const text = (event as CustomEvent<string>).detail.trim();
    if (!text) return;
    $("#address").blur();
    void navigate(text);
  });
  window.addEventListener("gesus:notice", (event) =>
    toast((event as CustomEvent<string>).detail),
  );
  window.addEventListener("gesus:lens", (event) => {
    if (state.private) return;
    const image = new URL((event as CustomEvent<string>).detail);
    if (!["https:", "http:"].includes(image.protocol)) return;
    const en = locale() === "en-US";
    showDialog(
      en ? "Search with Google Lens" : "使用 Google 智能镜头搜索",
      `<p>${en ? "Google will receive the full image URL, including its query parameters." : "Google 会收到包含查询参数的完整图片网址。请勿分享私人图片链接。"}</p><p class="share-source" data-user-content>${esc(image.href)}</p><button id="lens-confirm" class="primary">${en ? "Share URL and search" : "发送网址并搜索"}</button>`,
    );
    $("#lens-confirm").addEventListener(
      "click",
      () => {
        ($("#dialog") as HTMLDialogElement).close();
        const target = new URL("https://lens.google.com/uploadbyurl");
        target.searchParams.set("url", image.href);
        void navigate(target.href, true);
      },
      { once: true },
    );
  });
  window.addEventListener("gesus:qr", async (event) => {
    const url = new URL((event as CustomEvent<string>).detail);
    const { default: code } = await import("qrcode-generator");
    try {
      const qr = code(0, "M");
      qr.addData(url.href);
      qr.make();
      showDialog(
        locale() === "en-US" ? "QR code" : "二维码",
        `<div class="share-qr">${qr.createSvgTag({ cellSize: 5, margin: 20, scalable: true })}<p dir="auto">${esc(url.hostname)}</p></div>`,
      );
    } catch {
      toast(
        locale() === "en-US"
          ? "Address too long for a QR code"
          : "网址过长，无法生成二维码",
      );
    }
  });
  window.addEventListener("gesus:tab-transfer", () => void refresh());
  window.addEventListener("gesus:downloads-changed", async (event) => {
    const id = (event as CustomEvent<string | null>).detail;
    await refresh();
    if (
      !id ||
      !prefs.show_download_notice ||
      state.private ||
      state.fullscreen ||
      route === "downloads" ||
      isPointerTabDrag() ||
      document.querySelector(
        "dialog[open], #browser-menu:popover-open, #preview-popup",
      )
    )
      return;
    const button = $('[data-action="downloads-popup"]');
    if (button?.offsetWidth)
      await openPopup("download-notice", button, undefined, id);
  });
  window.addEventListener("gesus:flush-close", async (event) => {
    const request = (event as CustomEvent<string>).detail;
    await flush();
    await api("window.flush_done", {
      request,
      saved: dirtyPrefs.size === 0,
    }).catch(() => {});
  });
  window.addEventListener("gesus:confirm-close", (event) => {
    const { request, count, scope } = (event as CustomEvent).detail;
    const action = {
      app: ["退出 Gesus", "Quit Gesus"],
      window: ["关闭此窗口", "Close this window"],
      tab: ["关闭此标签页", "Close this tab"],
      tabs: ["关闭这些标签页", "Close these tabs"],
    }[scope as string];
    if (!action) return;
    const question =
      locale() === "en-US"
        ? `${action[1]}? Unsaved changes in ${count} ${count === 1 ? "tab" : "tabs"} may be lost.`
        : `确定${action[0]}？${count} 个标签页中的更改可能不会保存。`;
    void api("window.confirm_close", {
      request,
      leave: window.confirm(question),
    });
  });
  const suggestions = installAddress(
    () => prefs,
    displayAddress,
    navigate,
    () => state,
    command,
    () =>
      !mobile && state.native && (route === "web" || route === "extensions"),
  );

  if (!mobile)
    widgetBusy = installWidgetGestures(
      $("#content"),
      () => prefs.widgets,
      (next, motion) => {
        const old = new Map(
          [...document.querySelectorAll<HTMLElement>("[data-widget]")].map(
            (el) => [el.dataset.widget, el.getBoundingClientRect()],
          ),
        );
        prefs.widgets = next;
        save();
        render();
        if (motion && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
          for (const el of document.querySelectorAll<HTMLElement>(
            "[data-widget]",
          )) {
            const before =
                motion.id === el.dataset.widget
                  ? motion.box
                  : old.get(el.dataset.widget),
              after = el.getBoundingClientRect();
            if (!before || (before.x === after.x && before.y === after.y))
              continue;
            el.animate(
              [
                {
                  transform: `translate(${before.x - after.x}px,${before.y - after.y}px)`,
                },
                ...(motion.id === el.dataset.widget
                  ? [
                      {
                        transform: `translate(${motion.vx}px,${motion.vy}px)`,
                        offset: 0.76,
                      },
                    ]
                  : []),
                { transform: "none" },
              ],
              {
                duration: motion.id === el.dataset.widget ? 320 : 220,
                easing: "cubic-bezier(.19,.78,.25,1)",
              },
            );
          }
        }
      },
    );
  document.addEventListener("auxclick", (e) => {
    if (e.button !== 1) return;
    const target = e.target as HTMLElement,
      tab = target.closest<HTMLElement>("[data-tab]"),
      link = target.closest<HTMLElement>("[data-open]");
    if (tab) {
      e.preventDefault();
      void command("browser.tabs", {
        action: "close",
        tab_id: Number(tab.dataset.tab),
      });
    } else if (link) {
      e.preventDefault();
      void navigate(link.dataset.open!, true, !e.shiftKey);
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (!(e.target as HTMLElement).closest("#preview-popup"))
      document.getElementById("preview-popup")?.remove();
  });
  document.addEventListener("contextmenu", (e) => {
    const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
    if (tab) {
      e.preventDefault();
      void openPopup("tab", tab, Number(tab.dataset.tab));
    }
  });
  document.getElementById("dialog")!.addEventListener("close", () => {
    document
      .querySelector("#dialog:not([open]) :is(.ss-report,.ss-options)")
      ?.remove();
    void api("overlay", { visible: false }).catch(() => {});
  });
  addEventListener("resize", () => {
    releaseTabWidths($("#tabs"));
    placeDocks();
    if (!suggestions.resize()) dismissPanels();
  });
  matchMedia("(prefers-color-scheme:dark)").addEventListener("change", theme, {
    signal: pageSignal,
  });
  isPointerTabDrag = installPointerTabs(
    () => state,
    command,
    () => {
      chrome();
      queueTabBounds();
    },
  );
  $("#tabs").addEventListener("scroll", queueTabBounds);
  bindTabStrip($("#tabs"), (tab_id, close) =>
    command("browser.tabs", { action: close ? "close" : "activate", tab_id }),
  );
  const handleClick = async (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (
      state.native &&
      ["needs_login", "signed_out"].includes(state.auth?.status || "") &&
      !editing &&
      !target.closest("#dialog") &&
      target.closest('[data-action="canvas-refresh"]')
    ) {
      e.preventDefault();
      await openLogin();
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>(
      "button,[data-tab]",
    );
    if (!b) return;
    if (b.dataset.syncInfo) {
      const id = b.dataset.syncInfo;
      showDialog(
        tr("来源与同步", "Sources and sync"),
        id === "connections"
          ? connectionDetails()
          : sourceDialog(id, needsLogin(id)),
      );
      updateSources();
      return;
    }
    if (b.dataset.syncRetry) {
      const id = b.dataset.syncRetry;
      ($("#dialog") as HTMLDialogElement).close();
      if (needsLogin(id)) await openLogin();
      else if (id === "activities") syncActivity(true);
      else if (id === "schedule" || id === "degree") refreshStudy(id, true);
      else if (id === "dining") void updateDining("refresh");
      else await refreshCanvas();
      return;
    }
    if (b.dataset.settingsSection) {
      void navigate("gc://settings/" + b.dataset.settingsSection);
      return;
    }
    if (b.dataset.settingsOpen) {
      void navigate("gc://settings/" + b.dataset.settingsOpen);
      return;
    }
    if (b.dataset.bookmarkFolder !== undefined) {
      bookmarkFolder = b.dataset.bookmarkFolder;
      render();
      return;
    }
    if (b.dataset.editBookmark !== undefined) {
      editBookmark(b.dataset.editBookmark);
      return;
    }
    if (b.dataset.deleteBookmark) {
      await api("browser.bookmarks", {
        action: "delete",
        url: b.dataset.deleteBookmark,
      });
      ($("#dialog") as HTMLDialogElement).close();
      await refresh();
      render();
      return;
    }
    if (b.dataset.deleteReading) {
      prefs.reading = prefs.reading.filter(
        (link) => link.url !== b.dataset.deleteReading,
      );
      save();
      render();
      return;
    }
    if (b.dataset.download === "import-crx") {
      await api("ui.extensions.import", { id: b.dataset.id });
      return;
    }
    if (b.dataset.download) {
      await api("browser.downloads", {
        action: b.dataset.download,
        id: b.dataset.id,
      });
      await refresh();
      return;
    }
    if (b.dataset.close) {
      e.stopPropagation();
      void command("browser.tabs", {
        action: "close",
        tab_id: Number(b.dataset.close),
      });
      return;
    }
    if (b.dataset.tab) {
      void command("browser.tabs", {
        action: "activate",
        tab_id: Number(b.dataset.tab),
      });
      return;
    }
    if (
      b.dataset.canvasTab ||
      b.dataset.canvasStep ||
      b.hasAttribute("data-canvas-today")
    ) {
      if (b.dataset.canvasTab)
        todoState.tab = b.dataset.canvasTab as TodoViewState["tab"];
      else if (b.hasAttribute("data-canvas-today"))
        todoState.day = shanghaiDay(localNow);
      else {
        const amount = Number(b.dataset.canvasStep);
        todoState.day =
          todoState.mode === "month"
            ? shiftMonth(todoState.day.slice(0, 7), amount) + "-01"
            : addDays(
                todoState.day,
                amount * (todoState.mode === "week" ? 7 : 1),
              );
      }
      const scroll = $("#content").scrollTop;
      render();
      $("#content").scrollTop = scroll;
      const range = periodRange(todoState.day, todoState.mode),
        covered = state.canvas?.range;
      if (
        state.native &&
        covered &&
        (range.start < covered.start || range.end > covered.end)
      ) {
        void api("campus.refresh", {
          service: "canvas",
          start_date: addDays(range.start, -7),
          end_date: addDays(range.end, 35),
        }).catch((e) => toast(String(e)));
      }
      return;
    }
    if (
      b.dataset.calendarDay ||
      b.dataset.calendarStep ||
      b.hasAttribute("data-calendar-today")
    ) {
      if (b.dataset.calendarDay) {
        calendar.selected = b.dataset.calendarDay;
        updateCalendar('[data-calendar-day][aria-pressed="true"]');
        if (mobile) {
          const first = document.querySelector<HTMLElement>(
            "#calendar-details :is(.plan-row,.plan-free)",
          );
          if (
            first &&
            first.getBoundingClientRect().bottom >
              $("#content").getBoundingClientRect().bottom
          )
            first.scrollIntoView({
              block: "nearest",
              behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "instant"
                : "smooth",
            });
        }
      } else if (b.dataset.calendarStep) {
        stepCalendar(calendar, Number(b.dataset.calendarStep));
        updateCalendar(`[data-calendar-step="${b.dataset.calendarStep}"]`);
      } else {
        calendar.selected = shanghaiDay(localNow);
        updateCalendar("[data-calendar-today]");
      }
      return;
    }
    if (b.dataset.meal) {
      void updateDining(b.dataset.meal);
      return;
    }
    if (b.matches("[data-planner-entry], [data-planner-open]")) {
      if (!editing) planner.start();
      return;
    }
    if (b.dataset.study) {
      studyClick(b);
      return;
    }
    if (b.dataset.action === "copy-mcp") {
      const code = $("#mcp-config");
      try {
        await navigator.clipboard.writeText(code.innerText);
        toast(locale() === "en-US" ? "Configuration copied" : "配置已复制");
      } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        toast(
          locale() === "en-US" ? "Press Ctrl+C to copy" : "按 Ctrl+C 复制配置",
        );
      }
      return;
    }
    if (b.dataset.eventDay) {
      calendar.selected = b.dataset.eventDay;
      calendar.filter = "";
      void navigate("gc://calendar");
      return;
    }
    if (b.dataset.route || b.dataset.quick) {
      const separate = e.metaKey || e.ctrlKey;
      void navigate(
        "gc://" + (b.dataset.route || b.dataset.quick),
        separate,
        separate && !e.shiftKey,
      );
      return;
    }
    if (b.dataset.open) {
      b.closest("dialog")?.close();
      const separate = e.metaKey || e.ctrlKey;
      void navigate(
        b.dataset.open,
        separate || !b.dataset.open.startsWith("gc://"),
        separate && !e.shiftKey,
      );
      return;
    }
    if (b.dataset.hide) {
      prefs.widgets.find((w) => w.id === b.dataset.hide)!.enabled = false;
      save();
      render();
      return;
    }
    if (b.dataset.move) {
      const visible = prefs.widgets.filter(
          (w) => w.enabled && availableWidget(w.id),
        ),
        from = visible.findIndex((w) => w.id === b.dataset.move),
        to = from + Number(b.dataset.direction);
      if (to >= 0 && to < visible.length)
        prefs.widgets = reorder(
          prefs.widgets,
          b.dataset.move,
          visible[to].id,
        ).map((w) =>
          w.id === b.dataset.move || w.id === visible[to].id
            ? { ...w, column: 0 }
            : w,
        );
      save();
      render();
      document
        .querySelector<HTMLElement>(
          `[data-move="${b.dataset.move}"][data-direction="${b.dataset.direction}"]`,
        )
        ?.focus();
      return;
    }
    if (b.dataset.dismiss) {
      prefs.dismissed_announcements = [
        b.dataset.dismiss,
        ...prefs.dismissed_announcements,
      ].slice(0, 1000);
      save();
      render();
    }
    if (b.dataset.toggleWidget) {
      const id = b.dataset.toggleWidget,
        w = prefs.widgets.find((w) => w.id === id);
      if (w) w.enabled = !w.enabled;
      else
        prefs.widgets.push({
          id,
          width: catalog[id].defaultWidth,
          enabled: true,
        });
      save();
      render();
      // Keep the scroll position, keyboard focus and close button in place.
      const enabled = w?.enabled ?? true;
      b.setAttribute("aria-pressed", String(enabled));
      b.classList.toggle("enabled", enabled);
      b.querySelector("span")!.innerHTML = icon(enabled ? "check" : "plus");
      return;
    }
    if (b.dataset.preset) {
      const prev = structuredClone(prefs.widgets);
      prefs.widgets = presetWidgets(b.dataset.preset);
      beforePreset = prev;
      save();
      render();
      ($("#dialog") as HTMLDialogElement).close();
      return;
    }
    if (b.dataset.editTodo) {
      const task = prefs.todos.find((t) => t.id === b.dataset.editTodo);
      if (task)
        showDialog(
          "编辑待办",
          `<form id="edit-task" data-id="${esc(task.id)}"><label class="field-label">任务名称<input required name="title" maxlength="300" value="${esc(task.text)}"></label><label class="field-label">任务日期<input type="date" name="date" value="${esc(task.due_at?.slice(0, 10))}"></label><button class="filled">保存</button></form>`,
        );
      return;
    }
    if (b.dataset.deleteTodo) {
      prefs.todos = prefs.todos.filter((t) => t.id !== b.dataset.deleteTodo);
      save();
      render();
      return;
    }
    switch (b.dataset.action) {
      case "undo-settings": {
        const undo = structuredClone(beforeSettings);
        if (undo.canvas_photo && state.photo_id !== undo.canvas_photo)
          undo.canvas_photo = "";
        if (undo.background === "photo" && !state.photo_id)
          undo.background = "plain";
        Object.assign(prefs, undo);
        theme();
        syncToolbar(prefs);
        save();
        await flush();
        render();
        break;
      }
      case "reset-font-size":
        prefs.font_size = defaults().font_size;
        theme();
        save();
        break;
      case "dining":
        openDining(showDialog, state.native);
        break;
      case "default-shortcuts":
        prefs.quick_links = defaults().quick_links;
        save();
        render();
        ($("#dialog") as HTMLDialogElement).close();
        break;
      case "edit-shortcuts":
        showDialog(
          "自定义快捷入口",
          `<div class="shortcut-options">${shortcuts.map((s) => `<label><input type="checkbox" data-shortcut="${s.id}" ${(prefs.quick_links || []).includes(s.id) ? "checked" : ""}>${shortcutIcon(s.id)}<span>${s.label}</span></label>`).join("")}</div><button class="textbutton" data-action="default-shortcuts">恢复默认入口</button>`,
        );
        break;
      case "site-info": {
        const tab = current();
        const info = await siteInformation(tab, state, prefs);
        if (current().id === tab.id && current().url === tab.url)
          showDialog(tr("网站信息", "Site information"), info);
        break;
      }
      case "retry-page":
        void command("browser.navigate", {
          tab_id: state.active,
          action: "reload",
        });
        break;
      case "privacy-info":
        showDialog("隐私浏览", privateInfo());
        break;
      case "campus-privacy":
        requestConsent();
        break;
      case "restart-login":
        await command("auth.restart");
        break;
      case "open-canvas":
        await command("auth.close");
        await navigate("https://oc.sjtu.edu.cn/", true);
        break;
      case "close-login":
        await command("auth.close");
        break;
      case "card-settings":
      case "mail-settings": {
        const id = b.dataset.action === "card-settings" ? "card" : "mail";
        showDialog(
          id === "card"
            ? tr("校园卡设置", "Campus card settings")
            : tr("交大邮箱设置", "Mail settings"),
          serviceOptions(id, prefs),
        );
        break;
      }
      case "service-enable":
        if (b.dataset.service === "card" || b.dataset.service === "mail") {
          prefs[servicePref(b.dataset.service)] = true;
          save();
          render();
          await flush();
          await refresh();
          if (!prefs.campus_consent) await openLogin();
        }
        break;
      case "service-login":
        b.closest("dialog")?.close();
        await openLogin();
        break;
      case "card-details":
        showDialog(
          tr("校园卡支出明细", "Campus card spending"),
          `<section class="ss-report" data-user-content>${cardReport(prefs, state.services)}</section>`,
        );
        break;
      case "services-refresh":
        if (
          state.native &&
          (b.dataset.service === "card" || b.dataset.service === "mail")
        ) {
          await command("ui.services.refresh", { service: b.dataset.service });
        }
        break;
      case "account": {
        const dialog = b.closest("dialog");
        dialog?.close();
        if (state.auth?.login_open) await command("auth.close");
        else if (
          !state.native ||
          state.services?.mail?.status === "ready" ||
          state.services?.card?.balance?.status === "ready" ||
          state.services?.card?.bill?.status === "ready" ||
          (state.auth &&
            ["connected", "checking", "saved", "offline"].includes(
              state.auth.status,
            ))
        )
          await openPopup("account", dialog ? undefined : b);
        else await openLogin();
        break;
      }
      case "addons":
        if (!state.private) await openPopup("extensions", b);
        break;
      case "downloads-popup":
        await openPopup("downloads", b);
        break;
      case "extensions":
        await command("ui.extensions.open");
        break;
      case "customize-home":
        await navigate("gc://home");
        beforeEdit = structuredClone(prefs.widgets);
        editing = true;
        render();
        break;
      case "undo-edit":
        if (beforeEdit) {
          prefs.widgets = structuredClone(beforeEdit);
          save();
          render();
        }
        break;
      case "search-tabs":
        await openPopup("tabs", b);
        break;
      case "restore-announcements": {
        const prefix = state.campus?.canvas?.data?.user_id + ":";
        prefs.dismissed_announcements = prefs.dismissed_announcements.filter(
          (key) => !key.startsWith(prefix),
        );
        save();
        render();
        break;
      }
      case "agenda-retry":
        if (mobile) document.dispatchEvent(new Event("gesus:agenda-refresh"));
        break;
      case "agenda-add":
        if (mobile && route === "calendar") {
          showDialog(
            tr("添加待办", "Add a task"),
            `<form id="agenda-add-task"><label class="field-label">${tr("任务名称", "Task")}<input name="title" required maxlength="300" autofocus></label><label class="field-label">${tr("日期", "Date")}<input name="date" type="date" value="${calendar.selected}" required></label><button type="submit" class="filled">${t("保存")}</button></form>`,
          );
        }
        break;
      case "canvas-add":
        todoState.adding = true;
        render();
        document
          .querySelector<HTMLInputElement>('#canvas-add-task [name="title"]')
          ?.focus();
        break;
      case "canvas-cancel-add":
        todoState.adding = false;
        render();
        break;
      case "canvas-settings":
        showDialog(
          "待办设置",
          `<section class="ss-options">
            <label class="ss-toggle"><span><b>自动同步 Canvas</b><small>登录校园账号后，日历和任务会自动同步。</small></span>
            <input type="checkbox" role="switch" data-pref="canvas_auto_sync" ${prefs.canvas_auto_sync ? "checked" : ""}></label>
            <p>ICS 订阅只在本机保存。日历和待办可在离线时查看，完成状态以最近一次 Canvas 查询为准。</p>
            <p>Canvas 作业请打开原站完成，本机勾选只改变自己添加的任务。</p>
            <div class="ss-actions"><button class="ss-link" data-action="account">校园账号</button>
            <button class="tonal" data-action="dialog-close">${tr("完成", "Done")}</button></div>
          </section>`,
        );
        break;
      case "calendar-refresh":
        if (!state.native) {
          toast(
            locale() === "en-US"
              ? "Refresh the calendar in the desktop app."
              : "请在桌面版核对最新院历。",
          );
          break;
        }
        if (!prefs.campus_consent) {
          requestConsent(true);
          break;
        }
        toast(
          locale() === "en-US"
            ? "Checking the academic calendar…"
            : "正在核对最新院历…",
        );
        syncCalendar(
          state,
          dashboardDay,
          () => {
            calendarRevision++;
            campusRenderPending = true;
          },
          true,
        );
        break;
      case "canvas-refresh":
        await refreshCanvas();
        break;
      case "new":
        void command("browser.tabs", { action: "create", url: "gc://home" });
        break;
      case "back":
      case "forward":
      case "reload":
        if (mobile && b.dataset.action === "reload" && route === "home") {
          if (document.querySelector('[data-widget="dining"]'))
            void updateDining("refresh");
          for (const id of ["schedule", "degree"] as const)
            if (document.querySelector(`[data-widget="${id}"]`))
              refreshStudy(id, true);
          if (document.querySelector('[data-widget="activities"]'))
            syncActivity(true);
          if (prefs.campus_consent && state.auth?.status === "connected")
            void refreshCanvas();
          else toast(tr("首页已刷新", "Home refreshed"));
        }
        void command("browser.navigate", {
          tab_id: state.active,
          action:
            b.dataset.action === "reload" && current().loading
              ? "stop"
              : b.dataset.action,
        });
        break;
      case "edit":
        if (!editing) beforeEdit = structuredClone(prefs.widgets);
        editing = !editing;
        render();
        break;
      case "library":
        library();
        break;
      case "presets":
        presets();
        break;
      case "dialog-close":
        ($("#dialog") as HTMLDialogElement).close();
        break;
      case "reset-chrome": {
        const d = defaults();
        prefs.tabs = d.tabs;
        prefs.toolbar = d.toolbar;
        prefs.sidebar = d.sidebar;
        save();
        render();
        break;
      }
      case "clear-countdown":
        prefs.countdown_date = "";
        prefs.countdown_title = "";
        save();
        render();
        break;
      case "focus":
        focusRunning = !focusRunning;
        if (!focusSeconds) focusSeconds = focusMinutes * 60;
        if (focusRunning) focusEnd = Date.now() + focusSeconds * 1000;
        render();
        break;
      case "focus-reset":
        focusEnd = 0;
        focusRunning = false;
        focusSeconds = focusMinutes * 60;
        render();
        break;
      case "bookmark":
        await openPopup("bookmark", b);
        break;
      case "menu":
        await openPopup("menu", b);
        break;
      case "choose-download-directory": {
        const value = await api("ui.downloads.choose");
        if (value.path) {
          prefs.download_directory = value.path;
          basePrefs.download_directory = value.path;
          render();
        }
        break;
      }
      case "open-download-directory":
        await api("ui.downloads.open_folder");
        break;
      case "add-bookmark":
        editBookmark();
        break;
      case "edit-folder":
        showDialog(
          "编辑文件夹",
          `<form id="bookmark-folder-form"><input type="hidden" name="old_name" value="${esc(bookmarkFolder)}"><label class="field-label">名称<input name="name" required maxlength="100" value="${esc(bookmarkFolder)}" autofocus></label><button class="filled">保存</button></form><p class="micro">删除文件夹后，书签将移至书签栏。</p><button class="outlined" data-action="delete-folder">删除文件夹</button>`,
        );
        break;
      case "delete-folder":
        await api("browser.bookmarks", {
          action: "delete-folder",
          old_name: bookmarkFolder,
        });
        bookmarkFolder = "*";
        ($("#dialog") as HTMLDialogElement).close();
        await refresh();
        render();
        break;
      case "new-bookmark-folder":
        showDialog(
          "新建文件夹",
          `<form id="bookmark-folder-form"><label class="field-label">${t("名称")}<input name="name" required maxlength="100" autofocus></label><button class="filled">${t("添加")}</button></form>`,
        );
        break;
      case "devtools":
        void command("browser.devtools");
        break;
      case "stop-agent":
        if (state.native) await command("automation.stop");
        prefs.mcp_enabled = false;
        save();
        render();
        break;
      case "update": {
        const el = $("#update-result");
        el.textContent = locale() === "en-US" ? "Checking…" : "正在检查…";
        try {
          const v = await api("updates.check", {
            repository: prefs.release_repository,
          });
          el.innerHTML = v.unavailable
            ? locale() === "en-US"
              ? "Release repository is not publicly accessible yet."
              : "发布仓库暂未公开或无法访问。"
            : v.empty
              ? locale() === "en-US"
                ? "No published releases yet."
                : "暂时还没有已发布的版本。"
              : v.available
                ? `<p>${tr("发现新版本", "New version available")} ${esc(v.version)}</p><button class="tonal" data-open="${esc(v.url)}">${tr("打开发布页下载", "Download from release page")} ↗</button>`
                : locale() === "en-US"
                  ? "Up to date."
                  : "当前已是最新版本。";
        } catch (err) {
          el.textContent = t(String(err));
        }
        break;
      }
      case "export-local":
        try {
          downloadText(
            "gesus-notes.json",
            "application/json",
            localBackup(prefs),
          );
        } catch (error) {
          toast(String(error));
        }
        break;
      case "export-bookmarks":
        exportBookmarks(prefs);
        break;
      case "export": {
        const data = {
          theme: prefs.theme,
          accent_color: prefs.accent_color,
          appearance_style: prefs.appearance_style,
          ...(prefs.background !== "photo"
            ? { background: prefs.background }
            : {}),
          toolbar_buttons: prefs.toolbar_buttons,
          font_size: prefs.font_size,
          tabs: prefs.tabs,
          toolbar: prefs.toolbar,
          sidebar: prefs.sidebar,
          widgets: prefs.widgets,
          quick_links: prefs.quick_links,
        };
        downloadText(
          "gesus-layout.json",
          "application/json",
          JSON.stringify(data, null, 2),
        );
        break;
      }
      case "minimize":
      case "maximize":
      case "close":
        void command("window." + b.dataset.action);
        break;
    }
  };
  document.addEventListener("click", (e) => {
    void handleClick(e).catch((error) => toast(String(error)));
  });

  async function applySearchEngine(engine: string) {
    await flush();
    const result = await command("preferences.patch", {
      search_engine: engine,
      ...(!builtinSearch(engine) && { search_suggestions: false }),
    });
    if (result && route === "settings" && settingsSection === "startup")
      render();
  }
  document.addEventListener("submit", (e) => {
    const form = e.target as HTMLFormElement;
    if (form.id === "custom-search") {
      e.preventDefault();
      const input = form.querySelector<HTMLInputElement>("#search-template")!;
      const template = input.value.trim();
      const valid = !!customSearch(template);
      $("#search-error").hidden = valid;
      input.setAttribute("aria-invalid", String(!valid));
      if (valid) void applySearchEngine(template);
      else input.focus();
      return;
    }
    if (
      form.id === "bookmark-manager-form" ||
      form.id === "bookmark-folder-form"
    ) {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      void api("browser.bookmarks", {
        action:
          form.id === "bookmark-folder-form"
            ? values.old_name
              ? "rename-folder"
              : "folder"
            : "save",
        ...values,
      })
        .then(async () => {
          if (values.old_name) bookmarkFolder = String(values.name).trim();
          ($("#dialog") as HTMLDialogElement).close();
          await refresh();
          render();
        })
        .catch((err) => toast(String(err)));
      return;
    }
    if (form.id === "edit-task") {
      e.preventDefault();
      const task = prefs.todos.find((v) => v.id === form.dataset.id),
        data = new FormData(form);
      const title = String(data.get("title") || "").trim(),
        day = String(data.get("date") || "");
      if (!task || !title) return;
      task.text = title;
      task.due_at = day ? day + "T23:59:00+08:00" : undefined;
      if (day) todoState.day = day;
      ($("#dialog") as HTMLDialogElement).close();
      save();
      render();
      return;
    }
    if (form.id === "canvas-add-task" || form.id === "agenda-add-task") {
      e.preventDefault();
      const values = new FormData(form),
        title = String(values.get("title") || "").trim(),
        day = String(values.get("date") || "");
      if (!title) return;
      todoState.tab = "tasks";
      if (day) todoState.day = day;
      prefs.todos.push({
        id: crypto.randomUUID(),
        text: title,
        done: false,
        ...(day ? { due_at: day + "T23:59:00+08:00" } : {}),
      });
      if (mobile && route === "calendar") {
        if (day) calendar.selected = day;
        form.closest("dialog")?.close();
      }
      todoState.adding = false;
      save();
      render();
      return;
    }
    if (form.id === "widget-search") {
      e.preventDefault();
      const input = form.querySelector("input")!;
      const value = input.value.trim();
      if (!value) return;
      input.blur();
      void navigate(value);
    }
    if (form.id === "todo-form") {
      e.preventDefault();
      const input = $("#todo-text") as HTMLInputElement;
      if (input.value.trim())
        prefs.todos.push({
          id: crypto.randomUUID(),
          text: input.value.trim(),
          done: false,
        });
      save();
      render();
    }
  });
  document.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === "font-size") {
      prefs.font_size = el.valueAsNumber;
      theme();
      save();
    }
    if (el.id === "notes") {
      prefs.notes = el.value;
      save();
    }
    if (el.id === "countdown-title") {
      prefs.countdown_title = el.value;
      save();
    }
  });
  document.addEventListener("change", async (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if (el.id === "focus-duration" && !focusRunning) {
      focusMinutes = Number(el.value);
      focusSeconds = focusMinutes * 60;
      focusEnd = 0;
      render();
    }
    if (el.id === "focus-notify")
      focusNotify = (el as HTMLInputElement).checked;
    if (el.id === "settings-section") {
      await navigate("gc://settings/" + el.value);
      return;
    }
    if (el.id === "language") {
      const value = el.value;
      prefs.language = value;
      dirtyPrefs.add("language");
      saveQueue = saveQueue
        .then(async () => {
          await api("preferences.patch", { language: value });
          basePrefs.language = value;
          if (prefs.language === value) dirtyPrefs.delete("language");
        })
        .catch((error) => toast(String(error)));
      setLanguage(value);
      render();
      await saveQueue;
      return;
    }
    if (el.matches("#calendar-view, #calendar-filter, #calendar-zoom")) {
      if (el.id === "calendar-view")
        calendar.view = el.value as CalendarState["view"];
      else if (el.id === "calendar-filter") calendar.filter = el.value;
      else calendar.zoom = Number(el.value);
      updateCalendar("#" + el.id);
      return;
    }
    if (el.id === "canvas-period") {
      todoState.mode = el.value as TodoViewState["mode"];
      render();
      return;
    }
    if (el.dataset.shortcut) {
      prefs.quick_links = (el as HTMLInputElement).checked
        ? [...prefs.quick_links, el.dataset.shortcut]
        : prefs.quick_links.filter((id) => id !== el.dataset.shortcut);
      save();
      render();
    }
    if (el.id === "card-csv" && el instanceof HTMLInputElement) {
      await importStatement(el);
      return;
    }
    if (el.dataset.dock) {
      prefs[el.dataset.dock as "tabs" | "toolbar" | "sidebar"].edge =
        el.value as Edge;
      save();
      render();
    }
    if (el.dataset.visible) {
      prefs[el.dataset.visible as "tabs" | "toolbar" | "sidebar"].visible = (
        el as HTMLInputElement
      ).checked;
      save();
      render();
    }
    if (el.dataset.height) {
      prefs.widgets.find((w) => w.id === el.dataset.height)!.height = Number(
        el.value,
      );
      save();
      render();
    }
    if (el.dataset.width) {
      prefs.widgets.find((w) => w.id === el.dataset.width)!.width = Number(
        el.value,
      );
      save();
      render();
    }
    if (el.dataset.loginSite) {
      const sites = new Set(prefs.quick_login_sites);
      if ((el as HTMLInputElement).checked) sites.add(el.dataset.loginSite);
      else sites.delete(el.dataset.loginSite);
      prefs.quick_login_sites = [...sites];
      if (!sites.has("atlas")) prefs.atlas_auto_submit = false;
      syncAddonSettings(prefs);
      save();
      await flush();
    }
    if (el.id === "booking-duration") {
      prefs.booking_duration = Number(el.value);
      syncBooking(prefs);
      save();
      await flush();
    }
    if (el.id === "mcp-access") {
      if (
        el.value === "tabs" ||
        el.value === "read" ||
        el.value === "control"
      ) {
        prefs.mcp_browser_access = el.value;
        save();
        await flush();
      }
      return;
    }
    if (el.dataset.pref) {
      (prefs as unknown as Record<string, unknown>)[el.dataset.pref] = (
        el as HTMLInputElement
      ).checked;
      save();
      if (
        el.dataset.pref === "card_spending" ||
        el.dataset.pref === "mail_unread"
      ) {
        if (route === "home" || route === "campus") render();
        await flush();
        await refresh();
        return;
      }
      if (el.dataset.pref === "search_suggestions") {
        for (const input of document.querySelectorAll<HTMLInputElement>(
          '[data-pref="search_suggestions"]',
        ))
          input.checked = prefs.search_suggestions;
        addressStatus(current(), prefs, state.private);
      }
      if (el.dataset.pref.startsWith("canvas_")) theme();
      if (el.dataset.pref.startsWith("booking_")) syncBooking(prefs);
      if (el.dataset.pref === "quick_login") syncAddonSettings(prefs);
      if (
        settingsSection === "addons" ||
        settingsSection === "canvas" ||
        settingsSection === "booking" ||
        [
          "canvas_theme",
          "search_suggestions",
          "mcp_enabled",
          "mcp_campus_access",
        ].includes(el.dataset.pref)
      )
        await flush();
      if (el.dataset.pref === "show_bookmarks_bar") {
        chrome();
        placeDocks();
      }
    }
    if (el.dataset.todo) {
      prefs.todos.find((t) => t.id === el.dataset.todo)!.done = (
        el as HTMLInputElement
      ).checked;
      save();
      render();
    }
    if (el.id === "theme") {
      prefs.theme = el.value;
      theme();

      save();
    }
    if (el.id === "search-engine") {
      if (el.value === "custom") {
        $("#custom-search").hidden = false;
        $("#search-template").focus();
      } else if (builtinSearch(el.value)) {
        await applySearchEngine(el.value);
      }
    }
    if (el.id === "countdown-date") {
      prefs.countdown_date = el.value;
      save();
      render();
    }
    if (el.id === "import-bookmarks") {
      try {
        const file = (el as HTMLInputElement).files?.[0];
        if (!file) return;
        const { patch, added } = await readBookmarks(file, prefs);
        if (!added) {
          toast("没有可导入的新书签");
          return;
        }
        await api("preferences.patch", patch);
        bookmarkFolder = "*";
        await refresh();
        render();
        toast(t("已导入书签") + " · " + added);
      } catch (err) {
        toast(String(err));
      } finally {
        el.value = "";
      }
    }
    if (el.id === "import-local" && el instanceof HTMLInputElement) {
      const file = el.files?.[0];
      el.value = "";
      if (!file) return;
      try {
        if (file.size > 1_048_576) throw Error(t("文件过大"));
        const backup = JSON.parse(await file.text());
        const next = mergeBackup(backup, prefs);
        const count = next.todos.length - prefs.todos.length;
        const append = next.notes !== prefs.notes;
        if (!count && !append) {
          toast(tr("没有新增便签或待办。", "No new notes or tasks."));
          return;
        }
        showDialog(
          tr("合并本机备份", "Merge local backup"),
          `<p>${tr(`将新增 ${count} 项待办，${append ? "在当前便签末尾追加内容" : "便签不变"}。同一编号的待办保留现状。`, `Add ${count} tasks. ${append ? "Append to the current notes." : "Keep notes unchanged."} Existing task IDs will be skipped.`)}</p><div class="surface-actions"><button data-action="dialog-close" class="textbutton">${t("取消")}</button><button class="filled" id="merge-backup">${tr("合并", "Merge")}</button></div>`,
        );
        $("#merge-backup").onclick = async () => {
          try {
            Object.assign(prefs, mergeBackup(backup, prefs));
            save();
            await flush();
            ($("#dialog") as HTMLDialogElement).close();
            render();
          } catch (error) {
            toast(String(error));
          }
        };
      } catch (error) {
        toast(
          error instanceof SyntaxError
            ? tr("无法识别此便签备份。", "Invalid notes backup.")
            : String(error),
        );
      }
      return;
    }
    if (el.id === "import-layout") {
      try {
        const file = (el as HTMLInputElement).files?.[0];
        if (file) {
          if (file.size > 100000) throw Error("布局文件过大");
          Object.assign(prefs, sanitizeLayout(JSON.parse(await file.text())));
          theme();
          save();
          render();
          toast("布局已导入");
        }
      } catch (err) {
        toast(String(err));
      }
    }
  });
  document.addEventListener("dragstart", (e) => {
    const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
    if (tab) {
      e.preventDefault();
      return;
    }
  });
  document.addEventListener("dragover", (e) => {
    if (
      (e.target as HTMLElement).closest("#tabs") &&
      [...(e.dataTransfer?.types || [])].some(
        (type) => type === TAB_MIME || type === "text/plain",
      )
    )
      e.preventDefault();
  });
  document.addEventListener("drop", (e) => {
    const target = e.target as HTMLElement;
    const payload = parseTabDrag(
      e.dataTransfer?.getData(TAB_MIME) ||
        e.dataTransfer?.getData("text/plain") ||
        "",
      state.drag_session || "preview",
    );
    if (
      payload ||
      legacyTabMarker(e.dataTransfer?.getData("text/plain") || "")
    ) {
      e.preventDefault();
      e.stopPropagation();
      if (payload && target.closest("#tabs")) {
        const tab = target.closest<HTMLElement>("[data-tab]");
        const to = tab
          ? state.tabs.findIndex((t) => t.id === Number(tab.dataset.tab))
          : state.tabs.length;
        if (state.native) {
          void command("browser.tabs", {
            action: "move",
            source_tab_id: payload.tab,
            index: to,
          });
        } else {
          const order = state.tabs
            .map((t) => t.id)
            .filter((id) => id !== payload.tab);
          order.splice(Math.min(to, order.length), 0, payload.tab);
          void command("browser.tabs", { action: "reorder", order });
        }
      }
      return;
    }
  });
  document.addEventListener("keydown", (e) => {
    if (document.getElementById("campus-consent")) return;
    if (e.key === "Escape" && state.auth?.login_open) {
      void command("auth.close");
      return;
    }
    if (e.isComposing || e.defaultPrevented) return;
    if (
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      (e.target as HTMLElement).matches?.(".month-day")
    ) {
      const next = calendarMove(calendar.selected, e.key);
      if (next) {
        e.preventDefault();
        calendar.selected = next;
        updateCalendar('.month-day[aria-pressed="true"]');
        return;
      }
    }
    const mac = navigator.platform.startsWith("Mac") && state.native;
    const ctrl = e.metaKey || (e.ctrlKey && (!mac || e.key === "Tab"));
    let key = e.key.toLowerCase();
    if (e.metaKey && key === "h") return;
    if (e.metaKey && key === "y") key = "h";
    if (key === "previoustab" || key === "nexttab") {
      e.preventDefault();
      void command("browser.tabs", {
        action: key === "previoustab" ? "previous" : "next",
      });
      return;
    }
    if (e.metaKey && key === "[") key = "browserback";
    if (e.metaKey && key === "]") key = "browserforward";
    if (
      key === "f5" ||
      key === "browserback" ||
      key === "browserforward" ||
      (!mac && e.altKey && ["arrowleft", "arrowright"].includes(key))
    ) {
      e.preventDefault();
      void command("browser.navigate", {
        action:
          key === "f5"
            ? "reload"
            : key === "browserback" || key === "arrowleft"
              ? "back"
              : "forward",
      });
      return;
    }
    if (
      key === "f12" ||
      ((e.metaKey ? e.altKey : ctrl && e.shiftKey) &&
        (key === "i" || key === "j"))
    ) {
      e.preventDefault();
      void command("browser.devtools", { action: "toggle" });
      return;
    }
    if (key === "f11") {
      e.preventDefault();
      void command("window.fullscreen");
      return;
    }
    if (!ctrl) return;
    if (
      state.private &&
      ([",", "h", "d"].includes(key) ||
        (e.shiftKey && ["b", "t"].includes(key)) ||
        (e.altKey && key === "b"))
    ) {
      e.preventDefault();
      toast("隐私窗口中不可用");
      return;
    }
    if (key === "l") {
      e.preventDefault();
      suggestions.close();
      if (!prefs.toolbar.visible) {
        prefs.toolbar.visible = true;
        save();
        placeDocks();
      }
      ($("#address") as HTMLInputElement).focus();
      ($("#address") as HTMLInputElement).select();
    } else if (key === "n") {
      e.preventDefault();
      if (state.native)
        void command(
          e.shiftKey || state.private ? "window.private" : "window.new",
        );
    } else if (key === "t") {
      e.preventDefault();
      void command(
        "browser.tabs",
        e.shiftKey
          ? { action: "restore" }
          : { action: "create", url: "gc://home" },
      );
    } else if (key === "w") {
      e.preventDefault();
      if (e.shiftKey) void command("window.close");
      else
        void command("browser.tabs", { action: "close", tab_id: state.active });
    } else if (key === "s") {
      e.preventDefault();
      if (route === "web")
        void command("ui.save_page", { tab_id: state.active });
      else
        toast(
          locale() === "en-US"
            ? "Open a web page to save it"
            : "请在网页中使用另存为",
        );
    } else if (e.metaKey && e.altKey && key === "b") {
      e.preventDefault();
      void navigate("gc://bookmarks");
    } else if (key === ",") {
      e.preventDefault();
      void navigate("gc://settings");
    } else if (key === "h" || key === "j") {
      e.preventDefault();
      void navigate(key === "h" ? "gc://history" : "gc://downloads");
    } else if (key === "d") {
      e.preventDefault();
      void openPopup("bookmark", $("#bookmark-button"));
    } else if (key === "p") {
      e.preventDefault();
      void command("browser.print");
    } else if (key === "r") {
      e.preventDefault();
      void command("browser.navigate", {
        action: "reload",
        ignore_cache: e.shiftKey,
      });
    } else if (key === "f") {
      e.preventDefault();
      void openPopup("find");
    } else if (key === "a" && e.shiftKey) {
      e.preventDefault();
      void openPopup("tabs");
    } else if (key === "b" && e.shiftKey) {
      e.preventDefault();
      prefs.show_bookmarks_bar = !prefs.show_bookmarks_bar;
      save();
      chrome();
      placeDocks();
    } else if (["=", "+", "-", "0"].includes(key)) {
      e.preventDefault();
      void command("browser.zoom", {
        delta: key === "-" ? -1 : 1,
        reset: key === "0",
      });
    } else if (key === "tab" || /^[1-9]$/.test(key)) {
      e.preventDefault();
      if (key === "tab") {
        void command("browser.tabs", {
          action: e.shiftKey ? "previous" : "next",
        });
        return;
      }
      const index =
        key === "9"
          ? state.tabs.length - 1
          : Math.min(Number(key) - 1, state.tabs.length - 1);
      void command("browser.tabs", {
        action: "activate",
        tab_id: state.tabs[index].id,
      });
    }
  });
}
void (surfaceKind ? startSurface() : start()).catch((e) => {
  document.getElementById("app")!.textContent =
    "无法连接本机浏览器：" + String(e);
});
