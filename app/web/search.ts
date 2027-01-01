import { t, tr } from "../../desktop/src/i18n";
import { icon } from "../../desktop/src/icons";
import { shortcutIcon, shortcuts } from "../../desktop/src/shortcuts";

export function installSearch(quickLinks: () => string[]) {
  const input = document.querySelector<HTMLInputElement>("#address")!;
  const form = input.form!;
  const clear = document.createElement("button");
  const cancel = document.createElement("button");
  clear.id = "search-clear";
  cancel.id = "search-cancel";
  for (const button of [clear, cancel]) {
    button.type = "button";
    button.innerHTML = icon("close");
    // Keep the WebView's IME connection alive until the tap is resolved.
    button.addEventListener("mousedown", (event) => event.preventDefault());
  }
  form.append(clear);
  form.after(cancel);
  clear.onclick = () => {
    input.value = "";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  };
  cancel.onclick = () => input.blur();

  const sheet = document.createElement("section");
  sheet.id = "phone-search-sheet";
  document.body.append(sheet);
  sheet.addEventListener("mousedown", (event) => event.preventDefault());
  sheet.onclick = (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      "button",
    );
    if (!button) return input.blur();
    // The same address handler validates, loads and dismisses the keyboard.
    input.value = button.value;
    form.requestSubmit();
  };
  input.addEventListener("focus", () => {
    clear.setAttribute("aria-label", tr("清空输入", "Clear text"));
    cancel.setAttribute("aria-label", tr("取消搜索", "Cancel search"));
    if (document.documentElement.hasAttribute("data-incognito")) {
      sheet.innerHTML = `<p>${icon("shield")}${tr("隐私浏览", "Private browsing")}</p>`;
      return;
    }
    const links = quickLinks()
      .map((key) => shortcuts.find((s) => s.id === key))
      .filter((s) => s !== undefined)
      .slice(0, 4)
      .map(({ id, label, url }) => {
        return `<button type="button" value="${url}">
        ${shortcutIcon(id)}<span>${t(label)}<small>${new URL(url).hostname}</small></span>
        ${icon("chevron")}
      </button>`;
      });
    sheet.innerHTML = links.length
      ? `<h2>${tr("快捷访问", "Quick access")}</h2>${links.join("")}`
      : "";
  });
}
