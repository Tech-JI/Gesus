import { icon } from "./icons";
import { t, tr } from "./i18n";
import type { BrowserState } from "./types";

type Files = BrowserState["downloads"];
type File = Files[number];

export function transferPercent(received: number, total: number) {
  if (!(total > 0)) return null;
  return Math.max(0, Math.min(100, Math.floor((100 * received) / total)));
}

export function transferStatus(d: File) {
  if (d.complete) return t("下载完成");
  if (d.canceled) return t("已取消");
  if (d.interrupted) return t("下载中断");
  if (d.paused) return t("已暂停");
  if (d.in_progress && d.total > 0 && d.received >= d.total)
    return tr("正在保存文件", "Saving file");
  return t("正在下载");
}

export function downloadIndicator(button: HTMLElement) {
  button.insertAdjacentHTML(
    "beforeend",
    `<span class="download-meter" aria-hidden="true">
      <svg class="download-spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <circle cx="12" cy="12" r="9" opacity=".18"/>
        <path d="M12 3a9 9 0 0 1 9 9"/>
      </svg>
      <strong></strong><i></i>
      <span class="download-paused">${icon("pause")}</span>
      <span class="download-done">${icon("check")}</span>
      <span class="download-error">${icon("info")}</span>
    </span>`,
  );
  const meter = button.querySelector<HTMLElement>(".download-meter")!;
  const value = meter.querySelector("strong")!;
  const live = document.createElement("span");
  live.className = "download-announcement";
  live.setAttribute("role", "status");
  button.after(live);
  let previous: Files | undefined;
  let notice: File | undefined;
  let timer = 0;

  function paint(files: Files) {
    const active = files.filter((f) => f.in_progress);
    const count = active.length;
    const current =
      active.findLast((f) => !f.paused) ?? active.at(-1) ?? notice;
    if (!current) {
      if (button.dataset.transfer) {
        delete button.dataset.transfer;
        live.textContent = value.textContent = "";
      }
      if (button.title !== t("下载")) {
        button.title = t("下载");
        button.setAttribute("aria-label", button.title);
      }
      return;
    }
    const sum = (key: "received" | "total") =>
      active.reduce((n, file) => n + Math.max(0, file[key]), 0);
    const percent = count
      ? active.every((f) => f.total > 0)
        ? transferPercent(sum("received"), sum("total"))
        : null
      : current.complete
        ? 100
        : null;
    const mode = !count
      ? current.complete
        ? "complete"
        : current.interrupted
          ? "error"
          : "canceled"
      : current.paused
        ? "paused"
        : percent === null
          ? "pending"
          : "active";
    const title =
      count > 1
        ? (percent === 100
            ? transferStatus(current)
            : t(current.paused ? "已暂停" : "正在下载")) +
          " × " +
          count
        : transferStatus(current);
    const progress = percent === null ? "" : percent + "%";
    const displayName =
      count > 1 ? active.map((f) => f.name).join(", ") : current.name;
    const label = [title, progress, displayName].filter(Boolean).join(" · ");
    if (button.title === label && button.dataset.transfer === mode) return;
    button.dataset.transfer = mode;
    button.title = label;
    button.setAttribute("aria-label", t("下载") + " · " + label);
    value.textContent = progress;
    meter.style.setProperty("--fraction", String((percent ?? 0) / 100));
  }

  return (files: Files) => {
    // A small attachment may already be complete on the first refresh. Never
    // replay saved history or treat removal of a more recent row as a download.
    if (previous && files !== previous) {
      const before = new Map(previous.map((d) => [d.id, d]));
      const changed = files.filter((d) => {
        const old = before.get(d.id);
        return (
          !old || old.in_progress !== d.in_progress || old.paused !== d.paused
        );
      });
      const last = changed.at(-1);
      if (last) {
        live.textContent = transferStatus(last) + " · " + last.name;
        clearTimeout(timer);
        notice = last.in_progress ? undefined : last;
        if (notice) {
          timer = window.setTimeout(
            () => {
              notice = undefined;
              paint(previous!);
            },
            last.canceled ? 2000 : 5500,
          );
        }
      }
      if (notice && !files.some((d) => d.id === notice!.id)) notice = undefined;
    }
    previous = files;
    paint(files);
  };
}
