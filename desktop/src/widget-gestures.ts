import { t } from "./i18n";
import { icon } from "./icons";
import { sizeWidget } from "./model";
import { pack, position, span } from "./layout";
import type { Widget } from "./types";
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
type Motion = { id: string; box: DOMRect; vx: number; vy: number };
export function installWidgetGestures(
  root: HTMLElement,
  widgets: () => Widget[],
  commit: (items: Widget[], motion?: Motion) => void,
) {
  let busy = false;
  const storeSplit = (split: number) => {
    commit(
      widgets().map((w) => (w.id === "assignments" ? { ...w, split } : w)),
    );
    root
      .querySelector<HTMLElement>(".task-divider")
      ?.focus({ preventScroll: true });
  };
  root.addEventListener("keydown", (e) => {
    const el = e.target as HTMLElement;
    if (!el.matches(".task-divider")) return;
    const n = Number(el.getAttribute("aria-valuenow"));
    const ratio: Record<string, number> = {
      ArrowLeft: n - 2,
      ArrowRight: n + 2,
      Home: 16,
      End: 52,
      Enter: 24,
    };
    if (Object.hasOwn(ratio, e.key)) {
      e.preventDefault();
      storeSplit(clamp(ratio[e.key], 16, 52));
    }
  });
  root.addEventListener("dblclick", (e) => {
    if ((e.target as HTMLElement).closest(".task-divider")) storeSplit(24);
  });
  root.addEventListener("pointerdown", (event) => {
    if (busy || event.button !== 0 || !event.isPrimary) return;
    const el = event.target as HTMLElement;
    const card = el.closest<HTMLElement>("[data-widget]")!;
    if (
      !card ||
      el.closest("input,textarea,select,a,button:not(.drag-handle),summary")
    )
      return;
    const item = widgets().find((w) => w.id === card.dataset.widget);
    if (!item) return;
    const edge = el.dataset.resize,
      handle = el.closest(".drag-handle"),
      divider = el.closest<HTMLElement>(".task-divider"),
      header = el.closest(".widget-head,.bc-header");
    const capture = divider ?? card;
    const initialPane = divider
      ? divider.getBoundingClientRect().left -
        divider.parentElement!.getBoundingClientRect().left
      : 0;
    const start = sizeWidget(item),
      grid = card.parentElement!,
      box = card.getBoundingClientRect();
    const zoom = grid.getBoundingClientRect().width / grid.offsetWidth;
    const unit = (grid.getBoundingClientRect().width + 12 * zoom) / 6;
    const desktop = grid.clientWidth >= 700;
    const controller = new AbortController(),
      { signal } = controller;
    const was = pack(widgets()).get(start.id)!;
    let active = false,
      frame = 0,
      preview: HTMLElement | undefined,
      dropZone: HTMLElement | undefined,
      removing = false;
    let x = event.clientX,
      y = event.clientY,
      vx = 0,
      vy = 0,
      last = event.timeStamp;
    let next = widgets(),
      split = start.split || 24;
    let timer = 0;
    const drag = !edge && !divider;
    busy = true;
    function paint(items: Widget[]) {
      const cells = pack(items);
      for (const node of grid.querySelectorAll<HTMLElement>("[data-widget]")) {
        const c = cells.get(node.dataset.widget!);
        if (!c) continue;
        node.style.setProperty("--col", String(c.x));
        node.style.setProperty("--row", String(c.y));
        node.style.setProperty("--rows", String(c.rows));
        node.dataset.width = String(c.span === 6 ? 3 : c.span === 3 ? 2 : 1);
      }
    }
    function project() {
      const bounds = grid.getBoundingClientRect(),
        cb = root.getBoundingClientRect();
      const left = clamp(
        box.left + x - event.clientX,
        bounds.left,
        bounds.right - box.width,
      );
      const top = clamp(
        box.top + y - event.clientY,
        cb.top - box.height / 2,
        cb.bottom - 18,
      );
      // Preserve the press point even when the scroll container moves.
      card.style.transform = `translate3d(${(left - box.left) / zoom}px,${(top - box.top + root.scrollTop * zoom - initialScroll) / zoom}px,0)`;
      if (dropZone) {
        dropZone.style.left = cb.left + cb.width / 2 + "px";
        dropZone.style.top = cb.bottom - 16 + "px";
      }
      const target = document.elementFromPoint(x, y);
      if (dropZone && preview) {
        const over = target === dropZone;
        if (over !== removing) {
          removing = over;
          preview.hidden = over;
          dropZone.classList.toggle("active", over);
          dropZone.lastElementChild!.textContent = t(
            over ? "松开移除组件" : "拖到这里移除",
          );
        }
        if (over) return;
      }
      const hit = target?.closest<HTMLElement>("[data-widget]");
      const col = clamp(
        Math.round((left - bounds.left) / unit) + 1,
        1,
        7 - was.span,
      );
      const row = Math.max(1, Math.round((top - bounds.top) / (60 * zoom)) + 1);
      if (!desktop && !hit) {
        next = widgets();
        return;
      }
      next = position(widgets(), item!.id, col, row, hit?.dataset.widget);
      const cell = pack(next).get(item!.id)!;
      const rect = hit?.getBoundingClientRect();
      if (preview) {
        const destX = desktop ? bounds.left + (cell.x - 1) * unit : bounds.left;
        const destY = desktop
          ? bounds.top + (cell.y - 1) * 60 * zoom
          : (rect?.top ?? box.top);
        preview.style.transform = `translate3d(${destX}px,${destY}px,0)`;
      }
    }
    const initialScroll = root.scrollTop * zoom;
    function tick() {
      if (!card.isConnected) return finish(false);
      const bounds = root.getBoundingClientRect();
      const dy =
        y < bounds.top + 44
          ? -Math.min(20, (bounds.top + 44 - y) * 0.35)
          : y > bounds.bottom - 44
            ? Math.min(20, (y - bounds.bottom + 44) * 0.35)
            : 0;
      project();
      if (dy && !removing) root.scrollBy(0, dy);
      frame = requestAnimationFrame(tick);
    }
    function begin() {
      if (!card.isConnected) return finish(false);
      active = true;
      clearTimeout(timer);
      capture.setPointerCapture(event.pointerId);
      card.classList.add(drag ? "dragging" : "resizing");
      if (divider) divider.classList.add("adjusting");
      if (drag) {
        preview = document.createElement("div");
        preview.className = "widget-placement";
        Object.assign(preview.style, {
          width: box.width + "px",
          height: box.height + "px",
        });
        dropZone = document.createElement("div");
        dropZone.className = "widget-drop-zone";
        dropZone.innerHTML = `${icon("trash")}<span>${t("拖到这里移除")}</span>`;
        document.body.append(preview, dropZone);
        tick();
      }
    }
    function finish(apply: boolean) {
      clearTimeout(timer);
      controller.abort();
      cancelAnimationFrame(frame);
      busy = false;
      if (!active) return;
      const floating = card.getBoundingClientRect();
      preview?.remove();
      dropZone?.remove();
      divider?.classList.remove("adjusting");
      card.classList.remove("resizing", "dragging");
      card.style.removeProperty("transform");
      if (capture.hasPointerCapture(event.pointerId))
        capture.releasePointerCapture(event.pointerId);
      if (!card.isConnected) return;
      if (apply && removing) {
        commit(
          widgets().map((w) =>
            w.id === start.id ? { ...w, enabled: false } : w,
          ),
        );
        return;
      }
      if (!apply || (next === widgets() && !divider)) {
        paint(widgets());
        card.style.setProperty("--split", (start.split || 24) + "%");
        divider?.setAttribute("aria-valuenow", String(start.split || 24));
        return;
      }
      if (divider) {
        if (split !== (start.split || 24)) storeSplit(split);
        return;
      }
      commit(
        next,
        drag
          ? {
              id: start.id,
              box: floating,
              vx: clamp(vx * 9, -12, 12),
              vy: clamp(vy * 9, -12, 12),
            }
          : undefined,
      );
    }
    if (handle || edge || divider) {
      event.preventDefault();
      begin();
    } else timer = window.setTimeout(begin, 350);
    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== event.pointerId) return;
        const dt = Math.max(8, e.timeStamp - last);
        vx = (e.clientX - x) / dt;
        vy = (e.clientY - y) / dt;
        last = e.timeStamp;
        x = e.clientX;
        y = e.clientY;
        const dx = x - event.clientX,
          dy = y - event.clientY;
        if (!active) {
          if (Math.hypot(dx, dy) <= 6) return;
          if (!header || event.pointerType !== "mouse") return finish(false);
          begin();
        }
        if (divider) {
          const bounds = divider.parentElement!.getBoundingClientRect();
          split = clamp(
            Math.round(((initialPane + dx) / bounds.width) * 100),
            16,
            52,
          );
          card.style.setProperty("--split", split + "%");
          divider.setAttribute("aria-valuenow", String(split));
          return;
        }
        if (!edge) return;
        const fraction =
          (box.width + dx) / (grid.getBoundingClientRect().width + 12 * zoom);
        const w = sizeWidget({
          ...start,
          width:
            edge.includes("e") && desktop
              ? fraction < 0.41
                ? 1
                : fraction < 0.73
                  ? 2
                  : 3
              : start.width,
          height:
            start.height! +
            (edge.includes("s") ? Math.round(dy / zoom / 60) : 0),
        });
        if (w.column) w.column = Math.min(w.column, 7 - span(w));
        next = widgets().map((a) => (a.id === w.id ? w : a));
        paint(next);
      },
      { signal },
    );
    window.addEventListener(
      "pointerup",
      (e) => {
        if (e.pointerId !== event.pointerId) return;
        if (active && drag) {
          x = e.clientX;
          y = e.clientY;
          if (Math.hypot(x - event.clientX, y - event.clientY) < 5)
            return finish(false);
          if (e.timeStamp - last > 100) vx = vy = 0;
          project();
        }
        finish(true);
      },
      { signal },
    );
    window.addEventListener(
      "pointercancel",
      (e) => {
        if (e.pointerId === event.pointerId) finish(false);
      },
      { signal },
    );
    capture.addEventListener(
      "lostpointercapture",
      (e) => {
        if (e.pointerId === event.pointerId) finish(false);
      },
      { signal },
    );
    window.addEventListener("blur", () => finish(false), { signal });
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      },
      { signal },
    );
  });
  return () => busy;
}
