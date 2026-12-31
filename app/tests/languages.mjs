import assert from "node:assert/strict";

// Start with an English device and no stored preferences. Switch through
// the real picker, then check the saved choice and the isolated profile.
export async function checkLanguages(browser, serveFixture) {
  const context = await browser.newContext({
    locale: "en-GB",
    viewport: { width: 360, height: 760 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  try {
    await context.route("**/*", serveFixture);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      window.Gesus = {
        isPrivate: () => location.search === "?private",
        post() {},
      };
    });
    const url = "https://gesus.invalid/index.html";
    const check = async (language, label, prompt) => {
      await page.waitForSelector("html[data-ready] #phone-nav");
      assert.equal(await page.locator("html").getAttribute("lang"), language);
      assert.equal(
        await page.locator("[data-nav=tabs]").getAttribute("label"),
        label,
      );
      assert.equal(
        await page.locator("#address").getAttribute("placeholder"),
        prompt,
      );
    };
    await page.goto(url);
    await check("en-US", "Tabs", "Search or enter URL");
    await page.tap("#address");
    await page
      .locator("#phone-search-sheet button")
      .filter({ hasText: "My SJTU" })
      .waitFor();
    await page.tap("#search-cancel");
    await page.tap("[data-nav=profile]");
    await page.getByText("Sign in with My SJTU").waitFor();
    await page.tap("[data-phone-cmd=settings]");
    await page.selectOption("#settings-section", "languages");
    await page.selectOption("#language", "zh-CN");
    await check("zh-CN", "标签页", "搜索或输入网址");
    await page.reload();
    await check("zh-CN", "标签页", "搜索或输入网址");
    await page.goto(url + "?private");
    await check("en-US", "Private", "Search or enter URL");
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
