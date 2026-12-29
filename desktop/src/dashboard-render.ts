import { locale, localize } from "./i18n";

const markup = new WeakMap<Element, string>();
const inputs = new WeakMap<Element, string>();

// Use the original markup, since localization, form values and scroll positions
// can change the DOM without any change to the widget's data.
export function paintWidget(body: Element, html: string) {
  const key = locale() + html;
  if (markup.get(body) === key) return false;
  markup.set(body, key);
  const top = body.scrollTop;
  const scrollers = [
    ...body.querySelectorAll<HTMLElement>(
      ".credit-groups,.study-list,.activity-list,.bc-task-list",
    ),
  ].map((el) => el.scrollTop);
  body.innerHTML = html;
  localize(body as HTMLElement);
  body.scrollTop = top;
  body
    .querySelectorAll<HTMLElement>(
      ".credit-groups,.study-list,.activity-list,.bc-task-list",
    )
    .forEach((el, i) => {
      if (scrollers[i]) el.scrollTop = scrollers[i];
    });
  return true;
}

// Layout changes affect positions and controls. Keep the mounted cards, the
// animated drawing and the contents of unrelated editors in place.
function arrange(root: HTMLElement, html: string) {
  const next = document.createElement("div");
  next.innerHTML = html;
  localize(next);
  const grid = root.querySelector<HTMLElement>(".widget-grid");
  if (!grid) {
    root.replaceChildren(...next.childNodes);
    return;
  }
  const fresh = next.querySelector<HTMLElement>(".widget-grid")!;
  root
    .querySelector(".hero > div")!
    .replaceWith(next.querySelector(".hero > div")!);
  root.querySelector(".edit-notice")?.remove();
  root.querySelector(".empty-large")?.remove();
  const notice = next.querySelector(".edit-notice");
  if (notice) grid.before(notice);
  const empty = next.querySelector(".empty-large");
  if (empty) grid.after(empty);
  grid.className = fresh.className;
  const nodes = new Map(
    [...grid.querySelectorAll<HTMLElement>(":scope > [data-widget]")].map(
      (w) => [w.dataset.widget, w],
    ),
  );
  for (const [index, shell] of [
    ...fresh.querySelectorAll<HTMLElement>(":scope > [data-widget]"),
  ].entries()) {
    const node = nodes.get(shell.dataset.widget);
    if (node) {
      nodes.delete(shell.dataset.widget);
      node.style.cssText = shell.style.cssText;
      node.dataset.width = shell.dataset.width;
      node
        .querySelector(".widget-head")!
        .replaceWith(shell.querySelector(".widget-head")!);
      node
        .querySelector(".task-divider")
        ?.setAttribute(
          "aria-valuenow",
          shell.style.getPropertyValue("--split").replace("%", ""),
        );
    }
    const before = grid.children[index] ?? null;
    if (node && node === before) continue;
    if (node && grid.moveBefore) grid.moveBefore(node, before);
    else grid.insertBefore(node ?? shell, before);
  }
  for (const node of nodes.values()) node.remove();
}

export function updateDashboard(
  content: HTMLElement,
  layout: unknown,
  buildLayout: () => string,
  dependencies: (id: string) => unknown,
  renderWidget: (id: string) => string,
) {
  let root = content.querySelector<HTMLElement>(":scope > .home-content");
  if (!root) {
    root = document.createElement("div");
    root.className = "home-content";
    content.replaceChildren(root);
  }
  const layoutKey = JSON.stringify([locale(), layout]);
  if (inputs.get(root) !== layoutKey) {
    arrange(root, buildLayout());
    inputs.set(root, layoutKey);
  }
  for (const card of root.querySelectorAll<HTMLElement>(
    ".widget-grid > [data-widget]",
  )) {
    updateWidget(card, dependencies, renderWidget);
  }
}

export function updateWidget(
  card: HTMLElement,
  dependencies: (id: string) => unknown,
  renderWidget: (id: string) => string,
) {
  const id = card.dataset.widget!;
  const key = JSON.stringify([locale(), dependencies(id)]);
  if (inputs.get(card) === key) return;
  const body = card.querySelector<HTMLElement>(".widget-body")!;
  paintWidget(body, renderWidget(id));
  inputs.set(card, key);
}
