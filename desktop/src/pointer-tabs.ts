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
    point: Point;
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
  const strip = document.querySelector<HTMLElement>("#tabs")!;
  let animation = 0;
  let marker: HTMLElement | undefined;
  const vertical = () => strip.getAttribute("aria-orientation") === "vertical";
  function slot(point: Point, source: number) {
    const rows = Array.from(
      strip.querySelectorAll<HTMLElement>("[data-tab]"),
    ).filter((row) => Number(row.dataset.tab) !== source);
    const alongY = vertical();
    const before = rows.findIndex((row) => {
      const rect = row.getBoundingClientRect();
      return alongY
        ? point.y <= rect.y + rect.height / 2
        : point.x <= rect.x + rect.width / 2;
    });
    const tentative = before < 0 ? rows.length : before;
    const pinned = rows.filter((row) =>
      row.classList.contains("pinned"),
    ).length;
    const index = strip
      .querySelector(".tab-drag-source")
      ?.classList.contains("pinned")
      ? Math.min(pinned, tentative)
      : Math.max(pinned, tentative);
    return { rows, index };
  }
  function paint() {
    animation = 0;
    if (!held?.moved) return;
    const { point, ghost } = held;
    if (ghost)
      ghost.style.transform =
        "translate3d(" + (point.x + 12) + "px," + (point.y + 12) + "px,0)";
    if (marker) delete marker.dataset.insert;
    marker = undefined;
    const rect = strip.getBoundingClientRect();
    if (!inside(point.x, point.y, rect)) return;
    const alongY = vertical();
    const offset = alongY ? point.y - rect.top : point.x - rect.left;
    const remaining = (alongY ? rect.height : rect.width) - offset;
    const delta =
      offset < 36
        ? -Math.ceil((36 - offset) / 3)
        : remaining < 44
          ? Math.ceil((44 - remaining) / 4)
          : 0;
    if (delta) {
      const prop = alongY ? "scrollTop" : "scrollLeft";
      const start = strip[prop];
      strip[prop] += delta;
      if (strip[prop] !== start) animation = requestAnimationFrame(paint);
    }
    const { rows, index } = slot(point, held.tab);
    marker = rows[index] ?? rows.at(-1);
    if (marker)
      marker.dataset.insert = index === rows.length ? "after" : "before";
  }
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
      point: { x: e.clientX, y: e.clientY },
      moved: false,
      ghost: null,
    };
    strip.setPointerCapture(e.pointerId);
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
        held.ghost.setAttribute("aria-hidden", "true");
        held.ghost.className = "tab-drag-ghost";
        held.ghost.style.width =
          Math.min(source.getBoundingClientRect().width, 224) + "px";
        document.body.append(held.ghost);
      }
    }
    held.point = { x: e.clientX, y: e.clientY };
    if (!animation) animation = requestAnimationFrame(paint);
  });
  function clear() {
    if (!held) return;
    cancelAnimationFrame(animation);
    animation = 0;
    if (marker) delete marker.dataset.insert;
    marker = undefined;
    held.ghost?.remove();
    if (strip.hasPointerCapture(held.pointer))
      strip.releasePointerCapture(held.pointer);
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
    if (state.native && target && target.id !== own) {
      void command("browser.tabs", {
        action: "drop",
        source_tab_id: drag.tab,
        target_window_id: target.id,
        x: e.screenX - target.rect!.x,
        y: e.screenY - target.rect!.y,
      });
    } else if (inside(e.clientX, e.clientY, strip.getBoundingClientRect())) {
      const { rows, index } = slot({ x: e.clientX, y: e.clientY }, drag.tab);
      if (state.native)
        void command("browser.tabs", {
          action: "move",
          source_tab_id: drag.tab,
          index,
        });
      else {
        const order = rows.map((row) => Number(row.dataset.tab));
        order.splice(index, 0, drag.tab);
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
