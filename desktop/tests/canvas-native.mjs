import { chromium } from "playwright-core";
import { testBrowserArgs, waitForShell } from "./fixtures/shell.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, mkdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { canvasFixture } from "./fixtures/canvas.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../.."),
  profile = await mkdtemp(join(tmpdir(), "gc-canvas-native-"));
const out = process.env.GC_SCREENSHOT_DIR || profile;
await mkdir(out, { recursive: true });
let logged = false,
  origin,
  fixture;
const calls = [];
const mock = createServer((req, res) => {
  const u = new URL(req.url, origin || "http://127.0.0.1");
  calls.push([req.method, u.pathname]);
  res.setHeader("Content-Type", "application/json");
  if (u.pathname === "/fixture/login") {
    logged = true;
    res.setHeader(
      "Set-Cookie",
      "campus-session=fixture; HttpOnly; Path=/; Max-Age=3600",
    );
    res.end("{}");
    return;
  }
  if (u.pathname === "/fixture/logout") {
    logged = false;
    res.end("{}");
    return;
  }
  if (u.pathname.endsWith("/profile")) {
    if (!logged) {
      res.writeHead(401);
      res.end("{}");
    } else
      res.end(
        JSON.stringify({
          id: fixture.user_id,
          short_name: fixture.name,
          calendar: { ics: fixture.feed_url },
        }),
      );
    return;
  }
  if (u.pathname.endsWith(".ics")) {
    res.setHeader("Content-Type", "text/calendar");
    res.end(fixture.ics);
    return;
  }
  if (u.pathname === "/api/v1/planner/items") {
    res.end(JSON.stringify(fixture.planner));
    return;
  }
  if (u.pathname === "/api/v1/courses") {
    res.end(JSON.stringify(fixture.courses));
    return;
  }
  if (u.pathname.endsWith("/graded_submissions")) {
    res.end(JSON.stringify(fixture.feedback));
    return;
  }
  if (u.pathname === "/api/v1/announcements") {
    res.end(JSON.stringify(fixture.announcements));
    return;
  }
  if (u.pathname.endsWith("/todo")) {
    res.end("[]");
    return;
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(
    "<!doctype html><title>Offline Canvas fixture</title><button id=\"login\" onclick=\"fetch('/fixture/login',{method:'POST'}).then(()=>location.reload())\">登录</button>",
  );
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
origin = "http://127.0.0.1:" + mock.address().port;
fixture = canvasFixture(origin);
const listener = createServer();
await new Promise((r) => listener.listen(0, "127.0.0.1", r));
const port = listener.address().port;
await new Promise((r) => listener.close(r));
const bin = process.env.GC_BROWSER_BINARY || join(root, "target/debug/gesus");
let proc, browser, control;
const errors = [];
async function until(fn, label) {
  for (let i = 0; i < 220; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Timeout: " + label);
}
async function api(method, params = {}, external = false) {
  const r = await fetch(control.url + "/api", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + control.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ method, params, external }),
  });
  return r.json();
}
async function launch() {
  proc = spawn(
    bin,
    [
      ...testBrowserArgs(port),
      "--disable-gpu",
      "--force-device-scale-factor=1",
      ...(process.platform === "linux" ? ["--ozone-platform=x11"] : []),
    ],
    {
      cwd: dirname(bin),
      env: {
        ...process.env,
        GESUS_PROFILE: profile,
        GC_CANVAS_TEST_ORIGIN: origin,
        LD_LIBRARY_PATH: dirname(bin),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  proc.stderr.on("data", (b) => {
    if (/panicked|FATAL|assertion failed/i.test(b.toString()))
      errors.push(b.toString());
  });
  await until(async () => {
    try {
      control = JSON.parse(
        await readFile(join(profile, "control.json"), "utf8"),
      );
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
      return true;
    } catch {
      return false;
    }
  }, "launch");
}
async function stop() {
  await api("window.close");
  await until(() => proc.exitCode !== null, "clean exit");
  assert.equal(proc.exitCode, 0);
  await browser?.close().catch(() => {});
  browser = null;
}
try {
  await launch();
  const shell = await waitForShell(browser);
  const ctx = shell.context();
  await shell.clock.install({ time: new Date("2026-12-24T04:00:00Z") });
  await shell.reload();
  shell.on("pageerror", (e) => errors.push(e.message));
  await shell.locator('[data-widget="assignments"]').waitFor();
  const tab = (
    await api("browser.tabs", { action: "create", url: origin + "/" })
  ).tab_id;
  const web = await until(
    () => ctx.pages().find((p) => p.url() === origin + "/"),
    "mock Canvas",
  );
  await until(
    async () =>
      ["needs_login", "not_connected"].includes(
        (await api("state")).canvas.status,
      ),
    "detect unauthenticated session",
  );
  assert.equal((await api("state")).canvas.subscribed, false);
  await web.locator("#login").click();
  await until(async () => {
    const s = await api("state");
    return (
      s.canvas.subscribed && s.campus.canvas?.data.assignments?.length === 8
    );
  }, "automatic ICS and Planner after login");
  let state = await api("state");
  assert(!JSON.stringify(state).includes("OFFLINE_SECRET"));
  assert(!JSON.stringify(state).includes("BEGIN:VCALENDAR"));
  assert.equal(state.campus.canvas.data.feedback[0].score, 16);
  const initialCampus = state.campus_revision;
  const unchanged = await api("state", { campus_revision: initialCampus });
  assert.equal(unchanged.campus, null, "reuse the unchanged calendar");
  assert.equal(unchanged.campus_revision, initialCampus);
  assert(unchanged.prefs, "preferences and campus snapshots are independent");
  const prefs = state.prefs;
  prefs.mcp_enabled = true;
  prefs.notice_filters = { jwc: false, gc: false, canvas: true, topics: "" };
  await api("preferences.save", prefs);
  const denied = await api("canvas.source", {}, true);
  assert(denied.error);
  assert((await api("campus.query", { service: "canvas" }, true)).error);
  await api("preferences.patch", { mcp_campus_access: true });
  const query = await api("campus.query", { service: "canvas" }, true);
  assert(!query.error);
  assert(!JSON.stringify(query).includes("OFFLINE_SECRET"));
  const cached = await readFile(join(profile, "canvas-cache.json"), "utf8");
  assert(cached.includes("OFFLINE_SECRET"));
  if (process.platform !== "win32")
    assert.equal(
      (await stat(join(profile, "canvas-cache.json"))).mode & 0o777,
      0o600,
    );
  await api("browser.tabs", { action: "activate", tab_id: 1 });
  await api("browser.navigate", { tab_id: 1, url: "gc://home" });
  await shell.locator(".todo-rings strong").waitFor();
  assert.equal(await shell.locator(".todo-rings strong").textContent(), "100%");
  assert.equal(
    await shell.locator(".todo-rings > div > span").textContent(),
    "8/8",
  );
  await api("debug.resize", { width: 760, height: 1800 });
  await shell.waitForTimeout(300);
  await shell
    .locator(".better-todo")
    .screenshot({ path: join(out, "canvas-todo-ring.png") });
  await api("debug.resize", { width: 1380, height: 900 });
  await shell.locator('[data-action="canvas-add"]').click();
  await shell.locator('#canvas-add-task [name="title"]').fill("本机复习任务");
  await shell.locator('#canvas-add-task button[type="submit"]').click();
  assert.equal(
    await shell.locator(".todo-rings > div > span").textContent(),
    "8/9",
  );
  await shell.locator('.bc-task input[type="checkbox"]').click();
  assert.equal(await shell.locator(".todo-rings strong").textContent(), "100%");
  await shell.locator('[data-canvas-tab="done"]').click();
  assert.equal(await shell.locator(".bc-task").count(), 9);
  await shell.locator('[data-widget="notices"] .bc-announcement').waitFor();
  await shell.locator("[data-dismiss]").click();
  assert.equal(await shell.locator(".bc-task").count(), 9);
  assert.equal(await shell.locator(".bc-announcement").count(), 0);
  await until(
    async () => (await api("state")).prefs.dismissed_announcements.length === 1,
    "local dismissal saved",
  );
  await shell.locator('[data-action="restore-announcements"]').click();
  assert.equal(await shell.locator(".bc-announcement").count(), 1);
  await shell.locator("#canvas-period").selectOption("day");
  assert((await shell.locator(".bc-period").innerText()).includes("12 / 24"));
  await shell.locator('[data-canvas-step="1"]').click();
  assert((await shell.locator(".bc-period").innerText()).includes("12 / 25"));
  await api("browser.navigate", { url: "gc://calendar" });
  await shell.locator(".calendar-month").waitFor();
  await shell
    .locator('.calendar-month [data-calendar-day="2026-12-24"]')
    .click();
  assert((await shell.locator(".day-detail").innerText()).includes("两天活动"));
  await shell.screenshot({ path: join(out, "canvas-personal-calendar.png") });
  await api("browser.tabs", { action: "close", tab_id: tab });
  fixture.ics = fixture.ics.replace("两天活动", "更新后的活动");
  await api("campus.refresh", { service: "canvas" });
  await until(
    async () =>
      JSON.stringify((await api("state")).campus.canvas?.data.events).includes(
        "更新后的活动",
      ),
    "private subscription refresh without open tab",
  );
  assert(
    calls
      .filter(([method]) => method !== "GET")
      .every(([, path]) => path === "/fixture/login"),
  );
  // The fixture changes the authenticated profile without rotating its cookie.
  // The credential revision also keys the Rust timetable and planner caches.
  const account = (await api("state")).auth;
  fixture.user_id = "offline-different-user";
  fixture.planner = fixture.planner.slice(0, 2);
  fixture.ics = fixture.ics.replace(/BEGIN:VEVENT[\s\S]*?END:VEVENT\r\n/g, "");
  fixture.feedback = [];
  const switched = (
    await api("browser.tabs", { action: "create", url: origin + "/" })
  ).tab_id;
  await api("campus.refresh", { service: "canvas" });
  await until(async () => {
    const value = await api("state");
    return (
      value.campus.canvas?.data.user_id === "offline-different-user" &&
      value.campus.canvas.data.assignments.length === 2
    );
  }, "account switch clears previous personal cache");
  const changed = await api("state", { campus_revision: initialCampus });
  assert(changed.campus_revision > initialCampus);
  assert.equal(changed.campus.canvas.data.user_id, "offline-different-user");
  assert.equal(changed.auth.cookie_count, account.cookie_count);
  assert(
    changed.auth.revision > account.revision,
    "retire daily data after a same-cookie account change",
  );
  // Inspect the first script in a real CEF document, before any load event.
  // The test origin handles sync and this page serves all site requests locally.
  const overview = await until(
    () => ctx.pages().find((p) => p.url() === origin + "/"),
    "second Canvas tab",
  );
  await overview.route("https://oc.sjtu.edu.cn/**", (route) =>
    route.request().isNavigationRequest()
      ? route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><script>
            window.initialScheme = getComputedStyle(document.documentElement).colorScheme;
          </script><main id="dashboard">Original</main>`,
        })
      : route.fulfill({ status: 200, json: [] }),
  );
  for (const theme of ["dark", "light"]) {
    const changed = await api("preferences.patch", {
      theme,
      canvas_plus: true,
      canvas_theme: true,
      canvas_dashboard: true,
    });
    assert(changed.ok, changed.error);
    await overview.goto("https://oc.sjtu.edu.cn/dashboard");
    assert.equal(await overview.evaluate(() => window.initialScheme), theme);
    await overview.waitForFunction(
      () =>
        !window[Symbol.for("gesus.canvas.first-view")] &&
        !!window[Symbol.for("gesus.canvas.theme")],
      undefined,
      { timeout: 5000 },
    );
  }
  await api("preferences.patch", { canvas_plus: false });
  await overview.goto("https://oc.sjtu.edu.cn/dashboard");
  assert.equal(await overview.evaluate(() => window.initialScheme), "normal");
  await overview.locator("#dashboard").waitFor({ timeout: 1000 });
  await api("preferences.patch", { canvas_plus: true, theme: "light" });
  await api("preferences.patch", { theme: "dark" });
  await overview.goto("https://oc.sjtu.edu.cn/");
  assert.equal(await overview.evaluate(() => window.initialScheme), "dark");
  await api("browser.tabs", { action: "close", tab_id: switched });
  await stop();
  await launch();
  state = await api("state");
  assert.equal(state.campus.canvas.data.assignments.length, 2);
  assert(state.prefs.todos.some((t) => t.text === "本机复习任务" && t.done));
  await api("preferences.patch", { canvas_auto_sync: false });
  async function renewConsent() {
    const previous = await api("state");
    await api("auth.consent", { allow: false });
    const disabled = await api("state", {
      campus_revision: previous.campus_revision,
    });
    assert.deepEqual(disabled.campus, {});
    assert(disabled.campus_revision > previous.campus_revision);
    await api("auth.consent", { allow: true });
    return api("state");
  }
  const old = await renewConsent();
  const renewed = await renewConsent();
  const delayed = await api("canvas.store", {
    revision: old.canvas.revision,
    data: { ...old.campus.canvas.data, assignments: [] },
  });
  assert.equal(
    delayed.stale,
    true,
    "reject a worker from a previous consent period",
  );
  assert(renewed.auth.revision > old.auth.revision);
  const invalid = await api("canvas.store", {
    revision: renewed.canvas.revision,
    data: { ...renewed.campus.canvas.data, events: [null] },
  });
  assert.equal(invalid.stale, true);
  assert.equal((await api("state")).campus.canvas.data.assignments.length, 2);
  await stop();
  assert.deepEqual(errors, []);
} finally {
  await browser?.close().catch(() => {});
  if (proc && proc.exitCode === null) proc.kill();
  mock.close();
}
