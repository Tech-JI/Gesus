import { locale } from "./i18n";
import { icon } from "./icons";
import { addDays, shanghaiDay } from "./calendar";
import { periodRange, progress, type CanvasTask } from "./canvas-data";
import type { BrowserState, Preferences } from "./types";
export interface TodoViewState {
  day: string;
  mode: "day" | "week" | "month";
  tab: "announcements" | "tasks" | "done";
  adding: boolean;
}
const tabIcons = {
  announcements:
    '<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 13v8l8-2 13 5V6L13 11z"/><path d="m10 20 2 7h5l-3-8M28 11v9"/></svg>',
  tasks:
    '<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 7H7v22h19V17M4 11h6M4 17h6M4 23h6M18 18l2-6 8-8 4 4-8 8z"/><path d="m26 6 4 4"/></svg>',
  done: '<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 17 7 7L28 8"/></svg>',
};
const esc = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const dateLabel = (value: string | null) =>
  value
    ? new Date(
        value.length === 10 ? value + "T12:00:00+08:00" : value,
      ).toLocaleString(locale(), {
        timeZone: "Asia/Shanghai",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "未设截止日";
export function todoView(
  state: BrowserState,
  prefs: Preferences,
  view: TodoViewState,
  today: string,
) {
  const data = state.campus?.canvas?.data,
    meta = state.canvas;
  const range = periodRange(view.day, view.mode);
  const inRange = (t: CanvasTask) =>
    !t.due_at ||
    ((t.due_at.length === 10 ? t.due_at : shanghaiDay(new Date(t.due_at))) >=
      range.start &&
      (t.due_at.length === 10 ? t.due_at : shanghaiDay(new Date(t.due_at))) <
        range.end);
  const local: CanvasTask[] = prefs.todos.map((t) => ({
    id: t.id,
    title: t.text,
    done: t.done,
    due_at: t.due_at && Number.isFinite(Date.parse(t.due_at)) ? t.due_at : null,
    url: "",
    course: "本机待办",
    source: "local",
    kind: "local",
  }));
  const tasks = [...(data?.assignments || []), ...local].filter(inRange);
  const count = progress(tasks),
    pending = tasks.filter((t) => t.done !== true),
    completed = tasks.filter((t) => t.done === true);
  const key = (id: string) => data?.user_id + ":" + id;
  const announcements = (data?.announcements || []).filter(
      (a) => !prefs.dismissed_announcements.includes(key(a.id)),
    ),
    unread = announcements.filter((a) => a.unread).length;
  const current = view.tab === "done" ? completed : pending;
  const synced = meta?.api_updated_at
    ? new Date(meta.api_updated_at).toLocaleTimeString(locale(), {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const syncing = meta?.status === "syncing";
  const rangeLabel =
    view.mode === "day"
      ? range.start.slice(5).replace("-", " / ")
      : `${range.start.slice(5).replace("-", " / ")} — ${addDays(range.end, -1).slice(5).replace("-", " / ")}`;
  const circumference = (r: number) => 2 * Math.PI * r;
  const ringValue = count.total ? count.done / count.total : 0;
  const ring = `<div class="todo-rings" role="img" aria-label="${count.done} 项完成，共 ${count.total} 项${count.unknown ? "，其中 " + count.unknown + " 项状态未知" : ""}"><svg viewBox="0 0 300 300" aria-hidden="true">${[126].map((r) => `<circle class="ring-track" cx="150" cy="150" r="${r}"/><circle class="ring-progress" cx="150" cy="150" r="${r}" stroke-dasharray="${circumference(r)}" stroke-dashoffset="${circumference(r) * (1 - ringValue)}"/>`).join("")}</svg><div><strong>${count.percent === null ? "—" : count.percent + "%"}</strong><span>${count.done}/${count.total}</span><small>${count.unknown ? count.unknown + " 项待确认" : count.total ? "已完成" : "尚无任务"}</small></div></div>`;
  const taskRows = current
    .map(
      (t) =>
        `<div class="bc-task ${t.done ? "is-done" : ""}">${t.source === "local" ? `<input type="checkbox" data-todo="${esc(t.id)}" ${t.done ? "checked" : ""} aria-label="完成 ${esc(t.title)}">` : `<span class="task-mark" aria-hidden="true">${t.done ? "✓" : t.done === null ? "?" : "○"}</span>`}<${t.url ? "button" : "div"} class="task-details" ${t.url ? `data-open="${esc(t.url)}"` : ""}><b data-user-content>${esc(t.title)}</b>${t.source === "local" ? "" : `<span data-user-content>${esc(t.course)}</span>`}<small>${dateLabel(t.due_at)}${t.missing ? " · 已逾期" : ""}${t.done === null ? " · 完成状态未同步" : ""}</small></${t.url ? "button" : "div"}>${t.source === "local" ? `<button class="task-edit" data-edit-todo="${esc(t.id)}" title="编辑">${icon("edit")}</button><button class="task-delete" data-delete-todo="${esc(t.id)}" aria-label="删除 ${esc(t.title)}">×</button>` : ""}</div>`,
    )
    .join("");
  const nextStart = range.end,
    nextEnd = addDays(nextStart, 7);
  const next = (data?.assignments || [])
    .filter(
      (t) =>
        t.done !== true &&
        t.due_at &&
        shanghaiDay(new Date(t.due_at)) >= nextStart &&
        shanghaiDay(new Date(t.due_at)) < nextEnd,
    )
    .slice(0, 3);
  return `<section class="better-todo"><div class="bc-header"><h2>任务与通知</h2><button class="bc-sync" data-action="canvas-refresh" ${syncing ? "disabled" : ""}><span aria-hidden="true">${icon("reload")}</span> ${syncing ? "同步中" : "同步"}</button><button class="bc-settings" data-action="canvas-settings" aria-label="待办设置">${icon("settings")}</button></div><div class="bc-period"><select id="canvas-period" aria-label="待办时间范围">${[
    ["day", "日"],
    ["week", "周"],
    ["month", "月"],
  ]
    .map(
      ([v, n]) =>
        `<option value="${v}" ${view.mode === v ? "selected" : ""}>${n}</option>`,
    )
    .join(
      "",
    )}</select><button data-canvas-step="-1" aria-label="上一个时间段">${icon("back")}</button><span>${rangeLabel}</span><button data-canvas-step="1" aria-label="下一个时间段">${icon("forward")}</button><button data-canvas-today title="今天">今</button></div>${ring}<div role="separator" tabindex="0" aria-label="${locale() === "en-US" ? "Progress ring width" : "圆环与任务列表比例"}" aria-orientation="vertical" aria-valuemin="16" aria-valuemax="52" aria-valuenow="${prefs.widgets.find((w) => w.id === "assignments")?.split || 24}" class="task-divider" title="${locale() === "en-US" ? "Drag to resize · double-click to reset" : "拖动调整比例 · 双击还原"}"></div><div class="bc-tabs" role="tablist" aria-label="待办分类"><button role="tab" aria-selected="${view.tab === "announcements"}" data-canvas-tab="announcements" title="课程通知"><span>${tabIcons.announcements}</span>${unread ? `<b>${unread}</b>` : ""}<small>通知 ${announcements.length}</small></button><button role="tab" aria-selected="${view.tab === "tasks"}" data-canvas-tab="tasks"><span>${tabIcons.tasks}</span><small>待完成 ${pending.length}</small></button><button role="tab" aria-selected="${view.tab === "done"}" data-canvas-tab="done"><span>${tabIcons.done}</span><small>已完成 ${completed.length}</small></button></div><div class="bc-task-heading"><span>${view.tab === "announcements" ? announcements.length : current.length}</span><b>${view.tab === "announcements" ? "课程通知" : current.length ? "TASKS" : "NO TASKS"}</b></div><div class="bc-task-list">${view.tab === "announcements" ? (announcements.map((a) => `<div class="announcement"><input type="checkbox" data-dismiss="${esc(key(a.id))}" aria-label="隐藏通知"><${a.url ? "button" : "div"} class="bc-announcement" data-user-content ${a.url ? `data-open="${esc(a.url)}"` : ""}><b>${esc(a.title)}</b><small>${esc(a.course)} · ${dateLabel(a.at)}</small><p>${esc(a.text)}</p></${a.url ? "button" : "div"}></div>`).join("") || '<p class="bc-empty">暂无已同步的课程通知。</p>') + ((data?.announcements.length ?? 0) > announcements.length ? '<button class="textbutton" data-action="restore-announcements">恢复隐藏的通知</button>' : "") : taskRows || `<p class="bc-empty">${data ? "这段时间" + (view.tab === "done" ? "还没有已完成的任务。" : "没有待完成任务。") : "登录校园账号后，日历和任务会自动同步。"}</p>`}</div>${view.adding ? `<form id="canvas-add-task"><input name="title" placeholder="任务名称" aria-label="任务名称" required maxlength="300"><input name="date" type="date" value="${view.day}" aria-label="任务日期"><button type="submit">添加</button><button type="button" data-action="canvas-cancel-add">取消</button></form>` : `<button class="bc-add" data-action="canvas-add">＋ 添加待办</button>`}<section class="bc-upcoming"><div><h3>即将发生</h3><button data-route="calendar">▤ 查看日历</button></div>${next.length ? next.map((t) => `<${t.url ? "button" : "div"} class="upcoming-row" ${t.url ? `data-open="${esc(t.url)}"` : ""}><b>${esc(t.title)}</b><small>${dateLabel(t.due_at)} · ${esc(t.course)}</small></${t.url ? "button" : "div"}>`).join("") : "<p>接下来 7 天没有已同步的任务</p>"}</section><details class="bc-feedback"><summary>最近反馈</summary>${
    data?.feedback?.length
      ? data.feedback
          .slice(0, 3)
          .map(
            (f) =>
              `<${f.url ? "button" : "div"} class="feedback-row" ${f.url ? `data-open="${esc(f.url)}"` : ""}><i>✓</i><span><b data-user-content>${esc(f.title)}</b><small data-user-content>${esc(f.course)}</small><strong>${f.score !== null ? esc(f.score) + " 分" + (f.possible !== null ? "，满分 " + esc(f.possible) + " 分" : "") : f.grade ? "等级 " + esc(f.grade) : "已反馈，暂无分数"}</strong></span></${f.url ? "button" : "div"}>`,
          )
          .join("")
      : "<p>尚无已同步的成绩反馈</p>"
  }</details><div class="bc-connection"><span>${meta?.subscribed ? "● ICS 已接入" : "○ ICS 未接入"}${synced ? " · 状态更新 " + synced : ""}</span>${meta?.status === "needs_login" ? '<button data-action="account">重新登录</button>' : !data ? '<button data-action="account">登录校园账号</button>' : ""}${meta?.message ? `<p>${esc(meta.message)}</p>` : ""}${data?.warnings?.length ? `<details><summary>同步提示 (${data.warnings.length})</summary>${data.warnings.map((w) => `<p>${esc(w)}</p>`).join("")}</details>` : ""}</div></section>`;
}
