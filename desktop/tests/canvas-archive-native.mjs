import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Only run in addons-native's isolated test profile, with the entire site routed.
export async function canvasArchiveNative(page, api, wait, downloads) {
  const origin = "https://oc.sjtu.edu.cn";
  const path = "/courses/42/files";
  const folder = "/folder/Lab%201";
  const requests = [];
  const signed =
    "https://s3.jcloud.sjtu.edu.cn/bucket/prefix/attachments/4/report.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=demo&X-Amz-Expires=300&X-Amz-Signature=" +
    "a".repeat(64);
  let visits = 0,
    blockedVisits = 0;
  // Playwright routes do not intercept subsequent requests after a redirect.
  const session = await page.context().newCDPSession(page);
  await session.send("Fetch.enable", {
    patterns: [
      { urlPattern: "https://s3.jcloud.sjtu.edu.cn/*" },
      { urlPattern: "https://blocked.invalid/*" },
    ],
  });
  session.on("Fetch.requestPaused", async ({ requestId, request }) => {
    if (request.url.startsWith("https://blocked.invalid/")) {
      blockedVisits++;
      await session.send("Fetch.failRequest", {
        requestId,
        errorReason: "Aborted",
      });
      return;
    }
    visits++;
    assert.equal(request.url, visits === 1 ? signed : signed + "&again=1");
    assert.equal(request.method, "GET");
    assert(
      !Object.keys(request.headers).some((k) =>
        /^(cookie|authorization|referer)$/i.test(k),
      ),
    );
    if (visits === 2) {
      await session.send("Fetch.fulfillRequest", {
        requestId,
        responseCode: 302,
        responseHeaders: [
          { name: "Access-Control-Allow-Origin", value: "*" },
          { name: "Location", value: signed + "&again=2" },
        ],
      });
      return;
    }
    await session.send("Fetch.fulfillRequest", {
      requestId,
      responseCode: 200,
      responseHeaders: [
        { name: "Access-Control-Allow-Origin", value: "*" },
        { name: "Content-Type", value: "application/octet-stream" },
      ],
      body: Buffer.from("abc").toString("base64"),
    });
  });
  await page.route(origin + "/**", (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    if (p === "/dashboard") {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><main id="dashboard">Canvas</main><script>
          requestAnimationFrame(() => {
            const style = getComputedStyle(document.querySelector("#dashboard"));
            window.originalVisible = style.display !== "none" && style.visibility !== "hidden";
          });
        </script>`,
      });
    }
    if (p === path || p === path + folder)
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<!doctype html><script>window.ENV={current_user_id:17}</script><main id="content"><a id="lab" href="${path + folder}">Lab 1</a></main>`,
      });
    requests.push(p);
    if (p === "/api/v1/courses/42/folders/by_path/Lab%201")
      return route.fulfill({
        json: [
          { id: 1 },
          { id: 2, context_id: 42, context_type: "Course", name: "Lab 1" },
        ],
      });
    if (p === "/api/v1/folders/2/folders") return route.fulfill({ json: [] });
    if (p === "/api/v1/folders/2/files")
      return route.fulfill({
        json: [
          {
            id: 4,
            display_name: "report.txt",
            size: 3,
            url: origin + "/files/4/download?verifier=fixture",
          },
        ],
      });
    if (p === "/files/6/download")
      return route.fulfill({
        status: 302,
        headers: { location: signed + "&again=1" },
      });
    if (p === "/files/5/download")
      return route.fulfill({
        status: 302,
        headers: { location: "https://blocked.invalid/untrusted" },
      });
    if (p === "/files/4/download")
      return route.fulfill({ status: 302, headers: { location: signed } });
    return route.fulfill({ status: 404 });
  });
  await api("preferences.patch", {
    canvas_auto_sync: false,
    canvas_dashboard: false,
    canvas_theme: false,
    canvas_grades: false,
    canvas_plus: true,
    ask_download_location: false,
  });
  await page.goto(origin + path);
  const toolbar = page.locator("#gesus-archive");
  assert.equal(await toolbar.count(), 0);
  await api("auth.consent", { allow: true });
  await toolbar.waitFor({ timeout: 5000 });
  await page.reload();
  await toolbar.waitFor({ timeout: 5000 });
  assert.equal(
    await page.locator("[data-gesus-canvas], #gesus-plan").count(),
    0,
  );
  assert(!requests.some((p) => p.startsWith("/api/")));
  const design = (await api("state")).prefs.canvas_design;
  await api("preferences.patch", {
    canvas_design: { ...design, file_archive: false },
  });
  await toolbar.waitFor({ state: "detached", timeout: 5000 });
  await api("preferences.patch", { canvas_design: design });
  await toolbar.waitFor({ timeout: 5000 });
  await page.locator("#lab").click({ button: "right", timeout: 5000 });
  await page.locator("#gesus-pack button").click({ timeout: 5000 });
  const archive = await wait(
    async () =>
      (await api("state")).downloads.find(
        (d) => d.complete && d.name === "Lab 1.zip",
      ),
    "Canvas ZIP download",
  );
  for (const path of ["/files/5/download", "/files/6/download"]) {
    const blocked = await page.evaluate(async (path) => {
      try {
        const result = await fetch(path, {
          headers: { Accept: "*/*, application/vnd.gesus.canvas-zip;q=0.1" },
          mode: "cors",
          credentials: "same-origin",
          referrerPolicy: "no-referrer",
          redirect: "follow",
        });
        return !result.ok;
      } catch {
        return true;
      }
    }, path);
    assert(blocked);
  }
  assert.equal(blockedVisits, 0);
  await session.detach();
  assert.equal(visits, 2);
  const bytes = await readFile(join(downloads, archive.name));
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  assert.equal(bytes.readUInt16LE(bytes.length - 12), 2);
  assert(bytes.includes("Lab 1/report.txt"));
  assert(bytes.includes("abc"));
  assert(!/verifier|X-Amz-|s3\.jcloud/.test(JSON.stringify(archive)));
  await api("auth.consent", { allow: false });
  await toolbar.waitFor({ state: "detached", timeout: 5000 });

  // No user data is present. The curtain must yield on revocation, and
  // password prompts must stay usable while waiting for Canvas.
  await api("preferences.patch", { canvas_dashboard: true });
  async function dashboardFrame(visible) {
    await page.goto(origin + "/dashboard");
    await page.waitForFunction(() => window.originalVisible !== undefined);
    assert.equal(await page.evaluate(() => window.originalVisible), visible);
  }
  await dashboardFrame(true);
  await api("auth.consent", { allow: true });
  await dashboardFrame(false);
  const dashboard = page.locator("#dashboard");
  await dashboard.evaluate((el) => {
    el.insertAdjacentHTML("beforeend", '<input type="password">');
  });
  await dashboard.locator("input").click({ timeout: 1500 });
  await dashboard.locator("input").evaluate((el) => el.remove());
  await dashboard.waitFor({ state: "hidden", timeout: 1500 });
  await api("auth.consent", { allow: false });
  await dashboard.waitFor({ timeout: 1500 });
  await dashboardFrame(true);
}
