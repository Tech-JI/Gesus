import assert from "node:assert/strict";
import test from "node:test";
import { panelSize, positionPanel } from "../src/popup-layout.ts";

const state = {
  prefs: { font_size: 20 },
  tabs: Array(10).fill({}),
  downloads: Array(4).fill({}),
};
const screen = { width: 720, height: 480 };
test("panels stay on screen, clear their anchor and use integer CEF coordinates", () => {
  for (const [edge, left, top] of [
    ["left", 48.25, 401.25],
    ["right", 640.75, 48.75],
    ["top", 653.5, 46.5],
    ["bottom", 20.25, 439.75],
  ]) {
    const anchor = { left, top, right: left + 32, bottom: top + 32 };
    for (const kind of [
      "menu",
      "tabs",
      "tab",
      "downloads",
      "download-notice",
      "account",
      "bookmark",
      "find",
      "addons",
      "extensions",
    ]) {
      const rect = positionPanel(
        panelSize(kind, state),
        screen,
        anchor,
        edge,
        kind.startsWith("tab"),
      );
      const { x, y, width, height } = rect;
      assert(Object.values(rect).every(Number.isInteger), kind);
      assert(
        x >= 8 &&
          y >= 44 &&
          x + width <= screen.width - 8 &&
          y + height <= screen.height - 8,
        kind,
      );
      assert(width >= 240 && height >= 62, kind);
      assert(
        x >= anchor.right ||
          x + width <= left ||
          y >= anchor.bottom ||
          y + height <= top,
        kind,
      );
    }
  }
});
test("a new restore command gets a full row and private tab menus need one less", () => {
  const base = panelSize("tab", state).height;
  assert.equal(
    panelSize("tab", { ...state, recently_closed: ["gc://home"] }).height,
    base + 36,
  );
  assert.equal(panelSize("tab", { ...state, private: true }).height, base - 36);
});
