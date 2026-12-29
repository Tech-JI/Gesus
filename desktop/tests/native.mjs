import { chromium } from "playwright-core";
import { testBrowserArgs, waitForShell } from "./fixtures/shell.mjs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { mkdtemp, readFile, mkdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
async function freePort() {
  const listener = createServer();
  await new Promise((r) => listener.listen(0, "127.0.0.1", r));
  const port = listener.address().port;
  await new Promise((r) => listener.close(r));
  return port;
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../.."),
  profile = await mkdtemp(join(tmpdir(), "gesus-native-")),
  port = Number(process.env.GC_DEBUG_PORT || (await freePort())),
  bin = process.env.GC_BROWSER_BINARY || join(root, "target/debug/gesus");
const mock = createServer((req, res) => {
  if (req.url === "/theme.css") {
    res.setHeader("Content-Type", "text/css");
    res.end("main { color: navy; }");
    return;
  }
  res.setHeader("Content-Type", "text/html");
  res.setHeader(
    "Set-Cookie",
    "native-test=offline-test-only; HttpOnly; SameSite=Lax",
  );
  res.end(
    '<!doctype html><html><head><title>Native browser test</title><link rel="stylesheet" href="/theme.css"></head><body><main><h1>Test page</h1><label>姓名<input aria-label="姓名" id="name"></label><button onclick="document.querySelector(\'p\').textContent=\'Hello \'+document.querySelector(\'input\').value">Apply</button><p>Ready</p><a href="/second">Next page</a></main></body></html>',
  );
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const pageUrl = "http://127.0.0.1:" + mock.address().port + "/";
let proc, browser, control;
const errors = [];
async function launch() {
  proc = spawn(
    bin,
    [
      ...testBrowserArgs(port),
      "--disable-gpu",
      ...(process.platform === "linux" ? ["--ozone-platform=x11"] : []),
      "--force-device-scale-factor=1",
    ],
    {
      cwd: dirname(bin),
      env: {
        ...process.env,
        GESUS_PROFILE: profile,
        LD_LIBRARY_PATH:
          dirname(bin) +
          (process.env.LD_LIBRARY_PATH
            ? ":" + process.env.LD_LIBRARY_PATH
            : ""),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  proc.stderr.on("data", (b) => {
    if (process.env.GESUS_TEST_VERBOSE) process.stderr.write(b);
    const s = b.toString();
    if (/panicked|FATAL|assertion failed/i.test(s)) errors.push(s);
  });
  for (let i = 0; i < 200; i++) {
    try {
      control = JSON.parse(
        await readFile(join(profile, "control.json"), "utf8"),
      );
      const v = await fetch("http://127.0.0.1:" + port + "/json/version");
      if (v.ok) {
        browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
        return;
      }
    } catch {}
    if (proc.exitCode !== null) throw Error("Browser exited during launch");
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Browser launch timeout");
}
async function api(method, params = {}, external = false) {
  const r = await fetch(control.url + "/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + control.token,
    },
    body: JSON.stringify({ method, params, external }),
  });
  assert(r.ok, "local API status " + r.status);
  return r.json();
}
async function restoredPage() {
  for (let i = 0; i < 100; i++) {
    const page = browser
      .contexts()[0]
      .pages()
      .find((p) => p.url() === pageUrl + "closed");
    if (page) {
      await page.locator("h1").waitFor();
      return page;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw Error("Restored page did not load");
}
async function stop() {
  await browser?.close();
  browser = null;
  await api("window.close");
  for (let i = 0; i < 100; i++) {
    if (proc.signalCode)
      throw Error("Browser terminated by " + proc.signalCode);
    if (proc.exitCode !== null) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill();
  throw Error("Browser did not exit cleanly");
}
try {
  await launch();
  const shell = await waitForShell(browser);
  const context = shell.context();
  shell.on("pageerror", (e) => errors.push(e.message));
  shell.on("response", (r) => {
    if (r.url().startsWith(control.url + "/session/") && r.status() >= 400)
      errors.push("Shell resource HTTP " + r.status());
  });
  await shell.locator('[data-widget="calendar"]').waitFor();
  assert(
    await shell.evaluate(() => !!window.__GC_BOOT__),
    "Native shell bootstrap must be injected",
  );
  assert((await shell.locator("#status").innerText()).includes("Chromium"));
  if (process.env.GC_SCREENSHOT_DIR)
    await shell.screenshot({
      path: join(process.env.GC_SCREENSHOT_DIR, "native-home-current.png"),
    });
  await api("browser.navigate", { tab_id: 1, url: "gc://calendar" });
  await shell.locator(".calendar-month").waitFor();
  assert.equal(await shell.locator(".calendar-month .month-day").count(), 42);
  if (process.env.GC_SCREENSHOT_DIR)
    await shell.screenshot({
      path: join(process.env.GC_SCREENSHOT_DIR, "native-calendar.png"),
    });
  await api("browser.navigate", { tab_id: 1, url: "gc://home" });
  await shell.locator('[data-widget="calendar"]').waitFor();
  assert(!(await shell.locator("#sidebar").innerText()).includes("MCP"));
  let r = await fetch(control.url + "/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(r.status, 401);
  r = await fetch(control.url + "/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + control.token,
      Origin: "https://evil.invalid",
    },
    body: "{}",
  });
  assert.equal(r.status, 403);
  await context.addCookies([
    {
      name: "auth-test",
      value: "offline-cookie-value",
      domain: "jaccount.sjtu.edu.cn",
      path: "/jaccount",
      httpOnly: true,
      secure: true,
      expires: Date.now() / 1000 + 3600,
    },
  ]);
  const sessions = await api("campus.services");
  const ja = sessions.services.find((s) => s.id === "jaccount");
  assert(ja.http_only_count >= 1);
  assert(!JSON.stringify(sessions).includes("offline-cookie-value"));
  const created = await api("browser.tabs", { action: "create", url: pageUrl });
  const tab = created.tab_id;
  let web;
  for (let i = 0; i < 100; i++) {
    web = context.pages().find((p) => p.url().startsWith(pageUrl));
    if (web) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert(web);
  await web.locator("h1").waitFor();
  await web.evaluate(() => {
    document.cookie = "test_session=active; path=/";
  });
  let snap = (await api("browser.snapshot", { tab_id: tab })).result;
  assert.equal(snap.title, "Native browser test");
  const input = snap.elements.find((e) => e.tag === "input");
  assert(input);
  assert(
    (
      await api("browser.act", {
        tab_id: tab,
        action: "type",
        ref: input.ref,
        revision: snap.revision,
        value: "GC",
      })
    ).result.ok,
  );
  const button = snap.elements.find((e) => e.text === "Apply");
  assert(
    (
      await api("browser.act", {
        tab_id: tab,
        action: "click",
        ref: button.ref,
        revision: snap.revision,
      })
    ).result.ok,
  );
  assert.equal(await web.locator("p").textContent(), "Hello GC");
  assert(
    (await api("browser.screenshot", { tab_id: tab })).result.data.length > 100,
  );
  await api("browser.navigate", { tab_id: tab, url: "gc://history" });
  await shell.locator(".browser-manager").waitFor();
  await shell.locator("#back").click();
  await shell.locator('[data-route="web"]#content').waitFor();
  assert.equal(await web.locator("#name").inputValue(), "GC");
  await shell.locator("#forward").click();
  await shell.locator(".browser-manager").waitFor();
  await shell.locator("#back").click();
  await shell.locator('[data-route="web"]#content').waitFor();
  const closed = await api("browser.tabs", {
    action: "create",
    url: pageUrl + "closed",
  });
  await api("browser.tabs", { action: "close", tab_id: closed.tab_id });
  const reopened = await api("browser.tabs", { action: "restore" });
  assert(reopened.tab_id, JSON.stringify(reopened));
  const list = (await api("browser.tabs", { action: "list" })).tabs;
  const order = list.map((t) => t.id).reverse();
  assert((await api("browser.tabs", { action: "reorder", order })).ok);
  assert.deepEqual(
    (await api("browser.tabs", { action: "list" })).tabs.map((t) => t.id),
    order,
  );
  // CDP key events bypass native accelerators.

  const prefs = (await api("state")).prefs;
  prefs.notes = "Native persisted note";
  prefs.tabs.edge = "left";
  prefs.sidebar.edge = "right";
  prefs.toolbar.edge = "bottom";
  prefs.mcp_enabled = true;
  assert((await api("preferences.save", prefs)).ok);
  assert.equal(prefs.mcp_browser_access, "tabs");
  assert((await api("browser.tabs", { action: "list" }, true)).tabs.length > 0);
  assert((await api("browser.snapshot", { tab_id: tab }, true)).error);
  assert((await api("campus.services", {}, true)).error);
  assert(
    (await api("preferences.patch", { mcp_browser_access: "read" })).prefs,
  );
  assert(
    (await api("browser.navigate", { action: "stop", tab_id: tab }, true))
      .error,
  );
  assert((await api("browser.tabs", { action: "create" }, true)).error);
  assert(
    (await api("state")).events.some(
      (e) => e.denied && e.method === "browser.navigate",
    ),
  );
  const localState = await api("state");
  assert.equal(localState.prefs.release_repository, "Tech-JI/Gesus");
  assert.equal(await realpath(localState.profile_dir), await realpath(profile));
  assert(
    localState.mcp_path?.endsWith(
      process.platform === "win32" ? "gesus-mcp.exe" : "gesus-mcp",
    ),
  );
  const mcp = spawn(
    localState.mcp_path,
    ["--profile", localState.profile_dir],
    {
      env: { ...process.env, GC_BROWSER_PROFILE: join(profile, "unrelated") },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const pending = new Map();
  let requestId = 0;
  createInterface({ input: mcp.stdout }).on("line", (line) => {
    try {
      const v = JSON.parse(line);
      if (v.id !== undefined) {
        pending.get(v.id)?.(v);
        pending.delete(v.id);
      }
    } catch {}
  });
  function rpc(method, params) {
    const id = ++requestId;
    return new Promise((resolve, reject) => {
      pending.set(id, resolve);
      mcp.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n",
      );
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(Error("MCP timeout " + method));
        }
      }, 10000).unref();
    });
  }
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "gc-native-test", version: "1" },
  });
  assert(init.result);
  mcp.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) +
      "\n",
  );
  const tools = await rpc("tools/list", {});
  assert.equal(tools.result.tools.length, 13);
  const invoke = async (name, args = {}) => {
    const r = await rpc("tools/call", {
      name,
      arguments: { tab_id: tab, ...args },
    });
    assert(!r.result.isError, JSON.stringify(r.result.content).slice(0, 240));
    return (r.result.structuredContent || JSON.parse(r.result.content[0].text))
      .result;
  };
  assert((await invoke("browser.source")).html.includes("<h1>Test page</h1>"));
  const assetList = (await invoke("browser.resources")).resources;
  const css = assetList.find((x) => x.url.endsWith("/theme.css"));
  assert(css?.readable);
  assert(
    (await invoke("browser.resource", { ref: css.ref })).content.includes(
      "navy",
    ),
  );
  const invalid = await rpc("tools/call", {
    name: "browser.resource",
    arguments: { tab_id: tab, ref: "stale" },
  });
  assert(invalid.result.isError);
  const listing = await rpc("tools/call", {
    name: "browser.tabs",
    arguments: { action: "list" },
  });
  assert(listing.result);
  assert(!listing.result.isError);
  const mcpSnapResponse = await rpc("tools/call", {
    name: "browser.snapshot",
    arguments: { tab_id: tab },
  });
  assert(!mcpSnapResponse.result.isError);
  const mcpSnap = (
    mcpSnapResponse.result.structuredContent ||
    JSON.parse(mcpSnapResponse.result.content[0].text)
  ).result;
  assert.equal(mcpSnap.title, "Native browser test");
  assert(
    (await api("preferences.patch", { mcp_browser_access: "control" })).prefs,
  );
  assert((await api("campus.services", {}, true)).error);
  const mcpInput = mcpSnap.elements.find((e) => e.tag === "input");
  const typed = await rpc("tools/call", {
    name: "browser.act",
    arguments: {
      tab_id: tab,
      action: "type",
      ref: mcpInput.ref,
      revision: mcpSnap.revision,
      value: "MCP",
    },
  });
  assert(!typed.result.isError);
  const mcpButton = mcpSnap.elements.find((e) => e.text === "Apply");
  const clicked = await rpc("tools/call", {
    name: "browser.act",
    arguments: {
      tab_id: tab,
      action: "click",
      ref: mcpButton.ref,
      revision: mcpSnap.revision,
    },
  });
  assert(!clicked.result.isError);
  assert.equal(await web.locator("p").textContent(), "Hello MCP");
  mcp.stdin.end();
  mcp.kill();
  await api("browser.tabs", { action: "activate", tab_id: tab });
  await api("browser.navigate", { tab_id: tab, url: "gc://settings" });
  await shell.locator('[data-dock="tabs"]').waitFor();
  await shell.reload();
  await shell.locator('[data-dock="tabs"]').waitFor();
  assert.equal(await shell.locator("#tabs").getAttribute("data-edge"), "left");
  assert.equal(
    await shell.locator('[data-dock="sidebar"]').inputValue(),
    "right",
  );
  assert.equal(
    await shell.locator("#toolbar").getAttribute("data-edge"),
    "bottom",
  );
  const out = process.env.GC_SCREENSHOT_DIR || profile;
  await mkdir(out, { recursive: true });
  await shell.screenshot({ path: join(out, "native-settings.png") });
  await api("preferences.patch", { restore_tabs: true });
  await api("browser.tabs", { action: "pin", tab_id: reopened.tab_id });
  await api("browser.tabs", { action: "mute", tab_id: reopened.tab_id });
  await api("browser.tabs", { action: "activate", tab_id: reopened.tab_id });
  await stop();
  assert.equal(proc.exitCode, 0);
  await launch();
  const restored = await restoredPage();
  assert.match(
    await restored.evaluate(() => document.cookie),
    /test_session=active/,
  );
  const after = await api("state");
  assert.equal(after.prefs.notes, "Native persisted note");
  assert.equal(after.prefs.tabs.edge, "left");
  assert.equal(after.tabs[0].url, pageUrl + "closed");
  assert.equal(after.tabs[0].pinned, true);
  assert.equal(after.tabs[0].muted, true);
  assert.equal(after.active, after.tabs[0].id);
  assert(
    (await api("campus.services")).services.find((s) => s.id === "jaccount")
      .http_only_count >= 1,
  );
  await browser.close();
  browser = null;
  const interrupted = once(proc, "exit");
  proc.kill("SIGINT");
  await interrupted;
  await launch();
  const restarted = await waitForShell(browser);
  await restarted.locator("#address").waitFor();
  await restoredPage();
  const pages = browser.contexts().flatMap((context) => context.pages());
  assert.equal(
    pages.filter((p) => p.url() === "chrome://extensions/").length,
    1,
  );
  assert(!pages.some((p) => p.url() === "about:blank"));
  assert.equal((await api("state")).tabs[0].url, pageUrl + "closed");
  await stop();
  assert.deepEqual(errors, []);
} finally {
  await browser?.close().catch(() => {});
  if (proc && proc.exitCode === null) proc.kill();
  mock.close();
}
