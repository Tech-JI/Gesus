import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { waitForShell } from "./shell.mjs";

export async function checkMacWindow(api, window_id = 1) {
  const state = await api("debug.mac", { window_id });
  assert(
    state?.isolated &&
      state.visible &&
      !state.active &&
      !state.key &&
      !state.on_top,
    "Expected an isolated, non-key test window " + JSON.stringify(state),
  );
  return state.menu;
}

// Release the consent response between pointerdown and the first keystroke.
export async function checkConsentTyping({ shell, click, api, until }) {
  await checkMacWindow(api);
  const consent = shell.locator("#campus-consent");
  await consent.waitFor({ timeout: 4000 });
  const method = (request) =>
    request.url().endsWith("/api") && request.postDataJSON()?.method;
  const gate = Promise.withResolvers();
  let chosen = false;
  const intercept = async (route) => {
    const name = method(route.request());
    if (name === "auth.consent") chosen = true;
    if (chosen && name === "state") await gate.promise;
    await route.continue();
  };
  await shell.route("**/api", intercept);
  try {
    await consent.locator("input").check();
    const response = shell.waitForResponse(
      (r) => chosen && method(r.request()) === "state",
      { timeout: 5000 },
    );
    await consent.locator('[value="allow"]').click();
    await consent.waitFor({ state: "detached", timeout: 4000 });
    const notes = shell.locator("#notes");
    await notes.scrollIntoViewIfNeeded();
    await click(shell, "#notes");
    const focused = () => notes.evaluate((el) => el === document.activeElement);
    await until(focused, "first native note press");
    gate.resolve();
    assert.equal(await (await response).finished(), null);
    await shell.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
    );
    assert(await focused(), "consent must preserve the first focused control");
    await shell.keyboard.type("first note");
    assert.equal(await notes.inputValue(), "first note");
    await until(
      async () => (await api("state")).prefs.notes === "first note",
      "first note saved",
    );
    await notes.fill("");
    await until(
      async () => (await api("state")).prefs.notes === "",
      "clear test note",
    );
  } finally {
    gate.resolve();
    await shell.unroute("**/api", intercept);
  }
}

export async function cancelUnload(page, close) {
  await page.evaluate(() => {
    window.onbeforeunload = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
  });
  const [dialog] = await Promise.all([
    page.waitForEvent("dialog", { timeout: 5000 }),
    close(),
  ]);
  assert.equal(dialog.type(), "beforeunload");
  await dialog.dismiss();
  await page.evaluate(() => {
    window.onbeforeunload = null;
  });
}

export async function checkMenuExit({ shell, api, browser, proc, click }) {
  const { window_id } = await api("window.new");
  const other = await waitForShell(browser, {
    windowId: window_id,
    acceptCampus: false,
  });
  await checkMacWindow(api, window_id);
  const notes = other.locator("#notes");
  await notes.waitFor({ timeout: 4000 });
  const draft = "Unwritten note in a second window";
  await other.route("**/api", (route) => {
    const body = route.request().postDataJSON();
    if (body.method === "preferences.patch" && body.params.notes === draft)
      return route.fulfill({ json: { error: "simulated write error" } });
    return route.continue();
  });
  const rejected = other.waitForResponse(
    (response) =>
      response.url().endsWith("/api") &&
      response.request().postDataJSON()?.method === "window.flush_done",
    { timeout: 4000 },
  );
  await notes.fill(draft);
  await api("debug.key", { key_code: 81, flags: 1 << 7 });
  assert.equal((await rejected).request().postDataJSON().params.saved, false);
  assert.equal(await notes.inputValue(), draft);
  assert.equal((await api("state")).windows.length, 2);
  await other.unroute("**/api");

  await click(shell, '[data-action="menu"]');
  const exit = '#browser-menu [data-cmd="exit"]';
  await shell.locator(exit).waitFor({ timeout: 4000 });
  const exited = once(proc, "exit", { signal: AbortSignal.timeout(5000) });
  await notes.fill("Last edit before menu exit");
  await click(shell, exit);
  assert.deepEqual(await exited, [0, null]);
  await browser.close().catch(() => {});
}

async function cancelBoth(shell, pages, quit) {
  // Playwright dismisses unhandled dialogs before CEF can combine the callbacks.
  for (const page of pages) {
    await page.evaluate(() => {
      window.requests = 0;
      window.onbeforeunload = (event) => {
        window.requests++;
        event.preventDefault();
        event.returnValue = "";
      };
    });
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    const [prompt, dialogs] = await Promise.all([
      shell.waitForEvent("dialog", { timeout: 5000 }),
      Promise.all(
        pages.map((p) => p.waitForEvent("dialog", { timeout: 5000 })),
      ),
      quit(),
    ]);
    for (const dialog of dialogs) assert.equal(dialog.type(), "beforeunload");
    assert.equal(prompt.type(), "confirm");
    assert.match(prompt.message(), /2 个标签页/);
    if (attempt === 3) {
      await dialogs[0].dismiss();
      await prompt.accept();
    } else await prompt.dismiss();
    for (const page of pages)
      assert.equal(await page.evaluate(() => window.requests), attempt);
  }
  for (const page of pages) {
    await page.evaluate(() => {
      window.onbeforeunload = null;
    });
  }
}

export async function macWindowChecks({
  primary,
  primaryShell,
  profile,
  api,
  browser,
  proc,
  origin,
  until,
  physicalClick,
  clickAndType,
}) {
  const quit = () => api("debug.key", { key_code: 81, flags: 1 << 7 });
  const zh = { h: "隐藏 Gesus", q: "退出 Gesus" };
  assert.deepEqual(await checkMacWindow(api), zh);
  await api("preferences.patch", { language: "en-US" });
  assert.deepEqual(await checkMacWindow(api), {
    h: "Hide Gesus",
    q: "Quit Gesus",
  });
  await api("preferences.patch", { language: "zh-CN", restore_tabs: true });
  assert.deepEqual(await checkMacWindow(api), zh);

  const { window_id } = await api("window.new");
  const shell = await waitForShell(browser, {
    windowId: window_id,
    acceptCampus: false,
  });
  await checkMacWindow(api, window_id);
  const { tab_id } = await api("browser.tabs", {
    window_id,
    action: "create",
    url: origin + "/service",
  });
  const web = await until(
    () =>
      shell
        .context()
        .pages()
        .find((p) => p.url() === origin + "/sign-in"),
    "second window redirect",
  );
  await shell.locator(`.tab.active[data-tab="${tab_id}"]`).waitFor();
  await clickAndType(web, "web", window_id);

  await cancelUnload(web, quit);
  await physicalClick(primary, "#mode", "web");
  await primary.locator("#mode[data-clicks='1']").waitFor({ timeout: 3000 });
  await cancelUnload(primary, () => api("window.close", { window_id: 1 }));
  await cancelBoth(primaryShell, [primary, web], quit);
  assert.equal((await api("state", { window_id })).windows.length, 2);
  await physicalClick(primary, "#mode", "web");
  await primary.locator("#mode[data-clicks='2']").waitFor({ timeout: 3000 });
  await api("debug.resize", { window_id, width: 938, height: 664 });
  await until(async () => {
    const layout = await api("debug.window", { window_id });
    const view = layout.views.find((v) => v.id === tab_id);
    const { width, height } = layout.requested;
    if (
      layout.shell.width !== 938 ||
      layout.shell.height !== 664 ||
      width !== 938 ||
      height + layout.requested.y !== 664 ||
      !view?.visible ||
      view.rect.width !== width ||
      view.rect.height !== height
    )
      return false;
    const content = await shell.locator("#content").boundingBox();
    if (!content || content.width !== width || content.height !== height)
      return false;
    assert.deepEqual(content, layout.requested);
    assert.deepEqual(view.overlay, layout.requested);
    return web.evaluate(
      ([w, h]) => innerWidth === w && innerHeight === h,
      [width, height],
    );
  }, "resized native browser and renderer agree");
  await physicalClick(web, "#mode", "web", window_id);
  await web.locator("#mode[data-clicks='1']").waitFor({ timeout: 3000 });
  assert.equal(await web.locator("#nickname").inputValue(), "student");
  await physicalClick(shell, '[data-action="menu"]', "shell", window_id);
  const menu = await until(
    () =>
      shell
        .context()
        .pages()
        .find((p) => p.url().includes("surface=menu")),
    "native menu above resized page",
  );
  await menu.locator('[data-cmd="find"]').waitFor();
  await physicalClick(menu, '[data-cmd="find"]', "popup", window_id);
  const finder = await until(
    () =>
      shell
        .context()
        .pages()
        .find((p) => p.url().includes("surface=find")),
    "find panel",
  );
  await physicalClick(finder, '[data-cmd="close"]', "popup", window_id);
  await until(
    async () => !(await api("debug.window", { window_id })).popup,
    "dismiss find",
  );
  await physicalClick(web, "#mode", "web", window_id);
  await web.locator("#mode[data-clicks='2']").waitFor({ timeout: 3000 });
  await checkMacWindow(api);
  await checkMacWindow(api, window_id);

  await api("window.close", { window_id });
  await until(
    async () => (await api("state", { window_id: 1 })).windows.length === 1,
    "only the selected window closed",
  );
  await physicalClick(primary, "#mode", "web");
  await primary.locator("#mode[data-clicks='3']").waitFor({ timeout: 3000 });
  const last = await api("window.new");
  await waitForShell(browser, {
    windowId: last.window_id,
    acceptCampus: false,
  });
  await checkMacWindow(api, last.window_id);
  await api("browser.navigate", {
    window_id: last.window_id,
    url: origin + "/last",
  });
  await until(
    async () =>
      (await api("state", { window_id: last.window_id })).tabs.some(
        (t) => t.url === origin + "/last" && !t.loading,
      ),
    "live page in final window",
  );
  const firstURL = primary.url();

  const start = performance.now();
  const exited = once(proc, "exit", { signal: AbortSignal.timeout(5000) });
  await quit();
  const [code, signal] = await exited;
  assert.deepEqual([code, signal], [0, null]);
  console.log(
    "macOS multi-window Cmd+Q exit_ms=" + Math.round(performance.now() - start),
  );
  const saved = JSON.parse(
    await readFile(join(profile, "preferences.json"), "utf8"),
  );
  assert.deepEqual(saved.saved_tabs, [firstURL, origin + "/last"]);
  assert.deepEqual(
    saved.saved_tab_flags.map((t) => t.active),
    [true, false],
  );
}
