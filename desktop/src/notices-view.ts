import { aggregate, type Notice, type Source } from "./notices";
import { tr, locale } from "./i18n";
import { escapeHTML as esc, icon } from "./icons";
import { WidgetData, minute, objectRows } from "./widget-data";
import { api } from "./native";
import type { BrowserState, Preferences } from "./types";
import "./notices.css";
type Feed = { items: Omit<Notice, "source">[]; partial: boolean };
const feeds = () => ({
  jwc: new WidgetData<Feed>(),
  gc: new WidgetData<Feed>(),
});
let publicFeeds = feeds();
const sources = ["jwc", "gc"] as const;
type Host = {
  state: () => BrowserState;
  prefs: () => Preferences;
  show: (title: string, body: string) => void;
  save: () => void;
  paint: () => void;
};
let host: Host;
const allowed = (s: BrowserState) =>
  s.native && !s.private && s.prefs.campus_consent === true;
const label = (key: Source) =>
  ({
    jwc: tr("教务处", "Registrar"),
    gc: tr("学院动态", "GC News"),
    canvas: "Canvas",
  })[key];
export function syncNotices() {
  const state = host.state();
  if (!allowed(state)) {
    publicFeeds = feeds();
    return;
  }
  if (document.hidden || !document.querySelector('[data-widget="notices"]'))
    return;
  for (const key of sources) {
    const resource = publicFeeds[key];
    if (!host.prefs().notice_filters[key]) continue;
    const request = resource.load(async () => {
      const { result }: { result: Feed } = await api("campus.query", {
        service: key + "_notices",
      });
      if (
        !objectRows(result?.items) ||
        !result.items.every(
          (n) =>
            typeof n.id === "string" &&
            n.id &&
            typeof n.title === "string" &&
            n.title.trim() &&
            typeof n.text === "string" &&
            typeof n.url === "string",
        )
      )
        throw Error("Invalid notice feed");
      return { result };
    }, 15 * minute);
    void request?.then(() => {
      if (publicFeeds[key] === resource) host.paint();
    });
  }
}
export function installNotices(options: Host) {
  host = options;
  document.addEventListener("click", (e) => {
    if (!(e.target as Element).closest('[data-action="notice-settings"]'))
      return;
    const p = host.prefs().notice_filters;
    host.show(
      tr("通知设置", "Notification settings"),
      `<form id="notice-settings">${([...sources, "canvas"] as const).map((key) => `<label><input type="checkbox" name="${key}" ${p[key] ? "checked" : ""}> ${label(key)}</label>`).join("")}
 <label>${tr("优先显示的主题", "Priority topics")}<input name="topics" value="${esc(p.topics)}" maxlength="250" placeholder="${tr("抢选，补考，推免", "Registration, exams")}"></label>
 <small>${tr("用逗号分隔，匹配标题、摘要或课程。学院动态来自学院官网，本科生频道通知随 Canvas 同步。", "Separate topics with commas to match titles, summaries or courses. GC News comes from the college website. Undergraduate announcements sync with Canvas.")}</small>
 <button class="filled">${tr("保存", "Save")}</button></form>`,
    );
    const form = document.querySelector<HTMLFormElement>("#notice-settings")!;
    form.onsubmit = (e) => {
      e.preventDefault();
      const fields = new FormData(form);
      host.prefs().notice_filters = {
        jwc: fields.has("jwc"),
        gc: fields.has("gc"),
        canvas: fields.has("canvas"),
        topics: String(fields.get("topics")).trim(),
      };
      host.save();
      document.querySelector("dialog")?.close();
      syncNotices();
      host.paint();
    };
  });
}
export function noticeView(state: BrowserState, prefs: Preferences) {
  const data = state.campus?.canvas?.data;
  const settings = prefs.notice_filters;
  if (!settings.jwc && !settings.gc && !settings.canvas)
    return `<div class="notice-empty">${tr("未启用通知来源", "No sources selected")}<button class="textbutton" data-action="notice-settings">${tr("选择来源", "Choose sources")}</button></div>`;
  if (state.native && !state.private && !state.prefs.campus_consent)
    return `<div class="notice-empty">${tr("校园服务已关闭", "Campus services are off")}<button class="textbutton" data-action="campus-privacy">${tr("查看设置", "Review settings")}</button></div>`;
  const rows: Notice[] = (data?.announcements || []).map((n) => ({
    ...n,
    source: "canvas",
  }));
  const info: string[] = [];
  const unavailable = tr("暂不可用", "Unavailable"),
    partial = tr("部分结果", "Partial"),
    empty = tr("暂无通知", "No notices"),
    cached = tr("上次结果", "Cached");
  for (const key of sources) {
    if (!settings[key]) continue;
    const feed = publicFeeds[key];
    const value = allowed(state) ? feed.value : undefined;
    if (value) rows.push(...value.items.map((n) => ({ ...n, source: key })));
    const note = !allowed(state)
      ? unavailable
      : feed.failed
        ? value
          ? cached
          : unavailable
        : !value
          ? tr("读取中", "Loading")
          : value.partial
            ? partial
            : !value.items.length
              ? empty
              : "";
    if (note) info.push(label(key) + " · " + note);
  }
  if (settings.canvas) {
    const failed =
      !data ||
      data.announcement_status === "failed" ||
      ["needs_login", "offline"].includes(state.canvas?.status || "");
    const at = data?.announcements_updated_at;
    const note = failed
      ? data?.announcements?.length || at
        ? cached +
          (at
            ? " " +
              new Date(at).toLocaleString(locale(), {
                timeZone: "Asia/Shanghai",
              })
            : "")
        : unavailable
      : data.announcement_status === "partial"
        ? partial
        : data.announcements?.length
          ? ""
          : empty;
    if (note) info.push("Canvas · " + note);
  }
  const { items, dismissed } = aggregate(
    rows,
    settings,
    prefs.dismissed_announcements,
    data?.user_id,
  );
  const changes: Record<string, string> = {
    pause: tr("暂停", "Paused"),
    resume: tr("恢复", "Resumed"),
    delay: tr("延期", "Postponed"),
    correct: tr("更正", "Correction"),
  };
  const fmt = new Intl.DateTimeFormat(locale(), {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Shanghai",
  });
  const unread = items.filter((n) => n.unread).length;
  const summary = unread ? tr(`${unread} 条未读`, `${unread} unread`) : "";
  const body = items
    .map((n) => {
      const tag = n.url ? "button" : "div";
      const date =
        n.at && Number.isFinite(Date.parse(n.at))
          ? fmt.format(new Date(n.at))
          : "";
      const meta = [label(n.source), n.course, date]
        .filter(Boolean)
        .join(" · ");
      const hide = tr("隐藏通知", "Hide notice");
      return `<article class="announcement" data-user-content>
       <${tag} class="bc-announcement" ${n.url ? `data-open="${esc(n.url)}"` : ""}>
        <small>${n.unread ? '<i aria-hidden="true"></i>' : ""}${esc(meta)}</small>
        <b>${n.status ? `<strong data-status="${n.status}">${changes[n.status]}</strong>` : ""}${n.followed ? icon("star") : ""}${esc(n.title)}</b>
        ${n.text && n.text !== n.title ? `<p>${esc(n.text)}</p>` : ""}
       </${tag}>
       <button class="notice-hide" data-dismiss="${esc(n.key)}" title="${hide}" aria-label="${hide} · ${esc(n.title)}">${icon("close")}</button>
    </article>`;
    })
    .join("");
  const restore = dismissed
    ? `<button class="textbutton" data-action="restore-announcements">${tr("恢复隐藏的通知", "Restore hidden notices")}</button>`
    : "";
  const notes = info.length
    ? `<div class="notice-info">${info.map((x) => `<span>${esc(x)}</span>`).join("")}</div>`
    : "";
  return `<div class="notice-feed">${summary ? `<div class="notice-unread">${summary}</div>` : ""}${body}${restore}${notes}</div>`;
}
