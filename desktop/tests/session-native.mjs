// Functional session lifecycle. Uses only a local simulated campus and synthetic credentials.
import { chromium } from "playwright-core";
import { waitForShell } from "./fixtures/shell.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, stat, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { canvasFixture } from "./fixtures/canvas.mjs";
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
  rotateNext = false;
const mock = createServer((req, res) => {
  const u = new URL(req.url, origin || "http://127.0.0.1");
  res.setHeader("Content-Type", "application/json");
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
    "<!doctype html><title>软件内校园登录</title><body style=\"font:18px system-ui;background:white\"><h1>本机测试登录页</h1><p>此页面模拟学校登录，仅供自动化测试。</p><button id=\"login\" onclick=\"fetch('/fixture/login',{method:'POST'}).then(()=>location.href='/dashboard')\">模拟用户登录</button>",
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
      "--remote-debugging-port=" + port,
      "--disable-gpu",
      "--force-device-scale-factor=1",
      "--ozone-platform=x11",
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
      if (control.pid !== proc.pid) return false;
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
      return true;
    } catch {
      return false;
    }
  }, "launch");
  shell = await waitForShell(browser, { acceptCampus: false });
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
async function physicalClick(page, selector, insideLogin = false) {
  const box = await page.locator(selector).boundingBox();
  assert(box);
  const offset = insideLogin
    ? (await api("debug.window")).auxiliary.at(-1).rect
    : { x: 0, y: 0 };
  await api("debug.pointer", {
    x: Math.round(box.x + box.width / 2 + offset.x),
    y: Math.round(box.y + box.height / 2 + offset.y),
  });
}
async function loginPanel() {
  await physicalClick(shell, "#account-button");
  await shell.locator("#login-viewport").waitFor();
  const web = await until(
    () =>
      browser
        .contexts()[0]
        .pages()
        .find((p) => p.url().startsWith(origin)),
    "native login view",
  );
  await until(async () => {
    const actual = (await api("debug.window")).auxiliary.at(-1)?.rect;
    const expected = await shell.locator("#login-viewport").boundingBox();
    return (
      actual &&
      expected &&
      Math.abs(actual.x - expected.x) < 1 &&
      Math.abs(actual.y - expected.y) < 1 &&
      Math.abs(actual.width - expected.width) < 1
    );
  }, "native login bounds");
  await physicalClick(web, "#login", true);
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
      !browser
        .contexts()[0]
        .pages()
        .some((p) => p.url().startsWith(origin)),
    "temporary login view destroyed",
  );
}
try {
  await launch();
  assert.equal((await api("state")).tabs.length, 1);
  const consent = shell.locator("#campus-consent");
  await consent.waitFor();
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
  await physicalClick(shell, "#account-button");
  await shell.locator("#consent-check").check();
  await shell.locator('#campus-consent [value="allow"]').click();
  await shell.locator("#campus-consent").waitFor({ state: "detached" });

  await shell.locator("#login-viewport").waitFor();
  await physicalClick(shell, '[data-action="close-login"]');
  await until(
    async () => !(await api("state")).auth.login_open,
    "cancel login",
  );
  assert.equal((await api("state")).tabs.length, 1);
  await loginPanel();
  await until(
    async () => (await shell.locator("#login-viewport").count()) === 0,
    "dialog cleanup",
  );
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
    () =>
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .find((p) => p.url().includes("surface=account")),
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
  assert(
    !browser
      .contexts()[0]
      .pages()
      .some((p) => p.url().startsWith(origin)),
  );
  expired = true;
  await api("campus.refresh", { service: "canvas" });
  await until(
    async () => (await api("state")).auth.status === "needs_login",
    "server-side session expiry detected",
  );
  assert.equal((await api("state")).auth.login_open, false);
  await shell.locator('[data-widget="assignments"] .bc-sync').click();
  await shell.locator("#login-viewport").waitFor();
  let login = await until(
    () =>
      browser
        .contexts()[0]
        .pages()
        .find((p) => p.url().startsWith(origin)),
    "expired-session popup",
  );
  await login.locator("#login").click();
  await until(
    async () => (await api("state")).auth.status === "connected",
    "renewed session",
  );
  assert.equal((await api("state")).tabs.length, 1);
  // Normal browsing also captures credentials, and those user-owned tabs stay open.
  expired = true;
  const created = await api("browser.tabs", {
    action: "create",
    url: origin + "/manual",
  });
  const manual = await until(
    () =>
      browser
        .contexts()[0]
        .pages()
        .find((p) => p.url() === origin + "/manual"),
    "normal campus browsing",
  );
  await manual.locator("#login").click();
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
  await api("browser.tabs", { action: "close", tab_id: created.tab_id });
  await stop();
  assert.deepEqual(errors, []);
  console.log(
    "Persistent HttpOnly session, direct startup API, expiry-triggered native login, automatic temporary-view cleanup and passive campus cookie capture passed. Profile: " +
      profile,
  );
} finally {
  await browser?.close().catch(() => {});
  if (proc && proc.exitCode === null) proc.kill();
  mock.close();
}
