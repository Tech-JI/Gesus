import { timetableUI } from "./timetable-ui.mjs";
import { catalog } from "../src/model.ts";
import { serviceSummaryUI } from "./service-summary-ui.mjs";
import { projectUI } from "./project-ui.mjs";
import { dashboardCampusUI } from "./dashboard-campus-ui.mjs";
import { serviceWidgetsUI } from "./service-widgets-ui.mjs";
import { appearanceUI } from "./appearance-ui.mjs";
import { readerUI } from "./reader-ui.mjs";
import { downloadsUI } from "./downloads-ui.mjs";
import { layoutUI } from "./layout-ui.mjs";
import { tabStripUI } from "./tab-strip-ui.mjs";
import { addonsUI } from "./addons-ui.mjs";
import { canvasSiteUI } from "./canvas-site-ui.mjs";
import { plannerUI } from "./planner-ui.mjs";
import { calendarUI } from "./calendar-ui.mjs";
import { campusUI } from "./campus-ui.mjs";
import { chromium } from "playwright-core";
import { withUiServer } from "./fixtures/ui-server.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";

await withUiServer(process.env.GC_UI_URL, async (url, scratch) => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ||
      (!process.env.GC_USE_BUNDLED_CHROMIUM && process.platform === "linux"
        ? "/usr/bin/google-chrome"
        : undefined),
    headless: true,
  });
  try {
    await run(browser, url, process.env.GC_SCREENSHOT_DIR || scratch);
  } finally {
    await browser.close();
  }
});

async function run(browser, url, dir) {
  if (process.argv.includes("--offline")) {
    const { surfaceUI } = await import("./manual/surface.mjs");
    const { campusFailuresUI } = await import("./manual/campus.mjs");
    await surfaceUI(browser, url);
    // Cross Shanghai midnight while the browser is ahead, behind or local.
    for (const timezoneId of [
      "Asia/Shanghai",
      "America/Los_Angeles",
      "Europe/London",
      "Pacific/Kiritimati",
    ]) {
      console.log("Running offline campus checks in", timezoneId);
      await campusFailuresUI(browser, url, timezoneId);
    }
    return;
  }
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install({ time: new Date("2026-12-24T04:00:00Z") });
  async function go(route) {
    await page.locator("#address").fill("gc://" + route);
    await page.locator("#address").press("Enter");
    await page.waitForFunction(
      (expected) =>
        document.querySelector("#content")?.dataset.route === expected,
      route.split("/")[0],
    );
  }
  await page.goto(url);
  await page.locator('[data-widget="calendar"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert(
    (
      await page.evaluate(() => getComputedStyle(document.body).fontFamily)
    ).includes("Maple Mono NF CN"),
  );
  assert.equal(await page.locator("#sidebar").isVisible(), false);
  const tabs = await page.locator("#tabs").boundingBox();
  assert.equal(tabs.y, 0);
  assert.equal(tabs.height, 40);
  assert.equal(
    await page
      .locator("#sidebar")
      .innerText()
      .then((s) => /MCP|Agent/.test(s)),
    false,
  );
  assert.equal(
    await page
      .locator("#toolbar")
      .innerText()
      .then((s) => /MCP|Agent/.test(s)),
    false,
  );
  await page.screenshot({ path: join(dir, "home.png") });

  const address = page.locator("#address");
  const results = page.locator("#address-results");
  await address.fill("can");
  const bar = await page.locator("#address-form").boundingBox();
  const panel = await results.boundingBox();
  assert.equal(panel.x, bar.x);
  assert.equal(panel.width, bar.width);
  assert.equal(panel.y, bar.y + bar.height);
  assert.equal(await address.getAttribute("aria-expanded"), "true");
  assert.equal(await results.locator("strong").first().innerText(), "Can");
  await address.press("ArrowDown");
  assert.equal(await address.inputValue(), "https://oc.sjtu.edu.cn/");
  assert.equal(
    await address.getAttribute("aria-activedescendant"),
    await results.locator('[aria-selected="true"]').getAttribute("id"),
  );
  await address.press("ArrowUp");
  assert.equal(await address.inputValue(), "can");
  await address.press("Escape");
  assert(await results.isHidden());
  await address.press("Escape");
  assert.equal(await address.inputValue(), "gc://home");
  await address.fill("教学");
  await results.getByRole("option").last().click();
  await page.locator('#content[data-route="web"]').waitFor();
  assert.equal(await address.inputValue(), "https://i.sjtu.edu.cn/");
  assert(await results.isHidden());
  await go("home");
  await page.locator('[data-widget="calendar"]').waitFor();
  assert.equal(
    await page.locator('[data-open="https://atlas.gcers.org/"]').count(),
    1,
  );
  assert.equal(await page.locator("#account-button i").count(), 0);
  await page.keyboard.press("Control+=");
  await page.waitForFunction(
    () => document.querySelector(".home-content").style.zoom === "1.2",
  );
  await page.keyboard.press("Control+0");
  await page.waitForFunction(
    () => document.querySelector(".home-content").style.zoom === "1",
  );
  const hall = page.locator(".hall canvas");
  const motion = page.locator("#motion");
  const pixels = () => hall.evaluate((canvas) => canvas.toDataURL());
  const frames = (n) =>
    page.evaluate(async (count) => {
      while (count-- > 0) await new Promise(requestAnimationFrame);
    }, n);
  assert(
    await page.evaluate(
      () => matchMedia("(prefers-reduced-motion: reduce)").matches,
    ),
  );
  assert.equal(await motion.textContent(), "▶");
  // Assigning canvas.width clears the bitmap synchronously.
  const painted = await hall.evaluate(async (canvas) => {
    const before = canvas.style.width;
    const observations = [];
    const observer = new ResizeObserver(() => {
      const ctx = canvas.getContext("2d");
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      observations.push(data.some((channel, i) => i % 4 === 3 && channel > 0));
    });
    observer.observe(canvas);
    for (const width of ["501px", "512px", before]) {
      canvas.style.width = width;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    }
    observer.disconnect();
    return observations;
  });
  assert(
    painted.length >= 2 && painted.every(Boolean),
    "Hall stays painted during resize",
  );
  await frames(2);
  const still = await pixels();
  await hall.hover({ position: { x: 40, y: 30 } });
  await frames(8);
  assert(still === (await pixels()), "Reduced motion starts paused");
  await motion.click();
  assert.equal(await motion.textContent(), "Ⅱ");
  await hall.hover({ position: { x: 65, y: 25 } });
  await frames(8);
  assert(still !== (await pixels()), "Longbin responds to pointer motion");
  await motion.click();
  await frames(2);
  const paused = await pixels();
  await frames(8);
  assert(paused === (await pixels()), "Manual pause freezes the hall");
  await page.locator('[data-action="canvas-add"]').click();
  await page.locator('#canvas-add-task [name="title"]').fill("Local test");
  await page.locator('#canvas-add-task button[type="submit"]').click();
  await page.locator("[data-edit-todo]").click();
  await page.locator("#edit-task [name=title]").fill("Renamed");
  await page.locator("#edit-task .filled").click();
  assert((await page.locator(".bc-task").innerText()).includes("Renamed"));
  await page.locator("[data-delete-todo]").click();
  assert.equal(await page.locator(".bc-task").count(), 0);
  await page.locator("[data-event-day]").first().click();
  await page.locator(".calendar-month").waitFor();
  await page.locator("#back").click();
  await page.locator(".hero").waitFor();
  await page.locator("#forward").click();
  await page.locator(".calendar-month").waitFor();
  await page.locator("[data-calendar-today]").click();
  await page.locator("#back").click();
  await page.locator(".hero").waitFor();
  async function drag(selector, dx, dy, cancel = false) {
    const box = await page.locator(selector).boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
  }
  const card = page.locator('[data-widget="calendar"]');
  const corner = '[data-widget="calendar"] [data-resize="se"]';
  await drag(corner, -180, 65, true);
  assert.equal(await card.getAttribute("data-width"), "2");
  await drag(corner, -180, 65);
  assert.equal(await card.getAttribute("data-width"), "1");
  assert.equal((await card.boundingBox()).height, 228);
  await page.waitForTimeout(400);
  await page.reload();
  await card.waitFor();
  assert.equal((await card.boundingBox()).height, 228);
  await drag(corner, 180, -65);
  assert.equal(await card.getAttribute("data-width"), "2");
  async function longPress() {
    const from = await page
      .locator('[data-widget="upcoming"] .widget-head')
      .boundingBox();
    const to = await card.boundingBox();
    await page.mouse.move(from.x + 40, from.y + 10);
    await page.mouse.down();
    await page.waitForTimeout(440);
    await page.mouse.move(to.x + 30, to.y + 20);
    await page.mouse.up();
  }
  await longPress();
  assert.equal(
    await page.locator("[data-widget]").nth(1).getAttribute("data-widget"),
    "upcoming",
  );
  await longPress();
  assert.equal(
    await page.locator("[data-widget]").nth(1).getAttribute("data-widget"),
    "calendar",
  );
  assert.equal(
    await page.locator('[data-widget="calendar"] .month-day').count(),
    0,
  );
  assert.equal(await page.locator(".teaching-row").count(), 2);
  assert(
    (
      await page.locator('[data-widget="calendar"] .teaching-weeks').innerText()
    ).includes("寒假"),
  );
  await go("calendar");
  await page
    .locator('.calendar-month [data-calendar-day="2026-12-16"]')
    .click();
  assert.equal(await page.locator(".day-detail .day-event").count(), 2);
  assert(
    (await page.locator(".day-detail").innerText()).includes("GC 秋季考试周"),
  );
  assert(
    (await page.locator(".day-detail").innerText()).includes(
      "毕业设计答辩与展览",
    ),
  );
  await page.screenshot({ path: join(dir, "calendar.png") });
  await page.locator('[data-calendar-step="1"]').click();
  assert(
    (await page.locator(".calendar-nav").innerText()).includes("2027 年 1 月"),
  );
  await page.locator("[data-calendar-today]").click();
  assert.equal(
    await page
      .locator('.month-day[aria-pressed="true"]')
      .getAttribute("data-calendar-day"),
    "2026-12-24",
  );
  await go("home");
  await page.locator('[data-action="edit"]').click();
  await page.locator('[data-action="library"]').click();
  assert.equal(
    await page.locator(".catalog-card").count(),
    Object.keys(catalog).length,
  );
  assert.match(
    await page
      .locator('[data-toggle-widget="degree"] .widget-access')
      .innerText(),
    /jAccount/,
  );
  const closeLibrary = page.locator('[data-action="dialog-close"]');
  const originalClose = await closeLibrary.boundingBox();
  const libraryBody = page.locator("#dialog-body");
  await libraryBody.evaluate((b) => (b.scrollTop = b.scrollHeight));
  const scrolled = await libraryBody.evaluate((b) => b.scrollTop);
  assert(scrolled > 0);
  assert.deepEqual(await closeLibrary.boundingBox(), originalClose);
  await page.locator('[data-toggle-widget="clock"]').click();
  assert.equal(await libraryBody.evaluate((b) => b.scrollTop), scrolled);
  await page.locator('[data-toggle-widget="focus"]').click();
  assert.deepEqual(await closeLibrary.boundingBox(), originalClose);
  await closeLibrary.click();
  await page.locator('[data-action="library"]').click();
  assert.equal(await libraryBody.evaluate((b) => b.scrollTop), 0);
  await page.locator(".dialog-intro").click();
  assert(await page.locator("#dialog").isVisible());
  await page.mouse.click(8, 12);
  await page.locator("#dialog").waitFor({ state: "hidden" });
  assert(await page.locator('[data-widget="focus"]').isVisible());
  await page.locator('[data-width="focus"]:is(select)').selectOption("2");
  await page.locator("#content").evaluate((e) => (e.scrollTop = 0));
  await page
    .locator('[data-widget="upcoming"] .drag-handle')
    .dragTo(page.locator('[data-widget="calendar"]'), {
      sourcePosition: { x: 8, y: 8 },
      targetPosition: { x: 25, y: 22 },
    });
  const order = await page
    .locator("[data-widget]")
    .evaluateAll((elements) => elements.map((e) => e.dataset.widget));
  assert(order.indexOf("upcoming") < order.indexOf("calendar"));
  for (const button of await page.locator("[data-hide]").all()) {
    const offsets = await button.evaluate((b) => {
      const card = b.closest("[data-widget]").getBoundingClientRect();
      const rect = b.getBoundingClientRect();
      return [rect.top - card.top, card.right - rect.right];
    });
    assert(offsets.every((n) => n >= 0 && n <= 12));
  }
  const clock = page.locator('[data-widget="clock"]');
  const zone = page.locator(".widget-drop-zone");
  for (const cancel of [true, false]) {
    await clock.locator(".drag-handle").hover();
    await page.mouse.down();
    const box = await zone.boundingBox();
    const content = await page.locator("#content").boundingBox();
    assert(box.width < 240 && box.y > content.y + content.height - 100);
    assert.equal(
      await zone.evaluate((el) => getComputedStyle(el).borderStyle),
      "dashed",
    );
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.locator(".widget-drop-zone.active").waitFor();
    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.equal(await zone.count(), 0);
    assert.equal(await clock.isVisible(), cancel);
  }
  await page.locator('[data-hide="focus"]').press("Enter");
  assert.equal(await page.locator('[data-widget="focus"]').count(), 0);
  await page.locator('[data-action="presets"]').click();
  await page
    .locator('[data-preset="focus"] .preset-preview i')
    .first()
    .waitFor();
  await page.locator('[data-preset="focus"]').click();
  await page.locator("#focus-duration").selectOption("5");
  assert.equal(await page.locator("#focus-time").innerText(), "05:00");
  await page.locator('[data-action="undo-edit"]').click();
  assert.equal(await page.locator('[data-widget="focus"]').count(), 0);
  assert.equal(await page.locator('[data-widget="calendar"]').count(), 1);
  await page.locator("#notes").fill("Persistence test: 本机便签");
  await page.waitForTimeout(400);
  await page.reload();
  await page.locator("#notes").waitFor();
  assert.equal(await clock.count(), 0);
  assert.equal(
    await page
      .locator('.shortcut-row [data-open="https://libseat.sjtu.edu.cn/#/"]')
      .count(),
    1,
  );
  await page.locator('[data-action="edit-shortcuts"]').click();
  const gcShortcuts = [
    ["Gitea", "https://focs.gc.sjtu.edu.cn/git"],
    ["会议室预约", "https://booking.gc.sjtu.edu.cn/web/resource/ROOM/blocks"],
  ];
  for (const [name] of gcShortcuts) {
    const option = page.getByRole("checkbox", { name, exact: true });
    assert(!(await option.isChecked()));
    await option.check();
  }
  for (const id of ["pan", "map", "latex", "shuiyuan"]) {
    await page.locator(`[data-shortcut="sjtu-${id}"]`).check();
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await page.reload();
  await page
    .locator('.shortcut-row [data-open="https://latex.sjtu.edu.cn/"]')
    .waitFor();
  for (const [name, url] of gcShortcuts) {
    assert.equal(
      await page.locator(`.shortcut-row [data-open="${url}"]`).innerText(),
      name,
    );
  }
  assert.equal(
    await page
      .locator('.shortcut-row [data-open="https://shuiyuan.sjtu.edu.cn/"]')
      .count(),
    1,
  );
  assert.equal(
    await page.locator("#notes").inputValue(),
    "Persistence test: 本机便签",
  );
  await go("settings/appearance");
  await page.locator('[data-dock="tabs"]').waitFor();
  const font = page.locator("#font-size");
  const addressSize = () =>
    page
      .locator("#address")
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const originalSize = await addressSize();
  await font.press("End");
  assert.equal(await page.locator("#font-size-value").innerText(), "20 px");
  assert((await addressSize()) > originalSize);
  await page.waitForTimeout(400);
  await page.reload();
  await go("settings/appearance");
  assert.equal(await font.inputValue(), "20");
  await font.press("Home");
  assert((await addressSize()) < originalSize);
  await page.locator("[data-action=reset-font-size]").click();
  assert.equal(await font.inputValue(), "16");
  assert.equal(await addressSize(), originalSize);
  for (const edge of ["left", "bottom", "right", "top"]) {
    await page.locator('[data-dock="tabs"]').selectOption(edge);
    assert.equal(await page.locator("#tabs").getAttribute("data-edge"), edge);
    const bounds = await page.locator("#tabs").boundingBox();
    assert(bounds.width > 0 && bounds.height > 0);
  }
  await page.locator('[data-dock="toolbar"]').selectOption("bottom");
  await page.locator('[data-dock="sidebar"]').selectOption("right");
  await page.waitForTimeout(400);
  await page.reload();
  await go("settings/appearance");
  await page.locator('[data-dock="tabs"]').waitFor();
  assert.equal(
    await page.locator("#toolbar").getAttribute("data-edge"),
    "bottom",
  );
  assert.equal(
    await page.locator('[data-dock="sidebar"]').inputValue(),
    "right",
  );
  await page.screenshot({ path: join(dir, "settings.png") });
  await page
    .locator('[data-pref="mcp_enabled"]')
    .count()
    .then((n) => assert.equal(n, 0));
  await go("settings/advanced");
  await page.locator('[data-open="gc://automation"]').click();
  await page.locator('[data-pref="mcp_enabled"]').waitFor();
  assert.equal(
    await page.locator('[data-pref="mcp_enabled"]').isChecked(),
    false,
  );
  await page.locator('[data-pref="mcp_enabled"]').check();
  const mcpAccess = page.locator("#mcp-access");
  const mcpCampus = page.locator('[data-pref="mcp_campus_access"]');
  assert.equal(await mcpAccess.inputValue(), "tabs");
  assert(!(await mcpCampus.isChecked()));
  await mcpAccess.selectOption("read");
  await mcpCampus.check();
  await page.waitForFunction(async () => {
    const { prefs } = await window.__GC_PREVIEW_API__("state");
    return prefs.mcp_browser_access === "read" && prefs.mcp_campus_access;
  });
  await page.waitForTimeout(350);
  await page.locator('[data-action="stop-agent"]').click();
  await go("settings/appearance");
  await page.locator('[data-action="reset-chrome"]').click();
  await page.locator("#theme").selectOption("dark");
  await go("home");
  await page.locator(".widget-grid").waitFor();
  await page.screenshot({ path: join(dir, "dark.png") });
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await go("bookmarks");
  await page.locator('[data-action="new-bookmark-folder"]').click();
  await page.locator("#bookmark-folder-form input").fill("Study");
  await page.locator("#bookmark-folder-form button").click();
  await page.locator('[data-action="add-bookmark"]').click();
  await page
    .locator('#bookmark-manager-form [name="title"]')
    .fill("Bookmark UI test");
  await page
    .locator('#bookmark-manager-form [name="url"]')
    .fill("https://example.com/study");
  await page
    .locator('#bookmark-manager-form [name="folder"]')
    .selectOption("Study");
  await page
    .locator('#bookmark-manager-form button[type="submit"]')
    .count()
    .then(async (n) => {
      if (n)
        await page
          .locator('#bookmark-manager-form button[type="submit"]')
          .click();
      else await page.locator("#bookmark-manager-form button.filled").click();
    });
  await page
    .locator('[data-edit-bookmark="https://example.com/study"]')
    .waitFor();
  await page.locator("#manager-search").fill("definitely-missing-bookmark");
  assert(await page.locator("#manager-empty-search").isVisible());
  assert.match(await page.locator(".manager-search output").innerText(), /0/);
  await page.locator('[data-clear-search="manager-search"]').click();
  assert.equal(await page.locator("#manager-search").inputValue(), "");
  assert(await page.locator("#manager-empty-search").isHidden());
  await page.locator("#manager-search").fill("Bookmark UI test");
  assert.match(await page.locator(".manager-search output").innerText(), /1/);
  assert.equal(await page.locator(".manager-entry:visible").count(), 1);
  await page.locator('[data-bookmark-folder="Study"]').click();
  await page.locator('[data-action="edit-folder"]').click();
  await page.locator('#bookmark-folder-form [name="name"]').fill("Reading");
  await page.locator("#bookmark-folder-form button").click();
  await page.locator('[data-bookmark-folder="Reading"].active').waitFor();
  assert.equal(await page.locator(".manager-entry:visible").count(), 1);
  await page.locator('[data-action="edit-folder"]').click();
  await page.locator('[data-action="delete-folder"]').click();
  await page.locator('[data-bookmark-folder=""]').click();
  assert.equal(
    await page
      .locator('[data-edit-bookmark="https://example.com/study"]')
      .count(),
    1,
  );
  await page.locator("#manager-search").fill("");
  await page.locator("#import-bookmarks").setInputFiles({
    name: "links.html",
    mimeType: "text/html",
    buffer: Buffer.from(
      '<DL><p><DT><H3>Research</H3><DL><p><DT><A href="https://example.org/info">Test &amp; read</A><DT><A href="file:///tmp/ignore">Skipped</A></DL></DL>',
    ),
  });
  await page.locator('[data-bookmark-folder="Research"]').click();
  assert.equal(await page.locator(".manager-entry").count(), 1);
  const exported = page.waitForEvent("download");
  await page.locator('[data-action="export-bookmarks"]').click();
  const file = await exported;
  const markup = await (
    await import("node:fs/promises")
  ).readFile(await file.path(), "utf8");
  assert(markup.includes("Test &amp; read"));
  assert(!markup.includes("Skipped"));
  await go("settings/downloads");
  await page.locator('[data-pref="ask_download_location"]').check();
  await go("settings/languages");
  await page.locator("#language").selectOption("en-US");
  assert(
    (await page.locator(".settings-detail").innerText()).includes(
      "Browser language",
    ),
  );
  await go("home");
  await page.locator(".hero").waitFor();
  assert((await page.locator(".hero").innerText()).includes("Hello, GCer."));
  assert(
    await page
      .getByRole("button", { name: "Book a room", exact: true })
      .isVisible(),
  );
  await go("calendar");
  await page.locator('[data-calendar-day="2026-12-16"]').first().click();
  assert.match(await page.locator(".day-detail").innerText(), /GC fall exams/);
  const calendar = page.locator(".calendar-page");
  assert.doesNotMatch(await calendar.innerText(), /[\u4e00-\u9fff]/);
  assert.deepEqual(
    await calendar
      .locator("[aria-label],[title]")
      .evaluateAll((nodes) =>
        nodes
          .flatMap((node) => [node.title, node.getAttribute("aria-label")])
          .filter((label) => /[\u4e00-\u9fff]/.test(label)),
      ),
    [],
  );
  await go("home");
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 720, height: 480 });
  const trigger = page.locator('[data-action="menu"]');
  await trigger.click();
  const menu = page.locator("#browser-menu");
  const checkMenu = async () => {
    assert(
      await menu.evaluate((panel) => {
        const rect = panel.getBoundingClientRect();
        return (
          rect.bottom <= innerHeight &&
          rect.right <= innerWidth &&
          panel.scrollHeight === panel.clientHeight &&
          Array.from(
            panel.querySelectorAll("section:not([hidden]), button"),
          ).every(
            (el) =>
              el.scrollHeight <= el.clientHeight &&
              el.scrollWidth <= el.clientWidth,
          )
        );
      }),
    );
  };
  await checkMenu();
  await menu.locator('[data-cmd="more"]').press("ArrowRight");
  await menu.locator('[data-cmd="devtools"]').waitFor();
  await checkMenu();
  await page.keyboard.press("ArrowLeft");
  await menu.locator('[data-cmd="exit"]').waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await menu.count(), 0);
  await page.setViewportSize(originalViewport);
  await trigger.click();
  await menu.locator('[data-cmd="new"]').waitFor();
  assert.equal(
    await menu.locator('[data-cmd="new"] span').innerText(),
    "New tab",
  );
  await menu.locator('[data-cmd="history"]').click();
  await page.locator(".browser-manager").waitFor();
  assert(
    (await page.locator(".browser-manager h1").innerText()).includes("History"),
  );
  await go("home");
  await page.screenshot({ path: join(dir, "chrome-dark-english.png") });
  await page.setViewportSize({ width: 860, height: 850 });
  await page.locator(".widget-grid").waitFor();
  const shortcuts = await page
    .locator(".shortcut-row>button")
    .evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().y));
  assert(shortcuts.every((y) => Math.abs(y - shortcuts[0]) < 1));
  assert.equal(
    await page.evaluate(
      () =>
        document.querySelector("#content").scrollWidth >
        document.querySelector("#content").clientWidth,
    ),
    false,
  );
  await page.screenshot({ path: join(dir, "chrome-narrow.png") });
  await go("settings/languages");
  await page.locator("#language").selectOption("zh-CN");
  assert(
    (await page.locator(".settings-detail").innerText()).includes("浏览器语言"),
  );
  assert.deepEqual(errors, []);
  await go("settings/about");
  await page.locator(".about-brand img").evaluate((img) => img.decode());
  assert.equal(
    await page.locator(".tab.active .favicon img").evaluate((img) => img.src),
    await page.locator('link[rel="icon"]').evaluate((link) => link.href),
  );
  assert.match(
    await page.locator(".settings-detail").innerText(),
    /Powered by TechJI/,
  );
  assert.equal(
    await page
      .locator(
        '.settings-detail [data-open="https://github.com/Tech-JI/Gesus"]',
      )
      .count(),
    1,
  );
  await plannerUI(browser, url, dir);
  await tabStripUI(browser, url);
  await calendarUI(browser, url, dir);
  await campusUI(browser, url, dir);
  if (process.argv.includes("--extended")) {
    await timetableUI(browser, url, dir);
    await dashboardCampusUI(browser, url, dir);
    await serviceWidgetsUI(browser, url, dir);
    await addonsUI(browser, url, dir);
    await canvasSiteUI(browser, dir);
    await serviceSummaryUI(browser, url, dir);
    await projectUI(browser, dir);
    await readerUI(browser, dir);
    await appearanceUI(browser, url, dir);
    await downloadsUI(browser, url, dir);
    await layoutUI(browser, url);
  }
}
