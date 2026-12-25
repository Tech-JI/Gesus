import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTabDrag, legacyTabMarker } from "../src/tab-drag.ts";
test("tab drag validates browser session and IDs rather than accepting an address", () => {
  const payload = { tab: 7, window: 2, session: "own-browser" };
  assert.deepEqual(
    parseTabDrag(JSON.stringify(payload), "own-browser"),
    payload,
  );
  assert.deepEqual(
    parseTabDrag("GesusTab\n" + JSON.stringify(payload), "own-browser"),
    payload,
  );
  for (const invalid of [
    "tab:1",
    "http://tab:1/",
    JSON.stringify({ ...payload, tab: -1 }),
    JSON.stringify({ ...payload, window: 1.5 }),
    JSON.stringify({ ...payload, session: "foreign-browser" }),
  ])
    assert.equal(parseTabDrag(invalid, "own-browser"), null);
  assert(legacyTabMarker("tab:1"));
  assert(!legacyTabMarker("https://example.com"));
});
