import { escapeHTML as esc } from "./icons";
import { t, tr, timeFormat } from "./i18n";
import { api } from "./native";
import type { Link } from "./types";
type Visit = { index: number; url: string; time: number };
const boxes = () => [
  ...document.querySelectorAll<HTMLInputElement>("[data-visit]"),
];
function visible(el: HTMLInputElement) {
  return !el.closest("article[hidden],details:not([open])");
}
function visit(el: HTMLInputElement): Visit {
  const row = el
    .closest("article")!
    .querySelector<HTMLElement>("[data-delete-history]")!;
  return {
    index: Number(el.dataset.visit),
    url: row.dataset.deleteHistory!,
    time: Number(row.dataset.time),
  };
}
export function bulkActions() {
  return `<div class="history-actions"><label><input type="checkbox" id="all-visits"> ${tr("全选当前结果", "Select visible")}</label><button class="textbutton" id="history-selected" disabled>${tr("删除所选", "Delete selected")}</button></div>`;
}
export function installHistory(
  get: () => Link[],
  show: (title: string, body: string) => void,
  done: () => Promise<void>,
  error: (message: string) => void,
) {
  function sync() {
    const all = document.querySelector<HTMLInputElement>("#all-visits");
    if (!all) return;
    const displayed = boxes().filter((box) => {
      if (visible(box)) return true;
      box.checked = false;
      return false;
    });
    const n = displayed.filter((el) => el.checked).length;
    all.disabled = !displayed.length;
    all.checked = n > 0 && n === displayed.length;
    all.indeterminate = n > 0 && n < displayed.length;
    const remove =
      document.querySelector<HTMLButtonElement>("#history-selected")!;
    remove.disabled = !n;
    remove.textContent =
      tr("删除所选", "Delete selected") + (n ? " (" + n + ")" : "");
  }
  document.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === "all-visits")
      for (const box of boxes()) if (visible(box)) box.checked = el.checked;
    if (el.id === "all-visits" || el.hasAttribute("data-visit")) sync();
  });
  document.addEventListener("input", (e) => {
    if ((e.target as HTMLElement).id === "manager-search") sync();
  });
  let pending = 0;
  document.addEventListener(
    "toggle",
    (event) => {
      if (!pending && (event.target as Element).matches(".history-day"))
        pending = requestAnimationFrame(() => {
          pending = 0;
          sync();
        });
    },
    true,
  );
  document.addEventListener("click", (e) => {
    const el = (e.target as Element).closest("button");
    if (
      !el?.dataset.deleteHistory &&
      el?.id !== "history-selected" &&
      el?.dataset.action !== "confirm-clear-history"
    )
      return;
    const selection = el.dataset.deleteHistory
      ? [
          visit(
            el
              .closest("article")!
              .querySelector<HTMLInputElement>("[data-visit]")!,
          ),
        ]
      : el.id === "history-selected"
        ? boxes()
            .filter((box) => box.checked && visible(box))
            .map(visit)
        : null;
    const title = selection
      ? tr("删除所选记录", "Delete selected visits")
      : t("清除历史记录");
    show(
      title,
      `<form class="history-range">
 ${
   selection
     ? selection.length === 1
       ? `<p class="visit-preview" data-user-content>${esc(selection[0].url)}<br>${timeFormat("device", { year: "numeric", month: "2-digit", day: "2-digit", second: "2-digit" }).format(selection[0].time * 1000)} · ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}</p>`
       : ""
     : `<p class="micro">${tr("将清除所选时间范围内所有站点的记录，包括搜索结果之外及已折叠的记录。", "This clears all sites in the selected period, including hidden and collapsed visits.")}</p><label>${tr("时间范围", "Time range")} <select id="history-period">
 ${[
   ["1", tr("最近一小时", "Last hour")],
   ["24", tr("最近一天", "Last 24 hours")],
   ["168", tr("最近七天", "Last 7 days")],
   ["672", tr("最近四周", "Last 4 weeks")],
   ["custom", tr("自定义日期", "Custom dates")],
   ["all", tr("全部时间", "All time")],
 ]
   .map(([v, l]) => `<option value="${v}">${l}</option>`)
   .join("")}</select></label>
 <section hidden><label>${tr("从", "From")}<input type="date" name="start"></label><label>${tr("至（含）", "Through")}<input type="date" name="end"></label></section>`
 }
 <p class="micro">${t("只移除本机浏览记录，保留网站登录和下载文件。")}</p>
 <div><button class="filled" type="submit" data-action="clear-history"></button> <button type="button" class="textbutton" data-action="dialog-close">${tr("取消", "Cancel")}</button></div></form>`,
    );
    const form = document.querySelector<HTMLFormElement>(".history-range")!;
    const submit = form.querySelector<HTMLButtonElement>("[type=submit]")!;
    const now = Math.floor(Date.now() / 1000);
    let from = 0,
      until = now + 1;
    function update() {
      const period =
        form.querySelector<HTMLSelectElement>("#history-period")?.value;
      if (period) {
        form.querySelector("section")!.hidden = period !== "custom";
        until = now + 1;
        if (period === "custom") {
          const fields = new FormData(form);
          from = new Date(fields.get("start") + "T00:00:00").getTime() / 1000;
          const end = new Date(fields.get("end") + "T00:00:00");
          until = end.setDate(end.getDate() + 1) / 1000;
        } else from = period === "all" ? 0 : now - Number(period) * 3600;
      }
      const n =
        selection?.length ??
        get().filter((v) => v.time >= from && v.time < until).length;
      submit.disabled = !n;
      submit.textContent = tr(
        "删除 " + n + " 条记录",
        "Delete " + n + (n === 1 ? " visit" : " visits"),
      );
    }
    form.oninput = update;
    update();
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        await api(
          "browser.history",
          selection
            ? { action: "batch", selection }
            : { action: "range", from, until },
        );
        form.closest("dialog")?.close();
        await done();
      } catch (e) {
        submit.disabled = false;
        error(String(e));
      }
    };
  });
}
