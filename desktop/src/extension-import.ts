import { api } from "./native";
import { tr } from "./addons";
import { escapeHTML as esc, icon } from "./icons";

type Show = (title: string, body: string) => void;
type Review = {
  id: string;
  token: string;
  name: string;
  version: string;
  file: string;
  sites: string[];
  permissions: string[] | null;
};

function summary(info: Review) {
  return `<div class="crx-package"><span class="addon-icon">${icon("extensions")}</span>
    <div data-user-content><b dir="auto">${esc(info.name)}</b> · ${esc(info.version)}
    <small>${esc(info.file)}</small></div></div>`;
}

function reviewBody(info: Review, enable: boolean) {
  const all = info.sites.some((site) =>
    ["<all_urls>", "*://*/*"].includes(site),
  );
  const permissions = Array.isArray(info.permissions) ? info.permissions : [];
  const access = all
    ? tr(
        "此扩展请求读取和更改所有网站上的数据。",
        "This extension requests access to read and change data on all sites.",
      )
    : info.sites.length
      ? tr(
          "此扩展请求访问下列网站。",
          "This extension requests access to the sites listed below.",
        )
      : "";
  const label = enable
    ? tr("开启开发者模式并加载", "Enable Developer mode and load")
    : tr("加载扩展", "Load extension");
  return `${summary(info)}
    ${access ? `<p><b>${access}</b></p>` : ""}
    <details><summary>${tr("查看权限与扩展 ID", "Permissions and extension ID")}</summary>
      <div data-user-content>${esc([...info.sites, ...permissions].join(" · "))}<br>ID · ${esc(info.id)}</div>
    </details>
    <p>${tr("Gesus 会在开发者模式下加载本地副本。扩展不会自动更新，请确认你信任文件来源。", "Gesus loads a local copy in Developer mode. It won't update automatically. Only load files from sources you trust.")}</p>
    <div class="crx-actions"><button class="outlined" data-action="dialog-close">${tr("取消", "Cancel")}</button>
    <button class="filled" id="crx-load">${label}</button></div>`;
}

export function bindExtensionImport(show: Show) {
  const dialog = document.querySelector<HTMLDialogElement>("#dialog")!;
  let busy = false;
  window.addEventListener("gesus:import-crx", async (event) => {
    if (dialog.open || busy) return;
    busy = true;
    let ticket = "";
    const display = (heading: string, body: string) =>
      show(heading, `<div class="crx-review">${body}</div>`);
    const discard = () => {
      if (ticket)
        void api("ui.extensions.finish", { token: ticket }).catch(() => {});
      ticket = "";
    };
    const error = (message: unknown) => {
      discard();
      display(
        tr("扩展未加载", "Extension not loaded"),
        `<p role="alert">${esc(message instanceof Error ? message.message : message)}</p>
        <div class="crx-actions"><button class="outlined" data-action="dialog-close">${tr("关闭", "Close")}</button></div>`,
      );
    };
    try {
      const id = (event as CustomEvent<string>).detail;
      const info = await api("ui.extensions.review", { id });
      if (info.canceled) return;
      ticket = info.token;
      const { result: profile } = await api("ui.extensions.profile");
      if (
        !profile?.canLoadUnpacked ||
        (!profile.inDeveloperMode && profile.isDeveloperModeControlledByPolicy)
      ) {
        error(
          tr(
            "当前浏览器策略不允许加载本地扩展。",
            "The current browser policy does not allow local extensions.",
          ),
        );
        return;
      }
      const enable = !profile.inDeveloperMode;
      display(
        tr("加载本地扩展", "Load local extension"),
        reviewBody(info, enable),
      );
      dialog.addEventListener("close", discard, { once: true });
      const button = dialog.querySelector<HTMLButtonElement>("#crx-load")!;
      button.onclick = async () => {
        button.disabled = true;
        const token = ticket;
        ticket = "";
        const review = button.closest(".crx-review")!;
        review.innerHTML = `${summary(info)}<p role="status">${tr("正在加载扩展…", "Loading extension…")}</p>`;
        try {
          const { result } = await api("ui.extensions.finish", {
            token,
            load: true,
            enableDeveloperMode: enable,
          });
          if (!dialog.open || !review.isConnected) return;
          if (result?.blocked)
            throw Error(
              tr(
                "浏览器策略不允许加载本地扩展。",
                "Browser policy prevents loading local extensions.",
              ),
            );
          if (result?.error) throw Error(result.error);
          if (!result?.state)
            throw Error(
              tr(
                "未能确认扩展状态，请检查扩展管理页。",
                "Check the extension manager to verify the extension status.",
              ),
            );
          const enabled = result.state === "ENABLED";
          const title = !enabled
            ? tr("扩展未启用", "Extension not enabled")
            : result.existing
              ? tr("该扩展已启用", "Extension already enabled")
              : tr("扩展已加载并启用", "Extension loaded and enabled");
          const hint = !enabled
            ? tr(
                "请在扩展详情中查看原因。",
                "Check the extension details for the reason.",
              )
            : info.permissions?.includes("userScripts")
              ? tr(
                  "如需运行用户脚本，请在扩展详情中开启「允许运行用户脚本」。",
                  "To run userscripts, turn on Allow User Scripts in extension details.",
                )
              : tr(
                  "可以在工具栏的扩展菜单中找到它。",
                  "Find it in the toolbar extension menu.",
                );
          const installed = {
            ...info,
            name: result.name,
            version: result.version,
            file: result.existing
              ? tr("已保留原有版本", "Kept the installed version")
              : info.file,
          };
          display(
            title,
            `${summary(installed)}<p role="status">${hint}</p><div class="crx-actions">
            <button class="outlined" data-action="dialog-close">${tr("完成", "Done")}</button>
            <button class="filled" id="crx-details">${tr("打开扩展详情", "Open extension details")}</button></div>`,
          );
          dialog.querySelector<HTMLButtonElement>("#crx-details")!.onclick =
            () => {
              dialog.close();
              void api("ui.extensions.open", { id: info.id }).catch(error);
            };
        } catch (err) {
          if (dialog.open && review.isConnected) error(err);
        }
      };
    } catch (err) {
      error(err);
    } finally {
      busy = false;
    }
  });
}
