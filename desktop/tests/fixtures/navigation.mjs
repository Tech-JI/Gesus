import assert from "node:assert/strict";

export async function mixedHistory({ api, until, shell, context, origin }) {
  const tabs = (action, extra = {}) =>
    api("browser.tabs", { action, ...extra });
  const prev = (await tabs("list")).active;
  const home = "gc://home",
    settings = "gc://settings/appearance",
    history = "gc://history";
  const a = origin + "/first",
    b = origin + "/second",
    c = origin + "/third",
    d = origin + "/fourth",
    e = origin + "/fifth";
  const { tab_id } = await tabs("create", { url: home });
  const current = async () =>
    (await tabs("list")).tabs.find((tab) => tab.id === tab_id);
  async function go(command, url, back, forward) {
    const action =
      command.startsWith("gc:") || command.startsWith("http:")
        ? { url: command }
        : { action: command };
    const revision = (await current()).revision;
    await api("browser.navigate", { tab_id, ...action });
    let value;
    try {
      await until(
        async () => {
          value = await current();
          return (
            value.url === url &&
            !value.loading &&
            (url.startsWith("gc:") ||
              value.revision > revision + Number(!!action.url))
          );
        },
        "mixed history " + command + " -> " + url,
      );
      if (back !== undefined)
        assert.equal(value.back, back, command + " back " + url);
      if (forward !== undefined)
        assert.equal(value.forward, forward, command + " forward " + url);
    } catch (error) {
      console.log("Step", command, url, value);
      throw error;
    }
  }
  await go(a, a, true, false);
  const web = await until(
    () => context.pages().find((p) => p.url() === a),
    "first web page",
  );
  await web.locator("#hit").waitFor();
  await web.locator("#hit").click();
  await go(settings, settings, true, false);
  await go("back", a, true, true);
  assert.equal(await web.locator("#hit").textContent(), "Clicked");
  await go("forward", settings, true, false);
  await go("reload", settings, true, false);
  await go("back", a, true, true);
  await go(b, b, true, false);
  await go(settings, settings, true, false);
  await go(history, history, true, false);
  await go(origin + "/redirect", c, true, false);
  await go("back", history, true, true);
  await go("back", settings, true, true);
  await go("back", b, true, true);
  await go("back", a, true, true);
  await go("back", home, false, true);
  await go("forward", a, true, true);
  await go("forward", b, true, true);
  await go("forward", settings, true, true);
  await go("forward", history, true, true);
  await go("forward", c, true, false);
  await go("back", history, true, true);
  await go(d, d, true, false);
  await go("back", history, true, true);
  await go("back", settings, true, true);
  await go("back", b, true, true);
  await go("forward", settings, true, true);
  await go("forward", history, true, true);
  await go("forward", d, true, false);
  // CEF can update the tab before the renderer has committed its document.
  const branch = web.locator('a[href="/branch"]');
  await branch.evaluate(() => history.pushState({}, "", "/fifth"));
  await until(async () => (await current()).url === e, "same document address");
  await go("back", d, true, true);
  await go("back", history, true, true);
  await go("forward", d, true, true);
  await go("forward", e, true, false);
  await go("back", d, true, true);
  await branch.click();
  await until(
    async () =>
      (await current()).url === origin + "/branch" &&
      !(await current()).loading,
    "link discards forward history",
  );
  assert.equal((await current()).forward, false);
  await go("back", d, true, true);
  await go("back", history, true, true);
  await go("back", settings, true, true);
  await go("back", b, true, true);
  await web.locator('a[href="/branch-two"]').click();
  await until(
    async () =>
      (await current()).url === origin + "/branch-two" &&
      !(await current()).loading,
    "link replaces shell forward history",
  );
  await go("back", b, true, true);
  await go("forward", origin + "/branch-two", true, false);
  await until(
    () => shell.locator(`.tab.active[data-tab="${tab_id}"]`).count(),
    "shell active",
  );
  await tabs("close", { tab_id });
  await tabs("activate", { tab_id: prev });
  console.log(
    "Mixed shell and web history, live form, redirect, branch and pushState verified",
  );
}

export async function tabsAndAddress({
  api,
  until,
  shell,
  context,
  origin,
  popup,
  click,
}) {
  const tabs = (action, extra = {}) =>
    api("browser.tabs", { action, ...extra });
  const prev = (await tabs("list")).active;
  const { tab_id: one } = await tabs("create", { url: "gc://home" });
  const two = await tabs("create", {
    url: origin + "/address-index",
    background: true,
  });
  const three = await tabs("create", {
    url: origin + "/other-index",
    background: true,
  });
  const row = (id) => shell.locator(`.tab.active[data-tab="${id}"]`);
  await until(() => row(one).count(), "home tab after background create");
  assert.equal((await tabs("list")).active, one);
  await until(
    () => context.pages().find((p) => p.url() === origin + "/other-index"),
    "background page",
  );
  await shell.evaluate(() => {
    for (let i = 0; i < 2; i++)
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  await until(() => row(three.tab_id).count(), "two rapid Ctrl+Tabs");
  await shell.keyboard.press("Control+Shift+Tab");
  await until(() => row(two.tab_id).count(), "reverse tab");
  const address = shell.locator("#address");
  await click(shell, "#address");
  await address.fill("");
  await shell.keyboard.type("bin");
  const getEntry = () =>
    address.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]);
  assert.deepEqual(await getEntry(), ["bing.com", 3, 8]);
  const pick = await popup("address");
  await pick.locator("#address-option-0[aria-selected=true]").waitFor();
  await shell.keyboard.press("Backspace");
  assert.deepEqual(await getEntry(), ["bin", 3, 3]);
  await shell.keyboard.type("g");
  assert.deepEqual(await getEntry(), ["bing.com", 4, 8]);
  await shell.keyboard.press("ArrowDown");
  assert.equal(await address.inputValue(), "bing");
  await shell.evaluate(() => window.dispatchEvent(new Event("resize")));
  await pick
    .locator("#address-option-1[aria-selected=true]")
    .waitFor({ timeout: 3000 });
  assert.equal(await address.inputValue(), "bing");
  await shell.keyboard.press("Escape");
  await until(
    async () => !(await api("debug.window")).popup,
    "address close after Esc",
  );
  await shell.keyboard.press("Escape");
  assert.equal(await address.inputValue(), origin + "/address-index");
  await address.fill("other-index");
  const list = await popup("address");
  const selector = "#address-results [data-activate]";
  await list.locator(selector).waitFor();
  await click(list, selector, true);
  await until(() => row(three.tab_id).count(), "switch via address popup");
  assert.equal(await address.inputValue(), origin + "/other-index");
  await tabs("close", { tab_id: two.tab_id });
  await until(
    async () => !(await api("state")).tabs.some((t) => t.id === two.tab_id),
    "close second page",
  );
  await shell
    .locator(`.tab[data-tab="${two.tab_id}"]`)
    .waitFor({ state: "detached", timeout: 5000 });
  await click(shell, "#address");
  await address.fill("address-index");
  const recent = await popup("address");
  await recent
    .locator("[data-forget]")
    .waitFor({ state: "attached", timeout: 4500 });
  await shell.keyboard.press("ArrowDown");
  await recent.locator("[data-forget]").waitFor({ timeout: 4500 });
  await shell.keyboard.press("Shift+Delete");
  await until(
    async () =>
      !(await api("state")).prefs.history.some(
        (l) => l.url === origin + "/address-index",
      ),
    "forget address match",
  );
  await until(
    async () => (await address.inputValue()) === "address-index",
    "preserve query after deletion",
  );
  await shell.keyboard.press("Escape");
  await tabs("close", { tab_id: three.tab_id });
  await tabs("close", { tab_id: one });
  await tabs("activate", { tab_id: prev });
  console.log(
    "Background tabs, rapid navigation, native omnibox selection, tab switch and visit removal verified",
  );
}

export async function onlineSuggestions({ api, until, shell }) {
  const { active } = await api("browser.tabs", { action: "list" });
  const { tab_id } = await api("browser.tabs", {
    action: "create",
    url: "gc://settings/startup",
  });
  const option = shell.locator("#content [data-pref=search_suggestions]");
  const address = shell.locator("#address");
  const menu = shell.locator("#address-results");
  await option.waitFor({ timeout: 5000 });
  assert.equal(await option.isChecked(), false);
  const calls = [],
    delayed = Promise.withResolvers();
  const intercept = async (route) => {
    const msg = route.request().postDataJSON();
    if (msg?.method !== "ui.suggest") return route.continue();
    const query = msg.params.query;
    calls.push(query);
    if (query === "campus") await delayed.promise;
    return route.fulfill({
      json: { terms: [query + " news", "gc://settings", "<b>plain text</b>"] },
    });
  };
  await shell.route("**/api", intercept);
  try {
    await address.fill("campus");
    await shell.waitForTimeout(270);
    assert.deepEqual(calls, []);
    await address.press("Escape");
    await option.check();
    await until(
      async () => (await api("state")).prefs.search_suggestions,
      "online preference",
    );
    // Known campus terms and explicit commands must not go to a search provider.
    for (const q of ["@校 空教室", "MATH1560J", "library"]) {
      await address.fill(q);
      await shell.waitForTimeout(270);
      assert.deepEqual(calls, []);
    }
    await address.fill("example.org/path");
    await shell.waitForTimeout(270);
    assert.deepEqual(calls, []);
    await address.fill("campus");
    await until(() => calls.length === 1, "online plain term");
    await address.fill("literature");
    await menu
      .getByText("literature news", { exact: true })
      .waitFor({ timeout: 3500 });
    delayed.resolve();
    await shell.waitForTimeout(220);
    assert.deepEqual(calls, ["campus", "literature"]);
    assert(!(await menu.innerText()).includes("campus news"));
    assert((await menu.innerText()).includes("<b>plain text</b>"));
    assert.equal(await menu.locator("b").count(), 0);
    assert.equal(await address.inputValue(), "literature");
    await address.press("Escape");
    await option.uncheck();
    await until(
      async () => !(await api("state")).prefs.search_suggestions,
      "online disabled",
    );
    await option.check();
    const provider = "https://search.example.org/find?term=%s";
    const selector = shell.locator("#search-engine");
    const previous = await selector.inputValue();
    await selector.selectOption("custom");
    await shell.locator("#search-template").fill(provider);
    await shell.locator("#custom-search button").click();
    await until(async () => {
      const { prefs } = await api("state");
      return prefs.search_engine === provider && !prefs.search_suggestions;
    }, "custom search disables online suggestions");
    await shell
      .locator("#custom-search bdi")
      .filter({ hasText: "search.example.org" })
      .waitFor({ timeout: 3000 });
    await address.fill("study schedule");
    await shell.waitForTimeout(270);
    assert.deepEqual(calls, ["campus", "literature"]);
    assert.match(await menu.innerText(), /search\.example\.org/);
    await address.press("Escape");
    await selector.selectOption(previous);
    await until(async () => {
      const { prefs } = await api("state");
      return prefs.search_engine === previous && !prefs.search_suggestions;
    }, "switching back keeps suggestions disabled");
  } finally {
    delayed.resolve();
    await shell.unroute("**/api", intercept);
  }
  await api("browser.tabs", { action: "close", tab_id });
  await api("browser.tabs", { action: "activate", tab_id: active });
  console.log(
    "Opt-in suggestions, URL exclusion, stale responses, text escaping and disable verified",
  );
}
