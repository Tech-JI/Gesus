import { readFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import palette from "../src/palette.js";

const origin = "https://make.sjtu.edu.cn";
const fixture = `<!doctype html><meta charset="utf-8"><style>body{margin:0}header{position:fixed;top:0;width:100%;height:72px;background:white;z-index:10}
.section-container{max-width:min(1100px,92%);height:100%;margin:auto;display:flex;align-items:center;justify-content:space-between;gap:12px}
header a{font:600 16px/1.4 system-ui;text-decoration:none}</style>
<main><header><div class="section-container"><a href="/"><span>学创加工平台</span></a><button id="news" onclick="this.dataset.open=1">📢 【通知】开放时间调整</button></div></header>
<main><section><a href="/laser/upload">Laser</a><a href="/thdprint/upload">3D</a><h1>Welcome</h1><dialog class="announcement-dialog">Notice</dialog></section><footer>学创中心 · 闵行校区</footer></main></main>`;
// Both workshop pages render mobile and desktop controls at once. The preview
// replaces the desktop label after a file is chosen, leaving a second picker.
function orderFixture(laser) {
  const ext = laser ? ".dxf" : ".stl";
  const label = "上传模型(" + ext + ")";
  const options = laser
    ? `
      <div><input type=radio name=material><div role=radiogroup aria-label=material>
        <button type=button role=radio aria-checked=true>木板</button>
        <button type=button role=radio aria-checked=false>亚克力</button>
      </div></div>
      <div><input type=radio name=thickness><div role=radiogroup aria-label=thickness>
        <button type=button role=radio aria-checked=true>4mm</button>
      </div></div>`
    : `
      <div><table><tbody>
        <tr><td><button type=button aria-pressed=true>自带耗材（需先送至中心）</button></td><td><select><option>自带</option></select></td></tr>
        <tr><td><button type=button aria-pressed=false>PLA</button></td><td><select id=color><option>灰色</option><option>蓝色</option></select></td></tr>
      </tbody></table></div>`;
  return `<style>
    *{box-sizing:border-box}main main{margin-top:72px}
    main main section>div{display:flex}fieldset{margin:0;padding:0;position:relative}
    fieldset label{display:flex;position:absolute;inset:0;flex-direction:column;align-items:center;justify-content:center}
    .mobile, input[type=file]{display:none}
    .preview,.preview fieldset{width:600px;height:600px}
    @media(max-width:1023px){.mobile{display:block}.desktop{display:none}main main section>div{flex-direction:column}.preview{height:auto;width:100%}}
  </style>
  <div><nav><button><span>当前位置</span><span>${laser ? "激光切割" : "3D打印中心"}</span></button></nav><hr></div>
  <nav><span>步骤</span><ul>${["上传文件", "确认订单", "等待加工"].map((step, i) => `<li class="${i ? "" : "active"}"><span>${i + 1}</span><span>Step ${i + 1}</span><span>${step}</span></li>`).join("")}</ul></nav>
  <section><div>
    <section class="preview">
      <input id="file_upload" type="file" accept="${ext}">
      <div class="mobile"><div><div><label for="file_upload"><p>上传模型</p></label></div></div></div>
      <div class="desktop"><fieldset><label for="file_upload"><span id="upload_model">${label}</span></label></fieldset>
        <div><label for="file_upload">${label}</label></div></div>
    </section>
    <section id="parameters">
      <div><div><p>地点</p><div><fieldset><div><div class="radio-item"><input id="room" name="location" type="radio"><label for="room">学创</label></div></div></fieldset></div></div>${options}</div>
      <div><table><thead><tr><th><label for="number">数量</label></th></tr></thead><tbody><tr id="tooltipEle"><td colspan="1">🤔还没有文件</td></tr></tbody></table></div>
      <table><thead><tr><th><p><span>表单:</span></p></th></tr></thead><tfoot><tr><td>10</td></tr></tfoot></table>
      <div><textarea aria-label="notes"></textarea></div>
      <div><div><button id="next" onclick="this.dataset.clicked=1">下一步</button></div></div>
      <div><button>计价规则</button><div>10</div></div>
    </section>
  </div></section>`;
}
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
    const rect = await host.locator("h1").boundingBox();
    assert(rect.y >= 72);
    assert.equal(await page.locator("main>main>section").isVisible(), false);
    assert.deepEqual(
      await host
        .locator(".process")
        .evaluateAll((links) => links.map((link) => link.pathname)),
      ["/thdprint/upload", "/laser/upload"],
    );
    assert.match(
      await host.locator(".process").first().innerText(),
      /STL.*STEP.*STP.*3MF/,
    );
    assert.match(await host.locator(".process").last().innerText(), /DXF/);
    assert.equal(
      await host.locator("input,select,progress,#editor").count(),
      0,
    );
    assert.equal(await host.locator("nav a").count(), 4);
    const native = page.locator("main>main>section");
    await native.evaluate((el) => el.replaceWith(el.cloneNode(true)));
    assert.equal(await native.isVisible(), false);
    await native.locator("dialog").evaluate((dialog) => dialog.showModal());
    assert(await native.locator("dialog").isVisible());
    await native.locator("dialog").evaluate((dialog) => dialog.close());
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
    await page.mouse.move(4, 4);
    await page.screenshot({ path: join(dir, "project-home.png") });
    await page.evaluate(() =>
      localStorage.setItem("gesus:workshop:v1", "old data"),
    );
    await page.reload();
    await page.setViewportSize({ width: 360, height: 810 });
    await mount("dark", true);
    assert.equal(await host.locator("h1").innerText(), "Choose a process");
    const fits = async () =>
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    await fits();
    await page.screenshot({
      path: join(dir, "project-narrow.png"),
      fullPage: true,
    });
    await host.locator("#original").click();
    assert(await page.locator("main>main>section").isVisible());
    assert.match(await page.locator("#news").innerText(), /📢/);
    await mount("light");
    assert(await page.locator("main>main>section").isVisible());
    assert.equal(await page.locator("html").getAttribute("data-gc-work"), null);
    await host.locator("#original").click();
    for (const laser of [true, false]) {
      const path = laser ? "/laser/upload" : "/thdprint/upload";
      await page.setViewportSize({ width: 1024, height: 800 });
      await page.evaluate(
        ({ path, html }) => {
          history.pushState(null, "", path);
          document.querySelector("main main").innerHTML = html;
          const parameters = document.querySelector("#parameters");
          parameters.addEventListener("click", ({ target }) => {
            if (target.getAttribute("role") === "radio") {
              for (const item of target.parentElement.children)
                item.setAttribute("aria-checked", item === target);
              if (target.textContent === "亚克力")
                parameters.querySelector("[aria-label=thickness]").innerHTML =
                  "<button type=button role=radio aria-checked=true>2mm</button><button type=button role=radio aria-checked=false>3mm</button>";
            }
            if (target.hasAttribute("aria-pressed"))
              for (const item of parameters.querySelectorAll("[aria-pressed]"))
                item.setAttribute("aria-pressed", item === target);
          });
          parameters.addEventListener(
            "change",
            ({ target }) => (parameters.dataset.last = target.value),
          );
          document
            .querySelector("#file_upload")
            .addEventListener("change", () => {
              document.querySelector(".preview fieldset").innerHTML =
                '<div><canvas style="width:600px;height:600px"></canvas></div>';
            });
        },
        { path, html: orderFixture(laser) },
      );
      assert.equal(await host.locator('a[href="/"]').count(), 1);
      assert.equal(
        await page.locator("html").getAttribute("data-gc-work"),
        laser ? "laser" : "thdprint",
      );
      assert.equal(await host.locator("input,progress,#editor").count(), 0);
      assert.equal(await page.locator(".preview label:visible").count(), 1);
      assert.equal(
        await page.locator("#upload_model").innerText(),
        laser ? "上传图纸 (.dxf)" : "上传模型(.stl)",
      );
      assert.equal(await page.locator("#tooltipEle").innerText(), "还没有文件");
      assert.equal(
        await page.locator("#parameters th p span").innerText(),
        "预估费用",
      );
      await fits();
      await page.locator('label[for="room"]').click();
      const choices = page.locator("#gesus-materials select");
      assert.equal(await choices.count(), 2);
      assert(await choices.last().isDisabled());
      if (!laser)
        assert.equal(
          await page.locator("#gesus-materials p").innerText(),
          "需先送至中心",
        );
      await choices.first().selectOption({ index: 1 });
      assert.deepEqual(
        await choices.last().locator("option").allTextContents(),
        laser ? ["2mm", "3mm"] : ["灰色", "蓝色"],
      );
      await choices.last().selectOption({ index: 1 });
      if (laser) {
        assert.equal(
          await page
            .locator("[aria-label=thickness] [aria-checked=true]")
            .innerText(),
          "3mm",
        );
      } else {
        assert.equal(
          await page.locator("#parameters").getAttribute("data-last"),
          "蓝色",
        );
      }
      const picker = page.waitForEvent("filechooser");
      await page.locator("#upload_model").click();
      await (
        await picker
      ).setFiles({
        name: laser ? "part.dxf" : "part.stl",
        mimeType: "application/octet-stream",
        buffer: Buffer.from("sample"),
      });
      const canvas = await page.locator(".preview canvas").boundingBox();
      const params = await page
        .locator("#parameters > div:first-child")
        .boundingBox();
      assert(canvas.width > 200 && canvas.x + canvas.width <= params.x);
      assert.equal(await page.locator(".preview label:visible").count(), 1);
      await page.locator("textarea").fill("keep these notes");
      await host.locator("#original").click();
      assert.equal(
        await page.locator("html").getAttribute("data-gc-work"),
        null,
      );
      assert.equal(await choices.count(), 0);
      assert.equal(
        await page.locator("#tooltipEle").innerText(),
        "🤔还没有文件",
      );
      assert.equal(
        await page.locator("#parameters th p span").innerText(),
        "表单:",
      );
      await host.locator("#original").click();
      await page.setViewportSize({ width: 360, height: 810 });
      await mount("dark", true);
      assert(await page.locator(".mobile label").isVisible());
      assert.equal(await choices.last().inputValue(), laser ? "3mm" : "蓝色");
      assert.equal(await page.locator(".preview label:visible").count(), 1);
      assert(await page.locator("#room").isChecked());
      assert.equal(
        await page.locator("textarea").inputValue(),
        "keep these notes",
      );
      assert.equal(
        await page
          .locator("#file_upload")
          .evaluate((file) => file.files.length),
        1,
      );
      await fits();
      await page.locator("#next").click();
      assert.equal(
        await page.locator("#next").getAttribute("data-clicked"),
        "1",
      );
    }
    assert.equal(
      await page.evaluate(() => localStorage.getItem("gesus:workshop:v1")),
      "old data",
    );
    await page.evaluate(() => history.pushState(null, "", "/user/authorize"));
    await host.waitFor({ state: "detached" });
    assert.equal(await page.locator("html").getAttribute("data-gc-work"), null);
    await page.evaluate(() => window[Symbol.for("gesus.project")].stop());
    assert(await page.locator("#next").isVisible());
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
    route.fulfill({
      contentType: "text/html",
      body: route.request().url().endsWith("/laser/upload")
        ? fixture.replace(/<section>.*<\/section>/, orderFixture(true))
        : fixture + firstFrame,
    }),
  );
  async function checkOriginal(visible) {
    await page.waitForFunction(() => window.originalVisible !== undefined);
    assert.equal(await page.evaluate(() => window.originalVisible), visible);
  }
  await page.goto(origin + "/");
  const host = page.locator("#gesus-workshop");
  await host.locator(".process").first().waitFor();
  await checkOriginal(false);
  await api("preferences.patch", { project_plus: false });
  await host.waitFor({ state: "detached" });
  assert(await page.locator("main>main>section").isVisible());
  await page.reload();
  await checkOriginal(true);
  await api("preferences.patch", { project_plus: true });
  await host.locator(".process").first().waitFor();
  await host.locator('a[href="/laser/upload"]').click();
  await page.locator("#upload_model").waitFor();
  await page.waitForFunction(
    () => document.documentElement.dataset.gcWork === "laser",
  );
  assert.equal(
    await page.locator("#upload_model").innerText(),
    "上传图纸 (.dxf)",
  );
  await page.locator("textarea").fill("sample");
  await api("preferences.patch", { project_plus: false });
  await host.waitFor({ state: "detached" });
  assert.equal(await page.locator("textarea").inputValue(), "sample");
  assert.equal(
    await page.locator("#upload_model").innerText(),
    "上传模型(.dxf)",
  );
  await api("preferences.patch", { project_plus: true });
  await page.goto(origin + "/user/authorize");
  await checkOriginal(true);
  assert.equal(await host.count(), 0);
  await page.unroute(origin + "/**");
}
