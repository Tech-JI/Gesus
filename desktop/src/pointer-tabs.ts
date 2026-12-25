import type { BrowserState } from "./types";
interface Point {
  x: number;
  y: number;
}
export function installPointerTabs(
  getState: () => BrowserState,
  command: (method: string, params?: unknown) => Promise<unknown>,
  finish: () => void,
) {
  let held: {
    tab: number;
    pointer: number;
    origin: Point;
    moved: boolean;
    ghost: HTMLElement | null;
  } | null = null;
  let suppressClick = 0;
  const inside = (
    x: number,
    y: number,
    r: { x: number; y: number; width: number; height: number },
  ) =>
    r.width > 0 &&
    r.height > 0 &&
    x >= r.x &&
    y >= r.y &&
    x < r.x + r.width &&
    y < r.y + r.height;
  document.addEventListener("pointerdown", (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
    if (
      !target ||
      e.button !== 0 ||
      (e.target as HTMLElement).closest("button")
    )
      return;
    e.preventDefault();
    held = {
      tab: Number(target.dataset.tab),
      pointer: e.pointerId,
      origin: { x: e.clientX, y: e.clientY },
      moved: false,
      ghost: null,
    };
    document.querySelector("#tabs")?.setPointerCapture(e.pointerId);
  });
  document.addEventListener("pointermove", (e) => {
    if (!held || held.pointer !== e.pointerId) return;
    if (
      !held.moved &&
      Math.hypot(e.clientX - held.origin.x, e.clientY - held.origin.y) < 6
    )
      return;
    if (!held.moved) {
      held.moved = true;
      document.body.classList.add("tab-pointer-drag");
      const source = document.querySelector<HTMLElement>(
        `[data-tab="${held.tab}"]`,
      );
      if (source) {
        source.classList.add("tab-drag-source");
        held.ghost = source.cloneNode(true) as HTMLElement;
        held.ghost.removeAttribute("data-tab");
        held.ghost.className = "tab-drag-ghost";
        held.ghost.style.width =
          Math.min(source.getBoundingClientRect().width, 224) + "px";
        document.body.append(held.ghost);
      }
    }
    if (held.ghost) {
      held.ghost.style.left = e.clientX + 12 + "px";
      held.ghost.style.top = e.clientY + 12 + "px";
    }
  });
  function clear() {
    if (held) {
      held.ghost?.remove();
      const tabs = document.querySelector("#tabs");
      if (tabs?.hasPointerCapture(held.pointer))
        tabs.releasePointerCapture(held.pointer);
    }
    held = null;
    document.body.classList.remove("tab-pointer-drag");
    document
      .querySelectorAll(".tab-drag-source")
      .forEach((e) => e.classList.remove("tab-drag-source"));
    finish();
  }
  document.addEventListener("pointerup", (e) => {
    if (!held || held.pointer !== e.pointerId) return;
    const drag = held,
      state = getState();
    if (!drag.moved) {
      void command("browser.tabs", { action: "activate", tab_id: drag.tab });
      clear();
      return;
    }
    suppressClick = performance.now() + 300;
    const own = state.window_id || 1;
    const windows = state.windows || [];
    const target = [...windows]
      .sort((a, b) => Number(b.id === own) - Number(a.id === own))
      .find(
        (w) =>
          w.rect &&
          w.tabbar &&
          inside(e.screenX - w.rect.x, e.screenY - w.rect.y, w.tabbar),
      );
    if (target) {
      const rect = target.rect!;
      const x = e.screenX - rect.x,
        y = e.screenY - rect.y;
      if (state.native)
        void command("browser.tabs", {
          action: "drop",
          source_tab_id: drag.tab,
          target_window_id: target.id,
          x,
          y,
        });
      else {
        const rows = [
          ...document.querySelectorAll<HTMLElement>("#tabs [data-tab]"),
        ];
        const index = rows.findIndex(
          (row) =>
            e.clientX <=
            row.getBoundingClientRect().x +
              row.getBoundingClientRect().width / 2,
        );
        const order = state.tabs
          .map((t) => t.id)
          .filter((id) => id !== drag.tab);
        order.splice(index < 0 ? order.length : index, 0, drag.tab);
        void command("browser.tabs", { action: "reorder", order });
      }
    } else if (
      state.native &&
      !state.private &&
      (e.clientX < 0 ||
        e.clientY < 0 ||
        e.clientX >= innerWidth ||
        e.clientY >= innerHeight)
    ) {
      void command("browser.tabs", {
        action: "detach",
        tab_id: drag.tab,
        x: Math.round(e.screenX - 120),
        y: Math.round(e.screenY - 20),
      });
    } else if (!state.native) {
      const rows = [
        ...document.querySelectorAll<HTMLElement>("#tabs [data-tab]"),
      ];
      const to = rows.findIndex((row) =>
        inside(e.clientX, e.clientY, row.getBoundingClientRect()),
      );
      if (to >= 0) {
        const order = state.tabs
          .map((t) => t.id)
          .filter((id) => id !== drag.tab);
        order.splice(Math.min(to, order.length), 0, drag.tab);
        void command("browser.tabs", { action: "reorder", order });
      }
    }
    clear();
  });
  document.addEventListener("pointercancel", clear);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && held) {
      suppressClick = performance.now() + 300;
      clear();
    }
  });
  document.addEventListener(
    "click",
    (e) => {
      if (
        performance.now() < suppressClick &&
        (e.target as HTMLElement).closest("[data-tab]")
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  return () => held !== null;
}
