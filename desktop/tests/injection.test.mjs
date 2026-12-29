import test from "node:test";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";

async function injection(name, globals = {}) {
  const code = await readFile(
    new URL("../../crates/desktop/src/" + name, import.meta.url),
    "utf8",
  );
  // Match the parentheses used when composing JS in the CEF host.
  return runInNewContext(`(${code})`, globals, { filename: name });
}
test("Injected page functions remain valid expressions after formatting", async () => {
  for (const file of [
    "canvas/canvas",
    "canvas/first-view",
    "canvas/dashboard",
    "canvas/grades",
    "reader",
    "booking/booking",
    "booking/page",
    "booking/library",
    "media/media",
    "media/frames",
    "quick-login",
    "status",
  ]) {
    assert.equal(
      typeof (await injection("addons/" + file + ".js")),
      "function",
    );
  }
});
test("Resolve a clicked image under controls without using a different page's query", async () => {
  const preview = {
    getBoundingClientRect: () => ({
      left: 1,
      right: 300,
      top: 2,
      bottom: 100,
      width: 299,
      height: 98,
    }),
    naturalWidth: 1000,
    currentSrc: "https://example.org/full.jpg",
    checkVisibility: () => true,
  };
  const document = { elementsFromPoint: () => [], images: [preview] };
  const location = {
    hostname: "www.bing.com",
    pathname: "/images/search",
    search: "?murl=https://example.org/original.jpg",
  };
  const hit = await injection("image_hit.js", {
    document,
    location,
    URLSearchParams,
  });
  assert.equal(hit(20, 30), preview.currentSrc);
  assert.equal(hit(20, 230), "https://example.org/original.jpg");
  location.hostname = "example.org";
  assert.equal(hit(20, 230), "");
  preview.currentSrc = "file:///local";
  assert.equal(hit(20, 30), "");
});
