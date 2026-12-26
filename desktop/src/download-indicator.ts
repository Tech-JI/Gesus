import { t } from "./i18n";
import type { BrowserState } from "./types";

export function downloadIndicator(button: HTMLElement) {
  button.insertAdjacentHTML(
    "beforeend",
    `<svg class="download-ring" aria-hidden="true" viewBox="0 0 32 32">
      <circle cx="16" cy="16" r="14"/>
      <path class="download-paused" d="M13 10v12m6-12v12" stroke-width="2.6"/>
      <circle cx="16" cy="16" r="14" pathLength="100" transform="rotate(-90 16 16)"/>
    </svg>`,
  );
  const arc = button.querySelector<SVGCircleElement>(
    ".download-ring circle:last-child",
  )!;
  const arrow = button.querySelector<SVGElement>(".ui-icon")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let previous: BrowserState["downloads"] | undefined;
  let lastLabel = "";
  return (files: BrowserState["downloads"]) => {
    const latest = files.at(-1);
    if (
      latest &&
      previous &&
      previous.at(-1)?.id !== latest.id &&
      !latest.canceled &&
      !latest.interrupted &&
      !previous.some((f) => f.id === latest.id) &&
      !reduced.matches
    ) {
      arrow.animate(
        [
          { transform: "translateY(-3px)", opacity: 0.4 },
          { transform: "translateY(2px)", offset: 0.6 },
          { transform: "translateY(0)" },
        ],
        { duration: 360, easing: "ease-out" },
      );
    }
    previous = files;
    const active = files.filter((f) => f.in_progress);
    const paused = active.every((f) => f.paused);
    const known = active.every((f) => Number(f.total) > 0);
    const sum = (key: "received" | "total") =>
      active.reduce((n, file) => n + (Number(file[key]) || 0), 0);
    const percent =
      active.length && known
        ? Math.min(100, Math.floor((100 * sum("received")) / sum("total")))
        : null;
    const label = active.length
      ? [
          t("下载"),
          t(paused ? "已暂停" : "正在下载") + " × " + active.length,
          percent === null ? "" : percent + "%",
        ]
          .filter(Boolean)
          .join(" · ")
      : t("下载");
    if (lastLabel === label) return;
    lastLabel = label;
    button.title = label;
    button.setAttribute("aria-label", label);
    if (!active.length) {
      delete button.dataset.transfer;
      return;
    }
    button.dataset.transfer = paused ? "paused" : known ? "active" : "pending";
    arc.setAttribute("stroke-dasharray", String(percent ?? 25) + " 100");
  };
}
