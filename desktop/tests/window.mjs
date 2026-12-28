import { chromium } from "playwright-core";
import { checkMacWindow } from "./fixtures/mac-windows.mjs";
import { testBrowserArgs, waitForShell } from "./fixtures/shell.mjs";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const profile = await mkdtemp(join(tmpdir(), "gesus-window-"));
const out = process.env.GC_SCREENSHOT_DIR || profile;
await mkdir(out, { recursive: true });
const mock = createServer((req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(
    `<!doctype html><title>Native viewport regression</title>
    <script>
      function recordSize() {
        if (document.hidden) return;
        requestAnimationFrame(() => {
          if (!document.hidden) window.firstSize ??= [innerWidth, innerHeight];
        });
      }
      document.addEventListener("visibilitychange", recordSize);
      recordSize();
    </script>
    <body style="background:#f1c949;margin:20px;font:18px system-ui"><h1>网页内容区域</h1><p>标签栏、工具栏与应用侧栏应当始终可用。</p><button id="hit" style="padding:16px" onclick="this.textContent='点击成功'">点按网页</button><button id="popup" style="padding:16px" onclick="window.open('/popup')">新窗口网页</button><a id="link" href="/target?x=1#fragment">Open link</a></body>`,
  );
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const pageUrl = `http://127.0.0.1:${mock.address().port}/`;
const listener = createServer();
await new Promise((r) => listener.listen(0, "127.0.0.1", r));
const port = listener.address().port;
await new Promise((r) => listener.close(r));
const bin = process.env.GC_BROWSER_BINARY || join(root, "target/debug/gesus");
let proc, browser, control, shell, context;
const errors = [];
async function until(fn, label) {
  for (let i = 0; i < 120; i++) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw Error("Timed out: " + label);
}
async function api(method, params = {}) {
  const response = await fetch(control.url + "/api", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + control.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ method, params }),
  });
  const v = await response.json();
  assert(!v.error, JSON.stringify(v));
  return v;
}
async function physicalClick(
  page,
  selector,
  content = false,
  button = "left",
  link_menu_index,
) {
  const box = await until(
    () => page.locator(selector).boundingBox(),
    "visible native click target " + selector,
  );
  const layout = await api("debug.window");
  const x = Math.round(
    box.x + box.width / 2 + (content ? layout.requested.x : 0),
  );
  const y = Math.round(
    box.y + box.height / 2 + (content ? layout.requested.y : 0),
  );
  await api("debug.pointer", { button, x, y, link_menu_index });
  return { x: x + layout.window.x, y: y + layout.window.y };
}
async function boundsMatch(tab) {
  return until(async () => {
    const layout = await api("debug.window");
    const v = layout.views.find((v) => v.id === tab);
    if (
      (await shell.locator("#tabs .tab.active").getAttribute("data-tab")) !==
      String(tab)
    )
      return false;
    if (
      !v?.visible ||
      JSON.stringify(v.overlay) !== JSON.stringify(layout.requested)
    )
      return false;
    const { x, y, width, height } = v.overlay;
    assert(
      x >= 0 &&
        y >= 40 &&
        x + width <= layout.shell.width &&
        y + height <= layout.shell.height,
    );
    assert(width > 0 && height > 0);
    return layout;
  }, "native web bounds");
}
async function homeFromWeb(tab) {
  await physicalClick(shell, '#toolbar [data-route="home"]');
  await until(async () => {
    const s = await api("state");
    return s.tabs.find((t) => t.id === s.active).url === "gc://home";
  }, "physical home button is reachable over web content");
  await shell.locator('[data-action="edit"]').waitFor();
  assert((await api("debug.window")).views.every((v) => !v.visible));
  await physicalClick(shell, '#tabs .tab[data-tab="1"]');
  await until(
    async () => (await api("state")).active === 1,
    "physical original tab",
  );
}
// A passive Page listener keeps the opener attached without pausing window.open().
async function observeOpener() {
  const targets = await (
    await fetch("http://127.0.0.1:" + port + "/json/list")
  ).json();
  const tab = targets.find((t) => t.url === pageUrl);
  assert(tab?.webSocketDebuggerUrl);
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  const opened = [];
  await new Promise((resolve, reject) => {
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Page.enable" }));
    ws.onerror = () => reject(Error("Could not observe the local opener"));
    ws.onclose = () => reject(Error("Opener detached before Page.enable"));
    ws.onmessage = ({ data }) => {
      const event = JSON.parse(data);
      if (event.id === 1) {
        if (event.error) reject(Error(event.error.message));
        else resolve();
      }
      if (event.method === "Page.windowOpen") opened.push(event.params.url);
    };
  });
  return { ws, opened };
}
try {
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
  shell = await waitForShell(browser);
  if (process.platform === "darwin") await checkMacWindow(api);
  context = shell.context();
  await shell.locator('[data-widget="calendar"]').waitFor();
  assert(
    await shell.evaluate(() => !!window.__GC_BOOT__),
    "Native shell bootstrap must be injected",
  );
  assert((await shell.locator("#status").innerText()).includes("Chromium"));
  const { tab_id: tab } = await api("browser.tabs", {
    action: "create",
    url: pageUrl,
  });
  const web = await until(
    () => context.pages().find((p) => p.url() === pageUrl),
    "web page",
  );
  await web.locator("#hit").waitFor();
  await boundsMatch(tab);
  if (process.platform === "linux" && process.env.GC_CAPTURE_ROOT === "1") {
    execFileSync("import", [
      "-window",
      "root",
      join(out, "native-window-web.png"),
    ]);
  }
  for (const newWindow of [false, true]) {
    const theme = newWindow ? "dark" : "light";
    await api("preferences.patch", { theme });
    const mac = process.platform === "darwin";
    const previous = new Set(context.pages());
    const { x, y } = await physicalClick(
      web,
      "#link",
      true,
      "right",
      mac ? Number(newWindow) : undefined,
    );
    if (!mac) await new Promise((r) => setTimeout(r, 400));
    if (process.platform === "linux") {
      const gutter = execFileSync("import", [
        "-window",
        "root",
        "-crop",
        `1x92+${x + 10}+${y + 8}`,
        "-depth",
        "8",
        "gray:-",
      ]);
      assert.equal(gutter.length, 92);
      assert(
        gutter.every((v) => (theme === "dark" ? v < 128 : v > 128)),
        `The ${theme} menu and separator should share a background`,
      );
    }
    if (
      process.platform === "linux" &&
      process.env.GC_CAPTURE_ROOT === "1" &&
      !newWindow
    )
      execFileSync("import", [
        "-window",
        "root",
        join(out, "native-link-menu.png"),
      ]);
    if (!mac) {
      await api("debug.key", { key_code: 36 });
      if (newWindow) await api("debug.key", { key_code: 40 });
      await api("debug.key", { key_code: 13 });
    }
    const destination = pageUrl + "target?x=1#fragment";
    if (!newWindow) {
      const opened = await until(
        async () =>
          (await api("state", { window_id: 1 })).tabs.find(
            (t) => t.url === destination,
          ),
        "open link in new tab",
      );
      assert.notEqual(opened.id, tab);
      assert.equal((await api("state", { window_id: 1 })).active, tab);
      await api("browser.tabs", { action: "close", tab_id: opened.id });
      await boundsMatch(tab);
    } else {
      const other = await until(
        async () =>
          (await api("state", { window_id: 1 })).windows.find(
            (w) => w.id !== 1 && w.tabs,
          ),
        "open link in new window",
      );
      const newState = await api("state", { window_id: other.id });
      if (mac) {
        await checkMacWindow(api, other.id);
        const page = await until(
          () =>
            context
              .pages()
              .find((p) => !previous.has(p) && p.url() === destination),
          "target in new window",
        );
        await page.waitForFunction(() => window.firstSize);
        const measured = await api("debug.window", { window_id: other.id });
        const { width, height } = measured.requested;
        assert.deepEqual(
          await page.evaluate(() => window.firstSize),
          [width, height],
          "first visible frame uses the actual content bounds",
        );
        assert.equal(width, measured.shell.width);
        assert.equal(height + measured.requested.y, measured.shell.height);
      }
      assert.equal(newState.tabs[0].url, destination);
      await api("window.close", { window_id: other.id });
      await until(
        async () => (await api("state", { window_id: 1 })).windows.length === 1,
        "close link window",
      );
    }
  }
  await api("preferences.patch", { theme: "system" });
  await physicalClick(web, "#hit", true);
  await web.locator("#hit").filter({ hasText: "点击成功" }).waitFor();
  await physicalClick(shell, '[data-action="menu"]');
  await until(
    async () => !!(await api("debug.window")).popup?.visible,
    "native anchored menu",
  );
  assert(
    (await api("debug.window")).views.some((v) => v.id === tab && v.visible),
    "Menu keeps the webpage visible",
  );
  await api("ui.popup.close");
  await boundsMatch(tab);
  await homeFromWeb(tab);
  for (const edge of ["left", "bottom", "right", "top"]) {
    await api("browser.navigate", { tab_id: 1, url: "gc://settings" });
    await shell.locator('[data-dock="tabs"]').waitFor();
    await shell.locator('[data-dock="tabs"]').selectOption(edge);
    await shell
      .locator('[data-dock="toolbar"]')
      .selectOption(edge === "left" ? "right" : "top");
    await shell
      .locator('[data-dock="sidebar"]')
      .selectOption(edge === "top" ? "bottom" : "left");
    await physicalClick(shell, `#tabs .tab[data-tab="${tab}"]`);
    await until(
      async () => (await api("state")).active === tab,
      "physical tab activation",
    );
    await api("browser.navigate", { tab_id: tab, url: pageUrl });
    await boundsMatch(tab);
    for (const [width, height] of [
      [1100, 780],
      [760, 540],
      [1380, 900],
    ]) {
      await api("debug.resize", { width, height });
      await until(async () => {
        const v = await api("debug.window");
        return v.shell.width === width && v.shell.height === height;
      }, "native resize");
      await until(async () => {
        const v = await api("debug.window");
        const rect = await shell.locator("#content").boundingBox();
        return (
          rect &&
          Math.abs(rect.width - v.requested.width) < 1 &&
          Math.abs(rect.height - v.requested.height) < 1
        );
      }, "resized viewport");
      await boundsMatch(tab);
      await physicalClick(shell, '[data-action="menu"]');
      await until(
        async () => !!(await api("debug.window")).popup?.visible,
        "anchored menu after resize",
      );
      await api("ui.popup.close");
      await boundsMatch(tab);
    }
    await homeFromWeb(tab);
  }
  await api("browser.tabs", { action: "activate", tab_id: tab });
  await api("browser.navigate", { tab_id: tab, url: pageUrl });
  await boundsMatch(tab);
  await web.waitForLoadState("load");
  const popupButton = await web.locator("#popup").boundingBox();
  const nativeLayout = await api("debug.window");
  const opener = process.platform === "darwin" ? await observeOpener() : null;
  await browser.close();
  browser = null;
  await api("debug.pointer", {
    x: Math.round(
      popupButton.x + popupButton.width / 2 + nativeLayout.requested.x,
    ),
    y: Math.round(
      popupButton.y + popupButton.height / 2 + nativeLayout.requested.y,
    ),
  });

  const popup = await until(async () => {
    const s = await api("state");
    return s.tabs.find((t) => t.url === pageUrl + "popup");
  }, "popup tab");
  if (opener) {
    assert.deepEqual(opener.opened, [pageUrl + "popup"]);
    opener.ws.close();
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
  shell = await waitForShell(browser);
  context = shell.context();
  await boundsMatch(popup.id);
  assert.equal(
    (await api("browser.snapshot", { tab_id: popup.id })).result.title,
    "Native viewport regression",
  );
  await homeFromWeb(popup.id);
  await api("browser.tabs", { action: "close", tab_id: popup.id });
  await api("browser.tabs", { action: "close", tab_id: tab });
  await api("window.close");
  await until(() => proc.exitCode !== null, "clean exit");
  assert.equal(proc.exitCode, 0);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close().catch(() => {});
  if (proc && proc.exitCode === null) proc.kill();
  mock.close();
}
