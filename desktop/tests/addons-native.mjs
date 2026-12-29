import { atlasLoginNative } from "./atlas-login-native.mjs";
import { projectNative } from "./project-ui.mjs";
import { canvasArchiveNative } from "./canvas-archive-native.mjs";
import { mediaDownloads } from "./media-native.mjs";
import { bookingNative } from "./booking-native.mjs";
import { studentServicesNative } from "./student-services-ui.mjs";
import { chromium } from "playwright-core";
import { testBrowserArgs, waitForShell } from "./fixtures/shell.mjs";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const bin =
  process.env.GC_BROWSER_BINARY ||
  resolve(dirname(fileURLToPath(import.meta.url)), "../../target/debug/gesus");
const profile = await mkdtemp(join(tmpdir(), "gesus-builtins-"));
const downloads = join(profile, "downloads");
const screenshots = process.env.GC_SCREENSHOT_DIR || profile;
await mkdir(downloads);
await mkdir(screenshots, { recursive: true });
await writeFile(
  join(profile, "preferences.json"),
  JSON.stringify({
    language: "zh-CN",
    campus_consent: false,
    download_directory: downloads,
    auto_update_check: false,
    browser_ui_version: 1,
    dashboard_version: 2,
    widgets: [{ id: "notes", width: 2, enabled: true }],
  }),
);
const media = join(profile, "lesson.mp4");
const ff = (...args) =>
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], {
    cwd: profile,
  });
ff(
  "-f",
  "lavfi",
  "-i",
  "color=red:s=320x180:r=12:d=1[r];color=green:s=320x180:r=12:d=1[g];color=blue:s=320x180:r=12:d=1[b];[r][g][b]concat=n=3:v=1:a=0",
  "-c:v",
  "libx264",
  "-g",
  "12",
  "-movflags",
  "+faststart",
  media,
);
ff(
  "-i",
  media,
  "-c:v",
  "copy",
  "-hls_time",
  "1",
  "-hls_list_size",
  "0",
  "lesson.m3u8",
);
const data = await readFile(media);
const mock = createServer(async (req, res) => {
  const file = req.url.split("?")[0].slice(1);
  if (file === "lesson.mp4") {
    const start = Number(req.headers.range?.match(/bytes=(\d+)-/)?.[1] || 0);
    res.writeHead(req.headers.range ? 206 : 200, {
      "Content-Type": "video/mp4",
      "Accept-Ranges": "bytes",
      "Content-Length": data.length - start,
      ...(req.headers.range
        ? {
            "Content-Range": `bytes ${start}-${data.length - 1}/${data.length}`,
          }
        : {}),
    });
    res.end(data.subarray(start));
  } else if (/^lesson(?:\d+\.ts|\.m3u8)$/.test(file)) {
    res.setHeader(
      "Content-Type",
      file.endsWith(".ts") ? "video/mp2t" : "application/vnd.apple.mpegurl",
    );
    res.end(await readFile(join(profile, file)));
  } else if (file === "locked.m3u8") {
    res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    res.end(
      '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="never"\n#EXTINF:1,\nlesson0.ts\n#EXT-X-ENDLIST',
    );
  } else if (file === "never") {
    assert.fail("Protected media must never request keys");
  } else {
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    res.end(`<!doctype html><title>Study</title><video src="/lesson.mp4?sample=1" controls muted preload="auto"></video>
    <script>fetch('/lesson.m3u8');fetch('/locked.m3u8');</script>`);
  }
});
const serve = (server) => new Promise((r) => server.listen(0, "127.0.0.1", r));
await serve(mock);
const origin = "http://127.0.0.1:" + mock.address().port;
const debuggerPort = createServer();
await serve(debuggerPort);
const port = debuggerPort.address().port;
await new Promise((r) => debuggerPort.close(r));
let control, browser;
const errors = [];
const proc = spawn(
  bin,
  [
    ...testBrowserArgs(port),
    ...(process.platform === "linux" ? ["--ozone-platform=x11"] : []),
  ],
  {
    cwd: dirname(bin),
    env: {
      ...process.env,
      GESUS_PROFILE: profile,
      LD_LIBRARY_PATH: dirname(bin),
    },
    stdio: ["ignore", "ignore", "pipe"],
  },
);
proc.stderr.on("data", (data) => {
  if (/panicked|FATAL|assertion failed/i.test(data)) errors.push(String(data));
});
async function wait(fn, label) {
  for (let i = 0; i < 160; i++) {
    const v = await fn();
    if (v) return v;
    await delay(100);
  }
  throw Error("Timed out waiting for " + label);
}
async function api(method, params = {}) {
  const r = await fetch(control.url + "/api", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + control.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ method, params }),
  });
  return r.json();
}
const download = (extension) =>
  wait(
    async () =>
      (await api("state")).downloads.find(
        (d) => d.complete && d.name.endsWith(extension),
      ),
    extension,
  );
try {
  await wait(async () => {
    try {
      control = JSON.parse(
        await readFile(join(profile, "control.json"), "utf8"),
      );
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
      return true;
    } catch {
      return false;
    }
  }, "launch");
  const shell = await waitForShell(browser, { acceptCampus: false });
  const ctx = shell.context();
  const cdp = await browser.newBrowserCDPSession();
  await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });
  const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));
  watch(shell);
  ctx.on("page", watch);
  const tab = (
    await api("browser.tabs", { action: "create", url: origin + "/" })
  ).tab_id;
  const page = await wait(
    () => ctx.pages().find((p) => p.url() === origin + "/"),
    "media page",
  );
  page.setDefaultTimeout(6000);
  await page.locator("video").waitFor();
  await page.locator("video").evaluate(async (video) => {
    await video.play();
    video.pause();
  });
  await page.waitForFunction(
    () => document.querySelector("video")?.readyState >= 2,
  );
  await page.evaluate(() => {
    document.querySelector("video").currentTime = 1.5;
  });
  await page.waitForFunction(() => !document.querySelector("video").seeking);
  await shell.waitForFunction(
    () => document.querySelector("#content").dataset.route === "web",
  );
  const openMedia = async () => {
    await shell.locator("#addons-button").click();
    const list = await wait(
      () => ctx.pages().find((p) => p.url().includes("surface=extensions")),
      "extension list",
    );
    await list.locator('[data-cmd="media"]').waitFor({ timeout: 5000 });
    await list
      .locator('[data-addon="media_tools"][data-status="loaded"]')
      .waitFor({ timeout: 4000 });
    await list
      .locator('[data-addon="canvas_plus"][data-status="outside"]')
      .waitFor({ timeout: 4000 });
    assert.equal((await api("state")).active, tab);
    assert.equal(await list.locator('[data-cmd="extensions"]').count(), 1);
    await list.locator(".extension-list").evaluate((el) => {
      if (el.scrollHeight > el.clientHeight)
        throw Error(
          `Extension list needs ${el.scrollHeight}px, got ${el.clientHeight}px`,
        );
    });
    await list.screenshot({ path: join(screenshots, "extensions-web.png") });
    await list.locator('[data-cmd="media"]').click();
  };
  await openMedia();
  const pop = await wait(
    () => ctx.pages().find((p) => p.url().includes("surface=addons")),
    "media popup",
  );
  pop.setDefaultTimeout(6000);
  await pop.locator("#media-body").waitFor();
  await pop.waitForFunction(
    () =>
      document.getElementById("choose-player") ||
      document.getElementById("media-status")?.textContent?.includes("完成"),
  );
  assert.equal(
    await pop.locator("#choose-player").count(),
    1,
    await pop.locator("body").innerText(),
  );
  await pop.locator("[data-rate='8']").click();
  await page.waitForFunction(
    () => document.querySelector("video").playbackRate === 8,
  );
  assert.equal(await pop.locator(".media-source").count(), 3);
  assert(!(await pop.locator("body").innerText()).includes("sample=1"));
  await pop.screenshot({ path: join(screenshots, "media.png") });
  const interval = pop.locator('input[name="interval"]');
  await interval.fill("0.1");
  assert(await pop.locator("#frames-submit").isDisabled());
  await interval.fill("0.5");
  assert.match(await pop.locator("#frames-count").innerText(), /^6 /);
  const inspect = String.raw`import sys,zipfile,subprocess
step=float(sys.argv[2])
with zipfile.ZipFile(sys.argv[1]) as archive:
 assert archive.testzip() is None
 assert len(archive.namelist())==int(3/step)
 for i,name in enumerate(archive.namelist()):
  timestamp=i*step
  assert name==f"frame-{i+1:04d}-{timestamp:.3f}s.jpg", name
  rgb=subprocess.check_output(["ffmpeg","-v","error","-i","pipe:0","-vf","scale=1:1","-pix_fmt","rgb24","-f","rawvideo","pipe:1"],input=archive.read(name))
  channel=int(timestamp)
  assert rgb[channel] > 100 and rgb[channel]==max(rgb), (name,rgb)
`;
  const archives = new Set();
  for (const step of [1, 0.5, 0.25]) {
    await interval.fill(String(step));
    assert.equal(
      parseInt(await pop.locator("#frames-count").innerText()),
      3 / step,
    );
    await pop.locator("#frames-submit").click();
    const archive = await wait(
      async () =>
        (await api("state")).downloads.find(
          (d) => d.complete && d.name.endsWith(".zip") && !archives.has(d.name),
        ),
      "new frame ZIP at " + step,
    );
    archives.add(archive.name);
    execFileSync(process.platform === "win32" ? "python" : "python3", [
      "-c",
      inspect,
      join(downloads, archive.name),
      String(step),
    ]);
    await page.waitForFunction(() => {
      const v = document.querySelector("video");
      return (
        v.paused && !v.seeking && v.currentTime === 1.5 && v.playbackRate === 8
      );
    });
    await pop.locator("#media-job").waitFor({ state: "hidden" });
    console.log("ZIP interval_s=" + step + " verified_jpegs=" + 3 / step);
  }
  await pop
    .locator(".media-source")
    .filter({ hasText: "lesson.m3u8" })
    .locator("[data-media=hls]")
    .click();
  const merged = await download(".ts");
  const duration = Number(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "csv=p=0",
        join(downloads, merged.name),
      ],
      { encoding: "utf8" },
    ),
  );
  assert(Math.abs(duration - 3) < 0.1);
  await pop.locator("#media-job").waitFor({ state: "hidden" });
  await pop
    .locator(".media-source")
    .filter({ hasText: "locked.m3u8" })
    .locator("[data-media=hls]")
    .click();
  await pop.locator("#media-status").filter({ hasText: "加密" }).waitFor();
  await pop.locator("[data-media=download]").click();
  const direct = await download(".mp4");
  assert.equal(direct.url, origin + "/lesson.mp4");
  assert.deepEqual(await readFile(join(downloads, direct.name)), data);
  assert.equal(await pop.locator('[name="threads"]').inputValue(), "4");
  await pop.locator('[name="threads"]').selectOption("1");
  await pop.locator('[data-media="save"]').click();
  const original = await download("Study.mp4");
  assert.deepEqual(await readFile(join(downloads, original.name)), data);
  await pop.locator("#media-job").waitFor({ state: "hidden" });
  await pop.locator('[name="format"]').selectOption("m4a");
  await pop.locator('[data-media="save"]').click();
  await pop.locator("#media-status").filter({ hasText: "音轨" }).waitFor();
  await pop.locator('[name="format"]').selectOption("mkv");
  await pop
    .locator('[name="source"]')
    .selectOption({ label: "HLS · lesson.m3u8" });
  await pop.locator('[data-media="save"]').click();
  const mkv = await download("Study.mkv");
  const packets = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-count_packets",
      "-show_entries",
      "stream=nb_read_packets",
      "-of",
      "csv=p=0",
      join(downloads, mkv.name),
    ],
    { encoding: "utf8" },
  );
  assert.equal(Number(packets.trim()), 36);
  await pop.locator("#media-job").waitFor({ state: "hidden" });
  await page.evaluate(async () => {
    const controller = window[Symbol.for("gesus.media")];
    const { players } = await controller({ action: "scan" });
    const reply = await controller({
      action: "frames",
      id: players[0].id,
      value: { start: 0, end: 3, interval: 0.25 },
    });
    if (reply.job?.state !== "running") throw Error("Capture did not start");
    await controller({ action: "cancel" });
  });
  await page.waitForFunction(async () => {
    const video = document.querySelector("video");
    const { job } = await window[Symbol.for("gesus.media")]({
      action: "status",
    });
    return (
      job.state === "cancelled" &&
      !video.seeking &&
      video.currentTime === 1.5 &&
      video.paused
    );
  });
  assert.equal(
    (await api("state")).downloads.filter((row) => row.name.endsWith(".zip"))
      .length,
    archives.size,
  );
  await page.evaluate(() => {
    const audio = document.createElement("audio");
    audio.preload = "none";
    for (const file of ["discussion.mp3", "revision.mp3", "recap.mp3"]) {
      const source = document.createElement("source");
      source.src = "/" + file;
      audio.append(source);
    }
    document.body.append(audio);
  });
  await pop.locator("[data-media=scan]").click();
  await pop.locator("#source-filter").fill("mp3");
  assert.equal(await pop.locator(".media-source:visible").count(), 3);
  await pop.locator("#source-filter").fill("revision");
  assert.equal(await pop.locator(".media-source:visible").count(), 1);
  await pop.locator("#source-filter").fill("sample=1");
  assert(await pop.locator("#no-media-match").isVisible());
  await api("ui.popup.close");
  const rev = (await api("state")).tabs.find((t) => t.id === tab).revision;
  const other = (
    await api("browser.tabs", { action: "create", url: "gc://home" })
  ).tab_id;
  assert(
    (await api("ui.media", { tab_id: tab, revision: rev, action: "scan" }))
      .error,
  );
  await api("browser.tabs", { action: "close", tab_id: other });
  await api("browser.tabs", { action: "activate", tab_id: tab });
  assert.equal((await api("state")).active, tab);
  assert(
    (await api("ui.media", { tab_id: tab, revision: rev - 1, action: "scan" }))
      .error,
  );
  await api("preferences.patch", { media_tools: false, quick_login: true });
  assert(
    (await api("ui.media", { tab_id: tab, revision: rev, action: "scan" }))
      .error,
  );
  await page.waitForFunction(
    () =>
      !window[Symbol.for("gesus.media")] &&
      !window[Symbol.for("gesus.resources")],
  );
  await api("preferences.patch", { media_tools: true });
  await page.waitForFunction(() => !!window[Symbol.for("gesus.resources")]);
  const addonStatus = async (key, value) =>
    wait(
      async () =>
        (await api("ui.addons.status", { tab_id: tab })).result?.[key] ===
        value,
      key + " " + value,
    );
  await addonStatus("media_tools", "loaded");
  await page.evaluate(() =>
    window.dispatchEvent(new Event("gesus:stop-media")),
  );
  await addonStatus("media_tools", "missing");
  await api("preferences.patch", { media_tools: false });
  await api("preferences.patch", { media_tools: true });
  await addonStatus("media_tools", "loaded");
  const scanned = await api("ui.media", {
    tab_id: tab,
    revision: rev,
    action: "scan",
  });
  assert(scanned.result.players.some((p) => p.video && p.rate === 8));
  await openMedia();
  const reopened = await wait(
    () => ctx.pages().find((p) => p.url().includes("surface=addons")),
    "re-enabled media tools",
  );
  await reopened.locator("#frames-submit").waitFor({ timeout: 5000 });
  await api("preferences.patch", { media_tools: false });
  await wait(() => reopened.isClosed(), "disabled panel dismissed");
  assert.equal((await api("state")).active, tab);
  await page.waitForFunction(
    () =>
      !window[Symbol.for("gesus.media")] &&
      !window[Symbol.for("gesus.resources")],
  );
  assert.equal(await page.locator("video").evaluate((v) => v.currentTime), 1.5);
  await api("preferences.patch", { media_tools: true });
  await page.waitForFunction(() => !!window[Symbol.for("gesus.resources")]);
  await mediaDownloads({
    page,
    openMedia,
    wait,
    ctx,
    download,
    api,
    ff,
    data,
    profile,
    downloads,
    screenshots,
  });
  await page.route("https://*.sjtu.edu.cn/**", (route) =>
    route.fulfill({
      contentType: "text/html;charset=utf-8",
      body: `<script>window.ENV={grading_scheme:[["A+",.8906],["A",.838],["B",0]]}</script><main id="content"><span id="final_letter_grade_text">A</span><button type="button" id="btnJISSO" onclick="this.textContent='selected'">Login with Jaccount</button></main>`,
    }),
  );
  const bpm = "https://bpm.gc.sjtu.edu.cn/account/signin?returnurl=/jibpm";
  const gcApps = "https://i.gc.sjtu.edu.cn/login";
  await page.route(gcApps, (route) =>
    route.fulfill({
      contentType: "text/html;charset=utf-8",
      body: `<button type="button" onclick="this.textContent='selected'"><span>Login with jAccount</span></button>`,
    }),
  );
  // Test the disabled setting first so the repeat-click cooldown cannot mask it.
  await api("preferences.patch", { quick_login_sites: ["other"] });
  for (const url of [bpm, gcApps]) {
    await page.goto(url);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
    assert.match(
      await page.locator("button").innerText(),
      /^Login with jAccount$/i,
    );
  }
  await api("preferences.patch", { quick_login_sites: ["bpm"] });
  for (const url of [bpm, gcApps]) {
    await page.goto(url);
    await page
      .getByRole("button", { name: "selected" })
      .waitFor({ timeout: 5000 });
    await addonStatus("quick_login", "selected");
  }
  await page.goto("https://oc.sjtu.edu.cn/courses/42/grades");
  await page.locator("#gesus-grades summary").click({ timeout: 5000 });
  await page.locator("#gesus-grades .bands").waitFor({ timeout: 5000 });
  await addonStatus("canvas_plus", "loaded");
  await addonStatus("project_plus", "outside");
  await addonStatus("quick_login", "off");
  assert((await page.locator(".bands").innerText()).includes("89.06%"));
  await api("preferences.patch", { theme: "dark" });
  await page.waitForFunction(
    () => document.documentElement.dataset.gesusCanvas === "dark",
  );
  assert.equal(await page.locator("meta[name=darkreader]").count(), 0);
  await api("preferences.patch", { canvas_plus: false });
  await page.waitForFunction(
    () =>
      !document.getElementById("gesus-grades") &&
      !document.documentElement.hasAttribute("data-gesus-canvas"),
  );
  assert((await api("state")).prefs.canvas_grades);
  await page.evaluate(() => delete window.ENV.grading_scheme);
  await api("preferences.patch", { canvas_plus: true });
  await page.waitForFunction(
    () => document.documentElement.dataset.gesusCanvas === "dark",
  );
  assert.equal(await page.locator("#gesus-grades").count(), 0);
  await page.evaluate(() => {
    window.ENV.grading_scheme = [
      ["A", 0.9],
      ["B", 0],
    ];
  });
  await page.locator("#gesus-grades summary").click({ timeout: 5000 });
  await page.locator("#gesus-grades .bands").waitFor({ timeout: 5000 });
  assert.match(await page.locator(".bands").innerText(), /90%/);
  await api("preferences.patch", { canvas_grades: false });
  await page
    .locator("#gesus-grades")
    .waitFor({ state: "detached", timeout: 5000 });
  await page.waitForFunction(() => !window[Symbol.for("gesus.canvas")]);
  assert.equal(
    await page.locator("html").getAttribute("data-gesus-canvas"),
    "dark",
  );
  await api("preferences.patch", { canvas_grades: true, theme: "light" });
  await page.locator("#gesus-grades summary").waitFor({ timeout: 5000 });
  assert.equal(await page.locator("#gesus-grades").count(), 1);
  assert.equal(
    await page.locator("#btnJISSO").innerText(),
    "Login with Jaccount",
  );
  await api("preferences.patch", { quick_login: false });
  await page.goto("https://bpm.gc.sjtu.edu.cn/account/signin");
  assert.equal(
    await page.locator("#btnJISSO").innerText(),
    "Login with Jaccount",
  );
  await atlasLoginNative(page, api);
  await projectNative(page, api);
  await studentServicesNative(page, api);
  await bookingNative(page, api);
  await canvasArchiveNative(page, api, wait, downloads);
  assert.deepEqual(errors, []);
  await api("window.close");
  await wait(() => proc.exitCode !== null, "exit");
  assert.equal(proc.exitCode, 0);
} finally {
  if (proc.exitCode == null) proc.kill();
  await browser?.close().catch(() => {});
  mock.close();
}
