import test from "node:test";
import assert from "node:assert/strict";
import { defaults, reorder, sanitizeLayout } from "../src/model.ts";
test("layout reorder preserves disabled widgets and identity", () => {
  const w = [
    { id: "notes", width: 1, enabled: true },
    { id: "todos", width: 1, enabled: false },
    { id: "calendar", width: 2, enabled: true },
  ];
  assert.deepEqual(
    reorder(w, "calendar", "notes").map((w) => w.id),
    ["calendar", "notes", "todos"],
  );
  assert.deepEqual(
    w.map((w) => w.id),
    ["notes", "todos", "calendar"],
  );
  assert.equal(reorder(w, "missing", "notes"), w);
});
test("layout import filters duplicates, unknown components and invalid edges", () => {
  const v = sanitizeLayout({
    theme: "bad",
    sidebar: { edge: "ceiling" },
    widgets: [
      { id: "notes", width: 99 },
      { id: "notes" },
      { id: "<script>" },
      { id: "focus", width: 0, enabled: false },
    ],
  });
  assert.equal(v.theme, "system");
  assert.equal(v.sidebar.edge, "left");
  assert.equal(v.widgets.length, 2);
  assert.equal(v.widgets[0].width, 3);
  assert.equal(v.widgets[1].enabled, false);
});
test("font sizes survive layout import without overriding older layouts", () => {
  assert.equal(defaults().font_size, 16);
  assert.equal(sanitizeLayout({}).font_size, undefined);
  assert.equal(sanitizeLayout({ font_size: 18 }).font_size, 18);
  assert.equal(sanitizeLayout({ font_size: 80 }).font_size, 20);
  assert.equal(sanitizeLayout({ font_size: -5 }).font_size, 14);
});
test("advanced control defaults off and exports never include private notes", () => {
  assert.equal(defaults().mcp_enabled, false);
  assert.equal("notes" in sanitizeLayout({ notes: "private text" }), false);
});
test("widget limits survive import and unavailable widgets stay out", () => {
  const { widgets } = sanitizeLayout({
    widgets: [
      { id: "focus", width: 3, height: 20 },
      { id: "search", width: 1.6, height: -1 },
      { id: "card" },
      { id: "unknown-widget" },
      { id: "schedule" },
      { id: "constructor" },
    ],
  });
  assert.deepEqual(
    widgets.map((w) => [w.id, w.width, w.height]),
    [
      ["focus", 2, 6],
      ["search", 2, 2],
      ["card", 1, 3],
      ["schedule", 1, 5],
    ],
  );
  assert.deepEqual(sanitizeLayout({ widgets: [] }).widgets, []);
  assert.equal(sanitizeLayout({}).sidebar.visible, false);
});

import { pack, position } from "../src/layout.ts";
test("drag into an empty track snaps up and survives layout transfer", () => {
  const initial = ["notes", "todos"].map((id) => ({
    id,
    width: 1,
    height: 4,
    enabled: true,
  }));
  const moved = position(initial, "todos", 5, 4);
  const saved = sanitizeLayout({ widgets: moved }).widgets;
  assert.deepEqual(pack(saved).get("todos"), { x: 5, y: 1, span: 2, rows: 4 });
  assert.equal(
    pack([
      ...saved,
      { id: "reading", column: 5, width: 1, height: 4, enabled: true },
    ]).get("reading").y,
    5,
  );
});
test("split ratio and large panel position stay in bounds", () => {
  const [task] = sanitizeLayout({
    widgets: [{ id: "assignments", width: 2, column: 900, split: 98 }],
  }).widgets;
  assert.equal(pack([task]).get("assignments").x, 4);
  assert.equal(task.split, 52);
});

test("campus card and mail survive layout import with separate sizing and visibility", () => {
  const { widgets } = sanitizeLayout({
    widgets: [
      { id: "card", width: 3, height: 99 },
      { id: "mail", width: 1, height: 1, enabled: false },
      { id: "mail", width: 2 },
    ],
  });
  assert.deepEqual(widgets, [
    { id: "card", width: 2, height: 7, enabled: true },
    { id: "mail", width: 1, height: 2, enabled: false },
  ]);
});
