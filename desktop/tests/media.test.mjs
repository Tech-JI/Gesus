import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const addon = (name) =>
  readFile(
    new URL(
      "../../crates/desktop/src/addons/media/" + name + ".js",
      import.meta.url,
    ),
    "utf8",
  );
const [source, downloadSource, bilibili] = await Promise.all(
  ["hls", "download", "bilibili"].map(addon),
);
const root = "https://media.example.test/";
const list = (...lines) => ["#EXTM3U", ...lines].join("\n");

function fixture(routes) {
  const requests = [],
    files = [],
    steps = [];
  const controller = new AbortController();
  const fetch = async (url, options) => {
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.signal.aborted, false);
    const key = url.slice(root.length);
    requests.push([key, options.headers.Range]);
    assert(
      url.startsWith(root) && Object.hasOwn(routes, key),
      "Unexpected request " + url,
    );
    const route = routes[key];
    const data =
      typeof route === "function" ? await route(options) : { body: route };
    const response = new Response(data.body, {
      status: data.status ?? 200,
      headers: data.headers,
    });
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
  const download = runInNewContext(`(${downloadSource})`, {
    fetch,
    URL,
    Blob,
    AbortSignal,
  });
  const merge = runInNewContext(`(${source})`, { URL, Blob });
  return {
    start: (options = {}, item = { type: "HLS", url: root + "lesson.m3u8" }) =>
      download(
        item,
        options,
        {
          signal: controller.signal,
          save: (blob, name) => files.push({ blob, name }),
          update: (done, total) => steps.push([done, total]),
        },
        merge,
      ),
    requests,
    files,
    steps,
    controller,
  };
}

test("HLS picks the highest bitrate and preserves segment order", async () => {
  const f = fixture({
    "lesson.m3u8": list(
      "#EXT-X-STREAM-INF:BANDWIDTH=180",
      "low.m3u8",
      "#EXT-X-STREAM-INF:BANDWIDTH=500",
      "high/watch.m3u8",
    ),
    "high/watch.m3u8": list(
      "#EXTINF:1,",
      "first.ts",
      "#EXTINF:1,",
      "second.ts",
      "#EXT-X-ENDLIST",
    ),
    "high/first.ts": new Uint8Array([0x47, 1]),
    "high/second.ts": new Uint8Array([0x47, 2]),
  });
  await f.start();
  assert.deepEqual(f.steps, [
    [0, 2],
    [1, 2],
    [2, 2],
  ]);
  assert.equal(f.files[0].name, ".ts");
  assert.deepEqual(
    [...new Uint8Array(await f.files[0].blob.arrayBuffer())],
    [0x47, 1, 0x47, 2],
  );
});

test("HLS supports fragmented MP4 maps and relative byte ranges", async () => {
  const f = fixture({
    "lesson.m3u8": list(
      '#EXT-X-MAP:URI="one.mp4",BYTERANGE="8@0"',
      "#EXT-X-BYTERANGE:8@8",
      "one.mp4",
      "#EXT-X-BYTERANGE:8",
      "one.mp4",
      "#EXT-X-ENDLIST",
    ),
    "one.mp4": ({ headers }) => ({
      status: 206,
      body: headers.Range === "bytes=0-7" ? "0000ftyp" : "0000moof",
    }),
  });
  await f.start();
  assert.deepEqual(
    f.requests.slice(1).map((r) => r[1]),
    ["bytes=0-7", "bytes=8-15", "bytes=16-23"],
  );
  assert.equal(f.files[0].name, ".mp4");
  assert.equal(await f.files[0].blob.text(), "0000ftyp0000moof0000moof");
});

test("Unsupported playlists stop before any segment, key or license request", async () => {
  for (const [line, err] of [
    ['#EXT-X-KEY:METHOD=AES-128,URI="key"', /protected/],
    ['#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="key"', /protected/],
    ['#EXT-X-MEDIA:URI="audio",TYPE=AUDIO', /unsupported/],
    ["#EXT-X-I-FRAMES-ONLY", /unsupported/],
    ["#EXT-X-BYTERANGE:32", /unsupported/],
    ["file:///segment.ts", /invalid/],
  ]) {
    const f = fixture({
      "lesson.m3u8": list(line, "segment.ts", "#EXT-X-ENDLIST"),
    });
    await assert.rejects(f.start(), err);
    assert.equal(f.requests.length, 1);
    assert.deepEqual(f.files, []);
  }
  const live = fixture({ "lesson.m3u8": list("live.ts") });
  await assert.rejects(live.start(), /live/);
  assert.equal(live.requests.length, 1);
});

test("A truncated range, invalid video, server error or excessive size produces no partial download", async () => {
  for (const [response, err] of [
    [{ status: 206, body: "G" }, /network/],
    [{ status: 206, body: "<!doctype>" }, /unsupported/],
    [{ status: 403, body: "denied" }, /network/],
    [
      {
        status: 206,
        body: "G",
        headers: { "content-length": String(513 * 1024 * 1024) },
      },
      /size/,
    ],
  ]) {
    const f = fixture({
      "lesson.m3u8": list("#EXT-X-BYTERANGE:10@0", "clip.ts", "#EXT-X-ENDLIST"),
      "clip.ts": () => response,
    });
    await assert.rejects(f.start(), err);
    assert.deepEqual(f.files, []);
  }
});

const direct = { url: root + "clip.mp4", type: "MP4" };
test("Ranged downloads honor the thread cap, byte offsets and completion order", async () => {
  const chunk = 2 * 1024 * 1024;
  const size = chunk * 4 + 17;
  let active = 0,
    peak = 0;
  const f = fixture({
    "clip.mp4": async ({ headers }) => {
      const [, start, end] = /bytes=(\d+)-(\d+)/
        .exec(headers.Range)
        .map(Number);
      peak = Math.max(peak, ++active);
      await new Promise((resolve) =>
        setTimeout(resolve, start === chunk ? 30 : 1),
      );
      --active;
      return {
        status: 206,
        headers: { "content-range": `bytes ${start}-${end}/${size}` },
        body: new Uint8Array(end - start + 1).fill(start / chunk),
      };
    },
  });
  await f.start({ threads: 2 }, direct);
  assert.equal(peak, 2);
  assert.equal(f.files[0].name, ".mp4");
  const output = new Uint8Array(await f.files[0].blob.arrayBuffer());
  assert.equal(output.length, size);
  for (let i = 0; i < 5; i++) assert.equal(output[i * chunk], i);
  assert.deepEqual(f.steps.at(-1), [size, size]);
});

test("Non-range servers, hidden Content-Range and single-thread mode save one intact file", async () => {
  for (const mode of ["ignore", "hidden", "reject", "single"]) {
    const f = fixture({
      "clip.mp4": ({ headers }) => {
        if (headers.Range && mode === "hidden")
          return { status: 206, body: "part" };
        if (headers.Range && mode === "reject")
          return { status: 416, body: "bad range" };
        return { body: new TextEncoder().encode("whole") };
      },
    });
    await f.start({ threads: mode === "single" ? 1 : 4 }, direct);
    assert.equal(await f.files[0].blob.text(), "whole");
    assert.equal(
      f.requests.length,
      ["hidden", "reject"].includes(mode) ? 2 : 1,
    );
    assert.equal(!!f.requests[0][1], mode !== "single");
  }
});

test("The file size limit covers both DASH tracks and applies before remuxing", async () => {
  const f = fixture({
    "clip.mp4": new Uint8Array([1, 2]),
    "sound.m4s": () => ({
      status: 206,
      body: new Uint8Array(1),
      headers: { "content-range": "bytes 0-2097151/536870912" },
    }),
  });
  await assert.rejects(
    f.start(
      { format: "mp4" },
      { ...direct, type: "DASH", audio: root + "sound.m4s" },
    ),
    /size/,
  );
  assert.equal(f.files.length, 0);
});

test("Invalid options, wrong ranges, switched entities and truncation never export a partial file", async () => {
  for (const options of [
    { threads: 0 },
    { threads: 9 },
    { threads: 1.5 },
    { format: "exe" },
  ]) {
    const f = fixture({});
    await assert.rejects(f.start(options, direct), /threads|format/);
    assert.equal(f.requests.length, 0);
  }
  const chunk = 2 * 1024 * 1024;
  for (const [range, body, etag] of [
    ["bytes 0-1/2097154", "AB", "a"],
    ["bytes 2097152-2097153/2097154", "A", "a"],
    ["bytes 2097152-2097153/2097154", "AB", "b"],
  ]) {
    const f = fixture({
      "clip.mp4": ({ headers }) =>
        headers.Range.startsWith("bytes=0-")
          ? {
              status: 206,
              body: new Uint8Array(chunk),
              headers: {
                "content-range": "bytes 0-2097151/2097154",
                etag: "a",
              },
            }
          : { status: 206, body, headers: { "content-range": range, etag } },
    });
    await assert.rejects(f.start({}, direct), /network/);
    assert.equal(f.files.length, 0);
  }
});

test("HLS workers preserve order and cancellation stops queued segments", async () => {
  for (const cancel of [false, true]) {
    const routes = {
      "lesson.m3u8": list("0.ts", "1.ts", "2.ts", "3.ts", "#EXT-X-ENDLIST"),
    };
    const f = fixture(routes);
    let active = 0,
      peak = 0;
    for (let i = 0; i < 4; i++)
      routes[i + ".ts"] = async () => {
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setTimeout(resolve, i === 0 ? 20 : 1));
        if (cancel) f.controller.abort();
        active--;
        return { body: new Uint8Array([0x47, i]) };
      };
    const result = f.start({ threads: 2 });
    if (cancel) {
      await assert.rejects(result, /abort/i);
      assert.equal(f.files.length, 0);
      assert.equal(f.requests.length, 3);
    } else {
      await result;
      assert.deepEqual(
        [...new Uint8Array(await f.files[0].blob.arrayBuffer())],
        [71, 0, 71, 1, 71, 2, 71, 3],
      );
    }
    assert.equal(peak, 2);
  }
});

test("Bilibili uses same-video tracks and does not pair protected or ambiguous media", () => {
  const location = new URL("https://www.bilibili.com/video/BVtest/");
  const player = { currentSrc: "blob:fixture", duration: 120 };
  const window = {};
  const scan = runInNewContext(`(${bilibili})`, { URL, location, window });
  const url = (cid, id) => `https://fixture.bilivideo.com/${cid}-1-${id}.m4s`;
  const resources = [
    [url(1, 30080), ""],
    [url(2, 30280), ""],
  ];
  assert.equal(scan(player, resources).length, 0);
  resources.push([url(1, 30280), ""]);
  assert.equal(scan(player, resources)[0].audio, url(1, 30280));
  resources.push([url(2, 30080), ""]);
  assert.equal(scan(player, resources).length, 0);
  window.__INITIAL_STATE__ = { videoData: { bvid: "BVtest", cid: 1 } };
  window.__playinfo__ = {
    data: {
      dash: {
        video: [
          { baseUrl: url(1, 30064), height: 720 },
          { base_url: url(1, 30080), height: 1080 },
          { baseUrl: "javascript:bad" },
          { baseUrl: url(2, 30080) },
        ],
        audio: [{ baseUrl: url(1, 30280) }],
      },
    },
  };
  const choices = scan(player, resources);
  assert.equal(choices.length, 2);
  assert.equal(choices[0].height, 1080);
  assert.equal(scan({ ...player, mediaKeys: {} }, resources).length, 0);
  window.__playinfo__.data.dash.video[0].contentProtection = {};
  assert.equal(scan(player, resources).length, 0);
  delete window.__playinfo__.data.dash.video[0].contentProtection;
  window.__playinfo__.data.is_drm = true;
  assert.equal(scan(player, resources).length, 0);
});
