import assert from "node:assert/strict";
import { checkPull } from "./pull.mjs";

// Use the production bundle with the existing offline router. The two modes
// deliberately share this test origin to catch accidental localStorage reads.
export async function checkBrowser(context, capture) {
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.clock.setFixedTime(new Date("2026-11-10T11:10:00+08:00"));
  await page.addInitScript(() => {
    const privateMode = location.search === "?private";
    const storage = localStorage;
    // Reset at fixture boundaries only. A reload must keep phone preferences.
    if (sessionStorage.getItem("fixture") !== location.search) {
      storage.clear();
      sessionStorage.setItem("fixture", location.search);
    }
    if (privateMode) {
      storage.setItem(
        "gesus-preview",
        JSON.stringify({
          theme: "light",
          restore_tabs: true,
          campus_consent: true,
          history: [{ url: "https://example.org/", title: "private-sentinel" }],
        }),
      );
      storage.setItem("gesus-tabs", '["https://example.org/"]');
      storage.setItem("gesus-userscripts", "must not parse this");
    }
    window.before = { ...storage };
    window.calls = [];
    window.Gesus = {
      isPrivate: () => privateMode,
      startInOverview: () => privateMode,
      canPrivate: () => location.search !== "?legacy",
      isDark: () => true,
      post(raw) {
        const { method, key, params } = JSON.parse(raw);
        window.calls.push({ method, params });
        if (key)
          queueMicrotask(() =>
            window.phoneEvent("reply", { key, value: null }),
          );
      },
    };
  });
  const open = async (suffix = "") => {
    await page.goto("https://gesus.invalid/index.html" + suffix);
    await page.waitForFunction(
      () =>
        document.querySelector("#tab-overview") &&
        getComputedStyle(document.querySelector("#tab-overview")).position ===
          "fixed" &&
        getComputedStyle(document.querySelector(".titlebar")).display ===
          "none",
    );
  };
  const api = (method, params = {}) =>
    page.evaluate(
      async ([m, p]) => {
        const result = await window.__GC_PREVIEW_API__(m, p);
        if (m !== "state") dispatchEvent(new Event("gesus:tab-transfer"));
        return result;
      },
      [method, params],
    );
  const tap = (selector) => page.locator(selector).first().tap();
  const tabs = () => tap("[data-nav=tabs]");
  const wait = (selector) => page.waitForSelector(selector);
  const shot = (name) => capture(name, page);
  const event = (name, data) =>
    page.evaluate(([n, v]) => phoneEvent(n, v), [name, data]);
  const theme = (mode) =>
    page.waitForFunction(
      (mode) => document.documentElement.dataset.theme === mode,
      mode,
    );
  const message = (name) =>
    page.waitForFunction(
      (name) => window.calls.some((c) => c.method === name),
      name,
    );
  const back = () => page.evaluate(() => window.phoneBack());
  const touch = await context.newCDPSession(page);
  const slide = async (from, to, y) => {
    // A realistic drag with a stationary lift. Instant CDP flings can
    // suppress the next unrelated tap in Chromium.
    for (let i = 0; i <= 6; i++) {
      if (i)
        await new Promise((resolve) => setTimeout(resolve, i === 6 ? 110 : 26));
      await touch.send("Input.dispatchTouchEvent", {
        type: i === 0 ? "touchStart" : i === 6 ? "touchEnd" : "touchMove",
        touchPoints: i === 6 ? [] : [{ x: from + ((to - from) * i) / 5, y }],
      });
    }
  };
  await open();
  await theme("dark");
  await wait(".shortcut-row button svg");
  const row = page.locator(".shortcut-row > button:visible");
  assert.equal(await row.count(), 8);
  await shot("home-dark");
  await checkPull(page, touch);
  const icon = row.first().locator("svg");
  const widthOf = async (locator) => (await locator.boundingBox()).width;
  const picker = ".widget-head [data-action=edit-shortcuts]";
  const range = page.locator("#shortcut-size");
  assert.equal(await widthOf(icon), 32);
  assert.ok(
    await row
      .locator("svg")
      .evaluateAll((icons) =>
        icons.every(
          (svg) =>
            svg.getAttribute("viewBox") === "0 0 56 56" &&
            svg.getAttribute("stroke") === "currentColor" &&
            getComputedStyle(svg).backgroundImage === "none" &&
            getComputedStyle(svg).color === getComputedStyle(icons[0]).color,
        ),
      ),
  );
  await tap(picker);
  await wait("#shortcut-size");
  assert.equal(await page.locator(".shortcut-options svg").count(), 19);
  const track = await range.boundingBox();
  await slide(
    track.x + track.width / 3,
    track.x + track.width - 1,
    track.y + track.height / 2,
  );
  assert.equal(await range.inputValue(), "150");
  assert.equal(await widthOf(icon), 48);
  assert.equal(
    await widthOf(page.locator(".shortcut-options svg").first()),
    48,
  );
  await tap(".shortcut-size-controls [aria-label=缩小图标]");
  assert.equal(await range.inputValue(), "145");
  await tap(".shortcut-size-controls [aria-label=放大图标]");
  assert.equal(await range.inputValue(), "150");
  await range.press("Home");
  assert.equal(await widthOf(icon), 24);
  assert.ok((await row.first().boundingBox()).height >= 48);
  await tap("#dialog [data-action=dialog-close]");
  assert.equal(
    await page.evaluate(() => localStorage.getItem("gesus-shortcut-size")),
    "75",
  );
  await page.reload();
  await wait("html[data-ready] .shortcut-row button svg");
  assert.equal(await widthOf(icon), 24);
  await shot("home-compact");
  await tap("#address");
  const searchIcon = page
    .locator("#phone-search-sheet button > svg:first-child")
    .first();
  assert.equal(await widthOf(searchIcon), 19.5);
  await tap("#search-cancel");
  await tap(picker);
  await tap(".shortcut-size-controls .textbutton");
  assert.equal(await range.inputValue(), "100");
  assert.equal(await widthOf(icon), 32);
  await tap(".shortcut-size-controls [aria-label=缩小图标]");
  await tap(".shortcut-size-controls [aria-label=缩小图标]");
  await shot("icon-size-dark");
  await tap(".shortcut-size-controls .textbutton");
  await tap("#dialog [data-action=dialog-close]");
  await tap(".phone-show-all");
  assert.ok((await row.count()) > 8);
  await tap(".phone-show-all");
  await tap("#address");
  await wait("#phone-search-sheet button");
  await shot("search-dark");
  await page.locator("#address").fill("test");
  await tap("#search-clear");
  assert.equal(await page.inputValue("#address"), "");
  await wait("#address:focus");
  await tap("#search-cancel");
  const originalLinks = (await api("state")).prefs.quick_links;
  await api("preferences.patch", { quick_links: ["sjtu-map"] });
  await tap("#address");
  assert.equal(await page.locator("#phone-search-sheet button").count(), 1);
  await tap("#phone-search-sheet button");
  await wait("#content[data-route=web]");
  assert.equal((await api("state")).tabs[0].url, "https://map.sjtu.edu.cn/");
  await back();
  await wait(".widget-grid");
  await api("preferences.patch", { quick_links: originalLinks });
  await tap("[data-nav=agenda]");
  await tap("[data-view=month]");
  await wait(".monthly");
  await tap("[data-action=agenda-add]");
  await page.fill("#agenda-add-task [name=title]", "图书馆小组讨论");
  await tap("#agenda-add-task [type=submit]");
  await wait(".plan-row.task");
  await shot("calendar-dark");
  await back();
  await wait(".widget-grid");
  await tap("[data-nav=profile]");
  await shot("profile-dark");
  await tap("[data-mode=light]");
  await theme("light");
  await event("appearance", { dark: false });
  await event("appearance", { dark: true });
  await theme("light");
  await tap("[data-mode=system]");
  await theme("dark");
  await event("appearance", { dark: false });
  await theme("light");
  await tap("[data-mode=dark]");
  await theme("dark");
  await back();
  await tabs();
  await wait(".tab-deck.single");
  await shot("tab-single-dark");
  await tap("[data-phone-cmd=new]");
  await wait("#phone-nav b:text-is('2')");
  assert.equal(await page.locator("#address:focus").count(), 0);
  await api("browser.navigate", { url: "https://oc.sjtu.edu.cn/" });
  await event("page", {
    id: 2,
    event: "finish",
    url: "https://oc.sjtu.edu.cn/",
    title: "Canvas",
    back: false,
    forward: false,
  });
  await api("browser.tabs", { action: "create", url: "gc://bookmarks" });
  await api("browser.tabs", {
    action: "create",
    url: "https://mail.sjtu.edu.cn/",
  });
  await event("page", {
    id: 4,
    event: "finish",
    url: "https://mail.sjtu.edu.cn/",
    title: "交大邮箱",
    back: false,
    forward: false,
  });
  await api("browser.tabs", { action: "activate", tab_id: 2 });
  await tabs();
  await wait('[data-activate-id="2"][aria-current=true]');
  await shot("tabs-dark");
  await tap("[data-op=filter]");
  await page.fill("#tab-filter", "canvas");
  assert.equal(await page.locator(".tab-card").count(), 1);
  await back();
  await tap("[data-op=more]");
  await tap("[data-op=layout]");
  await wait(".tab-deck.list");
  await shot("tabs-list-dark");
  await tap("[data-op=more]");
  await tap("[data-op=layout]");
  await wait(".tab-deck:not(.list)");
  await api("preferences.patch", { theme: "light" });
  await theme("light");
  await shot("tabs");
  for (const [width, height] of [
    [320, 660],
    [412, 890],
    [740, 360],
  ]) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "#tab-overview, .tab-scroll, .overview-tools, .tab-switch, .overview-actions",
        ),
      ].some((item) => item.scrollWidth > item.clientWidth + 1),
    );
    assert.equal(overflow, false, "Tab overview overflow at " + width);
    const fab = await page.locator('[data-phone-cmd="new"]').boundingBox();
    const done = await page.locator('[data-op="done"]').boundingBox();
    assert.ok(
      fab.width >= 44 && fab.width === fab.height && done.width > done.height,
    );
  }
  await page.setViewportSize({ width: 360, height: 780 });
  await tap('[data-close-id="4"]');
  await wait(".tab-card:nth-child(3):last-child");
  await tap("[data-op=more]");
  await tap("[data-op=restore]");
  await page.waitForFunction(
    async () => (await __GC_PREVIEW_API__("state")).tabs.length === 4,
  );
  await tabs();
  await tap('[data-activate-id="2"]');
  await tabs();
  await tap("[data-op=back]");
  await wait(".widget-grid");
  await tabs();
  await tap("[data-op=forward]");
  await wait("#content[data-route=web]");
  await event("page", {
    id: 2,
    event: "finish",
    url: "https://oc.sjtu.edu.cn/",
    title: "Canvas",
    back: true,
    forward: false,
  });
  await event("gesture", { id: 2, action: "back" });
  await message("back");
  await event("page", {
    id: 2,
    event: "finish",
    url: "https://oc.sjtu.edu.cn/",
    title: "Canvas",
    back: false,
    forward: true,
  });
  await event("gesture", { id: 2, action: "back" });
  await wait(".widget-grid");
  await slide(330, 192, 32);
  await wait("#content[data-route=web]");
  await event("gesture", { id: 2, action: "forward" });
  await message("forward");
  await tabs();
  await tap("[data-op=done]");
  await api("browser.navigate", { url: "gc://history" });
  await wait("#content[data-route=history]");
  const checkbox = await page.locator("#all-visits").boundingBox();
  if (checkbox) {
    await slide(checkbox.x + 6, 170, checkbox.y + 6);
    assert.equal((await api("state")).tabs[1].url, "gc://history");
  }
  await slide(40, 170, 552);
  await wait("#content[data-route=web]");
  await api("browser.navigate", { url: "https://www.sjtu.edu.cn/" });
  assert.equal(
    (await api("state")).tabs.find((t) => t.id === 2).forward,
    false,
  );
  await event("page", {
    id: 2,
    event: "finish",
    url: "https://www.sjtu.edu.cn/",
    title: "交大",
    back: true,
    forward: false,
  });
  await tabs();
  await message("thumbnail");
  assert.deepEqual(
    await page.evaluate(() => [
      ...new Set(
        window.calls
          .filter((c) => c.method === "thumbnail")
          .map((c) => c.params.url),
      ),
    ]),
    ["https://www.sjtu.edu.cn/"],
  );
  await slide(85, 226, 506);
  await message("private.open");
  assert.equal(await page.locator("#tab-overview[open]").count(), 1);
  assert.equal(
    await page.evaluate(
      () =>
        window.calls.filter((x) => x.method === "viewport").at(-1).params
          .visible,
    ),
    false,
  );
  await event("overview", { open: false });
  await page.waitForSelector("#tab-overview", { state: "hidden" });
  await event("overview", { open: true });
  await wait("#tab-overview[open]");
  await tap("[data-op=private]");
  await page.waitForFunction(
    () => window.calls.filter((x) => x.method === "private.open").length === 2,
  );

  await open("?private");
  await wait("#tab-overview[open] [data-op=private][aria-pressed=true]");
  await shot("private-tabs");
  await tap("[data-op=done]");
  await wait(".private-start");
  await theme("dark");
  assert.equal(
    await page
      .locator("#address:focus,[data-nav=profile],.widget-grid")
      .count(),
    0,
  );
  await shot("private");
  const before = await api("state");
  assert.equal(before.private, true);
  assert.equal(before.tabs.length, 1);
  assert.equal(before.prefs.campus_consent, false);
  assert.deepEqual(before.prefs.history, []);
  await tap("#address");
  assert.equal(await page.locator("#phone-search-sheet button").count(), 0);
  await back();
  await api("auth.open");
  await api("preferences.patch", { theme: "light" });
  await api("browser.tabs", {
    action: "create",
    url: "https://www.sjtu.edu.cn/",
  });
  await event("page", {
    id: 2,
    url: "https://www.sjtu.edu.cn/",
    event: "finish",
    title: "交大",
    back: false,
    forward: false,
  });
  await tabs();
  await tap('[data-close-id="2"]');
  await wait(".tab-deck.single");
  const after = await api("state");
  assert.deepEqual(after.recently_closed, []);
  assert.deepEqual(after.prefs.history, []);
  await slide(115, 230, 35);
  await message("private.return");
  assert.deepEqual(
    await page.evaluate(
      () => window.calls.find((x) => x.method === "private.return").params,
    ),
    { overview: true },
  );
  await event("overview", { open: true });
  await tap("[data-op=more]");
  await tap("[data-op=end]");
  await tap("[data-phone-cmd=close]");
  await tabs();
  await tap('[data-close-id="1"]');
  await message("private.end");
  await page.evaluate(() => window.phonePause());
  assert.deepEqual(
    await page.evaluate(() => ({ ...localStorage })),
    await page.evaluate(() => window.before),
  );
  assert.deepEqual(
    await page.evaluate(() =>
      window.calls
        .map((x) => x.method)
        .filter(
          (m) =>
            ![
              "load",
              "viewport",
              "close",
              "private.return",
              "private.end",
            ].includes(m),
        ),
    ),
    [],
  );

  await open("?legacy");
  await tabs();
  await wait("[data-op=private]:disabled");
  await back();
  await tap(".hero [data-action=edit]");
  await wait(".widget-grid.editing");
  assert.equal(await back(), true);
  await wait(".widget-grid:not(.editing)");
  await tap(picker);
  await wait("#dialog[open]");
  await page.evaluate(() =>
    document
      .querySelector("#dialog")
      .addEventListener("cancel", (e) => e.preventDefault(), { once: true }),
  );
  await back();
  assert.equal(await page.locator("#dialog[open]").count(), 1);
  await back();
  await api("browser.tabs", {
    action: "create",
    url: "https://www.sjtu.edu.cn/",
  });
  await api("browser.tabs", { action: "close", tab_id: 1 });
  await wait("#content[data-route=web]");
  assert.equal(await back(), false);
  assert.equal((await api("state")).tabs[0].url, "https://www.sjtu.edu.cn/");
  await page.close();
  console.log(
    "Theme, search, tab overview, touch, navigation and private shell checks passed",
  );
}
