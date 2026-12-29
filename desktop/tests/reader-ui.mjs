import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildReader } from "../tools/build-reader.mjs";

export async function readerUI(browser, dir) {
  const [engine, init, palette] = await Promise.all([
    buildReader(),
    readFile(
      new URL("../../crates/desktop/src/addons/reader.js", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../src/palette.js", import.meta.url), "utf8"),
  ]);
  assert(engine.length < 120000);
  const script = (changes) =>
    `(${init})(${JSON.stringify({ mode: "system", accent: "#275ec5", style: "classic", brightness: 100, contrast: 100, sepia: 0, skipDark: true, ...changes })},${palette.replace("export default ", "")},${engine})`;
  const page = await browser.newPage({
    viewport: { width: 1024, height: 660 },
    colorScheme: "light",
  });
  const errors = [],
    extra = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(3500);
  await page.route("**/*", (route) => {
    const req = route.request();
    if (!req.isNavigationRequest()) {
      extra.push(req.url());
      return route.abort();
    }
    return route.fulfill({
      contentType: "text/html;charset=utf-8",
      body: `<!doctype html><html><head>
    <style>body{font:18px/1.6 system-ui;background:white;color:#15293b;margin:0;padding:35px}
    .dark body{background:#202027;color:#ddd}
    article{padding:20px;background:#f8fbff;border:1px solid #dee4ef;border-radius:12px}
    a{color:#0645ad}input{padding:8px;color:#111;background:white}canvas{margin:16px 0;display:block}</style></head>
    <body><h1>课程阅读</h1><article><h2>本周预习</h2><p>阅读课本第一章并完成练习。 <a href="/home">查看课程主页</a></p>
    <label>搜索 <input value="Lecture 2"></label><canvas width="240" height="36"></canvas></article></body></html>`,
    });
  });
  const count = () => page.locator("meta[name=darkreader]").count();
  const body = () =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  try {
    await page.goto("https://reader.example.org/");
    await page.evaluate(() => {
      const ctx = document.querySelector("canvas").getContext("2d");
      ctx.fillStyle = "#fa7a21";
      ctx.fillRect(0, 0, 220, 36);
      window.wasRuntime = window.chrome?.runtime;
      window.wasSet = CSSStyleSheet.prototype.insertRule;
      window.saved = document.querySelector("input");
    });
    await page.evaluate(script());
    assert.equal(await count(), 0);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.locator('html[data-darkreader-mode="dynamic"]').waitFor();
    await page.waitForFunction(
      () =>
        getComputedStyle(document.body).backgroundColor !==
        "rgb(255, 255, 255)",
    );
    assert.equal(await count(), 1);
    await page.evaluate(() => {
      const node = document.createElement("p");
      node.id = "late";
      node.style.cssText = "color:#111;background-color:white";
      node.textContent = "动态加载的内容";
      document.querySelector("article").append(node);
    });
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector("#late")).backgroundColor !==
        "rgb(255, 255, 255)",
    );
    const base = await body();
    await page.screenshot({ path: join(dir, "reader-dark.png") });
    await page.evaluate(script({ brightness: 85, contrast: 105, sepia: 25 }));
    await page.waitForFunction(
      (before) => getComputedStyle(document.body).backgroundColor !== before,
      base,
    );
    assert.equal(await count(), 1);
    await page.screenshot({ path: join(dir, "reader-warm.png") });
    assert(
      await page.evaluate(
        () =>
          window.wasRuntime === window.chrome?.runtime &&
          window.wasSet === CSSStyleSheet.prototype.insertRule &&
          window.saved === document.querySelector("input") &&
          sessionStorage.length === 0,
      ),
    );
    assert.deepEqual(
      await page.evaluate(() => [
        ...document
          .querySelector("canvas")
          .getContext("2d")
          .getImageData(10, 10, 1, 1).data,
      ]),
      [250, 122, 33, 255],
    );
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute("data-darkreader-mode"),
    );
    assert.equal(await body(), "rgb(255, 255, 255)");
    assert.equal(await page.locator(".darkreader").count(), 0);
    await page.screenshot({ path: join(dir, "reader-light.png") });
    assert.deepEqual(
      await page
        .locator("#late")
        .evaluate((el) => [
          getComputedStyle(el).backgroundColor,
          el.getAttributeNames().some((k) => k.startsWith("data-darkreader")),
          el.style.cssText.includes("--darkreader-"),
        ]),
      ["rgb(255, 255, 255)", false, false],
    );
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.evaluate(script({ mode: "dark" }));
    assert.equal(await count(), 0);
    assert.equal(await body(), "rgb(32, 32, 39)");
    await page.evaluate(script({ mode: "dark", skipDark: false }));
    assert.equal(await count(), 1);
    await page.evaluate(script({ mode: "dark" }));
    assert.equal(await count(), 0);
    assert.equal(await body(), "rgb(32, 32, 39)");
    await page.evaluate(() =>
      document.documentElement.classList.remove("dark"),
    );
    await page.locator('html[data-darkreader-mode="dynamic"]').waitFor();
    await page.addStyleTag({
      content:
        "@media (prefers-color-scheme:dark) { body { background: #222; color: #ddd } }",
    });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(
      () => !document.querySelector("meta[name=darkreader]"),
    );
    assert.equal(await body(), "rgb(34, 34, 34)");
    await page.emulateMedia({ colorScheme: "light" });
    await page.locator('html[data-darkreader-mode="dynamic"]').waitFor();
    await page.evaluate(() => window[Symbol.for("gesus.reader")].stop());
    assert.equal(await page.locator(".darkreader").count(), 0);
    await page.evaluate(() =>
      document.head.insertAdjacentHTML(
        "beforeend",
        '<meta name="darkreader-lock">',
      ),
    );
    await page.evaluate(script({ mode: "dark" }));
    assert.equal(await count(), 0);
    for (const host of ["oc.sjtu.edu.cn", "jaccount.sjtu.edu.cn"]) {
      await page.goto("https://" + host + "/");
      await page.evaluate(script({ mode: "dark" }));
      assert.equal(await count(), 0);
      assert(await page.evaluate(() => !window[Symbol.for("gesus.reader")]));
    }
    // Hold a parser-blocking script after body creation. The page should
    // already use the reader colours during the delay.
    const delayed = Promise.withResolvers();
    await page.addInitScript({ content: script({ mode: "dark" }) });
    await page.route("https://reader.example.org/slow", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<!DOCTYPE html><style>body{background:white;color:#112233}</style><body><p id="early">Loading</p><script src="/slow.js"></script>',
      }),
    );
    await page.route("https://reader.example.org/slow.js", async (route) => {
      await delayed.promise;
      await route.fulfill({ contentType: "text/javascript", body: "" });
    });
    await page.goto("https://reader.example.org/slow", { waitUntil: "commit" });
    try {
      await page.locator("#early").waitFor();
      await page.waitForFunction(
        () =>
          getComputedStyle(document.body).backgroundColor !==
          "rgb(255, 255, 255)",
      );
      assert.equal(await page.evaluate(() => document.readyState), "loading");
      assert.equal(await count(), 1);
    } finally {
      delayed.resolve();
    }
    await page.waitForLoadState("domcontentloaded");
    assert.equal(await count(), 1);
    // A deferred script can apply native dark colours without setting any
    // theme attributes. The early engine must yield to the page in that case.
    await page.route("https://reader.example.org/late-dark", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!DOCTYPE html><style>body{background:white}</style><body>
          <script type="module">
            window.earlyReader = !!document.querySelector('meta[name="darkreader"]');
            document.body.style.backgroundColor = "#202027";
          </script>`,
      }),
    );
    await page.goto("https://reader.example.org/late-dark");
    assert(await page.evaluate(() => window.earlyReader));
    assert.equal(await count(), 0);
    assert.equal(await body(), "rgb(32, 32, 39)");
    assert.deepEqual(extra, []);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
