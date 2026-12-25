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
    host_permissions: ["http://*/*"],
    background: { service_worker: "background.js" },
    content_scripts: [{ matches: ["http://*/*"], js: ["content.js"] }],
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
  await launch("web.pdf");
  await shell.locator(".widget-grid").waitFor();
  // This uses native window hit testing and would fail if the control is draggable.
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
  // F12 must work on the local GC page, and the actual frontend must load.
  await shell.keyboard.press("F12");
  await detach();
  await until(async () => {
    if (proc.signalCode || proc.exitCode !== null)
      throw Error(
        "Browser exited during DevTools startup: " +
          (proc.signalCode || proc.exitCode),
      );
    const targets = await fetch("http://127.0.0.1:" + port + "/json/list")
      .then((r) => r.json())
      .catch(() => []);
    return targets.some((t) => t.url.startsWith("devtools://"));
  }, "DevTools target registration");
  await attach();
  const inspector = await until(
    () => pages().find((p) => p.url().startsWith("devtools://")),
    "GC DevTools frontend",
  );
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
  await api("browser.tabs", {
    action: "close",
    tab_id: (await api("state")).active,
  });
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
  // No --load-extension switch: the extension must persist in the GC profile.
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
  console.log(
    "Physical tab search, GC/web DevTools, native multi-page PDF printing, MV3 UI import, content/storage/worker, compatible-window action popup and restart persistence passed. Evidence: " +
      dir,
  );
} finally {
  await browser?.close().catch(() => {});
  if (proc?.exitCode === null) proc.kill();
  site.close();
}
