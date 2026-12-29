import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Use an in-memory bitmap, so the tests never read a user's pictures.
export async function choosePhoto(page, shade = "#885c9e") {
  await page.locator("#theme-photo").evaluate(async (el, shade) => {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 160;
    const c = canvas.getContext("2d");
    const g = c.createLinearGradient(0, 0, 480, 160);
    g.addColorStop(0, shade);
    g.addColorStop(1, "#51d1bb");
    c.fillStyle = g;
    c.fillRect(0, 0, 480, 160);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve));
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([blob], "not-shared.png", { type: "image/png" }),
    );
    el.files = transfer.files;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, shade);
}

export async function appearanceUI(browser, url, dir) {
  const page = await browser.newPage({
    viewport: { width: 1430, height: 920 },
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  const errors = [];
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => errors.push(e.message));
  const loc = (s) => page.locator(s);
  const click = (s) => loc(s).click();
  const address = loc("#address");
  const go = async (route) => {
    await address.fill("gc://" + route);
    await address.press("Enter");
    await loc(`#content[data-route="${route.split("/")[0]}"]`).waitFor();
  };
  const colors = () =>
    page.evaluate(() => [
      document.documentElement.dataset.theme,
      ...["--accent", "--bg", "--surface", "--chrome", "--soft"].map((k) =>
        getComputedStyle(document.body).getPropertyValue(k).trim(),
      ),
    ]);
  const screenshot = (name) =>
    page.screenshot({ path: join(dir, name + ".png") });
  const prefs = () =>
    page.evaluate(() =>
      window.__GC_PREVIEW_API__("state").then((s) => s.prefs),
    );
  const persisted = async (key, expected) =>
    page.waitForFunction(
      ({ key, expected }) =>
        JSON.parse(localStorage.getItem("gesus-preview") || "{}")[key] ===
        expected,
      { key, expected },
    );
  try {
    await page.goto(url);
    await loc(".hall canvas").waitFor();
    await page.evaluate(() => document.fonts.ready);
    const before = await colors();
    assert.equal(before[0], "light");
    await go("settings/appearance");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(
      () => document.documentElement.dataset.theme === "dark",
    );
    const dark = await colors();
    assert.notDeepEqual(dark, before);
    await click('[data-mode="light"]');
    assert.deepEqual(await colors(), before);
    assert.equal(await loc("#theme").inputValue(), "light");
    await click('[data-action="undo-settings"]');
    await page.waitForFunction(
      () => document.documentElement.dataset.theme === "dark",
    );
    await click('[data-mode="light"]');
    await page.emulateMedia({ colorScheme: "light" });
    await click('[data-swatch="#647345"]');
    await click('[data-style="soft"]');
    await click('[data-scene="grid"]');
    await click(".toolbar-settings summary");
    for (const id of ["history", "reading", "bookmarks"]) {
      await loc(`[data-toolbar-button="${id}"]`).check();
      assert(await loc(`#toolbar [data-quick="${id}"]`).isVisible());
    }
    await loc('[data-toolbar-button="home"]').uncheck();
    assert(await loc('#toolbar [data-route="home"]').isHidden());
    await screenshot("appearance-olive");
    const olive = await colors();
    assert(olive.slice(1).every((x, i) => x !== before[i + 1]));
    await loc("#accent-hex").fill("9B2650");
    await loc("#accent-hex").press("Enter");
    assert.equal(await loc("#accent-hex").inputValue(), "#9b2650");
    const custom = await colors();
    assert.notDeepEqual(custom, olive);
    await click('[data-mode="dark"]');
    await click('[data-scene="waves"]');
    await click('[data-style="compact"]');
    await loc("#reader-detail summary").click();
    await screenshot("appearance-dark");
    await loc("#accent-hex").fill("invalid");
    await loc("#accent-hex").press("Enter");
    assert.equal(await loc("#accent-hex").inputValue(), "#9b2650");
    await loc("#toast.show").waitFor();
    await click('[data-mode="light"]');
    await click('[data-style="soft"]');
    await click('[data-scene="glow"]');
    await persisted("background", "glow");
    await page.reload();
    await loc(".hall canvas").waitFor();
    assert.deepEqual(await colors(), custom);
    await page.waitForFunction(() => {
      const canvas = document.querySelector(".hall canvas");
      if (!canvas.width || !canvas.height) return false;
      const pixels = canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < pixels.length; i += 4) {
        if (
          pixels[i + 3] > 190 &&
          pixels[i] > pixels[i + 2] + 35 &&
          pixels[i] > pixels[i + 1] + 50
        )
          return true;
      }
      return false;
    });
    await screenshot("hall-plum");
    await go("settings/appearance");
    await choosePhoto(page);
    await page.waitForFunction(() =>
      getComputedStyle(
        document.querySelector("#content"),
      ).backgroundImage.includes("data:image/webp"),
    );
    assert(!(await loc("#canvas-photo").isChecked()));
    await loc("#canvas-photo").check();
    await page.waitForFunction(
      () => !!JSON.parse(localStorage.getItem("gesus-preview")).canvas_photo,
    );
    const first = (await prefs()).canvas_photo;
    assert(!JSON.stringify(await prefs()).includes("data:image"));
    await choosePhoto(page, "#dc3142");
    await persisted("canvas_photo", "");
    assert.equal(await loc("#canvas-photo").isChecked(), false);
    assert.notEqual(
      first,
      await page.evaluate(() => localStorage.getItem("gesus-photo-id")),
    );
    await page.reload();
    await page.waitForFunction(() =>
      getComputedStyle(
        document.querySelector("#content"),
      ).backgroundImage.includes("data:image/webp"),
    );
    await go("settings/appearance");
    await click("[data-remove-photo]");
    await persisted("background", "plain");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("gesus-photo")),
      "",
    );
    await click("[data-reset-theme]");
    assert.deepEqual(await colors(), before);
    await click(".toolbar-settings summary");
    await click("[data-reset-buttons]");
    assert(await loc('#toolbar [data-route="home"]').isVisible());
    assert(await loc('#toolbar [data-quick="reading"]').isHidden());
    await click('[data-style="compact"]');
    for (const edge of ["bottom", "left", "right", "top"]) {
      await loc('[data-dock="toolbar"]').selectOption(edge);
      await address.fill("can");
      const r = await loc("#address-results").boundingBox();
      const bar = await loc("#address-form").boundingBox();
      assert(
        r &&
          r.y >= 0 &&
          r.y + r.height <= 920 &&
          r.x >= 0 &&
          r.x + r.width <= 1430,
        edge + " suggestions within viewport " + JSON.stringify(r),
      );
      if (edge === "bottom") assert(Math.abs(r.y + r.height - bar.y) < 1);
      if (edge === "top") assert(Math.abs(r.y - bar.y - bar.height) < 1);
      if (edge === "left") assert(r.x >= bar.x + bar.width);
      if (edge === "right") assert(r.x + r.width <= bar.x);
      await address.press("Escape");
      await address.blur();
    }
    await loc('[data-dock="tabs"]').selectOption("left");
    assert.equal((await loc("#tabs").boundingBox()).width, 192);
    await page.setViewportSize({ width: 690, height: 720 });
    await loc("#tabs[data-compact-tabs]").waitFor();
    assert.equal((await loc("#tabs").boundingBox()).width, 88);
    assert(await loc("#tabs .active .tab-title").isHidden());
    assert(await loc("#tabs .active").getAttribute("aria-label"));
    assert(await loc("#tabs .active [data-close]").isVisible());
    await loc('[data-dock="tabs"]').selectOption("top");
    await loc("#tabs .active .tab-title").waitFor();
    await screenshot("appearance-narrow");
    for (const s of [".theme-panel", ".browser-settings", "#toolbar"]) {
      const overflow = await loc(s).evaluate(
        (e) => e.scrollWidth - e.clientWidth,
      );
      assert(overflow <= 2, s + " overflow " + overflow);
    }
    await page.setViewportSize({ width: 1430, height: 920 });
    await go("home");
    await address.fill("");
    await address.pressSequentially("bin");
    assert.deepEqual(
      await address.evaluate((el) => [
        el.value,
        el.selectionStart,
        el.selectionEnd,
      ]),
      ["bing.com", 3, 8],
    );
    await loc("#address-results [aria-selected=true]").waitFor();
    await screenshot("address-bing");
    assert(await loc("#address-results").isVisible());
    await address.press("ArrowDown");
    await page.setViewportSize({ width: 1170, height: 760 });
    await page.waitForFunction(() => {
      const selected = document.querySelector(
        "#address-option-1[aria-selected=true]",
      );
      const list = document.querySelector("#address-results");
      return (
        selected &&
        list.offsetWidth === document.querySelector("#address-form").offsetWidth
      );
    });
    assert.equal(await address.inputValue(), "bin");
    await address.press("ArrowUp");
    await page.setViewportSize({ width: 1430, height: 920 });
    await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    assert(await loc("#address-option-0[aria-selected=true]").isVisible());
    assert.deepEqual(
      await address.evaluate((el) => [el.selectionStart, el.selectionEnd]),
      [3, 8],
    );
    await address.press("Backspace");
    assert.equal(await address.inputValue(), "bin");
    await address.evaluate((el) => {
      el.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      );
      el.value = "bing";
      el.dispatchEvent(
        new InputEvent("input", {
          inputType: "insertCompositionText",
          isComposing: true,
          bubbles: true,
        }),
      );
      el.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          isComposing: true,
          bubbles: true,
        }),
      );
    });
    assert(await loc("#address-results").isHidden());
    assert.equal(await address.inputValue(), "bing");
    await address.evaluate((el) => {
      el.value = "必应";
      el.dispatchEvent(
        new CompositionEvent("compositionend", { data: "必应", bubbles: true }),
      );
    });
    assert(await loc("#address-results").isVisible());
    assert.equal(await address.inputValue(), "必应");
    await address.blur();
    assert.equal(await address.inputValue(), "gc://home");
    assert(await loc("#address-results").isHidden());
    await go("settings/startup");
    const engine = loc("#search-engine");
    const suggestions = loc('#content [data-pref="search_suggestions"]');
    await suggestions.check();
    await persisted("search_suggestions", true);
    await engine.selectOption("custom");
    const template = loc("#search-template");
    const provider = "https://search.example.org/lookup?term=%s";
    await template.fill(provider + "&token=hidden");
    await click("#custom-search button");
    await loc("#search-error").waitFor();
    await template.fill(provider);
    await template.blur();
    assert.equal((await prefs()).search_engine, "bing");
    assert.equal((await prefs()).search_suggestions, true);
    await click("#custom-search button");
    await persisted("search_engine", provider);
    await persisted("search_suggestions", false);
    await loc("#custom-search bdi")
      .filter({ hasText: "search.example.org" })
      .waitFor();
    assert.equal(await suggestions.count(), 0);
    await address.fill("find courses");
    assert.match(
      await loc("#address-results").innerText(),
      /search\.example\.org/,
    );
    assert.match(
      await loc("#address-provider").textContent(),
      /search\.example\.org/,
    );
    await address.blur();
    await click(".site-indicator");
    await loc("#dialog").waitFor();
    assert.equal(
      await loc('#dialog [data-pref="search_suggestions"]').count(),
      0,
    );
    await page.keyboard.press("Escape");
    await engine.selectOption("bing");
    await persisted("search_engine", "bing");
    await suggestions.waitFor();
    assert(!(await suggestions.isChecked()));
    await go("settings/gc");
    const initial = await prefs();
    const backup = {
      name: "notes.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          format: "gesus-notes-v1",
          notes: "backup text",
          todos: [{ id: "imported", text: "Return books", done: false }],
        }),
      ),
    };
    await loc("#import-local").setInputFiles(backup);
    await loc("#merge-backup").waitFor();
    await page.keyboard.press("Escape");
    await loc("#merge-backup").waitFor({ state: "hidden" });
    assert.deepEqual((await prefs()).todos, initial.todos);
    assert.equal((await prefs()).notes, initial.notes);
    await loc("#import-local").setInputFiles(backup);
    await click("#merge-backup");
    await loc("#merge-backup").waitFor({ state: "hidden" });
    const merged = await prefs();
    assert.equal(merged.todos.length, initial.todos.length + 1);
    assert.equal(merged.todos.at(-1).text, "Return books");
    assert(merged.notes.endsWith("backup text"));
    await loginTheme(page);
    assert.deepEqual(errors, []);
    console.log(
      "Appearance, custom photos, toolbar edges, hall recolouring and IME checks passed",
    );
  } finally {
    await page.close();
  }
}

async function loginTheme(page) {
  const [init, styles, palette] = await Promise.all([
    readFile(
      new URL("../../crates/desktop/src/login.js", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../../crates/desktop/src/login.css", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../src/palette.js", import.meta.url), "utf8"),
  ]);
  const apply = (theme, accent) =>
    page.evaluate(
      `(${init})(${JSON.stringify({ theme, accent, style: "soft" })},${JSON.stringify(styles)},${palette.replace("export default ", "")})`,
    );
  await page.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html;charset=utf-8",
      body: `<!doctype html><section id="login-form">
      <div class="form-login" id="passwordForm"><input id="input-login-user"><input type="password" id="input-login-pass"></div>
      <div class="login-qr"><div id="qr-img"></div></div>
    </section>`,
    }),
  );
  await page.goto("https://jaccount.sjtu.edu.cn/jaccount/jalogin");
  await apply("light", "#9b2650");
  const accent = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--gc-accent")
        .trim(),
    );
  const day = await accent();
  assert(day.startsWith("#"));
  await page.locator("#input-login-user").fill("Example");
  await page.locator("#gesus-methods [data-mode=qr]").click();
  await apply("system", "#9b2650");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(
    () => document.documentElement.dataset.gesusTheme === "dark",
  );
  assert.notEqual(await accent(), day);
  assert(await page.locator(".login-qr").isVisible());
  await apply("light", "#9b2650");
  assert.equal(await accent(), day);
  assert.equal(await page.locator("#gesus-methods").count(), 1);
  assert.equal(await page.locator("#input-login-user").inputValue(), "Example");
}
