import { escapeHTML as esc, icon } from "../../desktop/src/icons";
import { tr } from "../../desktop/src/i18n";
import { notify } from "./bridge";

// A small, explicit subset of userscript metadata. Never pass a script to
// the UI's JS engine. Imported code runs only in the selected site WebView.
type Plugin = {
  name: string;
  origin: string;
  source: string;
  enabled: boolean;
};
const key = "gesus-userscripts";
const plugins: Plugin[] = document.documentElement.hasAttribute(
  "data-incognito",
)
  ? []
  : JSON.parse(localStorage.getItem(key) || "[]");
export function parsePlugin(source: string): Plugin {
  const block =
    source.match(
      /^\/\/ ==UserScript==\r?\n([\s\S]*?)^\/\/ ==\/UserScript==/m,
    )?.[1] || "";
  const fields = (key: string) =>
    [...block.matchAll(/^\/\/\s+@(\S+)\s+(.+)$/gm)]
      .filter((x) => x[1] === key)
      .map((x) => x[2].trim());
  const [name] = fields("name");
  const matches = fields("match");
  if (
    !name ||
    name.length > 80 ||
    matches.length !== 1 ||
    !/^https:\/\/[a-z\d.-]+\.[a-z]+\/\*$/.test(matches[0]) ||
    fields("grant").some((x) => x !== "none") ||
    /@(require|include|exclude|connect|resource|run-at)\b/.test(block)
  )
    throw Error();
  const { hostname, origin } = new URL(matches[0]);
  if (["gesus.invalid", "jaccount.sjtu.edu.cn"].includes(hostname))
    throw Error();
  return { name, origin, source, enabled: false };
}
export function userScripts(origin: string) {
  return plugins.filter((p) => p.enabled && p.origin === origin);
}
function list() {
  return (
    plugins
      .map(
        ({ name, origin, enabled }, i) => `<div class="script-row">
    <span><b data-user-content>${esc(name)}</b><small>${esc(origin)}</small></span>
    <input type="checkbox" role="switch" data-script="${i}" aria-label="${esc(name)}" ${enabled ? "checked" : ""}>
    <button class="iconbutton" data-remove-script="${i}" aria-label="${tr("移除", "Remove")}">${icon("close")}</button></div>`,
      )
      .join("") ||
    `<p class="micro">${tr("还没有导入脚本。", "No installed scripts.")}</p>`
  );
}
export function pluginSettings() {
  return `<h2>${tr("站点脚本", "Site scripts")}</h2>
    <p>${tr("导入可信的 .user.js 文件。只支持单个 HTTPS 站点和 @grant none。脚本可以读取和修改该站点的页面内容，包括已登录的数据。", "Import trusted .user.js files for a single HTTPS site with @grant none. Scripts can read and modify site content, including signed-in data.")}</p>
    <label class="outlined filebutton">${tr("导入脚本", "Import script")}<input hidden type="file" id="script-file" accept=".js,text/javascript,application/javascript"></label>
    <p class="micro">${tr("导入后默认停用。开关和移除操作在刷新网页后生效。暂不兼容 Chrome CRX。", "Disabled on import. Reload pages after changes. Chrome CRX files are unsupported.")}</p>
    <div id="scripts">${list()}</div>
    <button class="textbutton" data-settings-open="addons">${tr("管理内置扩展", "Manage built-ins")}${icon("chevron")}</button>`;
}
export function bindPlugins() {
  function save() {
    localStorage.setItem(key, JSON.stringify(plugins));
    const el = document.getElementById("scripts");
    if (el) el.innerHTML = list();
  }
  document.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    const index = input.dataset.script;
    if (index !== undefined) {
      const p = plugins[+index];
      p.enabled =
        input.checked &&
        confirm(
          tr(
            "允许脚本读取和修改此站点的网页？",
            "Allow this script to read and change this site?",
          ) +
            "\n" +
            p.origin,
        );
      save();
    }
    if (input.id !== "script-file" || !input.files?.length) return;
    const file = input.files[0];
    input.value = "";
    try {
      if (file.size > 128 * 1024 || plugins.length >= 10) throw Error();
      const plugin = parsePlugin(await file.text());
      plugins.push(plugin);
      try {
        save();
      } catch {
        plugins.pop();
        throw Error();
      }
    } catch {
      notify(
        tr(
          "无法导入。检查脚本头和可用空间，每份 ≤128 KiB，最多 10 份。",
          "Check metadata and storage. Limit 128 KiB each, 10 scripts.",
        ),
      );
    }
  });
  document.addEventListener("click", (e) => {
    const index = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-remove-script]",
    )?.dataset.removeScript;
    if (
      index !== undefined &&
      confirm(tr("移除此脚本？", "Remove this script?"))
    ) {
      plugins.splice(+index, 1);
      save();
    }
  });
}
