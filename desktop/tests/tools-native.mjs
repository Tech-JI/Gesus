import { chromium } from "playwright-core";
import { testBrowserArgs, waitForShell } from "./fixtures/shell.mjs";
import { checkMacWindow } from "./fixtures/mac-windows.mjs";
import { reviewExtensionUpdate } from "./fixtures/extension-permissions.mjs";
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
    auto_update_check: false,
    ...(process.platform === "darwin" ? { campus_consent: false } : {}),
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
  "document.documentElement.dataset.gcInjected='yes';chrome.storage.local.set({gcProbe:'stored'},()=>{chrome.storage.local.get('gcProbe',x=>{if(x.gcProbe==='stored'){document.documentElement.dataset.gcExtension='content-storage-ready';chrome.runtime.sendMessage({type:'gc-probe'},r=>{if(r?.worker==='ready'&&r.value==='stored')document.documentElement.dataset.gcWorker='ready';});}});});",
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
      ...testBrowserArgs(port),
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
async function click(page, selector, surface = false) {
  const box = await until(() => page.locator(selector).boundingBox(), selector);
  const offset = surface
    ? (await api("debug.window")).popup.rect
    : { x: 0, y: 0 };
  await api("debug.pointer", {
    x: Math.round(box.x + box.width / 2 + offset.x),
    y: Math.round(box.y + box.height / 2 + offset.y),
  });
}
async function nativeReady(prefix) {
  // CEF can register a native window while Playwright is reconnecting and
  // leave it out of the attached pages. Wait for the page before connecting.
  await until(async () => {
    if (proc.signalCode || proc.exitCode !== null)
      throw Error(
        "Browser exited during " +
          prefix +
          " startup: " +
          (proc.signalCode || proc.exitCode),
      );
    const targets = await fetch("http://127.0.0.1:" + port + "/json/list")
      .then((r) => r.json())
      .catch(() => []);
    return targets.some((t) => t.type === "page" && t.url.startsWith(prefix));
  }, prefix + " target registration");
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
async function macExtensions() {
  const checkPage = async (enabled) => {
    const { tab_id } = await api("browser.tabs", {
      action: "create",
      url: origin,
    });
    await until(async () => {
      const { result } = await api("ui.extensions.list");
      return (
        result.some((item) => item.name === "GC MV3 local test") === enabled
      );
    }, "enabled Chrome extensions");
    const web = await until(
      () => pages().find((p) => p.url() === origin + "/"),
      "test page",
    );
    await web.locator("h1").waitFor({ timeout: 4000 });
    await web.waitForLoadState("load");
    if (enabled)
      await web.waitForFunction(
        () =>
          document.documentElement.dataset.gcWorker === "ready" &&
          document.documentElement.dataset.gcExtension ===
            "content-storage-ready",
        null,
        { timeout: 5000 },
      );
    assert.equal(
      await web.evaluate(
        () => document.documentElement.dataset.gcInjected === "yes",
      ),
      enabled,
    );
    assert.equal(
      await shell.evaluate(() => document.documentElement.dataset.gcInjected),
      undefined,
    );
    await api("browser.tabs", { action: "close", tab_id });
    await until(() => web.isClosed(), "test page closed");
    await checkMacWindow(api);
  };
  const openManager = async () => {
    const { tab_id } = await api("ui.extensions.open");
    const manager = await until(
      () => pages().find((p) => p.url().startsWith("chrome://extensions")),
      "extensions manager",
    );
    manager.setDefaultTimeout(5000);
    const toggle = async (control, enabled) => {
      await control.scrollIntoViewIfNeeded();
      assert.equal(await control.evaluate((el) => el.checked), !enabled);
      const rect = await until(async () => {
        const layout = await api("debug.window");
        const view = layout.views.find((v) => v.id === tab_id);
        if (!view?.visible) return;
        assert.deepEqual(view.rect, layout.requested);
        return view.rect;
      }, "manager visible");
      const box = await control.boundingBox();
      await api("debug.pointer", {
        x: Math.round(rect.x + box.x + box.width / 2),
        y: Math.round(rect.y + box.y + box.height / 2),
      });
      await until(
        () => control.evaluate((el) => el.checked).then((v) => v === enabled),
        "extension switch",
      );
      await checkMacWindow(api);
    };
    const control = manager
      .locator("extensions-item")
      .filter({ hasText: "GC MV3 local test" })
      .locator("#enableToggle");
    return { manager, control, toggle, tab_id };
  };

  await launch("unused.pdf");
  await checkMacWindow(api);
  const first = await openManager();
  await first.toggle(
    first.manager.locator("extensions-toolbar #devMode"),
    true,
  );
  await first.manager
    .getByRole("button", { name: "Load unpacked", exact: true })
    .click();
  await first.control.waitFor();
  await shell.locator("#addons-button").click();
  const list = await until(
    () => pages().find((p) => p.url().includes("surface=extensions")),
    "extension list",
  );
  const extension = list
    .locator("[data-extension-id]")
    .filter({ hasText: "GC MV3 local test" });
  await extension.waitFor({ timeout: 5000 });
  const id = await extension.getAttribute("data-extension-id");
  await extension.click();
  await until(
    () => first.manager.url().endsWith("?id=" + id),
    "extension details",
  );
  assert.equal((await api("ui.extensions.open")).tab_id, first.tab_id);
  await first.control.waitFor();
  await checkPage(true);
  await api("browser.tabs", { action: "activate", tab_id: first.tab_id });
  await first.toggle(first.control, false);
  await checkPage(false);
  await stop();

  await launch("unused.pdf");
  await checkMacWindow(api);
  const again = await openManager();
  await again.control.waitFor();
  assert.equal(await again.control.evaluate((el) => el.checked), false);
  await checkPage(false);
  await api("preferences.patch", { tabs: { edge: "left", visible: true } });
  await api("debug.resize", { width: 994, height: 618 });
  await until(async () => {
    const layout = await api("debug.window");
    return layout.shell.width === 994 && layout.requested.x === 192;
  }, "left dock and resize");
  await api("browser.tabs", { action: "activate", tab_id: again.tab_id });
  await again.toggle(again.control, true);
  await checkPage(true);
  await stop();
  await launch("unused.pdf");
  await checkMacWindow(api);
  await checkPage(true);
  // A first-run page opened by an extension must not outlive the last
  // Gesus window and prevent the profile from reopening.
  const worker = await until(
    () =>
      browser
        .contexts()
        .flatMap((ctx) => ctx.serviceWorkers())
        .find((w) => w.url().startsWith("chrome-extension://" + id + "/")),
    "extension worker after restart",
  );
  await worker.evaluate(
    (url) => chrome.windows.create({ url, focused: false }),
    origin + "/welcome",
  );
  await until(
    async () => (await api("debug.window")).native_windows.length > 0,
    "extension welcome window tracked",
  );
  await stop();
  assert.deepEqual(errors, []);
}
async function x11Tools() {
  await launch("web.pdf");
  await shell.locator(".widget-grid").waitFor();
  assert.equal(
    await shell
      .locator(".tab-search")
      .evaluate((e) => getComputedStyle(e).webkitAppRegion),
    "no-drag",
  );
  const home = (await api("state")).active;
  const other = await api("browser.tabs", {
    action: "create",
    url: "gc://settings",
  });
  assert.equal((await api("state")).active, other.tab_id);
  await click(shell, ".tab-search");
  const tabSearch = await until(
    () => pages().find((p) => p.url().includes("surface=tabs")),
    "physical tab-search",
  );
  await tabSearch.locator("#tab-search").fill("no such tab");
  assert.equal(
    await tabSearch.locator(".surface-tabs>button:visible").count(),
    0,
  );
  await tabSearch.locator("#tab-search").fill("GC Home");
  await tabSearch.keyboard.press("Enter").catch((error) => {
    if (
      !String(error).includes("Target page, context or browser has been closed")
    )
      throw error;
  });
  await until(
    async () =>
      tabSearch.isClosed() &&
      !(await api("debug.window")).popup &&
      (await api("state")).active === home,
    "tab search activates selection and closes",
  );
  await api("browser.tabs", { action: "close", tab_id: other.tab_id });
  await shell.keyboard.press("F12");
  await detach();
  const inspector = await nativeReady("devtools://");
  await inspector.locator("body").waitFor();
  await inspector.screenshot({ path: join(dir, "devtools-before.png") });
  await inspector.getByRole("tab", { name: "Elements", exact: true }).waitFor();
  await inspector.screenshot({ path: join(dir, "devtools-local.png") });
  await api("browser.devtools", { action: "close", tab_id: 1 });
  const { tab_id } = await api("browser.tabs", {
    action: "create",
    url: origin,
  });
  let web = await until(
    () => pages().find((p) => p.url() === origin + "/"),
    "website",
  );
  await web.locator("h1").waitFor();
  const webBox = await web.locator("h1").boundingBox();
  const webView = (await api("debug.window")).views.find(
    (v) => v.id === tab_id,
  ).overlay;
  await api("debug.pointer", {
    x: Math.round(webView.x + webBox.x + 20),
    y: Math.round(webView.y + webBox.y + 15),
  });
  await detach();
  await api("debug.key", { key_code: 123 });
  const webInspector = await nativeReady("devtools://");
  await webInspector
    .getByRole("tab", { name: "Elements", exact: true })
    .waitFor();
  assert(
    (await api("debug.window")).devtools.some(
      (row) => row.tab_id === tab_id && row.opened,
    ),
    "F12 must inspect the active web page",
  );
  await api("browser.devtools", { action: "close", tab_id });
  await detach();
  await api("ui.extensions.open");
  const manager = await nativeReady("chrome://extensions");
  await manager.locator("extensions-manager").waitFor();
  const toggle = manager.locator("extensions-toolbar #devMode");
  await toggle.click();
  await manager
    .getByRole("button", { name: "Load unpacked", exact: true })
    .click();
  await manager.getByText("GC MV3 local test", { exact: true }).waitFor();
  const installed = await manager.evaluate(
    () =>
      new Promise((resolve) =>
        chrome.developerPrivate.getExtensionsInfo(
          { includeDisabled: true, includeTerminated: true },
          (xs) =>
            resolve(
              xs.map((x) => ({ id: x.id, name: x.name, state: x.state })),
            ),
        ),
      ),
  );
  assert(
    installed.some(
      (e) => e.name === "GC MV3 local test" && e.state === "ENABLED",
    ),
  );
  await manager.screenshot({ path: join(dir, "extension-manager.png") });
  await reviewExtensionUpdate({ api, extension, manager, shell, until });
  web = pages().find((p) => p.url() === origin + "/");
  await web.reload();
  await until(
    () =>
      web.evaluate(
        () =>
          document.documentElement.dataset.gcExtension ===
            "content-storage-ready" &&
          document.documentElement.dataset.gcWorker === "ready",
      ),
    "real MV3 content/storage/service worker",
  );
  await detach();
  await api("ui.extensions.compatible", { tab_id });
  await nativeReady(origin);
  const compatible = await until(
    () =>
      pages().filter((p) => p.url() === origin + "/").length === 2 &&
      pages()
        .filter((p) => p.url() === origin + "/")
        .at(-1),
    "native compatible window",
  );
  await until(
    () =>
      compatible.evaluate(
        () => document.documentElement.dataset.gcWorker === "ready",
      ),
    "extension in compatible window",
  );
  const worker = await until(
    () =>
      browser
        .contexts()
        .flatMap((c) => c.serviceWorkers())
        .find((w) =>
          w
            .url()
            .startsWith(
              "chrome-extension://" +
                installed.find((e) => e.name === "GC MV3 local test").id +
                "/",
            ),
        ),
    "MV3 service worker target",
  );

  await worker.evaluate(async () => {
    await chrome.action.openPopup();
  });
  await detach();
  await nativeReady(
    "chrome-extension://" +
      installed.find((e) => e.name === "GC MV3 local test").id +
      "/",
  );
  const action = await until(
    () =>
      pages().find(
        (p) =>
          p.url().startsWith("chrome-extension://") &&
          p.url().endsWith("/popup.html"),
      ),
    "real extension action popup",
  );
  await action.getByRole("heading", { name: "GC extension action" }).waitFor();
  await action.screenshot({ path: join(dir, "extension-action.png") });
  await action.close();
  await compatible.close();
  const webText = await printPage(tab_id, "web");
  assert(webText.includes("GC PRINT WEB FIRST"));
  assert(webText.includes("GC PRINT WEB SECOND"));
  assert(
    /Pages:\s+2/.test(execFileSync("pdfinfo", [pdfPath], { encoding: "utf8" })),
  );
  await stop();
  await launch("local.pdf");
  const again = await api("browser.tabs", { action: "create", url: origin });
  web = await until(
    () => pages().find((p) => p.url() === origin + "/"),
    "restored extension website",
  );
  await until(
    () =>
      web.evaluate(() => document.documentElement.dataset.gcWorker === "ready"),
    "extension restored after restart",
  );
  await api("browser.navigate", { tab_id: again.tab_id, url: "gc://home" });
  await shell.locator("#notes").waitFor();
  assert.equal(
    await shell.evaluate(() => document.documentElement.dataset.gcInjected),
    undefined,
    "Installed content scripts must not run in the browser shell",
  );
  await shell.locator("#notes").fill("GC PRINT LOCAL NOTES");
  const localText = await printPage(again.tab_id, "local");
  assert(localText.includes("GCer"));
  assert(localText.includes("GC PRINT LOCAL NOTES"));
  assert(
    !localText.includes("/session/"),
    "Internal control token must never be printed",
  );
  await detach();
  await api("ui.extensions.open");
  await nativeReady("chrome://extensions");
  assert.equal((await api("debug.window")).native_windows.length, 0);
  await stop();
  assert.deepEqual(errors, []);
}
try {
  if (process.platform === "darwin") await macExtensions();
  else await x11Tools();
} finally {
  await browser?.close().catch(() => {});
  if (proc?.exitCode === null) proc.kill();
  site.close();
}
