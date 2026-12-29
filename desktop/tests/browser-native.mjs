import { appearanceNative } from "./fixtures/appearance-native.mjs";
import {
  mixedHistory,
  tabsAndAddress,
  onlineSuggestions,
} from "./fixtures/navigation.mjs";
import { checkReader } from "./fixtures/reader-native.mjs";
import { macEditingChecks, photo } from "./fixtures/mac-editing.mjs";
import { tabMenuChecks, downloadChecks } from "./fixtures/browser-checks.mjs";
import { checkConsentTyping, checkMenuExit } from "./fixtures/mac-windows.mjs";
import { chromium } from "playwright-core";
import { testBrowserArgs, waitForShell } from "./fixtures/shell.mjs";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const profile = await mkdtemp(join(tmpdir(), "gesus-chrome-"));
const downloads = join(profile, "test-downloads");
await mkdir(downloads);
let origin;
const mock = createServer((req, res) => {
  if (req.url === "/download-redirect") {
    res.writeHead(302, { Location: "/slow" });
    res.end();
    return;
  }
  if (req.url === "/redirect") {
    res.writeHead(302, { Location: "/third" });
    res.end();
    return;
  }
  if (req.url === "/photo.png") {
    res.writeHead(200, {
      "Content-Type": "image/png",
      "Cache-Control": "public,max-age=60",
    });
    res.end(photo);
    return;
  }
  if (req.url.startsWith("/file")) {
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="sample.txt"',
    });
    res.end("GC native download test\n");
    return;
  }
  if (req.url.startsWith("/slow")) {
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="slow.bin"',
      "Content-Length": 80 * 1024 * 1024,
    });
    let i = 0;
    const timer = setInterval(() => {
      res.write(Buffer.alloc(1024 * 1024));
      if (++i === 80) {
        clearInterval(timer);
        res.end();
      }
    }, 100);
    res.on("close", () => clearInterval(timer));
    return;
  }
  res.setHeader("Content-Type", "text/html;charset=utf-8");
  if (req.url === "/second" || req.url === "/fourth") {
    const href = req.url === "/second" ? "/branch-two" : "/branch";
    res.end(`<!doctype html><a href="${href}">Follow branch</a>`);
    return;
  }
  res.end(
    '<!doctype html><title>Native browser feature test</title><body style="font:20px sans-serif;background:#eff6ff"><h1>Browser test page</h1><p>Find the campus keyword. Another campus keyword.</p><button id="hit" onclick="this.textContent=\'Clicked\'">Hit test</button><a id="file" href="/file" download>Download file</a><a id="slow" href="/slow" download>Slow download</a><a id="new-file" target="_blank" href="/file">New file</a><a id="new-slow" target="_blank" href="/download-redirect">Redirect</a></body>',
  );
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
origin = "http://127.0.0.1:" + mock.address().port;
const portServer = createServer();
await new Promise((r) => portServer.listen(0, "127.0.0.1", r));
const port = portServer.address().port;
await new Promise((r) => portServer.close(r));
const bin =
  process.env.GC_BROWSER_BINARY ||
  resolve(dirname(fileURLToPath(import.meta.url)), "../../target/debug/gesus");
let proc, browser, shell, control;
const errors = [];
async function until(fn, label) {
  for (let i = 0; i < 300; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw Error("Timed out: " + label);
}
async function api(method, params = {}) {
  const r = await fetch(control.url + "/api", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + control.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ method, params }),
  });
  const value = await r.json();
  assert(!value.error, JSON.stringify(value));
  return value;
}
async function launch() {
  proc = spawn(
    bin,
    [
      ...testBrowserArgs(port),
      "--disable-gpu",
      "--force-device-scale-factor=1",
      "--ozone-platform=x11",
    ],
    {
      cwd: dirname(bin),
      env: {
        ...process.env,
        GESUS_PROFILE: profile,
        LD_LIBRARY_PATH: dirname(bin),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  proc.stderr.on("data", (d) => {
    if (/panicked|FATAL|assertion failed/i.test(d.toString()))
      errors.push(d.toString());
  });
  await until(async () => {
    try {
      control = JSON.parse(
        await readFile(join(profile, "control.json"), "utf8"),
      );
      if (control.pid !== proc.pid) return false;
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
      return true;
    } catch {
      return false;
    }
  }, "launch");
  // Playwright resets download interception on every CDP connection, including restarts.
  const downloadSession = await browser.newBrowserCDPSession();
  await downloadSession.send("Browser.setDownloadBehavior", {
    behavior: "default",
  });
  shell = await waitForShell(browser, {
    acceptCampus: process.platform !== "darwin",
  });
  shell.on("pageerror", (e) => errors.push(e.message));
  await shell.locator("#address").waitFor();
}
async function stop() {
  await api("window.close");
  await until(() => proc.exitCode !== null, "clean exit");
  assert.equal(proc.exitCode, 0);
  await browser.close().catch(() => {});
  browser = null;
}
async function click(page, selector, surface = false, button = "left") {
  const box = await until(() => page.locator(selector).boundingBox(), selector);
  const state = await api("debug.window");
  const offset = surface ? state.popup.rect : { x: 0, y: 0 };
  await api("debug.pointer", {
    button,
    x: Math.round(box.x + box.width / 2 + offset.x),
    y: Math.round(box.y + box.height / 2 + offset.y),
  });
}
async function popup(kind) {
  return until(
    () =>
      browser
        .contexts()[0]
        .pages()
        .find((p) => p.url().includes("surface=" + kind)),
    "native " + kind + " surface",
  );
}
async function route(url) {
  await api("browser.navigate", { url });
  await until(
    () =>
      shell
        .locator("#content")
        .getAttribute("data-route")
        .then((r) => r === url.slice(5).split("/")[0]),
    "route " + url,
  );
}
try {
  await launch();
  if (process.platform === "darwin")
    await checkConsentTyping({ shell, click, api, until });
  assert.equal((await api("state")).prefs.sidebar.visible, false);
  if (process.platform === "darwin")
    await tabMenuChecks({ shell, api, until, popup, click, browser, origin });
  const layout = await shell.evaluate(() => ({
    tabs: document.querySelector("#tabs").getBoundingClientRect().toJSON(),
    toolbar: document
      .querySelector("#toolbar")
      .getBoundingClientRect()
      .toJSON(),
    content: document
      .querySelector("#content")
      .getBoundingClientRect()
      .toJSON(),
  }));
  assert.equal(layout.tabs.y, 0);
  assert.equal(layout.tabs.height, 40);
  assert.equal(layout.toolbar.y, 40);
  assert.equal(layout.content.y, 86);
  const windowWidth = await shell.evaluate(() => innerWidth);
  await shell.evaluate(() => document.fonts.ready);
  assert(
    (
      await shell.evaluate(() => getComputedStyle(document.body).fontFamily)
    ).includes("Maple Mono NF CN"),
  );
  await shell.screenshot({ path: join(profile, "home-light.png") });
  const { tab_id } = await api("browser.tabs", {
    action: "create",
    url: origin,
  });
  const web = await until(
    () =>
      browser
        .contexts()[0]
        .pages()
        .find((p) => p.url() === origin + "/"),
    "web",
  );
  await web.locator("#hit").waitFor();
  await until(
    async () =>
      (await shell.locator("#tabs .tab.active").getAttribute("data-tab")) ===
      String(tab_id),
    "shell tab state",
  );
  await click(shell, ".site-indicator");
  const site = shell.locator("dialog .site-details");
  await site.waitFor();
  assert((await site.innerText()).includes(origin));
  assert.equal(await site.locator("dt").count(), 4);
  const suggestionSwitch = shell.locator(
    'dialog [data-pref="search_suggestions"]',
  );
  const beforeSuggestions = await suggestionSwitch.isChecked();
  await suggestionSwitch.click();
  await until(
    async () =>
      (await api("state")).prefs.search_suggestions !== beforeSuggestions,
    "site suggestion switch",
  );
  await suggestionSwitch.click();
  await until(
    async () =>
      (await api("state")).prefs.search_suggestions === beforeSuggestions,
    "restore suggestion switch",
  );
  await shell.locator("dialog [data-action=dialog-close]").click();
  await click(shell, "#address");
  const address = shell.locator("#address");
  await address.fill("ca");
  const suggestions = await popup("address");
  await suggestions.locator("#address-option-1").waitFor();
  const popupState = await api("debug.window");
  assert.equal(
    popupState.popup.rect.width,
    Math.round((await shell.locator("#address-form").boundingBox()).width),
  );
  assert(popupState.views.some((v) => v.id === tab_id && v.visible));
  assert(
    await address.evaluate(
      (el) => document.hasFocus() && el === document.activeElement,
    ),
  );
  await shell.keyboard.type("n");
  await shell.keyboard.press("ArrowDown");
  await suggestions
    .locator('#address-option-1[aria-selected="true"]')
    .waitFor();
  assert.equal(await address.inputValue(), "https://oc.sjtu.edu.cn/");
  await shell.keyboard.press("Escape");
  await until(async () => !(await api("debug.window")).popup, "address close");
  assert.equal(await address.inputValue(), "can");
  await click(shell, '[data-action="menu"]');
  const readingMenu = await popup("menu");
  await click(readingMenu, '[data-cmd="reading-add"]', true);
  await until(
    async () =>
      (await api("state")).prefs.reading.some(
        (link) => link.url === origin + "/",
      ),
    "add reading list",
  );
  await route("gc://reading");
  await shell.locator("[data-delete-reading]").click();
  await until(
    async () =>
      !(await api("state")).prefs.reading.some(
        (link) => link.url === origin + "/",
      ),
    "remove reading list",
  );
  assert(
    (await api("state")).prefs.history.some(
      (link) => link.url === origin + "/",
    ),
    "Removing a reading entry preserves history",
  );
  await api("browser.navigate", { url: origin });
  await web.locator("#hit").waitFor();
  await click(shell, '[data-action="menu"]');
  const menu = await popup("menu");
  await menu.locator('[data-cmd="zoom-in"]').waitFor();
  assert(
    (await api("debug.window")).views.some((v) => v.id === tab_id && v.visible),
    "Web page stays visible under menu",
  );
  if (process.platform === "linux")
    execFileSync("import", [
      "-window",
      "root",
      join(profile, "native-menu.png"),
    ]);
  await click(menu, '[data-cmd="zoom-in"]', true);
  await until(
    async () =>
      (await api("state")).tabs.find((t) => t.id === tab_id).zoom === 120,
    "native zoom",
  );
  assert.equal(
    await shell.evaluate(() => innerWidth),
    windowWidth,
    "Web zoom must not rescale browser chrome",
  );
  await click(menu, '[data-cmd="find"]', true);
  const finder = await popup("find");
  await finder.locator("#find-text").fill("campus");
  const match = (value) =>
    until(
      async () => (await finder.locator("#find-count").textContent()) === value,
      "CEF find match " + value,
    );
  await match("1/2");
  assert.equal((await api("state")).find.active, 1);
  await finder.locator("#find-text").press("Enter");
  await match("2/2");
  await finder.locator("#find-text").press("Shift+Enter");
  await match("1/2");
  await finder.locator("#find-text").fill("missing-keyword");
  await match("0/0");
  await click(finder, '[data-cmd="close"]', true);
  await until(async () => !(await api("debug.window")).popup, "find close");
  await api("browser.bookmarks", { action: "folder", name: "Study" });
  await click(shell, "#bookmark-button");
  const bookmark = await popup("bookmark");
  await bookmark.locator('input[name="title"]').fill("Browser feature test");
  await bookmark.locator('select[name="folder"]').selectOption("Study");
  await click(bookmark, 'button[type="submit"]', true);
  await until(
    async () =>
      (await api("state")).prefs.bookmarks.some(
        (b) => b.url === origin + "/" && b.folder === "Study",
      ),
    "bookmark form save",
  );
  await api("preferences.patch", {
    download_directory: downloads,
    ask_download_location: false,
  });
  const initialBounds = (await api("debug.window")).window;
  await api("debug.bounds", { x: 241, y: 58, width: 960, height: 640 });
  await until(
    async () => (await shell.evaluate(() => innerWidth)) === 960,
    "moved window",
  );
  await web.locator("#file").click();
  await until(
    async () => (await api("state")).downloads.some((d) => d.complete),
    "direct file download",
  );
  assert.equal(
    await readFile(join(downloads, "sample.txt"), "utf8"),
    "GC native download test\n",
  );
  const indicator = shell.locator('[data-action="downloads-popup"]');
  await indicator.locator(".download-done").waitFor({ timeout: 4000 });
  assert.equal(await indicator.locator("strong").textContent(), "100%");
  assert.match(await indicator.getAttribute("title"), /sample\.txt/);
  const notice = await popup("download-notice");
  await notice.locator(".notice-file").waitFor({ timeout: 4000 });
  assert.equal(await notice.locator(".file-title").innerText(), "sample.txt");
  const anchor = await indicator.boundingBox();
  const moved = await api("debug.window");
  const card = moved.popup.rect;
  assert(moved.window.x > 0 && moved.window.y > 0);
  assert.equal(card.x + card.width, Math.round(anchor.x + anchor.width));
  assert.equal(card.y, Math.round(anchor.y + anchor.height + 6));
  assert(card.x >= 0 && card.y + card.height <= moved.window.height);
  await notice.screenshot({ path: join(profile, "download-notice.png") });
  await click(notice, '[data-cmd="close"]', true);
  await until(async () => !(await api("debug.window")).popup, "dismiss notice");
  await api("debug.bounds", initialBounds);
  await until(
    async () => (await shell.evaluate(() => innerWidth)) === windowWidth,
    "restored window",
  );
  const beforeDownloads = await api("state");
  assert.equal(beforeDownloads.active, tab_id);
  await api("preferences.patch", { show_download_notice: false });
  await web.locator("#new-file").click();
  await until(
    async () =>
      (await api("state")).downloads.filter((d) => d.complete).length === 2,
    "second file",
  );
  assert.equal(
    await readFile(join(downloads, "sample (1).txt"), "utf8"),
    "GC native download test\n",
  );
  const returned = async () => {
    const state = await api("state");
    return (
      state.active === tab_id &&
      state.tabs.length === beforeDownloads.tabs.length
    );
  };
  await until(returned, "direct attachment returned to its opener");
  await until(
    async () =>
      (await indicator.getAttribute("title")).includes("sample (1).txt"),
    "second download indicator",
  );
  assert.equal((await api("debug.window")).popup, null);
  await api("preferences.patch", { show_download_notice: true });
  // The search result commits an HTML redirector before the attachment.
  const redirector = "https://www.bing.com/ck/a?gesus-test";
  await web.context().route(redirector, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<p>Redirecting…</p><script>location.replace("${origin}/download-redirect")</script>`,
    }),
  );
  await web
    .locator("#new-slow")
    .evaluate((link, url) => (link.href = url), redirector);
  await web.locator("#new-slow").click();
  const slow = await until(
    async () =>
      (await api("state")).downloads.find(
        (d) => d.name === "slow.bin" && d.received > 0,
      ),
    "slow transfer",
  );
  await until(returned, "redirect tab removed while downloading");
  await web.context().unroute(redirector);
  assert.deepEqual(
    (await api("state")).recently_closed,
    beforeDownloads.recently_closed,
  );
  await downloadChecks({ shell, api, until, popup, click, web, slow });
  await route("gc://downloads");
  await shell.locator(".download-card").first().waitFor();
  assert.equal(await shell.locator(".download-card").count(), 3);
  await shell.screenshot({ path: join(profile, "downloads.png") });
  await route("gc://bookmarks");
  await click(shell, '[data-action="export-bookmarks"]');
  const exported = await until(
    async () =>
      (await api("state")).downloads.find(
        (d) => d.name === "gesus-bookmarks.html" && d.complete,
      ),
    "native bookmark export",
  );
  const afterExport = (await api("state")).downloads;
  assert.equal(
    afterExport.length,
    4,
    "Shell exports must preserve page downloads with the same Chromium ID",
  );
  assert.equal(new Set(afterExport.map((row) => row.id)).size, 4);
  assert.equal(exported.path, join(downloads, "gesus-bookmarks.html"));
  const exportNotice = await popup("download-notice");
  await exportNotice.locator(".notice-file").waitFor({ timeout: 4000 });
  assert.equal(
    await exportNotice.locator(".file-title").innerText(),
    exported.name,
  );
  await until(() => exportNotice.isClosed(), "auto-dismiss completed export");
  assert.equal((await api("state")).downloads.length, 4);
  const html = await readFile(exported.path, "utf8");
  assert(html.includes("<H3>Study</H3>"));
  assert(html.includes(`HREF="${origin}/"`));
  assert(html.includes(">Browser feature test</A>"));
  await route("gc://settings/downloads");
  await shell.locator('[data-pref="ask_download_location"]').waitFor();
  assert(await shell.locator('[data-pref="show_download_notice"]').isChecked());
  assert(
    (await shell.locator(".download-location").innerText()).includes(downloads),
  );
  await route("gc://settings/languages");
  await shell.locator("#language").selectOption("en-US");
  await until(
    async () => (await api("state")).prefs.language === "en-US",
    "English persisted",
  );
  assert(
    (await shell.locator(".settings-detail").innerText()).includes(
      "Browser language",
    ),
  );
  await route("gc://settings/appearance");
  await shell.locator("#font-size").press("End");
  await until(
    async () => (await api("state")).prefs.font_size === 20,
    "font size persisted",
  );
  await until(
    async () =>
      (await web.evaluate(
        () => getComputedStyle(document.documentElement).fontSize,
      )) === "20px",
    "default font size in an existing web view",
  );
  await shell.locator("#theme").selectOption("dark");
  await until(
    async () => (await api("state")).prefs.theme === "dark",
    "dark persisted",
  );
  await route("gc://home");
  await shell.locator(".widget-grid").waitFor();
  await shell.screenshot({ path: join(profile, "home-dark-english.png") });
  await click(shell, '[data-action="menu"]');
  const english = shell.locator("#browser-menu");
  await english.locator('[data-cmd="new"]').waitFor();
  await english.locator('[data-cmd="more"]').click();
  await english.locator('[data-cmd="extensions"]').waitFor();
  await english.locator('[data-cmd="menu-back"]').click();
  assert(await english.evaluate((el) => el.scrollHeight === el.clientHeight));
  assert.equal(
    await english.locator('[data-cmd="new"] span').innerText(),
    "New tab",
  );
  if (process.platform === "linux")
    execFileSync("import", [
      "-window",
      "root",
      join(profile, "native-menu-dark.png"),
    ]);
  await shell.keyboard.press("Escape");
  await english.waitFor({ state: "detached" });
  await api("preferences.patch", { show_bookmarks_bar: true });
  await until(
    () => shell.locator("#bookmark-bar").isVisible(),
    "bookmarks bar toggle",
  );
  await api("browser.tabs", { action: "pin", tab_id });
  await api("browser.tabs", { action: "mute", tab_id });
  assert((await api("state")).tabs.find((t) => t.id === tab_id).pinned);
  assert((await api("state")).tabs.find((t) => t.id === tab_id).muted);
  if (process.platform === "darwin")
    await checkMenuExit({ shell, api, browser, proc, click });
  else await stop();
  for (const context of ["Default", "Shell"]) {
    const chromiumPrefs = JSON.parse(
      await readFile(join(profile, context, "Preferences"), "utf8"),
    );
    assert.equal(chromiumPrefs.download_bubble.partial_view_enabled, false);
    assert.equal(
      chromiumPrefs.download_bubble.partial_view_impressions ?? 0,
      0,
    );
  }
  await launch();
  const saved = await api("state");
  if (process.platform === "darwin")
    assert.equal(saved.prefs.notes, "Last edit before menu exit");
  assert.equal(saved.prefs.language, "en-US");
  assert.equal(saved.prefs.font_size, 20);
  assert.equal(saved.prefs.download_directory, downloads);
  assert(saved.prefs.bookmarks.some((b) => b.folder === "Study"));
  assert.equal(saved.downloads.length, 4);
  assert.equal(
    await shell.locator("[data-transfer]").count(),
    0,
    "No saved download notifications on restart",
  );
  assert.equal(saved.downloads.filter((d) => d.complete).length, 3);
  for (let i = 0; i < 4; i++) {
    await api("browser.navigate", { url: origin + "/fixture-" + i });
    await until(
      async () =>
        (await api("state")).prefs.history.some((l) =>
          l.url.endsWith("fixture-" + i),
        ),
      "history fixture",
    );
  }
  await route("gc://history");
  const visits = shell.locator("[data-visit]");
  const before = await visits.count();
  const firstVisit = shell.locator("[data-delete-history]").first();
  const firstURL = await firstVisit.getAttribute("data-delete-history");
  await firstVisit.click();
  assert(
    (await shell.locator(".visit-preview").innerText()).includes(firstURL),
  );
  await shell.locator(".history-range [data-action=dialog-close]").click();
  assert.equal(await visits.count(), before);
  await firstVisit.click();
  await shell.locator("dialog [data-action=clear-history]").click();
  await until(
    async () => (await visits.count()) === before - 1,
    "single history entry",
  );
  await shell.locator("#manager-search").fill("fixture-");
  await shell.locator("#all-visits").check();
  const day = shell.locator(".history-day summary").first();
  await day.click();
  await until(
    async () => !(await shell.locator("[data-visit]:checked").count()),
    "collapse clears hidden selection",
  );
  await day.click();
  await shell.locator("#all-visits").check();
  await visits.first().uncheck();
  assert.equal(await shell.locator("[data-visit]:checked").count(), 2);
  await shell.locator("#history-selected").click();
  await shell.locator("dialog [data-action=clear-history]").click();
  await until(
    async () => (await visits.count()) === before - 3,
    "delete selected visits",
  );
  await shell.locator("[data-action=confirm-clear-history]").click();
  await shell.locator("#history-period").selectOption("custom");
  await shell.locator(".history-range [name=start]").fill("2020-01-01");
  await shell.locator(".history-range [name=end]").fill("2020-01-02");
  assert(
    await shell.locator("dialog [data-action=clear-history]").isDisabled(),
  );
  await shell.locator("#history-period").selectOption("1");
  await shell.locator("dialog [data-action=clear-history]").click();
  await until(
    async () => !(await api("state")).prefs.history.length,
    "clear last hour",
  );
  assert.equal((await api("state")).downloads.length, 4);
  const lecture =
    "https://v.sjtu.edu.cn/jy-application-resourcemanage-ui/#/play-center?test%2Bfixture";
  const context = browser.contexts()[0];
  await context.route("https://v.sjtu.edu.cn/**", (route) => {
    if (route.request().url().endsWith("/fixture-resource"))
      return route.fulfill({ body: "secure recording" });
    return route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Lecture fixture</title><p>Recording</p>",
    });
  });
  await api("browser.navigate", { url: lecture });
  const player = await until(
    () => context.pages().find((p) => p.url() === lecture),
    "lecture fixture",
  );
  await player
    .locator('meta[content="upgrade-insecure-requests"]')
    .waitFor({ state: "attached", timeout: 5000 });
  assert.equal(await player.title(), "Lecture fixture");
  assert.equal(
    await player.locator("p").evaluate((el) => getComputedStyle(el).fontSize),
    "20px",
  );
  assert.equal(
    await player.evaluate(async () => {
      const response = await fetch("http://v.sjtu.edu.cn/fixture-resource");
      return response.text();
    }),
    "secure recording",
  );
  await appearanceNative({ api, browser, shell, until, context });
  await mixedHistory({ api, until, shell, context, origin });
  await tabsAndAddress({ api, until, shell, context, origin, popup, click });
  await onlineSuggestions({ api, until, shell });
  await checkReader({ api, until, shell, click, context, origin, popup });
  if (process.platform === "darwin")
    await macEditingChecks({
      api,
      until,
      shell,
      click,
      context,
      origin,
      downloads,
      popup,
    });
  assert.deepEqual(errors, []);
  await stop();
} finally {
  await browser?.close().catch(() => {});
  if (proc?.exitCode === null) proc.kill();
  mock.close();
}
