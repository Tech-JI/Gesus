import assert from "node:assert/strict";
import { stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { withUiServer } from "../fixtures/ui-server.mjs";

test("concurrent UI suites use their own servers and stop them on failure", async () => {
  await withUiServer(undefined, async (first) => {
    const failure = Error("simulated browser launch failure");
    let second, scratch;
    await assert.rejects(
      withUiServer(undefined, async (url, dir) => {
        second = url;
        scratch = dir;
        await writeFile(join(dir, "test.png"), "fixture");
        assert.notEqual(second, first);
        assert.match(await (await fetch(url)).text(), /id="app"/);
        throw failure;
      }),
      (error) => error === failure,
    );
    await assert.rejects(fetch(second));
    await assert.rejects(stat(scratch), { code: "ENOENT" });
    assert.match(await (await fetch(first)).text(), /id="app"/);
  });
});

test("a custom UI server keeps its URL and the runner cleans up scratch files", async () => {
  const url = "https://fixture.invalid/preview";
  const scratch = await withUiServer(url, async (target, dir) => {
    assert.equal(target, url);
    await writeFile(join(dir, "test.png"), "fixture");
    return dir;
  });
  await assert.rejects(stat(scratch), { code: "ENOENT" });
});
