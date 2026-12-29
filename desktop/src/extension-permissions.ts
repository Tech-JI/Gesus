import { tr } from "./i18n";
import { api, pageSignal, pollState } from "./native";
import { escapeHTML as esc } from "./icons";

export type Access = Record<string, string[]>;
export interface ExtensionReview {
  id: string;
  name: string;
  version: string;
  state: string;
  manifest_version: string | null;
  grants_available: boolean;
  previous: string | null;
  access: Access;
  added: Access;
  stamp: string;
}

export function permissionList(access: Access, before?: Access) {
  const labels = [
    ["permissions", tr("清单要求的权限", "Required permissions")],
    ["host_permissions", tr("清单要求的网站", "Required sites")],
    ["content_scripts", tr("内容脚本与匹配范围", "Content scripts and scope")],
    ["optional_permissions", tr("可选权限", "Optional permissions")],
    ["optional_host_permissions", tr("可选网站", "Optional sites")],
    ["granted", tr("Chromium 已授予的权限", "Granted by Chromium")],
    ["granted_sites", tr("Chromium 已授予的网站", "Sites granted by Chromium")],
  ];
  const entries = labels
    .map(([key, label]) => {
      const known = new Set(before?.[key]);
      const rows = access[key]?.filter((value) => !known.has(value));
      if (!rows?.length) return "";
      return `<dt>${label}</dt><dd data-user-content dir="ltr">${rows.map((v) => `<code>${esc(v)}</code>`).join("")}</dd>`;
    })
    .join("");
  return entries && `<dl class="extension-permissions">${entries}</dl>`;
}

function review(item: ExtensionReview) {
  const added = permissionList(item.added);
  const version =
    item.previous && item.previous !== item.version
      ? `${esc(item.previous)} → ${esc(item.version)}`
      : esc(item.version);
  return `<article class="extension-review">
    <bdi data-user-content>${esc(item.name)}</bdi> · ${version} · ${item.state === "ENABLED" ? tr("已启用", "Enabled") : tr("未启用", "Not enabled")}
    ${!item.previous ? `<p>${tr("首次检查，尚无历史记录可比。", "First check. No earlier permissions to compare.")}</p>` : ""}
    ${item.manifest_version && item.manifest_version !== item.version ? `<p>${tr("磁盘清单版本与已加载版本不同", "Local manifest differs from the loaded version")} · ${esc(item.manifest_version)}</p>` : ""}
    ${!item.manifest_version || !item.grants_available ? `<p role="alert">${tr("部分信息无法读取，请在扩展详情中核对。", "Some details are unavailable. Check the extension manager.")}</p>` : ""}
    ${added ? `<h3>${tr("新增权限或内容脚本变化", "New permissions or content script changes")}</h3>${added}` : ""}
    <details><summary>${tr("当前权限与扩展 ID", "Current permissions and ID")}</summary>
    ${permissionList(item.access)}<small>ID · ${esc(item.id)}</small></details>
    <div class="crx-actions">
      <button class="outlined" data-extension-details="${esc(item.id)}">${tr("管理权限", "Manage permissions")}</button>
      ${added ? `<button class="filled" data-review-extension="${esc(item.id)}" data-stamp="${esc(item.stamp)}">${tr("确认已查看", "Mark reviewed")}</button>` : ""}
    </div>
  </article>`;
}

const explanation = () =>
  tr(
    "清单声明不代表已授予。确认已查看只更新本机比对记录，不授予权限。请在扩展管理中调整网站访问范围或停用扩展。",
    "Declared permissions may not be granted. Marking a change reviewed only updates the local record. Manage site access or disable the extension in Chromium.",
  );

export function permissionSettings() {
  return `<section class="permissions-panel"><h2>${tr("第三方扩展权限", "Third-party extension permissions")}</h2>
    <p class="micro">${tr("首次检查记录当前权限。此后在启动、离开扩展管理及浏览期间检查新增权限，包括同版本的本地清单变更。", "The first check records current access. Checks at startup, after leaving the extension manager and while browsing include same-version edits to local manifests.")}</p>
    <p class="micro">${explanation()}</p>
    <button class="outlined" data-check-extensions>${tr("重新检查", "Check again")}</button>
    <div id="extension-check" aria-live="polite">${tr("正在检查…", "Checking…")}</div>
  </section>`;
}

export function bindPermissionChecks(
  show: (title: string, body: string) => void,
) {
  const dialog = document.querySelector<HTMLDialogElement>("#dialog")!;
  const warned = new Set<string>();
  const rendered = new WeakMap<Element, string>();
  let url = "",
    busy = false;
  const manager = () => url.startsWith("chrome://extensions");
  async function check(confirm?: HTMLButtonElement) {
    if (busy) return;
    busy = true;
    const params = confirm
      ? {
          acknowledge: confirm.dataset.reviewExtension,
          stamp: confirm.dataset.stamp,
        }
      : {};
    if (confirm) confirm.disabled = true;
    try {
      const {
        items,
        confirmed,
      }: { items: ExtensionReview[]; confirmed: boolean } = await api(
        "ui.extensions.permissions",
        params,
        pageSignal,
      );
      if (pageSignal.aborted) return;
      const pending = items.filter((item) => Object.keys(item.added).length);
      for (const stamp of warned)
        if (!pending.some((item) => item.stamp === stamp)) warned.delete(stamp);
      const panel = document.querySelector("#extension-check");
      const changed =
        confirm && !confirmed
          ? `<p role="alert">${tr("扩展状态已变化，请重新核对。", "The extension changed. Check the latest permissions.")}</p>`
          : "";
      if (panel) {
        const status = !items.length
          ? tr("暂无第三方扩展", "No third-party extensions")
          : pending.length
            ? tr("有权限或脚本变化待查看", "Changes to review")
            : items.some(
                  (item) => !item.manifest_version || !item.grants_available,
                )
              ? tr("部分权限无法核对", "Permission check incomplete")
              : tr("暂无权限变化待查看", "No changes to review");
        const html = changed + `<p>${status}</p>` + items.map(review).join("");
        if (rendered.get(panel) !== html) {
          panel.innerHTML = html;
          rendered.set(panel, html);
        }
      }
      const notice = dialog.open && dialog.querySelector(".permissions-notice");
      if (notice && confirm && !pending.length) dialog.close();
      else if (
        pending.length &&
        ((notice && confirm) ||
          (!panel &&
            !manager() &&
            !document.querySelector("dialog[open]") &&
            !document.hidden &&
            pending.some((item) => !warned.has(item.stamp))))
      ) {
        pending.forEach((item) => warned.add(item.stamp));
        show(
          tr(
            "扩展权限或脚本发生变化",
            "Extension permissions or scripts changed",
          ),
          `<section class="permissions-notice">${changed}<p class="micro">${explanation()}</p>${pending.map(review).join("")}</section>`,
        );
      }
    } catch {
      if (pageSignal.aborted) return;
      const panel = document.querySelector("#extension-check");
      if (panel) {
        rendered.delete(panel);
        panel.textContent = tr(
          "权限检查暂不可用，请重试。",
          "Permission check unavailable. Please retry.",
        );
      }
      if (confirm && dialog.contains(confirm))
        confirm.textContent = tr("检查失败，重试", "Check failed. Retry");
    } finally {
      if (confirm) confirm.disabled = false;
      busy = false;
    }
  }

  function handleClick(event: MouseEvent) {
    const button = (event.target as Element).closest("button");
    if (!button) return;
    if (button.hasAttribute("data-check-extensions")) void check();
    if (button.dataset.reviewExtension) void check(button);
    if (button.dataset.extensionDetails) {
      void api("ui.extensions.open", { id: button.dataset.extensionDetails })
        .then(() => {
          if (dialog.contains(button)) dialog.close();
        })
        .catch(() => {
          button.textContent = tr("打开失败，重试", "Open failed. Retry");
        });
    }
  }
  const options = { signal: pageSignal };
  document.addEventListener("click", handleClick, options);
  window.addEventListener(
    "gesus:extensions-changed",
    () => void check(),
    options,
  );
  pollState(
    async () => {
      if (!document.hidden) await check();
    },
    () => 60_000,
    2000,
  );
  return (next: string) => {
    const left = manager() && !next.startsWith("chrome://extensions");
    url = next;
    if (left || next === "gc://settings/extensions") void check();
  };
}
