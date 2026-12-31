import assert from "node:assert/strict";

// Run from a regular home tab. Use touch events rather than synthesising
// clicks: Chromium may hand a vertical swipe to the native scroller.
export async function checkPull(page, touch) {
  const pull = async (
    selector,
    dy = 105,
    dx = 0,
    fingers = 1,
    cancel = false,
    beforeLift,
  ) => {
    const box = await page.locator(selector).first().boundingBox();
    assert.ok(box, selector);
    for (let i = 0; i <= 6; i++) {
      if (i) await page.waitForTimeout(i === 6 ? 95 : 22);
      if (i === 6) await beforeLift?.();
      await touch.send("Input.dispatchTouchEvent", {
        type: !i
          ? "touchStart"
          : i < 6
            ? "touchMove"
            : cancel
              ? "touchCancel"
              : "touchEnd",
        touchPoints:
          i === 6
            ? []
            : Array.from({ length: fingers }, (_, id) => ({
                id,
                x: box.x + box.width / 2 + (dx * i) / 5 + id * 32,
                y: box.y + box.height / 2 + (dy * i) / 5,
              })),
      });
    }
  };
  const count = () => page.evaluate(() => window.pullClicks);
  await page.evaluate(() => {
    window.pullClicks = 0;
    window.countPull = () => window.pullClicks++;
    document
      .querySelector("#reload")
      .addEventListener("click", window.countPull);
  });
  const tap = (selector) => page.locator(selector).first().tap();
  const header = ".hero .eyebrow";
  await pull(header, 28);
  await pull(header, 84, 116);
  await pull(header, 100, 0, 2);
  await pull(header, 110, 0, 1, true);
  assert.equal(
    await count(),
    0,
    "short, diagonal, two-finger and cancelled pulls",
  );
  await tap(".hero [data-action=edit]");
  await pull(header);
  await tap(".hero [data-action=edit]");
  const content = page.locator("#content");
  await content.evaluate((el) => (el.scrollTop = 64));
  assert.ok((await content.evaluate((el) => el.scrollTop)) > 0);
  await pull(".shortcut-row button");
  await content.evaluate((el) => (el.scrollTop = 0));
  const inner = page.locator(".teaching-weeks").first();
  await inner.evaluate((el) => (el.style.maxHeight = "48px"));
  await pull(".teaching-weeks");
  await inner.evaluate((el) => el.style.removeProperty("max-height"));
  assert.equal(await count(), 0, "editing, page scrolled or nested scroller");
  await pull(header);
  assert.equal(await count(), 1);
  await page.waitForSelector("#pull-hint[data-refreshing]", {
    state: "detached",
  });
  await tap("[data-nav=agenda]");
  await page.waitForSelector(".phone-agenda");
  const today = ".plan-days [aria-current=date][aria-pressed=true]";
  await page.waitForSelector(today);
  await pull(".plan-weekdays", 0, -112);
  assert.equal(await page.locator(today).count(), 0);
  await tap("[data-calendar-today]");
  await page.waitForSelector(today);
  await pull(".phone-agenda > header h1");
  assert.equal(await count(), 2);
  await page.waitForSelector("#pull-hint[data-refreshing]", {
    state: "detached",
  });
  await pull(".phone-agenda > header h1", 100, 0, 1, false, async () => {
    await page.evaluate(() => window.phoneBack());
    await page.waitForSelector(".shortcut-row");
  });
  assert.equal(
    await page
      .locator("#pull-hint")
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--pull")),
    "0",
  );
  await tap("[data-nav=profile]");
  const title = "#phone-panel > header";
  await pull(title, 32);
  assert.ok(await page.locator(title).isVisible());
  await pull(title);
  await page.waitForSelector("#phone-panel[open]", { state: "detached" });
  assert.equal(await count(), 2, "dismissing the profile must not reload home");
  await page.evaluate(() => {
    document
      .querySelector("#reload")
      .removeEventListener("click", window.countPull);
    delete window.countPull;
    delete window.pullClicks;
  });
}
