import type { BrowserState, Edge } from "./types";

type Rect = Pick<DOMRectReadOnly, "left" | "top" | "right" | "bottom">;
type Size = { width: number; height: number };

export function panelSize(kind: string, state: BrowserState): Size {
  switch (kind) {
    case "menu":
      return {
        width: 312 + Math.max(0, state.prefs.font_size - 16) * 18,
        height: state.private
          ? 348
          : 446 +
            (state.tabs.some(
              (t) => t.id === state.active && /^https?:/.test(t.url),
            )
              ? 36
              : 0),
      };
    case "tab": {
      const rows =
        8 - Number(!!state.private) + Number(!!state.recently_closed?.length);
      return { width: 300, height: 36 * rows + 27 };
    }
    case "tabs":
      return {
        width: 420,
        height: Math.min(430, 140 + 60 * state.tabs.length),
      };
    case "account":
      return {
        width: 344,
        height: 360 + Math.max(0, state.prefs.font_size - 16) * 12,
      };
    case "bookmark":
      return { width: 370, height: 320 };
    case "find":
      return { width: 430, height: 62 };
    case "download-notice":
      return { width: 360, height: 72 };
    case "downloads":
      return {
        width: 400,
        height: state.downloads.length
          ? Math.min(
              452,
              59 +
                state.downloads.length * 120 +
                Math.max(0, state.prefs.font_size - 16) * 12,
            )
          : 224,
      };
    case "extensions": {
      const p = state.prefs;
      const enabled = [
        p.canvas_plus,
        p.booking_plus,
        p.project_plus,
        p.media_tools,
        p.quick_login,
      ].filter(Boolean).length;
      const web = state.tabs.some(
        (t) => t.id === state.active && /^https?:/.test(t.url),
      );
      return {
        width: 356,
        height:
          118 +
          (state.native ? (web ? 108 : 72) : 0) +
          Math.max(1, enabled) * 56,
      };
    }
    case "addons":
      return { width: 428, height: 604 };
    default:
      return { width: 340, height: 400 };
  }
}

// CEF uses integer DIPs.
export function positionPanel(
  size: Size,
  viewport: Size,
  anchor?: Rect,
  edge: Edge = "top",
  alignStart = false,
) {
  const margin = 8,
    gap = 6;
  const clamp = (v: number, min: number, max: number) =>
    Math.round(Math.max(min, Math.min(max, v)));
  const side = edge === "left" || edge === "right";
  const minY = 44; // leave the title bar accessible
  const right = viewport.width - margin,
    bottom = viewport.height - margin;
  let width = Math.min(size.width, right - margin);
  let height = Math.min(size.height, bottom - minY);
  let x, y;
  if (!anchor) {
    x = right - width;
    y = 90;
  } else if (side) {
    const room = edge === "left" ? right - anchor.right : anchor.left - margin;
    width = Math.min(width, Math.floor(room - gap));
    x = edge === "left" ? anchor.right + gap : anchor.left - gap - width;
    y = anchor.top;
  } else {
    const above = anchor.top - gap - minY;
    const below = bottom - anchor.bottom - gap;
    const up =
      edge === "bottom" ? above >= below : below < height && above > below;
    height = Math.min(height, Math.floor(up ? above : below));
    x = alignStart ? anchor.left : anchor.right - width;
    y = up ? anchor.top - gap - height : anchor.bottom + gap;
  }
  return {
    x: clamp(x, margin, right - width),
    y: clamp(y, minY, bottom - height),
    width,
    height,
  };
}
