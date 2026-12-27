import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Serve only synthetic fixtures. The cross-origin tracks model a MediaSource
// player whose visible blob URL cannot be downloaded as a file.
export async function mediaDownloads({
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
}) {
  const flags = [
    "-movflags",
    "+frag_keyframe+empty_moov+default_base_moof",
    "-f",
    "mp4",
  ];
  ff("-i", "lesson.mp4", "-c:v", "copy", ...flags, "video.m4s");
  ff(
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=48000:cl=stereo",
    "-t",
    "3",
    "-c:a",
    "aac",
    ...flags,
    "audio.m4s",
  );
  const video = await readFile(join(profile, "video.m4s"));
  const audio = await readFile(join(profile, "audio.m4s"));
  const url = "https://www.bilibili.com/video/BVfixture/";
  const prefix = "https://fixture.bilivideo.com/42-1-";
  const requests = [];
  let release;
  const paused = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><title>Tracks</title><video muted></video>
    <script>
    window.__INITIAL_STATE__={videoData:{cid:42,bvid:"BVfixture"}};
    window.__playinfo__={data:{dash:{duration:3,
      video:[{baseUrl:"${prefix}30080.m4s?test=private",height:180,codecs:"avc1.42"},
             {base_url:"${prefix}30064.m4s",height:120,codecs:"avc1.42"}],
      audio:[{baseUrl:"${prefix}30280.m4s"}]
    }}};
    const bytes = Uint8Array.from(atob("${data.toString("base64")}"), c => c.charCodeAt(0));
    document.querySelector("video").src = URL.createObjectURL(new Blob([bytes], {type:"video/mp4"}));
    </script>`,
    }),
  );
  await page.route(prefix + "**", async (route) => {
    const name = new URL(route.request().url()).pathname;
    requests.push(name);
    await paused;
    const sound = name.includes("30280");
    const body = sound ? audio : video;
    const range = route.request().headers().range;
    await route.fulfill({
      status: range ? 206 : 200,
      body,
      contentType: sound ? "audio/mp4" : "video/mp4",
      headers: {
        "access-control-allow-origin": "*",
        "access-control-expose-headers": "Content-Range",
        ...(range
          ? { "content-range": `bytes 0-${body.length - 1}/${body.length}` }
          : {}),
      },
    });
  });
  await page.goto(url);
  await page.waitForFunction(
    () => document.querySelector("video").readyState >= 2,
  );
  await openMedia();
  const pop = await wait(
    () => ctx.pages().find((p) => p.url().includes("surface=addons")),
    "DASH popup",
  );
  pop.setDefaultTimeout(6000);
  const save = pop.locator('[data-media="save"]');
  await save.waitFor();
  assert.equal(await pop.locator('[name="source"] option').count(), 2);
  assert.equal(await pop.locator('[name="format"]').inputValue(), "mp4");
  assert.equal(
    await pop.locator('[name="format"] option[value="original"]').count(),
    0,
  );
  assert(!(await pop.locator("body").innerText()).includes("test=private"));
  await pop.screenshot({ path: join(screenshots, "media-tracks.png") });
  const before = (await api("state")).downloads.length;
  await save.click();
  await wait(() => requests.length, "first video request");
  assert(await pop.locator('[name="threads"]').isDisabled());
  await pop.locator('[data-media="cancel"]').click();
  try {
    await pop.locator("#media-status").filter({ hasText: "已取消" }).waitFor();
  } finally {
    release();
  }
  assert.equal((await api("state")).downloads.length, before);
  assert.deepEqual(requests, ["/42-1-30080.m4s"]);
  for (const kind of ["mp4", "mkv", "m4a"]) {
    requests.length = 0;
    if (kind === "mkv")
      await pop.locator('[name="source"]').selectOption({ index: 1 });
    await pop.locator('[name="format"]').selectOption(kind);
    await save.click();
    await pop
      .locator("#media-status")
      .filter({ hasText: "交给下载管理器" })
      .waitFor();
    const file = await download("Tracks." + kind);
    const probe = JSON.parse(
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "stream=codec_name:format=duration,format_name",
          "-of",
          "json",
          join(downloads, file.name),
        ],
        { encoding: "utf8" },
      ),
    );
    assert(Math.abs(Number(probe.format.duration) - 3) < 0.2);
    assert(
      probe.format.format_name.includes(kind === "mkv" ? "matroska" : "mp4"),
    );
    assert.deepEqual(
      probe.streams.map((s) => s.codec_name).sort(),
      kind === "m4a" ? ["aac"] : ["aac", "h264"],
    );
    assert.deepEqual(requests, [
      ...(kind === "m4a"
        ? []
        : [kind === "mp4" ? "/42-1-30080.m4s" : "/42-1-30064.m4s"]),
      "/42-1-30280.m4s",
    ]);
  }
  // A second scan can still find the observed tracks without playback JSON.
  await pop.locator('[name="format"]').selectOption("mp4");
  await page.evaluate(() => delete window.__playinfo__);
  await pop.locator('[data-media="scan"]').click();
  await pop.waitForFunction(
    () =>
      document.querySelectorAll('[name="source"] option').length === 1 &&
      document
        .querySelector("#download-mode")
        ?.textContent.includes("音画合并"),
  );
  assert.equal(await pop.locator(".media-source").count(), 0);
  await api("ui.popup.close");
  console.log(
    "Verified DASH video and audio tracks in MP4, MKV and audio-only M4A.",
  );
}
