import { availableWidget, reorder, sizeWidget } from "./model.ts";
import type { Widget } from "./types";
export type Cell = { x: number; y: number; span: number; rows: number };
export const span = (w: Widget) => [0, 2, 3, 6][sizeWidget(w).width];
/** Occupied rows per track. Never float above an earlier neighbour or overlap it. */
export function pack(items: Widget[]) {
  const cells = new Map<string, Cell>();
  const heights = [1, 1, 1, 1, 1, 1];
  for (const item of items) {
    if (!item.enabled || !availableWidget(item.id)) continue;
    const w = sizeWidget(item),
      width = span(w),
      rows = w.height!;
    const fixed = w.column ? Math.min(7 - width, w.column) : 0;
    let x = 1,
      y = Infinity;
    for (let i = 1; i <= 7 - width; i++) {
      if (fixed && i !== fixed) continue;
      const top = Math.max(...heights.slice(i - 1, i - 1 + width));
      if (top < y) {
        x = i;
        y = top;
      }
    }
    cells.set(item.id, { x, y, span: width, rows });
    heights.fill(y + rows, x - 1, x - 1 + width);
  }
  return cells;
}
export function position(
  items: Widget[],
  source: string,
  column: number,
  row: number,
  target?: string,
) {
  const cells = pack(items),
    from = cells.get(source)!;
  if (target && target !== source && cells.has(target)) {
    const dest = cells.get(target)!;
    const moved = reorder(items, source, target);
    return moved.map((w) =>
      w.id === source
        ? { ...w, column: Math.min(7 - from.span, dest.x) }
        : w.id === target
          ? { ...w, column: from.span === dest.span ? from.x : 0 }
          : w,
    );
  }
  const w = items.find((x) => x.id === source)!;
  const result = items.filter((x) => x !== w);
  const i = result.findIndex((x) => {
    const cell = cells.get(x.id);
    return cell && cell.y > row;
  });
  result.splice(i < 0 ? result.length : i, 0, {
    ...w,
    column: Math.max(1, Math.min(7 - from.span, column)),
  });
  return result;
}
