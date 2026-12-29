import { chromium } from "playwright-core";
import { testBrowserArgs, waitForShell } from "./fixtures/shell.mjs";
import {
  cancelUnload,
  checkMacWindow,
  macWindowChecks,
} from "./fixtures/mac-windows.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, stat, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { canvasFixture, fixtureDay } from "./fixtures/canvas.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const profile = await mkdtemp(join(tmpdir(), "gc-session-lifecycle-"));
const shots = process.env.GC_SCREENSHOT_DIR || profile;
await mkdir(shots, { recursive: true });
let origin,
  fixture,
  serial = 0,
  token = "",
  expired = false,
  profileReads = 0,
  loginUA = "",
  rotateNext = false,
  holdFeed = false,
  resumeFeed;
const mock = createServer((req, res) => {
  const u = new URL(req.url, origin || "http://127.0.0.1");
  res.setHeader("Content-Type", "application/json");
  if (u.pathname === "/service") {
    res.writeHead(302, { Location: "/sign-in" });
    res.end();
    return;
  }
  if (u.pathname === "/login/oauth2/callback") {
    res.writeHead(422, { "Content-Type": "text/plain" });
    res.end("Session expired");
    return;
  }
  if (u.pathname === "/fixture/login") {
    token = "offline-session-" + ++serial;
    expired = false;
    loginUA = req.headers["user-agent"] || "";
    rotateNext = true;
    res.setHeader(
      "Set-Cookie",
      "campus-session=" + token + "; HttpOnly; Path=/",
    );
    res.end("{}");
    return;
  }
  if (
    u.pathname.endsWith("/profile") ||
    u.pathname === "/api/v1/profile-complete"
  ) {
    profileReads++;
    if (
      expired ||
      (req.headers["user-agent"] || "") !== loginUA ||
      !token ||
      !(req.headers.cookie || "").includes("campus-session=" + token)
    ) {
      res.writeHead(401);
      res.end("{}");
      return;
    }
    if (rotateNext && u.pathname.endsWith("/profile")) {
      rotateNext = false;
      token = "offline-renewed-" + ++serial;
      res.setHeader(
        "Set-Cookie",
        "campus-session=" + token + "; HttpOnly; Path=/",
      );
      res.writeHead(302, { Location: "/api/v1/profile-complete" });
      res.end();
      return;
    }
    res.end(
      JSON.stringify({
        id: fixture.user_id,
        name: "本机测试账号",
        calendar: { ics: fixture.feed_url },
      }),
    );
    return;
  }
  if (u.pathname.endsWith(".ics")) {
    res.setHeader("Content-Type", "text/calendar");
    if (holdFeed) resumeFeed = () => res.end(fixture.ics);
    else res.end(fixture.ics);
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
    `<!doctype html><title>Session fixture</title><body style="font:18px system-ui;background:white">
    <script>window.resizes = []; addEventListener('resize', () => window.resizes.push([innerWidth, innerHeight]));</script>
    <label>测试用昵称<input id="nickname" autocomplete="off"></label>
    <button id="login" onclick="fetch('/fixture/login',{method:'POST'}).then(()=>location.href='/dashboard')">登录</button>
    <button id="mode" data-clicks="0" onclick="this.dataset.clicks++">切换显示方式</button>`,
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
let proc, browser, control, shell;
const errors = [];
async function until(fn, label) {
  for (let i = 0; i < 280; i++) {
    const result = await fn();
    if (result) return result;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Timeout: " + label);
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
    if (
      /panicked|FATAL|assertion failed|uncaught exception/i.test(b.toString())
    )
      errors.push(b.toString());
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
  shell = await waitForShell(browser, { acceptCampus: false });
  if (process.platform === "darwin") await checkMacWindow(api);
  shell.on("pageerror", (e) => errors.push(e.message));
  await shell.locator("#account-button").waitFor();
}
async function stop() {
  await api("window.close");
  await until(() => proc.exitCode !== null, "clean exit");
  assert.equal(proc.exitCode, 0);
  await browser.close().catch(() => {});
  browser = null;
}
function openPages() {
  const contexts = browser.contexts();
  assert(
    browser.isConnected() &&
      contexts.includes(shell.context()) &&
      !shell.isClosed(),
    "Lost the shell while listing pages " +
      JSON.stringify({
        connected: browser.isConnected(),
        contexts: contexts.length,
        shellClosed: shell.isClosed(),
        exitCode: proc.exitCode,
        signal: proc.signalCode,
        errors,
      }),
  );
  return contexts.flatMap((context) => context.pages());
}
async function physicalClick(page, selector, surface = "shell", window_id = 1) {
  const box = await page.locator(selector).boundingBox();
  assert(box);
  let offset = { x: 0, y: 0 };
  if (surface !== "shell") {
    const layout = await api("debug.window", { window_id });
    if (surface === "login") offset = layout.auxiliary.at(-1).rect;
    else if (surface === "popup") offset = layout.popup.rect;
    else {
      const view = layout.views.find((v) => v.visible);
      assert.deepEqual(view?.overlay, layout.requested);
      offset = layout.requested;
    }
  }
  const sent = Date.now();
  await api("debug.pointer", {
    window_id,
    x: Math.round(box.x + box.width / 2 + offset.x),
    y: Math.round(box.y + box.height / 2 + offset.y),
  });
  return sent;
}
async function clickInput(page, selector, surface, windowId = 1) {
  await page.evaluate(() => {
    window.firstPointer = null;
    document.addEventListener(
      "pointerdown",
      (event) => {
        window.firstPointer = {
          at: Date.now(),
          target: event.target.id,
          trusted: event.isTrusted,
        };
      },
      { once: true, capture: true },
    );
  });
  const sent = await physicalClick(page, selector, surface, windowId);
  const label = surface + "/" + windowId + " " + selector;
  try {
    await page.waitForFunction(() => window.firstPointer, null, {
      polling: 20,
      timeout: 3000,
    });
    const hit = await page.evaluate(() => window.firstPointer);
    assert(hit.trusted);
    assert.equal("#" + hit.target, selector);
    await page.locator(selector + ":focus").waitFor({ timeout: 3000 });
    console.log(label + " first_click=ok pointer_ms=" + (hit.at - sent));
  } catch (error) {
    console.error(
      label + " first_click=failed elapsed_ms=" + (Date.now() - sent),
    );
    throw error;
  }
}
async function clickAndType(page, surface, windowId = 1) {
  await clickInput(page, "#nickname", surface, windowId);
  await page.keyboard.type("student");
  assert.equal(await page.locator("#nickname").inputValue(), "student");
}
// Playwright page clicks bypass native hit testing.
async function signedOutTab() {
  const { tab_id } = await api("browser.tabs", {
    action: "create",
    url: origin + "/service",
  });
  const page = await until(
    () => openPages().find((p) => p.url() === origin + "/sign-in"),
    "redirect to signed-out page",
  );
  await page.locator("#nickname").waitFor();
  await shell.locator(`#tabs .tab.active[data-tab="${tab_id}"]`).waitFor();
  await clickAndType(page, "web");
  if (process.platform === "darwin") {
    const { shell: bounds } = await api("debug.window");
    assert(
      !(await page.evaluate(() => window.resizes)).some(
        ([w, h]) => w === bounds.width && h === bounds.height,
      ),
      "window layout leaked its full size to the web renderer",
    );
    await cancelUnload(page, () => api("window.close"));
  }
  await clickInput(shell, "#address", "shell");
  await shell.keyboard.type("test");
  assert.match(await shell.locator("#address").inputValue(), /test/);
  await physicalClick(shell, '#tabs .tab[data-tab="1"]');
  await until(
    async () => (await api("state")).active === 1,
    "home with hidden login tab",
  );
  assert((await api("debug.window")).views.every((v) => !v.visible));
  await physicalClick(shell, `#tabs .tab[data-tab="${tab_id}"]`);
  await until(
    async () => (await api("state")).active === tab_id,
    "return to login tab",
  );
  assert.equal(await page.locator("#nickname").inputValue(), "student");
  const close = () =>
    physicalClick(shell, `#tabs .tab[data-tab="${tab_id}"] button`);
  if (process.platform === "darwin") {
    await cancelUnload(page, close);
    assert.equal((await api("state")).tabs.length, 2);
    await physicalClick(page, "#mode", "web");
    await page.locator("#mode[data-clicks='1']").waitFor({ timeout: 3000 });
    assert.equal(await page.locator("#nickname").inputValue(), "student");
  }
  await close();
  await until(
    async () => (await api("state")).tabs.length === 1,
    "close login tab",
  );
  assert.equal(profileReads, 0);
}
async function loginView() {
  await shell.locator("#login-viewport").waitFor();
  const web = await until(
    () => openPages().find((p) => p.url().startsWith(origin)),
    "native login view",
  );
  await until(async () => {
    const layer = (await api("debug.window")).auxiliary.at(-1);
    const actual = layer?.visible && layer.rect;
    const expected = await shell.locator("#login-viewport").boundingBox();
    return (
      actual &&
      expected &&
      Math.abs(actual.x - expected.x) < 1 &&
      Math.abs(actual.y - expected.y) < 1 &&
      Math.abs(actual.height - expected.height) < 1 &&
      Math.abs(actual.width - expected.width) < 1 &&
      (await web.evaluate(
        ({ width, height }) =>
          innerWidth === width &&
          innerHeight === height &&
          performance.getEntriesByName("first-contentful-paint").length > 0,
        actual,
      ))
    );
  }, "native login bounds");
  await web.locator("#login").waitFor();
  return web;
}
async function clickLogin(page, surface, step) {
  // Successful sign-in can destroy the document before the next poll.
  const request = page
    .waitForRequest(
      (r) => r.url() === origin + "/fixture/login" && r.method() === "POST",
      { timeout: 3000 },
    )
    .then(() => Date.now());
  const [sent, received] = await Promise.all([
    physicalClick(page, "#login", surface),
    request,
  ]).catch((error) => {
    console.error(step + " #login first_click=failed");
    throw error;
  });
  console.log(step + " #login first_click=ok request_ms=" + (received - sent));
}
async function loginPanel() {
  await physicalClick(shell, "#account-button");
  const web = await loginView();
  await clickAndType(web, "login");
  holdFeed = true;
  try {
    await clickLogin(web, "login", "sign-in");
    await until(async () => {
      if (!resumeFeed || !web.isClosed()) return false;
      const s = await api("state");
      return !s.auth.login_open && s.canvas.status === "syncing";
    }, "sign-in closes before calendar download completes");
  } finally {
    holdFeed = false;
    resumeFeed?.();
  }
  await until(async () => {
    const s = await api("state");
    return (
      s.auth.status === "connected" &&
      !s.auth.login_open &&
      s.campus.canvas?.data.assignments.length === 8
    );
  }, "authenticated data and automatic login close");
  assert.equal((await api("state")).tabs.length, 1);
  await until(
    () =>
      web.isClosed() && !openPages().some((p) => p.url().startsWith(origin)),
    "temporary login view destroyed",
  );
}
try {
  await launch();
  assert.equal((await api("state")).tabs.length, 1);
  const consent = shell.locator("#campus-consent");
  await consent.waitFor();
  await shell.emulateMedia({ forcedColors: "active" });
  const consentTree = await consent.ariaSnapshot();
  assert.match(
    consentTree,
    /dialog "(校园服务与隐私|Campus services and privacy)/i,
  );
  assert.match(consentTree, /checkbox/);
  assert(
    await consent
      .locator('[value="cancel"]')
      .evaluate((el) => el.matches(":focus")),
  );
  await shell.keyboard.press("Shift+Tab");
  assert(
    await consent
      .locator("#consent-check")
      .evaluate((el) => el.matches(":focus-visible")),
  );
  await shell.keyboard.press("Space");
  assert(await consent.locator('[value="allow"]').isEnabled());
  await shell.keyboard.press("Space");
  await shell.emulateMedia({ forcedColors: "none" });
  assert(await consent.locator('[value="allow"]').isDisabled());
  assert.equal(profileReads, 0);
  await assert.rejects(api("auth.open"), /consent_required/);
  await api("preferences.patch", { campus_consent: true });
  assert.equal((await api("state")).prefs.campus_consent, null);
  await consent.locator('[value="decline"]').click();
  await consent.waitFor({ state: "detached" });
  await stop();
  await launch();
  assert.equal(await shell.locator("#campus-consent").count(), 0);
  assert.equal((await api("state")).prefs.campus_consent, false);
  await assert.rejects(api("campus.services"), /consent_required/);
  await assert.rejects(stat(join(profile, "campus-credentials.json")), {
    code: "ENOENT",
  });
  await signedOutTab();
  await physicalClick(shell, "#account-button");
  await shell.locator("#consent-check").check();
  await shell.locator('#campus-consent [value="allow"]').click();
  await shell.locator("#campus-consent").waitFor({ state: "detached" });

  let cancelled = await loginView();
  // A renderer exit must leave a usable retry action without replacing the
  // account or replaying a login request.
  const session = await cancelled.context().newCDPSession(cancelled);
  const crashed = cancelled.waitForEvent("crash", { timeout: 5000 });
  void session.send("Page.crash").catch(() => {});
  await crashed;
  await shell
    .locator('#campus-login [role="alert"]')
    .waitFor({ timeout: 5000 });
  assert.equal((await api("debug.window")).auxiliary.at(-1).visible, false);
  await physicalClick(shell, '[data-action="restart-login"]');
  await until(() => cancelled.isClosed(), "discard crashed login");
  cancelled = await loginView();
  if (process.platform === "darwin") {
    await cancelled.evaluate(() => {
      document.cookie = "old_attempt=1; path=/";
      localStorage.setItem("old_attempt", "1");
    });
    const first = cancelled;
    await first.goto(origin + "/login/oauth2/callback", {
      waitUntil: "commit",
    });
    await until(
      () => first.isClosed(),
      "one retry with a clean sign-in session",
    );
    cancelled = await loginView();
    assert(
      await cancelled.evaluate(
        () =>
          !document.cookie.includes("old_attempt") &&
          !localStorage.getItem("old_attempt"),
      ),
    );
    await cancelled.goto(origin + "/login/oauth2/callback");
    await shell.locator('#campus-login [role="alert"]').waitFor();
    assert.equal((await api("debug.window")).auxiliary.at(-1).visible, false);
    const previous = cancelled;
    await physicalClick(shell, '[data-action="restart-login"]');
    await until(() => previous.isClosed(), "discard failed sign-in");
    cancelled = await loginView();
    assert.equal(cancelled.url(), origin + "/");
  }
  await physicalClick(shell, '[data-action="close-login"]');
  await until(
    async () => cancelled.isClosed() && !(await api("state")).auth.login_open,
    "cancel login",
  );
  assert.equal((await api("state")).tabs.length, 1);
  await loginPanel();
  await until(
    async () => (await shell.locator("#login-viewport").count()) === 0,
    "dialog cleanup",
  );
  // Keep the dashboard on the fixture's Shanghai week without changing login timers.
  await shell.clock.setFixedTime(new Date(`${fixtureDay}T04:00:00Z`));
  await shell.locator('.todo-rings[aria-label="8 项完成，共 8 项"]').waitFor();
  await shell.locator("#content").evaluate((e) => (e.scrollTop = 0));
  await shell.screenshot({ path: join(shots, "dashboard-light.png") });
  await shell
    .locator(".better-todo")
    .screenshot({ path: join(shots, "todo-light.png") });
  await api("browser.navigate", { url: "gc://settings/appearance" });
  await shell.locator("#theme").selectOption("dark");
  await api("browser.navigate", { url: "gc://home" });
  await shell.locator(".widget-grid").waitFor();
  await until(
    async () => (await shell.locator("#address").inputValue()) === "gc://home",
    "home navigation before dark screenshot",
  );
  await shell.locator("#content").evaluate((e) => (e.scrollTop = 0));
  await shell.screenshot({ path: join(shots, "dashboard-dark.png") });
  await shell
    .locator(".better-todo")
    .screenshot({ path: join(shots, "todo-dark.png") });
  await physicalClick(shell, "#account-button");
  const profilePanel = await until(
    () => openPages().find((p) => p.url().includes("surface=account")),
    "campus profile panel",
  );
  await profilePanel.locator(".profile-heading h2").waitFor();
  assert.equal(
    await profilePanel.locator(".profile-heading h2").innerText(),
    "本机测试账号",
  );
  await profilePanel.screenshot({ path: join(shots, "account-dark.png") });
  const reads = profileReads;
  await api("auth.open");
  await until(
    async () =>
      profileReads > reads && (await api("state")).auth.status === "connected",
    "revalidate active session",
  );
  assert.deepEqual((await api("debug.window")).auxiliary, []);
  assert.equal(await shell.locator("#login-viewport").count(), 0);
  let saved = JSON.parse(
    await readFile(join(profile, "campus-credentials.json"), "utf8"),
  );
  assert(
    saved.cookies.some(
      (c) => c.name === "campus-session" && c.http_only && c.expires === null,
    ),
  );
  assert.equal(
    (await stat(join(profile, "campus-credentials.json"))).mode & 0o777,
    0o600,
  );
  assert(!JSON.stringify(await api("state")).includes(token));
  const before = profileReads;
  await stop();
  await launch();
  await until(async () => {
    const s = await api("state");
    return s.auth.status === "connected" && profileReads > before;
  }, "startup fetch using saved session without opening a website");
  assert.equal(await shell.locator("#campus-consent").count(), 0);
  assert.equal((await api("state")).tabs.length, 1);
  assert(!openPages().some((p) => p.url().startsWith(origin)));
  if (process.platform === "darwin") {
    await api("preferences.patch", { canvas_auto_sync: false });
    await api("auth.open", { fresh: true });
    const rejected = await loginView();
    await rejected.evaluate(() => {
      document.cookie = "campus-session=rejected; path=/";
      location.href = "/dashboard";
    });
    await shell.locator('#campus-login [role="alert"]').waitFor();
    await physicalClick(shell, '[data-action="close-login"]');
    await until(() => rejected.isClosed(), "discard rejected session");
    assert.equal((await api("state")).auth.status, "connected");
    await api("preferences.patch", { canvas_auto_sync: true });
  }
  expired = true;
  await api("campus.refresh", { service: "canvas" });
  await until(
    async () => (await api("state")).auth.status === "needs_login",
    "server-side session expiry detected",
  );
  assert.equal((await api("state")).auth.login_open, false);
  await shell.locator('[data-widget="assignments"] .bc-sync').click();
  let login = await loginView();
  if (process.platform === "darwin") {
    const shared = login;
    await physicalClick(shell, '[data-action="restart-login"]');
    await until(() => shared.isClosed(), "discard old login cookies");
    login = await loginView();
    assert(
      await login.evaluate(() => !document.cookie.includes("old_attempt")),
    );
  }
  await clickLogin(login, "login", "renewal");
  await until(
    async () =>
      (await api("state")).auth.status === "connected" && login.isClosed(),
    "renewed session and temporary login view destroyed",
  );
  assert(!openPages().some((p) => p.url().startsWith(origin)));
  assert.equal((await api("state")).tabs.length, 1);
  expired = true;
  const created = await api("browser.tabs", {
    action: "create",
    url: origin + "/manual",
  });
  const manual = await until(
    () => openPages().find((p) => p.url() === origin + "/manual"),
    "normal campus browsing",
  );
  await manual.locator("#login").waitFor();
  await clickLogin(manual, "web", "manual");
  await until(async () => {
    const s = await api("state");
    return (
      s.auth.status === "connected" &&
      s.tabs.some((t) => t.id === created.tab_id)
    );
  }, "passive capture from a campus page");
  assert.equal((await api("state")).tabs.length, 2);
  saved = JSON.parse(
    await readFile(join(profile, "campus-credentials.json"), "utf8"),
  );
  assert(saved.cookies.some((c) => c.value === token));
  if (process.platform === "darwin") {
    await macWindowChecks({
      primary: manual,
      primaryShell: shell,
      profile,
      api,
      browser,
      proc,
      origin,
      until,
      physicalClick,
      clickAndType,
    });
    await assert.rejects(stat(join(profile, "control.json")), {
      code: "ENOENT",
    });
  } else {
    await api("browser.tabs", { action: "close", tab_id: created.tab_id });
    await api("browser.navigate", {
      tab_id: (await api("state")).active,
      url: "gc://settings/privacy",
    });
    const manage = shell.locator("[data-action=campus-privacy]");
    await manage.click();
    const dialog = shell.locator("#campus-consent");
    await dialog.waitFor();
    assert.match(await dialog.ariaSnapshot(), /当前已授权|Currently enabled/);
    await shell.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert(await manage.evaluate((el) => el.matches(":focus")));
    assert.equal((await api("state")).prefs.campus_consent, true);
    await manage.click();
    await dialog.waitFor();
    assert.equal(
      await dialog.locator("#consent-check, [value=allow]").count(),
      0,
    );
    assert.match(
      await dialog.locator("header").innerText(),
      /当前已授权|Currently enabled/,
    );
    await dialog.locator(".campus-scope summary").click();
    assert.match(await dialog.innerText(), /degree.gc.sjtu.edu.cn/);
    await dialog.locator("#clear-sync").check();
    await dialog.locator("[value=cancel]").click();
    await dialog.waitFor({ state: "detached" });
    assert.equal((await api("state")).prefs.campus_consent, true);
    await stat(join(profile, "canvas-cache.json"));
    await manage.click();
    await dialog.locator("[value=decline]").click();
    await dialog.waitFor({ state: "detached" });
    assert.equal((await api("state")).prefs.campus_consent, false);
    for (const file of ["campus-credentials.json", "canvas-cache.json"])
      await stat(join(profile, file));
    await manage.click();
    await dialog.locator("#clear-sync").check();
    await dialog.locator("[value=decline]").click();
    await dialog.waitFor({ state: "detached" });
    for (const file of ["campus-credentials.json", "canvas-cache.json"])
      await assert.rejects(stat(join(profile, file)), { code: "ENOENT" });
    await stop();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close().catch(() => {});
  if (proc && proc.exitCode === null) proc.kill();
  mock.close();
}
