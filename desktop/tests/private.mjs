import { testBrowserArgs } from "./fixtures/shell.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  writeFile,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
const bin =
  process.env.GC_BROWSER_BINARY ||
  resolve(dirname(fileURLToPath(import.meta.url)), "../../target/debug/gesus");
const dir = await mkdtemp(join(tmpdir(), "gesus-privacy-test-"));
const profile = join(dir, "regular");
const shots = process.env.GC_SCREENSHOT_DIR || dir;
await mkdir(shots, { recursive: true });
await mkdir(profile);
await writeFile(
  join(profile, "preferences.json"),
  JSON.stringify({
    language: "en-US",
    auto_update_check: false,
    campus_consent: false,
    canvas_auto_sync: false,
    mcp_enabled: true,
    notes: "regular-only",
    browser_ui_version: 1,
    dashboard_version: 2,
  }),
);
const site = createServer((req, res) => {
  res.setHeader("Content-Type", "text/html");
  res.setHeader("Cache-Control", "public, max-age=3600");
  if (req.url === "/seed")
    res.setHeader(
      "Set-Cookie",
      "sample=regular; Path=/; Max-Age=3600; HttpOnly",
    );
  if (req.url === "/private-visit")
    res.setHeader(
      "Set-Cookie",
      "sample=window-only; Path=/; Max-Age=3600; HttpOnly",
    );
  res.end(
    `<!doctype html><title>Fixture</title><p id="cookies">${req.headers.cookie || "empty"}</p><a target="_blank" href="/popup">New tab</a>`,
  );
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + site.address().port;
const children = new Set();
async function until(fn, label) {
  for (let i = 0; i < 160; i++) {
    const result = await fn();
    if (result) return result;
    await sleep(80);
  }
  throw Error("Timeout: " + label);
}
async function start(privateMode, link) {
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  const proc = spawn(
    bin,
    [
      ...(privateMode ? ["--private"] : []),
      ...(link ? ["--private-link-stdin"] : []),
      ...testBrowserArgs(port),
      "--ozone-platform=x11",
      "--disable-gpu",
    ],
    {
      cwd: dirname(bin),
      env: {
        ...process.env,
        TMPDIR: dir,
        GESUS_PRIVATE_LANGUAGE: "en-US",
        GESUS_PRIVATE_SEARCH: "https://search.example.org/find?term=%s",
        LD_LIBRARY_PATH: dirname(bin),
        GESUS_PROFILE: profile,
      },
      stdio: [link ? "pipe" : "ignore", "ignore", "pipe"],
    },
  );
  if (link) proc.stdin.end(link);
  children.add(proc);
  let errors = "";
  proc.stderr.on("data", (b) => {
    errors += b;
  });
  const browser = await until(async () => {
    if (proc.exitCode !== null || proc.signalCode)
      throw Error(
        "Early exit: " +
          (proc.signalCode || proc.exitCode) +
          " " +
          errors.slice(-500),
      );
    try {
      return await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        timeout: 750,
      });
    } catch {
      return null;
    }
  }, "browser startup");
  const pages = () => browser.contexts().flatMap((c) => c.pages());
  const shell = await until(
    () =>
      pages().find(
        (p) => p.url().includes("/session/") && !p.url().includes("surface="),
      ),
    "shell",
  );
  shell.setDefaultTimeout(5000);
  await shell.locator("#address").waitFor();
  const api = (method, params = {}, external = false) =>
    shell.evaluate(
      async ({ method, params, external }) => {
        const { endpoint, token } = window.__GC_BOOT__;
        const response = await fetch(endpoint + "/api", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-GC-Token": token },
          body: JSON.stringify({ method, params, external }),
        });
        return response.ok ? response.json() : { status: response.status };
      },
      { method, params, external },
    );
  async function visit(path) {
    const address = shell.locator("#address");
    await address.fill(origin + path);
    await address.press("Enter");
    const page = await until(
      () => pages().find((p) => p.url() === origin + path),
      "page " + path,
    );
    await page.locator("#cookies").waitFor({ timeout: 5000 });
    return page;
  }
  async function close(lastTab = false) {
    if (lastTab) await api("browser.tabs", { action: "close" }).catch(() => {});
    else await api("window.close").catch(() => {});
    await until(() => proc.exitCode !== null || proc.signalCode, "exit");
    await browser.close().catch(() => {});
    children.delete(proc);
    assert.equal(proc.exitCode, 0, proc.signalCode || errors.slice(-300));
    assert.doesNotMatch(
      errors,
      /Observers can only be added once|NOTREACHED|FATAL:/,
    );
  }
  return { shell, api, visit, close, pages };
}
const roots = async () =>
  (await readdir(dir)).filter((n) => n.startsWith("gesus-private-"));
try {
  const normal = await start(false);
  const intercept = async (page, trigger) => {
    let opened = 0;
    await page.route("**/api", async (route) => {
      if (route.request().postDataJSON()?.method !== "window.private")
        return route.continue();
      opened++;
      await route.fulfill({ json: { ok: true } });
    });
    await trigger();
    await until(() => opened, "private launch request");
    assert.equal(opened, 1);
    if (!page.isClosed()) await page.unroute("**/api");
  };
  const menu = async (app) => {
    await app.shell.locator("[data-action=menu]").click();
    const panel = app.shell.locator("#browser-menu");
    await panel.locator("[data-cmd=new-private]").waitFor({ timeout: 5000 });
    return panel;
  };
  const standardMenu = await menu(normal);
  await intercept(normal.shell, () =>
    standardMenu.locator("[data-cmd=new-private]").click(),
  );
  await standardMenu.waitFor({ state: "detached" });
  await intercept(normal.shell, () =>
    normal.shell.keyboard.press("ControlOrMeta+Shift+n"),
  );
  const regular = await normal.visit("/seed");
  await regular.evaluate(() => localStorage.setItem("sample", "regular"));
  const first = await start(true);
  const { shell, api } = first;
  const state = await api("state");
  assert.equal(state.private, true);
  assert.equal(state.mcp_path, null);
  assert.equal(state.profile_dir, null);
  assert.equal(state.prefs.notes, "");
  assert.equal(state.prefs.mcp_enabled, false);
  assert.equal(state.auth.cookie_count, 0);
  assert.match(
    await shell.locator(".private-start").innerText(),
    /Files you download remain on disk/,
  );
  assert.equal(await shell.locator("#content [data-widget]").count(), 0);
  assert.equal(await shell.locator("#address").inputValue(), "");
  assert.equal(await shell.locator("#bookmark-button").isVisible(), false);
  assert.equal(await shell.locator("#addons-button").isVisible(), false);
  assert.equal(state.prefs.media_tools, false);
  assert.equal(state.prefs.canvas_plus, false);
  assert.equal(state.prefs.project_plus, false);
  assert.equal(state.prefs.booking_plus, false);
  assert.equal(state.prefs.booking_library, false);
  assert.equal(state.prefs.web_reader.mode, "off");
  assert.equal(state.prefs.search_suggestions, false);
  assert.equal(
    state.prefs.search_engine,
    "https://search.example.org/find?term=%s",
  );
  assert.equal((await api("ui.suggest", { query: "test" })).status, 403);
  assert.equal((await api("appearance.photo")).status, 403);
  await shell.locator("#address").fill("bin");
  assert.equal(await shell.locator("#address").inputValue(), "bin");
  assert(await shell.locator("#address-results").isHidden());
  await shell.locator("#address").blur();
  assert.equal((await api("ui.popup.open", { kind: "addons" })).status, 403);
  await shell.screenshot({ path: join(shots, "private-window.png") });
  await shell.locator("[data-action=privacy-info]").click();
  await shell.locator("dialog .private-info").waitFor();
  await shell.screenshot({ path: join(shots, "private-info.png") });
  await shell.keyboard.press("Escape");
  const panel = await menu(first);
  assert.equal(
    await panel
      .locator(
        "[data-cmd=history],[data-cmd=extensions],[data-cmd=account],[data-cmd=settings]",
      )
      .count(),
    0,
  );
  await panel.locator("[data-cmd=downloads]").click();
  await shell.locator('#content[data-route="downloads"]').waitFor();
  assert.equal(await shell.locator("[data-settings-open]").count(), 0);
  await shell.locator("#toolbar [data-route=home]").click();
  await shell.locator('#content[data-route="home"]').waitFor();
  assert.match(
    await shell.locator(".private-start").innerText(),
    /Files you download remain on disk/,
  );
  assert.equal(await shell.locator("#content [data-widget]").count(), 0);
  for (const method of [
    "auth.open",
    "canvas.source",
    "campus.query",
    "browser.history",
    "preferences.patch",
    "ui.extensions.open",
    "ui.media",
    "updates.check",
    "dining.query",
  ])
    assert.equal((await api(method)).status, 403);
  assert.equal(
    (await api("browser.tabs", { action: "list" }, true)).status,
    403,
  );
  assert((await api("browser.navigate", { url: "gc://history" })).error);
  assert(
    (
      await api("browser.tabs", {
        action: "create",
        url: "chrome://extensions",
      })
    ).error,
  );
  const page = await first.visit("/private-visit");
  assert.equal(
    await page.evaluate(() => Symbol.for("gesus.resources") in window),
    false,
  );
  assert.equal(await page.locator("#cookies").textContent(), "empty");
  assert.equal(await page.evaluate(() => localStorage.getItem("sample")), null);
  await page.evaluate(() =>
    localStorage.setItem("sample", "private-storage-marker"),
  );
  await page.locator("a").click();
  const popup = await until(
    () => first.pages().find((p) => p.url() === origin + "/popup"),
    "private popup",
  );
  assert.equal(
    await popup.locator("#cookies").textContent(),
    "sample=window-only",
  );
  assert.equal(
    await popup.evaluate(() => localStorage.getItem("sample")),
    "private-storage-marker",
  );
  const popupState = await api("state");
  assert.equal(popupState.tabs.length, 2);
  await api("browser.tabs", { action: "close", tab_id: popupState.active });
  await shell.locator(".newtab").click();
  await until(
    async () => (await api("state")).tabs.length === 2,
    "new blank tab",
  );
  await shell.locator('#content[data-route="home"]').waitFor();
  assert.match(
    await shell.locator(".private-start").innerText(),
    /Files you download remain on disk/,
  );
  assert.equal(await shell.locator("#content [data-widget]").count(), 0);
  const snapshot = await api("state");
  assert.deepEqual(snapshot.recently_closed, []);
  for (const k of ["history", "saved_tabs", "bookmarks"])
    assert.deepEqual(snapshot.prefs[k], []);
  await page.evaluate(() => {
    window.onbeforeunload = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
  });
  for (const leave of [false, true]) {
    const dialogs = Promise.all([
      shell.waitForEvent("dialog", { timeout: 5000 }),
      page.waitForEvent("dialog", { timeout: 5000 }),
    ]);
    // window.confirm blocks the renderer that issued the request.
    const command = api("browser.tabs", {
      action: "close-others",
      tab_id: snapshot.active,
    });
    const [prompt, blocked] = await dialogs;
    assert.equal(prompt.type(), "confirm");
    assert.equal(blocked.type(), "beforeunload");
    const decision = shell.waitForResponse(
      (r) =>
        r.url().endsWith("/api") &&
        r.request().postDataJSON()?.method === "window.confirm_close",
      { timeout: 5000 },
    );
    if (leave) await prompt.accept();
    else await prompt.dismiss();
    assert((await decision).ok());
    assert((await command).ok);
    if (leave) {
      await until(() => page.isClosed(), "private group consent");
    } else {
      assert.equal(
        await page.evaluate(() => localStorage.getItem("sample")),
        "private-storage-marker",
      );
      assert.equal((await api("state")).tabs.length, 2);
    }
  }
  assert.deepEqual((await api("state")).recently_closed, []);
  const check = await normal.visit("/regular-check");
  assert.equal(await check.locator("#cookies").textContent(), "sample=regular");
  assert.equal(
    await check.evaluate(() => localStorage.getItem("sample")),
    "regular",
  );
  assert.equal(
    (await normal.api("browser.tabs", { action: "list" }, true)).tabs.length,
    1,
  );
  const names = await roots();
  assert.equal(names.length, 1);
  const root = join(dir, names[0]);
  for (const name of await readdir(root, { recursive: true })) {
    assert(
      !/(^|\/)(control.json|preferences.json|campus-credentials.json|canvas-cache.json|downloads.json)$/.test(
        name,
      ),
      name,
    );
    const file = join(root, name);
    const meta = await stat(file).catch(() => null);
    if (meta?.isFile() && meta.size < 8_000_000) {
      const bytes = await readFile(file).catch((err) => {
        if (err.code === "ENOENT") return Buffer.alloc(0);
        throw err;
      });
      for (const marker of [
        "private-visit",
        "private-storage-marker",
        "window-only",
      ])
        assert(!bytes.includes(marker), "private data on disk: " + name);
    }
  }
  await first.close();
  assert.equal((await roots()).length, 0);
  const link = origin + "/fresh?test=1#fragment";
  const fresh = await start(true, link);
  const clean = await until(
    () => fresh.pages().find((p) => p.url() === link),
    "private link in new window",
  );
  assert.equal(await clean.locator("#cookies").textContent(), "empty");
  assert.equal(
    await clean.evaluate(() => localStorage.getItem("sample")),
    null,
  );
  await fresh.close(true);
  await normal.close();
  if (process.platform === "darwin") {
    const directories = await readdir(profile);
    assert(
      directories.includes("Default") && directories.includes("Shell"),
      "CEF should keep the UI and web profile separate under macOS TMPDIR",
    );
  }
  assert.doesNotMatch(
    await readFile(join(profile, "preferences.json"), "utf8"),
    /private-visit|private-storage-marker|window-only/,
  );
} finally {
  for (const child of children) child.kill();
  site.close();
}
