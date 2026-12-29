import { locale, t, timeFormat, tr } from "./i18n";
import { icon, escapeHTML as esc } from "./icons";
import { addDays, shanghaiDay } from "./calendar";
import {
  dueOrder,
  periodRange,
  progress,
  type CanvasTask,
} from "./canvas-data";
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
function dateLabel(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return t("未设截止日");
  if (value.length === 10) return value;
  const date = new Date(value);
  return shanghaiDay(date) + " " + timeFormat("campus").format(date);
}

function dueIn(value: string, start: string, end: string) {
  const day = value.length === 10 ? value : shanghaiDay(new Date(value));
  return start <= day && day < end;
}

function taskRow(task: CanvasTask) {
  const local = task.source === "local";
  const tag = task.url ? "button" : "div";
  const id = esc(task.id);
  const title = esc(task.title);
  const marker = local
    ? `<input type="checkbox" data-todo="${id}" ${task.done ? "checked" : ""} aria-label="${tr("完成", "Complete")} ${title}">`
    : `<span class="task-mark" aria-hidden="true">${task.done ? icon("check") : task.done === null ? "?" : ""}</span>`;
  const details = [
    local ? tr("本机", "Local") : "Canvas",
    dateLabel(task.due_at),
    task.missing && tr("已逾期", "Overdue"),
    task.done === null && tr("完成状态未同步", "Completion status unavailable"),
  ]
    .filter(Boolean)
    .join(" · ");
  const controls = local
    ? `<button class="task-edit" data-edit-todo="${id}" title="编辑">${icon("edit")}</button>
    <button class="task-delete" data-delete-todo="${id}" aria-label="${tr("删除", "Delete")} ${title}">×</button>`
    : "";
  return `<div class="bc-task ${task.done ? "is-done" : ""}">${marker}
    <${tag} class="task-details" ${task.url ? `data-open="${esc(task.url)}"` : ""}>
      <b data-user-content title="${title}">${title}</b>
      ${local ? "" : `<span data-user-content>${esc(task.course)}</span>`}
      <small>${details}</small>
    </${tag}>${controls}</div>`;
}

function progressRing(count: ReturnType<typeof progress>) {
  const circumference = 2 * Math.PI * 126;
  const fraction = count.total ? count.done / count.total : 0;
  const label = tr(
    `${count.done} 项完成，共 ${count.total} 项`,
    `${count.done} complete out of ${count.total}`,
  );
  const unknown = count.unknown
    ? tr(`${count.unknown} 项待确认`, `${count.unknown} unconfirmed`)
    : "";
  const scope = tr(
    "所选时段的 Canvas 和本机待办，含未设日期的任务。切换列表不改变进度。",
    "All Canvas and local tasks in this period, including undated tasks. Filters do not change progress.",
  );
  return `<div class="todo-rings" title="${scope}" role="img" aria-description="${scope}" aria-label="${[label, unknown].filter(Boolean).join(" · ")}">
    <svg viewBox="0 0 300 300" aria-hidden="true">
      <circle class="ring-track" cx="150" cy="150" r="126"/>
      <circle class="ring-progress" cx="150" cy="150" r="126" stroke-dasharray="${circumference}" stroke-dashoffset="${circumference * (1 - fraction)}"/>
    </svg>
    <div><strong>${count.percent === null ? "—" : count.percent + "%"}</strong><span>${count.done}/${count.total}</span>
    <small>${unknown || (count.total ? "已完成" : "尚无任务")}</small></div></div>`;
}

export function todoView(
  state: BrowserState,
  prefs: Preferences,
  view: TodoViewState,
) {
  const data = state.campus?.canvas?.data,
    meta = state.canvas;
  const range = periodRange(view.day, view.mode);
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
  const tasks = [...(data?.assignments || []), ...local].filter(
    (task) => !task.due_at || dueIn(task.due_at, range.start, range.end),
  );
  const count = progress(tasks),
    pending = tasks.filter((t) => t.done !== true).sort(dueOrder),
    completed = tasks.filter((t) => t.done === true);
  const key = (id: string) => data?.user_id + ":" + id;
  const announcements = (data?.announcements || []).filter(
      (a) => !prefs.dismissed_announcements.includes(key(a.id)),
    ),
    unread = announcements.filter((a) => a.unread).length;
  const current = view.tab === "done" ? completed : pending;
  const updated =
    data && "api_updated_at" in data
      ? data.api_updated_at
      : meta?.api_updated_at;
  const synced =
    updated && Number.isFinite(new Date(updated).getTime())
      ? timeFormat("campus").format(updated)
      : null;
  const syncing = meta?.status === "syncing";
  const rangeLabel =
    view.mode === "day"
      ? range.start.slice(5).replace("-", " / ")
      : `${range.start.slice(5).replace("-", " / ")} — ${addDays(range.end, -1).slice(5).replace("-", " / ")}`;
  const taskRows = current.map(taskRow).join("");
  const nextStart = range.end,
    nextEnd = addDays(nextStart, 7);
  const next = (data?.assignments || [])
    .filter(
      (t) => t.done !== true && t.due_at && dueIn(t.due_at, nextStart, nextEnd),
    )
    .sort(dueOrder)
    .slice(0, 3);
  return `<section class="better-todo">
    <div class="bc-header"><h2>任务与通知</h2><button class="bc-sync" data-action="canvas-refresh" ${syncing ? "disabled" : ""}><span aria-hidden="true">${icon("reload")}</span> ${syncing ? "同步中" : "同步"}</button><button class="bc-settings" data-action="canvas-settings" aria-label="待办设置">${icon("settings")}</button></div>
    <div class="bc-period"><select id="canvas-period" aria-label="待办时间范围">${[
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
      )}</select><button data-canvas-step="-1" aria-label="上一个时间段">${icon("back")}</button><span>${rangeLabel}</span><button data-canvas-step="1" aria-label="下一个时间段">${icon("forward")}</button><button data-canvas-today title="今天">今</button></div>
    ${progressRing(count)}
    <div role="separator" tabindex="0" aria-label="${locale() === "en-US" ? "Progress ring width" : "圆环与任务列表比例"}" aria-orientation="vertical" aria-valuemin="16" aria-valuemax="52" aria-valuenow="${prefs.widgets.find((w) => w.id === "assignments")?.split || 24}" class="task-divider" title="${locale() === "en-US" ? "Drag to resize · double-click to reset" : "拖动调整比例 · 双击还原"}"></div>
    <div class="bc-tabs" role="tablist" aria-label="待办分类">
      <button role="tab" aria-selected="${view.tab === "announcements"}" data-canvas-tab="announcements" title="课程通知"><span>${tabIcons.announcements}</span>${unread ? `<b>${unread}</b>` : ""}<small>通知 ${announcements.length}</small></button>
      <button role="tab" aria-selected="${view.tab === "tasks"}" data-canvas-tab="tasks"><span>${tabIcons.tasks}</span><small>待完成 ${pending.length}</small></button>
      <button role="tab" aria-selected="${view.tab === "done"}" data-canvas-tab="done"><span>${tabIcons.done}</span><small>已完成 ${completed.length}</small></button></div>
    <div class="bc-task-heading"><span>${view.tab === "announcements" ? announcements.length : current.length}</span><b>${view.tab === "announcements" ? "课程通知" : current.length ? tr("任务", "Tasks") : t("尚无任务")}</b></div>
    <div class="bc-task-list">${view.tab === "announcements" ? (announcements.map((a) => `<div class="announcement"><input type="checkbox" data-dismiss="${esc(key(a.id))}" aria-label="隐藏通知"><${a.url ? "button" : "div"} class="bc-announcement" data-user-content ${a.url ? `data-open="${esc(a.url)}"` : ""}><b title="${esc(a.title)}">${esc(a.title)}</b><small>${esc(a.course)} · ${dateLabel(a.at)}</small><p>${esc(a.text)}</p></${a.url ? "button" : "div"}></div>`).join("") || '<p class="bc-empty">暂无已同步的课程通知。</p>') + ((data?.announcements.length ?? 0) > announcements.length ? '<button class="textbutton" data-action="restore-announcements">恢复隐藏的通知</button>' : "") : taskRows || `<p class="bc-empty">${data ? "这段时间" + (view.tab === "done" ? "还没有已完成的任务。" : "没有待完成任务。") : "登录校园账号后，日历和任务会自动同步。"}</p>`}</div>${view.adding ? `<form id="canvas-add-task"><input name="title" placeholder="任务名称" aria-label="任务名称" required maxlength="300"><input name="date" type="date" value="${view.day}" aria-label="任务日期"><button type="submit">添加</button><button type="button" data-action="canvas-cancel-add">取消</button></form>` : `<button class="bc-add" data-action="canvas-add">＋ 添加待办</button>`}<section class="bc-upcoming"><div><h3>即将发生</h3><button data-route="calendar">▤ ${t("查看日历")}</button></div>${next.length ? next.map((t) => `<${t.url ? "button" : "div"} class="upcoming-row" ${t.url ? `data-open="${esc(t.url)}"` : ""}><b data-user-content title="${esc(t.title)}">${esc(t.title)}</b><small data-user-content>${dateLabel(t.due_at)} · ${esc(t.course)}</small></${t.url ? "button" : "div"}>`).join("") : `<p>${tr("此时段结束后的 7 天内没有已同步的任务。", "No synced tasks in the week after this period.")}</p>`}</section>
    <details class="bc-feedback"><summary>最近反馈</summary>${
      prefs.canvas_design.grades === "hidden"
        ? `<p>${tr("已按 Canvas Plus 设置隐藏反馈。", "Feedback hidden in Canvas Plus settings.")}</p>`
        : data?.feedback?.length
          ? data.feedback
              .slice(0, 3)
              .map(
                (f) =>
                  `<${f.url ? "button" : "div"} class="feedback-row" ${f.url ? `data-open="${esc(f.url)}"` : ""}><i>✓</i><span><b data-user-content>${esc(f.title)}</b><small data-user-content>${esc(f.course)}</small><strong>${f.score !== null ? esc(f.score) + (f.possible !== null ? " / " + esc(f.possible) : tr(" 分", " points")) : f.grade ? tr("等级 ", "Grade ") + esc(f.grade) : tr("已反馈，暂无分数", "Feedback without a score")}</strong></span></${f.url ? "button" : "div"}>`,
              )
              .join("")
          : "<p>尚无已同步的成绩反馈</p>"
    }</details>
    <div class="bc-connection"><span>${t(meta?.subscribed ? "● ICS 已接入" : "○ ICS 未接入")}${synced ? tr(" · 状态更新 ", " · Updated ") + synced : ""}</span>${meta?.status === "needs_login" ? '<button data-action="account">重新登录</button>' : !data ? '<button data-action="account">登录校园账号</button>' : ""}${meta?.message ? `<p>${esc(meta.message)}</p>` : ""}${data?.warnings?.length ? `<details><summary>${tr("同步提示", "Sync notes")} (${data.warnings.length})</summary>${data.warnings.map((w) => `<p>${esc(w)}</p>`).join("")}</details>` : ""}</div></section>`;
}
