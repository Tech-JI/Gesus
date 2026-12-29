import { tr } from "./i18n.ts";
import { escapeHTML as esc, icon } from "./icons.ts";
import { minute } from "./widget-data.ts";
import type { BrowserState } from "./types";

export interface SyncState {
  updatedAt?: number;
  expiresAt?: number;
  busy?: boolean;
  failed?: boolean;
  reason?: string;
  partial?: boolean;
}
type Source = SyncState & { name: string };

function stale(s: SyncState, now: number) {
  return !!s.expiresAt && s.expiresAt <= now;
}
export function syncLabel(s: SyncState, now = Date.now()) {
  const at = s.updatedAt;
  const status = s.busy
    ? tr("更新中", "Updating")
    : s.failed
      ? tr("刷新失败", "Refresh failed")
      : s.partial
        ? tr("数据不完整", "Partial data")
        : "";
  if (!at || !Number.isFinite(at) || !Number.isFinite(new Date(at).getTime()))
    return status || tr("尚未同步", "Not synced");
  const iso = new Date(at + 8 * 60 * minute).toISOString();
  const age = Math.floor((now - at) / minute);
  const elapsed =
    age < -1
      ? tr("请核对时钟", "Check clock")
      : age < 1
        ? tr("刚刚", "Just now")
        : age < 60
          ? tr(age + " 分钟前", age + "m ago")
          : age < 1440
            ? tr(
                Math.floor(age / 60) + " 小时前",
                Math.floor(age / 60) + "h ago",
              )
            : tr(
                Math.floor(age / 1440) + " 天前",
                Math.floor(age / 1440) + "d ago",
              );
  const date = (age >= 1440 ? iso.slice(0, 10) + " " : "") + iso.slice(11, 16);
  const cache = stale(s, now)
    ? tr("缓存过期", "Stale cache")
    : tr("缓存", "Cached");
  return [status, cache + " " + date, elapsed].filter(Boolean).join(" · ");
}
function reason(s: SyncState) {
  switch (s.reason) {
    case "needs_login":
      return tr("登录已失效，请重新登录。", "Sign in again to refresh.");
    case "timeout":
      return tr("请求超时，请重试。", "Request timed out. Try again.");
    case "offline":
      return tr(
        "无法连接，请检查网络。",
        "Unable to connect. Check your network.",
      );
    default:
      return s.failed
        ? tr(
            "服务暂不可用，请检查登录或稍后重试。",
            "Service unavailable. Check your sign-in or retry later.",
          )
        : "";
  }
}
export function canvasSources(s: BrowserState) {
  const c = s.canvas;
  const data = s.campus?.canvas?.data;
  const source = (name: string, updatedAt?: number): Source => ({
    name,
    updatedAt,
    expiresAt: updatedAt ? updatedAt + 5 * minute : undefined,
    busy: c?.status === "syncing",
    failed: ["offline", "needs_login"].includes(c?.status || ""),
    reason: c?.status,
    partial:
      !!(c?.warnings?.length || data?.warnings?.length) ||
      (c?.status === "ready" && !updatedAt),
  });
  return [
    source(
      "Canvas API",
      data && "api_updated_at" in data
        ? data.api_updated_at
        : c?.api_updated_at,
    ),
    source(
      "Canvas ICS",
      data && "ics_updated_at" in data
        ? data.ics_updated_at
        : c?.ics_updated_at,
    ),
  ];
}

// Keep status updates out of widget bodies. A clock tick or an independent
// request must not replace a focused input or reset a scroll position.
export function paintSources(
  id: string,
  sources: Source[],
  note: string,
  blocked = "",
) {
  const b = document.querySelector<HTMLButtonElement>(
    `[data-sync-info="${id}"]`,
  );
  if (!b) return;
  const now = Date.now();
  const warning = (s: Source) => !!(s.failed || s.partial || stale(s, now));
  const first =
    sources.find((s) => s.failed) ||
    sources.find((s) => stale(s, now)) ||
    sources.find((s) => s.partial) ||
    sources.find((s) => s.busy) ||
    sources[0];
  const names = sources.map((s) => s.name).join(" / ");
  const combined = sources.every(
    (s) => syncLabel(s, now) === syncLabel(first, now),
  );
  const label =
    (blocked || combined ? names : first.name) +
    " · " +
    (blocked || syncLabel(first, now)) +
    (!blocked && !combined ? "  +" + (sources.length - 1) : "");
  const details = sources.map((s) =>
    [s.name, blocked || syncLabel(s, now), reason(s)]
      .filter(Boolean)
      .join(" · "),
  );
  if (b.textContent !== label) b.textContent = label;
  b.classList.toggle("warning", !blocked && sources.some(warning));
  b.title = [...details, note].join("\n");
  b.setAttribute("aria-label", b.title);
  const panel = document.querySelector<HTMLElement>(
    `dialog[open] [data-sync-panel="${id}"]`,
  );
  if (panel) {
    const html =
      details.map((text) => `<p>${esc(text)}</p>`).join("") +
      `<p class="micro">${esc(note)} · ${tr("上海时间，时间戳为最近一次成功读取", "Shanghai time · Last successful read")}</p>`;
    if (panel.innerHTML !== html) panel.innerHTML = html;
  }
}
export function sourceDialog(id: string, login: boolean) {
  return `<section data-sync-panel="${esc(id)}" aria-live="polite"></section>
    <button class="tonal" data-sync-retry="${esc(id)}">${icon("reload")}${login ? tr("登录校园账号", "Sign in") : tr("重新读取", "Refresh")}</button>`;
}
