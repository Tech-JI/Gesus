import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(
  new URL("../../crates/desktop/src/addons/hls.js", import.meta.url),
  "utf8",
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
    const data = typeof route === "function" ? route(options) : { body: route };
    const response = new Response(data.body, {
      status: data.status ?? 200,
      headers: data.headers,
    });
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
  const merge = runInNewContext(`(${source})`, {
    fetch,
    URL,
    Blob,
    AbortSignal,
  });
  return {
    start: () =>
      merge(root + "lesson.m3u8", {
        signal: controller.signal,
        save: (blob, name) => files.push({ blob, name }),
        update: (done, total) => steps.push([done, total]),
      }),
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
