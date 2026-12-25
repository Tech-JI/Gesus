// Exercises real native input, Chromium DevTools, PDF print preview and MV3 loading.
import { chromium } from "playwright-core";
import { waitForShell } from "./fixtures/shell.mjs";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dir = await mkdtemp(join(tmpdir(), "gc-tools-native-"));
const profile = join(dir, "profile");
const extension = join(dir, "extension");
await mkdir(profile);
await mkdir(extension);
await writeFile(
  join(profile, "preferences.json"),
  JSON.stringify({
    language: "en-US",
    browser_ui_version: 1,
    dashboard_version: 2,
  }),
);
await writeFile(
  join(extension, "manifest.json"),
  JSON.stringify({
    manifest_version: 3,
    name: "GC MV3 local test",
    version: "1.0",
    permissions: ["storage"],
    host_permissions: ["http://127.0.0.1/*"],
    background: { service_worker: "background.js" },
    content_scripts: [{ matches: ["http://127.0.0.1/*"], js: ["content.js"] }],
    action: { default_popup: "popup.html" },
  }),
);
await writeFile(
  join(extension, "background.js"),
  "chrome.runtime.onMessage.addListener((m,s,reply)=>{if(m.type==='gc-probe'){chrome.storage.local.get('gcProbe',x=>reply({worker:'ready',value:x.gcProbe}));return true;}});",
);
await writeFile(
  join(extension, "content.js"),
  "chrome.storage.local.set({gcProbe:'stored'},()=>{chrome.storage.local.get('gcProbe',x=>{if(x.gcProbe==='stored'){document.documentElement.dataset.gcExtension='content-storage-ready';chrome.runtime.sendMessage({type:'gc-probe'},r=>{if(r?.worker==='ready'&&r.value==='stored')document.documentElement.dataset.gcWorker='ready';});}});});",
);
await writeFile(
  join(extension, "popup.html"),
  "<html><body><h1>GC extension action</h1></body></html>",
);
const site = createServer((req, res) => {
  res.setHeader("Content-Type", "text/html;charset=utf-8");
  res.end(
    "<!doctype html><title>GC printing and tools fixture</title><style>section{break-before:page}</style><h1>GC PRINT WEB FIRST</h1><p>Print the actual page.</p><section><h2>GC PRINT WEB SECOND</h2></section>",
  );
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + site.address().port;
const portServer = createServer();
await new Promise((r) => portServer.listen(0, "127.0.0.1", r));
const port = portServer.address().port;
await new Promise((r) => portServer.close(r));
const bin = process.env.GC_BROWSER_BINARY || join(root, "target/debug/gesus");
let proc, browser, shell, control;
let pdfPath;
const errors = [];
const pages = () => browser.contexts().flatMap((c) => c.pages());
async function until(fn, label) {
  for (let i = 0; i < 320; i++) {
    const x = await fn();
    if (x) return x;
    await new Promise((r) => setTimeout(r, 90));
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
async function attach() {
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
  shell = await waitForShell(browser);
  shell.on("pageerror", (e) => errors.push(e.message));
  await shell.locator("#address").waitFor();
}
async function detach() {
  await browser.close();
  browser = null;
}
async function launch(output) {
  pdfPath = join(dir, output);
  proc = spawn(
    bin,
    [
      "--remote-debugging-port=" + port,
      "--disable-gpu",
      "--ozone-platform=x11",
      "--force-device-scale-factor=1",
    ],
    {
      cwd: dirname(bin),
      env: {
        ...process.env,
        LD_LIBRARY_PATH: dirname(bin),
        GESUS_PROFILE: profile,
        GC_EXTENSION_TEST_DIRECTORY: extension,
        GC_PRINT_TEST_PATH: pdfPath,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  proc.stderr.on("data", (b) => {
    writeFile(join(dir, "stderr.log"), b, { flag: "a" });
    if (
      /FATAL|panicked|assertion failed|Observers can only be added once/i.test(
        b.toString(),
      )
    )
      errors.push(b.toString());
  });
  await until(async () => {
    try {
      control = JSON.parse(
        await readFile(join(profile, "control.json"), "utf8"),
      );
      return control.pid === proc.pid;
    } catch {
      return false;
    }
  }, "startup");
  await until(async () => {
    try {
      await attach();
      return true;
    } catch (error) {
      await writeFile(join(dir, "attach-error.txt"), String(error));
      return false;
    }
  }, "debug frontend");
}
async function stop() {
  await api("window.close");
  await until(() => proc.exitCode !== null, "clean close with native windows");
  assert.equal(proc.exitCode, 0);
  await browser?.close().catch(() => {});
  browser = null;
}
// Native window creation/destruction can finish before the renderer redraws
// its strip. Never measure pointer coordinates against the previous order.
async function waitForTabStrip(page, windowId) {
  const { active, tabs } = await api("state", { window_id: windowId });
  await page.waitForFunction(
    ({ active, order }) => {
      const rows = [...document.querySelectorAll("#tabs [data-tab]")];
      return (
        rows.length === order.length &&
        rows.every((row, i) => Number(row.dataset.tab) === order[i]) &&
        Number(document.querySelector("#tabs .active")?.dataset.tab) === active
      );
    },
    { active, order: tabs.map((tab) => tab.id) },
  );
}
async function nativeReady(prefix) {
  await new Promise((r) => setTimeout(r, 650));
  await attach();
  return until(() => pages().find((p) => p.url().startsWith(prefix)), prefix);
}
async function printPage(id, name) {
  await detach();
  await api("browser.print", { tab_id: id });
  const print = await nativeReady("chrome://print");
  await print.getByRole("button", { name: "Save", exact: true }).waitFor();
  await until(
    () => print.getByRole("button", { name: "Save", exact: true }).isEnabled(),
    "preview ready",
  );
  execFileSync("import", ["-window", "root", join(dir, name + "-preview.png")]);
  await print.getByRole("button", { name: "Save", exact: true }).click();
  await until(async () => {
    try {
      return (await readFile(pdfPath)).subarray(0, 5).toString() === "%PDF-";
    } catch {
      return false;
    }
  }, "native Save as PDF");
  const text = execFileSync("pdftotext", [pdfPath, "-"], { encoding: "utf8" });
  return text;
}
try {
  await launch("unused.pdf");
  assert(
    !pages().some((p) => !p.url() || p.url() === "about:blank"),
    "Unexpected blank Chromium target",
  );
  const startup = await api("state");
  assert.deepEqual(
    startup.tabs.map((t) => t.url),
    ["gc://home"],
  );
  assert.equal(startup.windows.length, 1);
  assert.equal((await api("debug.window")).native_windows.length, 0);
  await shell
    .locator(".tab.active .favicon img")
    .evaluate((img) => img.decode());
  const first = await api("browser.tabs", {
    action: "create",
    url: origin + "/state",
    window_id: 1,
  });
  let web = await until(
    () => pages().find((p) => p.url() === origin + "/state"),
    "state page",
  );
  await web.locator("h1").waitFor();
  await web.evaluate(() => {
    window.gesusTransfer = "preserved";
    document.body.insertAdjacentHTML(
      "beforeend",
      '<input id="preserve" value="before">',
    );
  });
  await web.locator("#preserve").fill("keep this value");
  const second = await api("browser.tabs", {
    action: "detach",
    tab_id: first.tab_id,
    window_id: 1,
  });

  await until(async () => {
    const s = await api("state", { window_id: second.window_id });
    return s.tabs.some((t) => t.id === first.tab_id);
  }, "detached live tab");
  assert.equal(await web.locator("#preserve").inputValue(), "keep this value");
  assert.equal(await web.evaluate(() => window.gesusTransfer), "preserved");
  await api("browser.tabs", {
    action: "move",
    source_tab_id: first.tab_id,
    window_id: 1,
    index: 0,
  });
  await until(
    async () => (await api("state", { window_id: 1 })).windows.length === 1,
    "empty detached window closes",
  );
  assert.equal(await web.locator("#preserve").inputValue(), "keep this value");
  await detach();
  await api("ui.extensions.open", { window_id: 1 });
  await nativeReady("chrome://extensions");
  const manager = pages().find((p) =>
    p.url().startsWith("chrome://extensions"),
  );
  await manager.locator("extensions-manager").waitFor();
  const id = (await api("state", { window_id: 1 })).active;
  // A DOM click alone can pass when Chrome paints at (0,0) and the
  // visible switch actually covers the window's close button. Compare the
  // physical screen at the target before and after a real window click.
  const toggle = manager.locator("extensions-toolbar #devMode");
  await toggle.waitFor();
  async function physicalToggle(expected) {
    await waitForTabStrip(shell, 1);
    await toggle.click({ trial: true });
    assert.equal(await toggle.evaluate((el) => el.checked), !expected);
    const layout = await api("debug.window", { window_id: 1 });
    const v = layout.views.find((row) => row.id === id);
    assert(v.visible);
    assert.deepEqual(v.rect, layout.requested);
    const box = await toggle.boundingBox();
    const x = Math.round(box.x + v.rect.x),
      y = Math.round(box.y + v.rect.y);
    const crop = () =>
      execFileSync("import", [
        "-window",
        "root",
        "-crop",
        `${Math.round(box.width)}x${Math.round(box.height)}+${x + layout.window.x}+${y + layout.window.y}`,
        "-depth",
        "8",
        "rgb:-",
      ]);
    const point = {
      window_id: 1,
      x: Math.round(x + box.width / 2),
      y: Math.round(y + box.height / 2),
    };
    // Let the OS cursor reach the resized Chrome view before pressing. Check
    // the real native hit target and issue exactly one click.
    await api("debug.pointer", { ...point, move_only: true });
    await until(
      () => toggle.evaluate((el) => el.matches(":hover")),
      "native pointer over developer switch",
    );
    const before = crop();
    await api("debug.pointer", point);
    await until(
      () => toggle.evaluate((el, wanted) => el.checked === wanted, expected),
      "native developer switch",
    );
    await manager.waitForTimeout(360);
    const after = crop();
    assert.equal(before.length, after.length);
    assert(
      before.filter((val, i) => Math.abs(val - after[i]) > 20).length >
        before.length / 12,
      "Developer switch must paint where it receives mouse input",
    );
    assert.equal((await api("state")).active, id);
  }
  await physicalToggle(true);
  await api("browser.tabs", { action: "activate", tab_id: 1 });
  await until(
    async () =>
      !(await api("debug.window")).views.find((v) => v.id === id).visible,
    "hide extensions",
  );
  await api("browser.navigate", { tab_id: 1, url: "gc://settings" });
  await shell.locator('[data-dock="tabs"]').selectOption("left");
  await api("debug.resize", { width: 1120, height: 760 });
  await until(async () => {
    const state = await api("state", { window_id: 1 });
    const layout = await api("debug.window", { window_id: 1 });
    return (
      state.prefs.tabs.edge === "left" &&
      layout.window.width === 1120 &&
      layout.requested.x > 0 &&
      layout.requested.x + layout.requested.width === layout.window.width
    );
  }, "left dock saved and resized viewport published");
  await api("ui.extensions.open");
  await until(async () => {
    const layout = await api("debug.window");
    return (
      layout.requested.x > 0 &&
      layout.window.width === 1120 &&
      layout.requested.width === (await manager.evaluate(() => innerWidth))
    );
  }, "docked extension manager");
  await physicalToggle(false);
  await api("browser.tabs", { action: "activate", tab_id: 1 });
  await shell.locator('[data-dock="tabs"]').selectOption("top");
  await api("ui.extensions.open");
  for (let n = 0; n < 3; n++) {
    await api("ui.extensions.open", { window_id: 1 });
    assert.equal((await api("state", { window_id: 1 })).active, id);
  }
  await api("browser.navigate", {
    tab_id: id,
    window_id: 1,
    url: "chrome://extensions/shortcuts",
  });
  await until(
    async () =>
      (await api("state", { window_id: 1 })).tabs
        .find((t) => t.id === id)
        ?.url.includes("shortcuts"),
    "extensions SPA path",
  );
  await api("ui.extensions.open", { window_id: 1 });
  assert.equal((await api("state", { window_id: 1 })).active, id);
  await api("browser.navigate", {
    tab_id: id,
    window_id: 1,
    url: "chrome://extensions/",
  });
  await manager.locator('a[href*="webstore"]').first().click();
  await until(
    async () =>
      (await api("state", { window_id: 1 })).tabs.some((t) =>
        /chromewebstore|chrome.google.com/.test(t.url),
      ),
    "store opens a managed tab",
  );
  assert.equal((await api("state", { window_id: 1 })).windows.length, 1);
  assert.equal(
    (await api("debug.window", { window_id: 1 })).native_windows.length,
    0,
  );
  execFileSync("import", ["-window", "root", join(dir, "store-tab.png")]);
  await api("browser.tabs", { action: "activate", tab_id: id, window_id: 1 });
  await until(
    async () =>
      (await shell.locator("#tabs .tab.active").getAttribute("data-tab")) ===
      String(id),
    "manager tab active",
  );
  await new Promise((r) => setTimeout(r, 300));
  execFileSync("import", [
    "-window",
    "root",
    join(dir, "embedded-extensions.png"),
  ]);

  // Check every internal route with the manager still attached in the background.
  await api("browser.tabs", { action: "activate", tab_id: 1, window_id: 1 });
  for (const name of [
    "home",
    "campus",
    "settings",
    "automation",
    "calendar",
    "bookmarks",
    "history",
    "downloads",
    "reading",
  ]) {
    await api("browser.navigate", {
      url: "gc://" + name,
      tab_id: 1,
      window_id: 1,
    });
    await shell
      .locator(`#content[data-route="${name}"]`)
      .waitFor({ timeout: 5000 });
    const layout = await api("debug.window", { window_id: 1 });
    assert(
      layout.views.every((row) => !row.visible),
      "Native content overlaps " + name,
    );
    assert.equal(layout.shell.height, layout.window.height);
    assert.equal(layout.shell.width, layout.window.width);
    assert(await shell.locator("#address").isVisible());
  }
  // Reordering uses an opaque drag payload, never text/plain tab:1.
  await api("browser.tabs", {
    action: "activate",
    tab_id: first.tab_id,
    window_id: 1,
  });
  await until(
    async () =>
      (await shell.locator("#tabs .tab.active").getAttribute("data-tab")) ===
      String(first.tab_id),
    "active first tab",
  );
  const third = await api("browser.tabs", {
    action: "create",
    url: origin + "/third",
    window_id: 1,
  });
  await until(
    () => shell.locator(`[data-tab="${third.tab_id}"]`).count(),
    "third tab visible",
  );
  await waitForTabStrip(shell, 1);
  await shell
    .locator(`[data-tab="${third.tab_id}"]`)
    .dragTo(shell.locator(`[data-tab="${first.tab_id}"]`), {
      targetPosition: { x: 15, y: 12 },
    });
  await until(
    async () =>
      (await api("state", { window_id: 1 })).tabs[0].id === third.tab_id,
    "actual tab drag reorder",
  );
  const dragState = await api("state", { window_id: 1 });
  const prevented = await shell.evaluate(
    ({ session, tab }) => {
      const dt = new DataTransfer();
      dt.setData(
        "application/x-gesus-tab+json",
        JSON.stringify({ session, window: 1, tab }),
      );
      const event = new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      });
      document.querySelector("#address").dispatchEvent(event);
      return event.defaultPrevented;
    },
    { session: dragState.drag_session, tab: first.tab_id },
  );
  assert(prevented);
  const legacyPrevented = await shell.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "tab:1");
    const event = new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer: dt,
    });
    document.querySelector("#address").dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert(legacyPrevented);
  const bad = await fetch(control.url + "/api", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + control.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      method: "browser.navigate",
      params: { url: "http://tab:1/", window_id: 1 },
    }),
  }).then((r) => r.json());
  assert(bad.error);
  web = pages().find((p) => p.url() === origin + "/state");
  // Cross-window drop invokes the same live transfer path; form/JS state survive.
  const again = await api("browser.tabs", {
    action: "detach",
    tab_id: first.tab_id,
    window_id: 1,
  });
  await until(
    async () =>
      (await api("state", { window_id: again.window_id })).tabs.some(
        (t) => t.id === first.tab_id,
      ),
    "second detach",
  );
  const secondShell = await until(
    () =>
      pages().find(
        (p) =>
          p.url().includes("?window=" + again.window_id) &&
          !p.url().includes("surface="),
      ),
    "second shell",
  );
  await secondShell.locator("#tabs").waitFor();
  await api("debug.bounds", {
    window_id: 1,
    x: 0,
    y: 0,
    width: 760,
    height: 900,
  });
  await api("debug.bounds", {
    window_id: again.window_id,
    x: 800,
    y: 0,
    width: 760,
    height: 900,
  });
  await until(async () => {
    const windows = (await api("state", { window_id: 1 })).windows;
    return (
      windows.every((w) => w.rect.width === 760) &&
      windows.find((w) => w.id === again.window_id).rect.x === 800 &&
      windows.every((w) => w.tabbar.width > 0)
    );
  }, "published window/tab geometry");
  await waitForTabStrip(shell, 1);
  await waitForTabStrip(secondShell, again.window_id);
  const from = await secondShell
    .locator(`[data-tab="${first.tab_id}"]`)
    .boundingBox();
  const into = await shell.locator("#tabs [data-tab]").first().boundingBox();
  const layouts = (await api("state", { window_id: 1 })).windows;
  const sourceRect = layouts.find((w) => w.id === again.window_id).rect;
  const targetRect = layouts.find((w) => w.id === 1).rect;
  await secondShell.mouse.move(
    from.x + from.width / 2,
    from.y + from.height / 2,
  );
  await secondShell.mouse.down();
  await secondShell.mouse.move(
    targetRect.x - sourceRect.x + into.x + 15,
    targetRect.y - sourceRect.y + into.y + into.height / 2,
    { steps: 12 },
  );
  await secondShell.mouse.up();
  await until(
    async () => (await api("state", { window_id: 1 })).windows.length === 1,
    "cross-window drop merge",
  );
  assert.equal(await web.locator("#preserve").inputValue(), "keep this value");
  assert.equal(await web.evaluate(() => window.gesusTransfer), "preserved");
  // A normal physical tab click must keep working after installing tab dragging.
  await waitForTabStrip(shell, 1);
  const tab = shell.locator(`#tabs [data-tab="${third.tab_id}"]`);
  await tab.click({ trial: true });
  const box = await tab.boundingBox();
  await api("debug.pointer", {
    window_id: 1,
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
  });
  await until(
    async () => (await api("state", { window_id: 1 })).active === third.tab_id,
    "physical tab activation",
  );
  await waitForTabStrip(shell, 1);
  // Dragging beyond the window creates a bounded window, rather than a navigation.
  const dragOut = await shell
    .locator(`[data-tab="${first.tab_id}"]`)
    .boundingBox();
  await shell.mouse.move(
    dragOut.x + dragOut.width / 2,
    dragOut.y + dragOut.height / 2,
  );
  await shell.mouse.down();
  await shell.mouse.move(200, 1010, { steps: 10 });
  await shell.mouse.up();
  const outsideWindow = await until(async () => {
    const windows = (await api("state", { window_id: 1 })).windows;
    return (
      windows.length === 2 &&
      windows.find((w) => w.id !== 1 && w.rect && w.tabs > 0)
    );
  }, "pointer drag-out window");
  assert(
    outsideWindow.rect.x >= 0 &&
      outsideWindow.rect.y >= 0 &&
      outsideWindow.rect.y + outsideWindow.rect.height <= 1100,
    "Detached window stays in the display work area",
  );
  assert.equal(await web.locator("#preserve").inputValue(), "keep this value");
  await api("browser.tabs", {
    action: "move",
    source_tab_id: first.tab_id,
    window_id: 1,
    index: 0,
  });
  await until(
    async () => (await api("state", { window_id: 1 })).windows.length === 1,
    "drag-out window merged back",
  );
  // Closing the first window must keep a second, independently usable window alive.
  const last = await api("window.new", { window_id: 1 });
  await until(
    async () =>
      (await api("state", { window_id: last.window_id })).tabs.length === 1,
    "independent window",
  );
  await api("window.close", { window_id: 1 });
  await until(
    async () =>
      (await api("state", { window_id: last.window_id })).windows.length === 1,
    "surviving second window",
  );
  await api("window.close", { window_id: last.window_id });
  await until(() => proc.exitCode !== null, "last window exit");
  assert.equal(proc.exitCode, 0);
  await browser.close().catch(() => {});
  browser = null;
  assert.deepEqual(errors, []);
  console.log(
    "Physical developer switch, docked and resized extensions tab, Store managed tab and live detach/merge passed. Evidence: " +
      dir,
  );
} catch (error) {
  console.log("Failure with process exit", proc?.exitCode, "evidence", dir);
  await new Promise((r) => setTimeout(r, 200));
  try {
    console.log("Server alive", (await fetch(control.url)).status);
  } catch (e) {
    console.log("Server dead", String(e));
  }
  throw error;
} finally {
  await browser?.close().catch(() => {});
  if (proc?.exitCode === null) proc.kill();
  site.close();
}
