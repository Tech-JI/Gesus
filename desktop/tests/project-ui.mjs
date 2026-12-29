import { readFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import palette from "../src/palette.js";

const origin = "https://make.sjtu.edu.cn";
const fixture = `<!doctype html><meta charset="utf-8"><style>body{margin:0}header{position:fixed;top:0;width:100%;height:72px;background:white;z-index:10}
.section-container{max-width:min(1100px,92%);height:100%;margin:auto;display:flex;align-items:center;justify-content:space-between;gap:12px}
header a{font:600 16px/1.4 system-ui;text-decoration:none}</style>
<main><header><div class="section-container"><a href="/"><span>学创加工平台</span></a><button id="news" onclick="this.dataset.open=1">📢 【通知】开放时间调整</button></div></header>
<main><section><a href="/laser/upload">Laser</a><a href="/thdprint/upload">3D</a><h1>Welcome</h1></section><footer>学创中心 · 闵行校区</footer></main></main>`;
export async function projectUI(browser, dir) {
  const page = await browser.newPage({
    viewport: { width: 1250, height: 1040 },
  });
  const [code, css, site] = await Promise.all(
    ["project.js", "project.css", "project-site.css"].map((f) =>
      readFile(
        new URL("../../crates/desktop/src/addons/" + f, import.meta.url),
        "utf8",
      ),
    ),
  );
  const mount = async (theme, en = false) =>
    page.addScriptTag({
      content:
        "(" +
        code +
        ")(" +
        JSON.stringify({ theme, en }) +
        "," +
        palette.toString() +
        "," +
        JSON.stringify(css) +
        "," +
        JSON.stringify(site) +
        ")",
    });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(4000);
  await page.route("**/*", (r) =>
    r.fulfill({ contentType: "text/html", body: fixture }),
  );
  const host = page.locator("#gesus-workshop");
  try {
    await page.goto(origin + ".example/");
    await mount("light");
    assert.equal(await host.count(), 0);
    await page.goto(origin + "/");
    await mount("light");
    const rect = await host.locator(".intro").boundingBox();
    assert(rect.y >= 72);
    assert.equal(await page.locator("main>main>section").isVisible(), false);
    assert.equal(await host.locator("a.service").count(), 4);
    const native = page.locator("main>main>section");
    await native.evaluate((el) => el.replaceWith(el.cloneNode(true)));
    assert.equal(await native.isVisible(), false);
    // A form inserted later must remain usable, even in an existing section.
    await native.evaluate((el) => el.append(document.createElement("form")));
    assert(await native.isVisible());
    await native.locator("form").evaluate((el) => el.remove());
    assert.equal(await native.isVisible(), false);
    assert.equal(
      await page.locator("#news").innerText(),
      "【通知】开放时间调整",
    );
    await page.locator("#news").click();
    assert.equal(await page.locator("#news").getAttribute("data-open"), "1");
    await host.locator("#name").fill("测试，机械臂; <b>model</b>");
    await host.locator("#process").selectOption("2");
    await host.locator("#due").fill("2027-04-07");
    await host.locator('[data-step="0"]').check();
    assert.equal(await host.locator("progress").getAttribute("value"), "1");
    const done = page.waitForEvent("download");
    await host.locator("#remind").click();
    const data = await readFile(await (await done).path(), "utf8");
    assert(data.includes("DTSTART;VALUE=DATE:20270407\r\n"));
    assert.match(data, /BEGIN:VALARM/);
    assert(data.includes("机械臂\\;"));
    assert(data.split("\r\n").every((s) => Buffer.byteLength(s) <= 75));
    await host.locator("#name").fill("机械臂夹具与底座");
    await host.locator("#name").blur();
    await page.mouse.move(4, 4);
    const services = await host.locator(".services").boundingBox();
    const editor = await host.locator("#editor").boundingBox();
    assert(Math.abs(services.height - editor.height) < 1);
    assert(Math.abs(services.y - editor.y) < 1);
    await page.screenshot({ path: join(dir, "project-home.png") });
    await host.locator("#name").fill("测试，机械臂; <b>model</b>");
    await host.locator("#new").click();
    assert.equal(await host.locator("#name").inputValue(), "");
    await host.locator("#projects").selectOption("0");
    assert(await host.locator('[data-step="0"]').isChecked());
    await page.reload();
    await page.setViewportSize({ width: 360, height: 810 });
    await mount("dark", true);
    assert.equal(await host.locator("#due").inputValue(), "2027-04-07");
    assert.equal(
      await host.locator("#name").inputValue(),
      "测试，机械臂; <b>model</b>",
    );
    assert.equal(await host.locator("#projects b").count(), 0);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({
      path: join(dir, "project-narrow.png"),
      fullPage: true,
    });
    await host.locator("#original").click();
    assert(await page.locator("main>main>section").isVisible());
    assert.match(await page.locator("#news").innerText(), /📢/);
    await mount("light");
    assert(await page.locator("main>main>section").isVisible());
    assert(await host.locator("#toggle").isVisible());
    assert.equal(await page.locator("html").getAttribute("data-gc-work"), null);
    await host.locator("#toggle").click();
    await page.evaluate(() => {
      history.pushState(null, "", "/laser/upload");
      document.querySelector("main main").innerHTML =
        '<section><input id="file" type="file"><button id="submit">Submit</button></section>';
    });
    await host.locator("#toggle").click();
    assert(await page.locator("#file").isVisible());
    assert.equal(await host.locator("progress").getAttribute("value"), "1");
    await page.evaluate(() => window[Symbol.for("gesus.project")].stop());
    assert.equal(await host.count(), 0);
    assert(await page.locator("#submit").isVisible());
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
export async function projectNative(page, api) {
  const firstFrame = `<script>
    requestAnimationFrame(() => {
      const style = getComputedStyle(document.querySelector("main main > section"));
      window.originalVisible = style.display !== "none" && style.visibility !== "hidden";
    });
  </script>`;
  await page.route(origin + "/**", (route) =>
    route.fulfill({ contentType: "text/html", body: fixture + firstFrame }),
  );
  async function checkOriginal(visible) {
    await page.waitForFunction(() => window.originalVisible !== undefined);
    assert.equal(await page.evaluate(() => window.originalVisible), visible);
  }
  await page.goto(origin + "/");
  const host = page.locator("#gesus-workshop");
  await host.locator("#name").waitFor();
  await checkOriginal(false);
  await api("preferences.patch", { project_plus: false });
  await host.waitFor({ state: "detached" });
  assert(await page.locator("main>main>section").isVisible());
  await page.reload();
  await checkOriginal(true);
  await api("preferences.patch", { project_plus: true });
  await host.locator("#name").waitFor();
  await page.goto(origin + "/user/authorize");
  await checkOriginal(true);
  assert.equal(await host.count(), 0);
  await page.unroute(origin + "/**");
}
