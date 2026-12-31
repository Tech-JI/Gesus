import { tr } from "../../desktop/src/i18n";
import { icon } from "../../desktop/src/icons";

const sizeKey = "gesus-shortcut-size";
const defaultSize = 100;
const minSize = 75;
const maxSize = 150;
const step = 5;

function applySize(percent: number) {
  document.documentElement.style.setProperty(
    "--shortcut-scale",
    String(percent / 100),
  );
}

function refreshShortcuts() {
  const card = document.querySelector<HTMLElement>(
    '.home-content [data-widget="links"]',
  );
  const row = card?.querySelector<HTMLElement>(".shortcut-row");
  if (!card || !row) return;
  // In layout editing mode the renderer replaces the heading with its own
  // controls. Leave them in place and make all shortcuts visible there.
  const edit = card.querySelector<HTMLButtonElement>(
    '.widget-head > [data-action="edit-shortcuts"]',
  );
  if (!edit) return;
  edit.setAttribute("aria-label", tr("自定义入口", "Edit shortcuts"));
  edit.textContent = tr("编辑", "Edit");
  let toggle = card.querySelector<HTMLButtonElement>(".phone-show-all");
  if (row.childElementCount <= 8) {
    toggle?.remove();
    delete row.dataset.expanded;
    return;
  }
  if (!toggle) {
    toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "phone-show-all textbutton";
    edit.before(toggle);
  }
  row.id = "phone-shortcuts";
  toggle.setAttribute("aria-controls", row.id);
  const setExpanded = (expanded: boolean) => {
    row.dataset.expanded = String(expanded);
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.textContent = expanded ? tr("收起", "Less") : tr("全部", "Show all");
  };
  setExpanded(row.dataset.expanded === "true");
  toggle.onclick = () => setExpanded(row.dataset.expanded !== "true");
}

// Size is local to this phone, independent of the list of selected shortcuts.
// The picker uses the same SVGs and size as home, so it doubles as a preview.
function addSizeControl(dialog: HTMLElement) {
  const grid = dialog.querySelector(".shortcut-options");
  if (!grid || dialog.querySelector("#shortcut-size")) return;
  const controls = document.createElement("div");
  controls.className = "shortcut-size-controls";
  controls.innerHTML = `<div>
    <label for="shortcut-size">${tr("图标大小", "Icon size")}</label>
    <output for="shortcut-size"></output>
    <button type="button" class="textbutton">${tr("重置大小", "Reset size")}</button>
  </div>
  <div>
    <button type="button" aria-label="${tr("缩小图标", "Smaller icons")}">${icon("minus")}</button>
    <input type="range" id="shortcut-size" min="${minSize}" max="${maxSize}" step="${step}">
    <button type="button" aria-label="${tr("放大图标", "Larger icons")}">${icon("plus")}</button>
  </div>`;
  const slider = controls.querySelector("input")!;
  const output = controls.querySelector("output")!;
  const [reset, smaller, larger] = controls.querySelectorAll("button");
  const render = (value: number) => {
    slider.valueAsNumber = value;
    slider.setAttribute("aria-valuetext", value + "%");
    slider.style.setProperty(
      "--fill",
      ((value - minSize) / (maxSize - minSize)) * 100 + "%",
    );
    output.value = value + "%";
    smaller.disabled = value === minSize;
    larger.disabled = value === maxSize;
    reset.disabled = value === defaultSize;
  };
  const change = (value: number) => {
    render(value);
    applySize(value);
    localStorage.setItem(sizeKey, String(value));
  };
  slider.oninput = () => change(slider.valueAsNumber);
  smaller.onclick = () => change(slider.valueAsNumber - step);
  larger.onclick = () => change(slider.valueAsNumber + step);
  reset.onclick = () => change(defaultSize);
  render(savedSize());
  grid.before(controls);
}

function savedSize() {
  const size = Number(localStorage.getItem(sizeKey));
  return size >= minSize && size <= maxSize && size % step === 0
    ? size
    : defaultSize;
}

export function installHome() {
  applySize(savedSize());
  // The shared dashboard updates the heading and shortcut row independently.
  // Observe only new renderer fragments, never our own text or toggle.
  const content = document.getElementById("content");
  const dialog = document.getElementById("dialog-body");
  if (content) {
    const observer = new MutationObserver((mutations) => {
      for (const { addedNodes } of mutations) {
        for (const node of addedNodes) {
          if (
            node instanceof HTMLElement &&
            node.matches(
              '[data-widget="links"] > .widget-head, .shortcut-row, [data-widget="links"], .widget-grid, .home-content',
            )
          )
            return refreshShortcuts();
        }
      }
    });
    observer.observe(content, { childList: true, subtree: true });
  }
  if (dialog) {
    const observer = new MutationObserver(() => addSizeControl(dialog));
    observer.observe(dialog, { childList: true });
  }
  refreshShortcuts();
}
