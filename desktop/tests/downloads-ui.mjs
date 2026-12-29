import assert from "node:assert/strict";
import { join } from "node:path";
import { defaults } from "../src/model.ts";

export async function downloadsUI(browser, url, dir) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 820 },
  });
  page.setDefaultTimeout(4500);
  const prefs = {
    ...defaults(),
    campus_consent: false,
    accent_color: "#008477",
  };
  const old = {
    id: "past",
    name: "notes.pdf",
    received: 1024,
    total: 1024,
    complete: true,
  };
  const state = {
    native: false,
    active: 1,
    version: "0.0.0-dev",
    prefs,
    events: [],
    tabs: [{ id: 1, url: "gc://downloads", title: "下载", revision: 1 }],
    downloads: [old],
  };
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.__GC_BOOT__ = { endpoint: location.origin, token: "fixture" };
  });
  await page.route("**/api", (route) =>
    route.fulfill({
      json:
        route.request().postDataJSON().method === "state"
          ? state
          : { ok: true },
    }),
  );
  const update = () =>
    page.evaluate(() =>
      window.dispatchEvent(new Event("gesus:downloads-changed")),
    );
  const button = page.locator('[data-action="downloads-popup"]');
  const mode = (value) => page.locator(`[data-transfer="${value}"]`).waitFor();
  const shot = (file) =>
    page.screenshot({
      path: join(dir, file + ".png"),
      clip: { x: 0, y: 0, width: 1280, height: 560 },
    });
  try {
    await page.goto(url);
    await page.locator(".download-card").waitFor();
    assert.equal(await button.getAttribute("data-transfer"), null);
    const idleAddress = await page.locator("#address").boundingBox();
    const idleButton = await button.boundingBox();
    const file = {
      id: "a",
      name: "Design_review_materials.zip",
      in_progress: true,
      received: 3 * 1048576,
      total: 0,
      speed: 1048576,
      url: "https://example.org/course/notes.zip",
    };
    state.downloads.push(file);
    await update();
    await mode("pending");
    await page.locator("progress:not([value])").waitFor();
    assert.equal(await button.locator("strong").textContent(), "");
    assert.equal(
      await button
        .locator(".download-spinner")
        .evaluate((el) => getComputedStyle(el).animationName),
      "spin",
    );
    file.total = 8 * 1048576;
    await update();
    await mode("active");
    assert.equal(await button.locator("strong").textContent(), "37%");
    assert.equal(await page.locator(".file-title strong").innerText(), "37%");
    assert.match(await page.locator(".file-actions small").innerText(), /5/);
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await button.boundingBox(), idleButton);
    assert.deepEqual(await page.locator("#address").boundingBox(), idleAddress);
    assert.equal(await button.innerText(), "37%");
    await shot("download-active");
    file.received = file.total;
    await update();
    await button.locator("strong").filter({ hasText: "100%" }).waitFor();
    assert.match(await button.getAttribute("title"), /正在保存文件/);
    assert.match(
      await page.locator(".download-card p").first().innerText(),
      /正在保存文件/,
    );
    assert.equal(
      await page.locator('[data-id="a"][data-download="open"]').count(),
      0,
    );
    file.received = 3 * 1048576;
    await update();
    await button.locator("strong").filter({ hasText: "37%" }).waitFor();
    await button.click();
    const panel = page.frameLocator("#preview-popup");
    await panel.locator(".file-title strong").waitFor();
    assert.equal(await panel.locator(".file-title strong").innerText(), "37%");
    await page
      .locator("#preview-popup")
      .screenshot({ path: join(dir, "download-panel.png") });
    await page.locator("#preview-popup").evaluate((frame) => frame.remove());
    const second = {
      ...file,
      id: "b",
      name: "video.mp4",
      total: 2 * 1048576,
      received: 1048576,
    };
    state.downloads.push(second);
    await update();
    await button.locator("strong").filter({ hasText: "40%" }).waitFor();
    prefs.theme = "dark";
    prefs.language = "en-US";
    prefs.font_size = 20;
    await page.setViewportSize({ width: 720, height: 480 });
    await update();
    await page.locator('html[lang="en-US"]').waitFor();
    assert(
      await page
        .locator("#toolbar")
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.scrollHeight <= el.clientHeight,
        ),
    );
    await page.screenshot({ path: join(dir, "download-narrow.png") });
    await page.emulateMedia({ reducedMotion: "reduce" });
    prefs.font_size = 16;
    prefs.language = "zh-CN";
    await page.setViewportSize({ width: 1280, height: 820 });
    assert.equal(
      await button
        .locator(".download-spinner")
        .evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    Object.assign(second, {
      in_progress: false,
      complete: true,
      received: second.total,
      path: "/tmp/gesus-fixture/video.mp4",
    });
    file.paused = true;
    await update();
    await mode("paused");
    assert.equal(await button.locator("strong").textContent(), "37%");
    Object.assign(file, {
      paused: false,
      in_progress: false,
      interrupted: true,
      reason: 21,
      retryable: true,
    });
    await update();
    await mode("error");
    assert(await button.locator(".download-error").isVisible());
    assert.equal(await page.locator(".download-path").innerText(), second.path);
    assert.match(
      await page
        .locator(".download-card[data-file-state=info] p")
        .first()
        .innerText(),
      /网络超时/,
    );
    const retry = page.locator('[data-download="retry"][data-id="a"]');
    const hint = page.getByText("请在此窗口打开原网站后重试。");
    await hint.waitFor();
    assert.equal(await retry.count(), 0);
    state.tabs.push({ id: 2, url: "https://example.org/", title: "Example" });
    await update();
    await retry.waitFor();
    assert.equal(await hint.count(), 0);
    state.tabs.pop();
    await update();
    await hint.waitFor();
    assert.equal(await retry.count(), 0);
    file.reason = 11;
    file.retryable = false;
    await update();
    await hint.waitFor({ state: "detached" });
    assert.equal(await retry.count(), 0);
    assert.match(
      await page
        .locator(".download-card[data-file-state=info] p")
        .first()
        .innerText(),
      /勿打开/,
    );
    second.missing = true;
    await update();
    await page
      .locator(".download-card p")
      .filter({ hasText: "文件不存在" })
      .waitFor();
    const fast = { ...old, id: "instant", name: "meeting-notes.pdf" };
    state.downloads.push(fast);
    await update();
    await mode("complete");
    assert.equal(await button.locator("strong").textContent(), "100%");
    assert((await button.getAttribute("title")).includes(fast.name));
    assert.equal(await button.innerText(), "");
    assert.deepEqual(await page.locator("#address").boundingBox(), idleAddress);
    await shot("download-complete");
    // Complete an older transfer while a newer one is already in the list.
    prefs.theme = "light";
    state.tabs[0].url = "gc://bookmarks";
    state.tabs[0].title = "书签";
    await update();
    await page.locator('#content[data-route="bookmarks"]').waitFor();
    const earlier = {
      ...old,
      id: "earlier",
      name: "Discrete Mathematics.pdf",
      received: 9542042,
    };
    state.downloads.splice(-1, 0, earlier);
    await page.evaluate((detail) => {
      window.dispatchEvent(
        new CustomEvent("gesus:downloads-changed", { detail }),
      );
    }, earlier.id);
    const notice = page.locator("#preview-popup");
    await panel.locator(".notice-file").waitFor();
    assert.equal(await panel.locator(".file-title").innerText(), earlier.name);
    assert.match(await panel.locator("small").innerText(), /下载完成 · 9.1 MB/);
    const box = await notice.boundingBox();
    assert.equal(
      box.x + box.width,
      Math.round(idleButton.x + idleButton.width),
    );
    assert.equal(box.y, Math.round(idleButton.y + idleButton.height + 6));
    await page.screenshot({
      path: join(dir, "download-anchored.png"),
      clip: { x: 665, y: 0, width: 615, height: 240 },
    });
    await notice.evaluate((frame) => frame.remove());
    state.downloads.splice(-2, 1);
    state.downloads.pop();
    await update();
    await page.locator("[data-transfer]").waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
