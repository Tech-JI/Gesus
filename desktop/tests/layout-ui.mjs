import assert from "node:assert/strict";

export async function layoutUI(browser, url) {
  for (const [language, font_size, tabs, toolbar, sidebar] of [
    ["en-US", 20, "top", "top"],
    ["zh-CN", 16, "left", "top", "right"],
    ["en-US", 16, "bottom", "right", "top"],
    ["en-US", 20, "right", "left", "right"],
  ]) {
    const page = await browser.newPage({
      viewport: { width: 720, height: 480 },
      reducedMotion: "reduce",
    });
    try {
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(
        (p) => localStorage.setItem("gesus-preview", JSON.stringify(p)),
        {
          language,
          font_size,
          show_bookmarks_bar: true,
          tabs: { edge: tabs, visible: true },
          toolbar: { edge: toolbar, visible: true },
          sidebar: { edge: sidebar || "left", visible: !!sidebar },
        },
      );
      await page.goto(url);
      await page.locator(".better-todo").waitFor();
      await page.evaluate(() => document.fonts.ready);
      const address = await page.locator("#address").boundingBox();
      const vertical = toolbar === "left" || toolbar === "right";
      assert((vertical ? address.height : address.width) > 40);
      assert.deepEqual(
        await page.evaluate(() => {
          const clipped = [];
          for (const el of document.querySelectorAll(
            ".widget-body,.teaching-weeks,.teaching-row b,#toolbar,.bc-tabs,#bookmark-bar",
          )) {
            if (el.scrollWidth > el.clientWidth + 1)
              clipped.push(el.className || el.id);
          }
          const todo = document.querySelector(".better-todo").parentElement;
          if (todo.scrollHeight > todo.clientHeight + 1)
            clipped.push("task footer");
          return clipped;
        }),
        [],
        [language, tabs, toolbar].join("/"),
      );
      const button = page.locator('[data-action="downloads-popup"]');
      await button.click();
      const popup = page.locator("#preview-popup");
      const panel = popup.contentFrame();
      await panel.locator(".manager-empty").waitFor();
      const a = await button.boundingBox(),
        b = await popup.boundingBox();
      assert(
        b.x >= a.x + a.width ||
          b.x + b.width <= a.x ||
          b.y >= a.y + a.height ||
          b.y + b.height <= a.y,
      );
      assert(
        b.x >= 0 && b.y >= 0 && b.x + b.width <= 720 && b.y + b.height <= 480,
      );
      if (toolbar === "top" && font_size === 20)
        await holdDownloadButton(page, panel);
      await page.evaluate(async () => {
        await window.__GC_PREVIEW_API__("ui.popup.close");
        await window.__GC_PREVIEW_API__("browser.navigate", {
          url: "gc://settings/appearance",
        });
        window.dispatchEvent(new CustomEvent("gesus:tab-transfer"));
      });
      const select = page.locator("#settings-section");
      await select.waitFor({ state: "attached" });
      if (sidebar === "right") {
        assert(await select.isVisible());
        await select.selectOption("addons");
        await page.locator('[data-pref="media_tools"]').waitFor();
        assert.equal(await select.inputValue(), "addons");
      }
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
}

async function holdDownloadButton(page, panel) {
  await page.evaluate(() => {
    const api = window.__GC_PREVIEW_API__;
    window.transfer = {
      id: "test",
      name: "video.zip",
      url: "",
      in_progress: true,
      total: 0,
      received: 1,
      speed: 1,
    };
    window.__GC_PREVIEW_API__ = async (method, params) => {
      if (method === "state")
        return {
          ...(await api(method, params)),
          downloads: [structuredClone(window.transfer)],
        };
      if (method === "browser.downloads") {
        window.transfer.paused = params.action === "pause";
        return { ok: true };
      }
      return api(method, params);
    };
  });
  await panel.locator("progress:not([value])").waitFor();
  const button = panel.locator('[data-download="pause"]');
  const pos = await button.boundingBox();
  await page.mouse.move(pos.x + pos.width / 2, pos.y + pos.height / 2);
  await page.mouse.down();
  await page.evaluate(() =>
    Object.assign(window.transfer, { total: 1000, received: 375 }),
  );
  await panel.locator('progress[value="37"]').waitFor();
  await page.mouse.up();
  await panel.locator('[data-download="resume"]').waitFor();
  assert(await page.evaluate(() => window.transfer.paused));
}
