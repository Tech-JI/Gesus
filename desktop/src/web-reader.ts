import type { Preferences } from "./types";
import { tr } from "./addons";
import { icon, escapeHTML as esc } from "./icons";

type Reader = Preferences["web_reader"];
const controls = [
  ["brightness", "亮度", "Brightness", 75, 120, 100],
  ["contrast", "对比度", "Contrast", 75, 125, 100],
  ["sepia", "暖色", "Warmth", 0, 60, 0],
] as const;
export function readerSettings(expand: boolean) {
  return `<section id="web-reader">
  <h2>${tr("网页深色", "Dark web pages")}</h2>
  <label class="browser-setting"><span>${tr("为浅色网页调整配色", "Adapt light web pages")}</span>
  <select id="reader-mode"><option value="auto">${tr("跟随浏览器", "Match browser")}</option><option value="always">${tr("始终开启", "Always on")}</option><option value="off">${tr("关闭", "Off")}</option></select></label>
  <details id="reader-detail" ${expand ? "open" : ""}>
  <summary>${icon("moon")}${tr("调整深色与网站例外", "Adjust colours & site rules")}${icon("chevron")}</summary>
  <p class="micro">${tr("采用 Dark Reader 动态配色。仅在普通窗口生效。交大 Canvas 使用 Canvas Plus 专用配色，jAccount 登录页和 PDF 保留原貌。", "Uses Dark Reader in regular windows. Canvas Plus handles SJTU Canvas. jAccount and PDF pages keep their own colours.")}</p>
  <label class="browser-setting"><span>${tr("跳过已有深色模式的网页", "Skip pages that are already dark")}</span><input type="checkbox" role="switch" id="reader-skip"></label>
  ${controls.map(([key, zh, en, min, max]) => `<label class="reader-control"><span>${tr(zh, en)}</span><input data-reader="${key}" type="range" min="${min}" max="${max}" step="1"><output></output></label>`).join("")}
  <button class="textbutton" id="reader-reset">${tr("恢复默认色调", "Reset colours")}</button>
  <h3>${tr("网站例外", "Site rules")}</h3>
  <p class="micro">${tr("打开网页后，从浏览器菜单单独设置该网站。关闭网页深色时暂停所有例外。", "Use the browser menu on a web page to set a site rule. Turning off dark web pages pauses all rules.")}</p>
  <div id="reader-sites"></div></details></section>`;
}

export function syncReader(r: Reader) {
  const root = document.querySelector<HTMLElement>("#web-reader");
  if (!root || root.dataset.updated === JSON.stringify(r)) return;
  root.dataset.updated = JSON.stringify(r);
  root.querySelector<HTMLSelectElement>("#reader-mode")!.value = r.mode;
  root.querySelector<HTMLInputElement>("#reader-skip")!.checked = r.skip_dark;
  for (const [key] of controls) {
    const input = root.querySelector<HTMLInputElement>(
      `[data-reader="${key}"]`,
    )!;
    input.value = String(r[key]);
    input.nextElementSibling!.textContent = input.value + "%";
  }
  const sites = root.querySelector<HTMLElement>("#reader-sites")!;
  if (sites.dataset.saved === JSON.stringify(r.sites)) return;
  sites.dataset.saved = JSON.stringify(r.sites);
  sites.innerHTML =
    Object.entries(r.sites)
      .map(
        ([name, on]) =>
          `<div class="reader-rule"><span data-user-content dir="auto">${esc(name)}</span><b>${on ? tr("开启", "On") : tr("关闭", "Off")}</b><button class="iconbutton" data-clear-reader="${esc(name)}" title="${tr("恢复默认", "Use default")}" aria-label="${tr("恢复默认", "Use default")} ${esc(name)}">${icon("close")}</button></div>`,
      )
      .join("") ||
    `<p class="micro">${tr("还没有网站例外", "No site rules")}</p>`;
}

export function installReader(prefs: () => Preferences, commit: () => void) {
  const update = (data: Partial<Reader>) => {
    const p = prefs();
    p.web_reader = { ...p.web_reader, ...data };
    syncReader(p.web_reader);
    commit();
  };
  document.addEventListener("input", (event) => {
    const input = event.target;
    if (input instanceof HTMLInputElement && input.dataset.reader)
      input.nextElementSibling!.textContent = input.value + "%";
  });
  document.addEventListener("change", (event) => {
    const input = event.target;
    if (input instanceof HTMLSelectElement && input.id === "reader-mode")
      update({ mode: input.value as Reader["mode"] });
    if (!(input instanceof HTMLInputElement)) return;
    if (input.id === "reader-skip") update({ skip_dark: input.checked });
    if (
      input.dataset.reader &&
      controls.some(([key]) => key === input.dataset.reader)
    )
      update({ [input.dataset.reader]: input.valueAsNumber });
  });
  document.addEventListener("click", (event) => {
    const btn = (event.target as Element).closest<HTMLButtonElement>(
      "#reader-reset,[data-clear-reader]",
    );
    if (!btn) return;
    if (btn.id === "reader-reset")
      update(
        Object.fromEntries(controls.map(([key, , , , , base]) => [key, base])),
      );
    else if (btn.dataset.clearReader) {
      const sites = { ...prefs().web_reader.sites };
      delete sites[btn.dataset.clearReader];
      update({ sites });
    }
  });
}

export function readerHost(url: string) {
  try {
    const u = new URL(url);
    if (
      !["https:", "http:"].includes(u.protocol) ||
      u.username ||
      u.password ||
      ["oc.sjtu.edu.cn", "jaccount.sjtu.edu.cn", "gesus.localhost"].includes(
        u.hostname.replace(/\.$/, ""),
      ) ||
      u.pathname.toLowerCase().endsWith(".pdf")
    )
      return "";
    return u.hostname.replace(/\.$/, "");
  } catch {
    return "";
  }
}
export function readerItem(p: Preferences, url: string) {
  const host = readerHost(url);
  if (!host) return "";
  const r = p.web_reader;
  const settings = tr("网页深色设置", "Dark page settings");
  if (r.mode === "off")
    return `<button class="menu-item" data-cmd="reader-settings">${icon("moon")}<span>${settings}</span></button>`;
  const enabled = Object.hasOwn(r.sites, host)
    ? r.sites[host]
    : r.mode === "always" || document.documentElement.dataset.theme === "dark";
  const label = enabled
    ? tr("此网站停用深色", "Disable dark mode here")
    : tr("此网站启用深色", "Enable dark mode here");
  return `<div class="menu-reading">
    <button class="menu-item" data-cmd="reader-site" data-site="${esc(host)}" data-enable="${!enabled}" title="${esc(host)}">${icon(enabled ? "sun" : "moon")}<span>${label}</span></button>
    <button class="iconbutton" data-cmd="reader-settings" title="${settings}" aria-label="${settings}">${icon("settings")}</button></div>`;
}
