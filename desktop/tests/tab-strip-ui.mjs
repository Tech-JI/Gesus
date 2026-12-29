import assert from "node:assert/strict";

export async function tabStripUI(browser, url) {
  const page = await browser.newPage({
    viewport: { width: 1320, height: 900 },
  });
  page.setDefaultTimeout(4000);
  const strip = page.locator("#tabs");
  const tabs = strip.locator(".tab:not(.pinned)");
  const count = () => tabs.count();
  const box = (index = 0) => tabs.nth(index).boundingBox();
  const api = (params) =>
    page.evaluate((p) => window.__GC_PREVIEW_API__("browser.tabs", p), params);
  const create = () => strip.locator(".newtab").click();
  async function point(index) {
    await tabs.nth(index).hover();
    const b = await tabs.nth(index).locator("[data-close]").boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  }
  async function closeAt([x, y]) {
    const before = await count();
    const target = await page.evaluate(
      ([x, y]) =>
        document.elementFromPoint(x, y)?.closest("[data-close]")?.dataset.close,
      [x, y],
    );
    assert(target, "close button remains under the pointer");
    await page.mouse.click(x, y);
    await strip
      .locator(`[data-tab="${target}"]`)
      .waitFor({ state: "detached" });
    assert.equal(await count(), before - 1);
  }
  try {
    const start = new Date("2026-12-24T04:00:00Z");
    await page.clock.install({ time: start });
    await page.goto(url);
    await strip.locator(".tab.active").waitFor();
    await api({ action: "pin", tab_id: 1 });
    for (let i = 0; i < 7; i++)
      await api({ action: "create", background: true });
    await create();
    await page.clock.pauseAt(new Date(+start + 60000));
    const pinned = await strip.locator(".pinned").boundingBox();
    const width = (await box()).width;
    assert(width > 108 && width < 224);
    const x = await point(2);
    await closeAt(x);
    await page.clock.runFor(320);
    assert.equal((await box()).width, width);
    await closeAt(x);
    await page.clock.runFor(300);
    await closeAt(x);
    await page.clock.runFor(499);
    assert.equal((await box()).width, width);
    assert.deepEqual(await strip.locator(".pinned").boundingBox(), pinned);
    await page.clock.runFor(1);
    assert((await box()).width > width, "expand 500 ms after the last close");
    await page.clock.resume();
    for (let i = 0; i < 8; i++)
      await api({ action: "create", background: true });
    await create();
    await page.clock.pauseAt(new Date(+start + 120000));
    assert.equal((await box()).width, 108);
    const end = await point(-1);
    const offset = await strip.evaluate((el) => el.scrollLeft);
    assert(offset > 0);
    await closeAt(end);
    await page.clock.runFor(100);
    await closeAt(end);
    assert.equal(await strip.evaluate((el) => el.scrollLeft), offset);
    await page.clock.runFor(500);
    assert.equal(await strip.getAttribute("data-closing"), null);
    await page.clock.resume();
    await closeAt(await point(-2));
    await create();
    assert.equal(await strip.getAttribute("data-closing"), null);
  } finally {
    await page.close();
  }
}
