// All page loads, stalled resources and downloads belong to this loopback server.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, readdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  burstTabs,
  historyFixture,
  until,
  withDesktop,
  withProfile,
} from "./desktop.mjs";

const rounds = Number(process.env.GESUS_STRESS_ROUNDS || 4);
const seconds = Number(process.env.GESUS_STRESS_SECONDS || 0);
assert(Number.isSafeInteger(rounds) && rounds > 0);
assert(Number.isSafeInteger(seconds) && seconds >= 0);
// Distinct halves expose a lost or duplicated chunk across a pause or move.
const split = 128 * 1024;
const payload = Buffer.alloc(2 * split, 0x42).fill(0x41, 0, split);
let finishDownload;
const site = createServer((req, res) => {
  if (req.url === "/pending.png") return;
  if (req.url === "/finish.bin") {
    res.writeHead(200, {
      "Content-Disposition": 'attachment; filename="finished.bin"',
      "Content-Type": "application/octet-stream",
      "Content-Length": payload.length,
    });
    res.write(payload.subarray(0, split));
    finishDownload = () => res.end(payload.subarray(split));
    return;
  }
  if (req.url.startsWith("/slow/")) {
    res.writeHead(200, {
      "Content-Disposition": 'attachment; filename="fixture.bin"',
      "Content-Type": "application/octet-stream",
      "Content-Length": 32 * 1024 * 1024,
    });
    const data = Buffer.alloc(16384);
    const timer = setInterval(() => res.write(data), 50);
    res.on("close", () => clearInterval(timer));
    return;
  }
  res.setHeader("Content-Type", "text/html;charset=utf-8");
  res.end(`<!doctype html><title>Local stress fixture</title><input id="draft">
    <a download href="${req.url === "/finish" ? "/finish.bin" : "/slow/1"}">Save</a>
    ${
      req.url.startsWith("/wait")
        ? `<img src="/pending.png"><script>
      const interval = window.setInterval;
      window.setInterval = (...args) => {
        if (args[1] === 50) document.body.dataset.waiting = "yes";
        return interval(...args);
      };
    </script>`
        : ""
    }`);
});
let origin;
test.before(async () => {
  site.listen(0, "127.0.0.1");
  await once(site, "listening");
  origin = "http://127.0.0.1:" + site.address().port;
});
test.after(() => {
  site.close();
  site.closeAllConnections();
});

async function create(app, path) {
  const url = origin + path;
  const { tab_id } = await app.api("browser.tabs", {
    action: "create",
    url,
    window_id: 1,
  });
  const page = await until(
    () => app.pages().find((p) => p.url() === url),
    path,
  );
  await page.locator("#draft").waitFor();
  return { page, tab_id };
}
async function close(app, tab_id) {
  await app.api("browser.tabs", { action: "close", tab_id });
  await until(
    async () => !(await app.api("state")).tabs.some((t) => t.id === tab_id),
    "tab removal",
  );
}

function browserTest(name, run, settings = {}) {
  test(name, () =>
    withProfile(settings, (dir) => withDesktop(dir, (app) => run(app, dir))),
  );
}
function downloadTest(name, run) {
  browserTest(
    name,
    async (app, dir) => {
      // Let CEF handle downloads instead of Playwright.
      const controls = await app.browser.newBrowserCDPSession();
      try {
        await controls.send("Browser.setDownloadBehavior", {
          behavior: "default",
        });
        await run(app, dir);
      } finally {
        await controls.detach();
      }
    },
    { show_download_notice: false },
  );
}
async function startDownload(app, page, name) {
  await page.locator("a").click();
  return until(
    async () =>
      (await app.api("state")).downloads.find(
        (d) => d.name === name && d.in_progress && d.received > 0 && d.path,
      ),
    name,
  );
}
function waitForRelease(page) {
  return until(
    () => page.isClosed() || page.url() === "about:blank",
    "source document released",
    3500,
  );
}

test("burst creates and closes release live views and bound recently closed history", async () => {
  // Compare long runs without the extra processes and buffers of a debugger.
  const inspect = !seconds || process.env.GESUS_STRESS_CDP !== "0";
  await withProfile({}, (dir) =>
    withDesktop(
      dir,
      async (app) => {
        const { api, pages, shell, pid } = app;
        const deadline = performance.now() + seconds * 1000;
        const metrics = await shell?.context().newCDPSession(shell);
        const linux =
          seconds && process.platform === "linux"
            ? await import("./linux-processes.mjs")
            : undefined;
        const counters = async () => {
          // Compare the same dashboard state, not an intermediate web route.
          const counters = {};
          if (metrics) {
            await shell.locator(".home-content #motion").waitFor();
            await metrics.send("HeapProfiler.collectGarbage");
            const { usedSize } = await metrics.send("Runtime.getHeapUsage");
            Object.assign(
              counters,
              await metrics.send("Memory.getDOMCounters"),
              {
                heapKiB: Math.round(usedSize / 1024),
              },
            );
          }
          if (linux) Object.assign(counters, linux.memoryCounters(pid));
          return counters;
        };
        const start = await counters();
        const initialPages = pages?.().length;
        let n = 0;
        do {
          await burstTabs(api, (i) => origin + "/tab/" + n + "-" + i);
          await until(
            async () =>
              (await api("state")).tabs.length === 1 &&
              (!inspect ||
                (pages().length === initialPages &&
                  !pages().some((p) => p.url().startsWith(origin)))),
            "all burst targets released",
          );
          const after = await api("state");
          assert.equal(after.active, 1);
          assert(after.prefs.history.length <= 1000);
          assert.equal(
            after.recently_closed.length,
            Math.min((n + 1) * 10, 30),
          );
          // Alternate bursts and idle polling during an optional long run.
          if (seconds) await delay(5000);
          if (++n % 50 === 0) console.log("cycles", n, await counters());
        } while (n < rounds || performance.now() < deadline);
        const end = await counters();
        console.log("cycles", n, "before", start, "after", end);
        if (metrics) {
          assert(end.jsEventListeners <= start.jsEventListeners + 20);
          assert(end.documents <= start.documents + 1);
          await metrics.detach();
        }
      },
      { inspect },
    ),
  );
});

test("live transfers preserve form data, restore preserves order, duplicates, flags and active tab", async () => {
  await withProfile({ restore_tabs: true }, async (dir) => {
    const snapshot = (s) =>
      s.tabs
        .filter((t) => t.url.startsWith(origin))
        .map(({ id, url, pinned, muted }) => ({
          url,
          pinned,
          muted,
          active: id === s.active,
        }));
    const expected = await withDesktop(dir, async (app) => {
      const { api } = app;
      const { page, tab_id } = await create(app, "/move");
      await page.locator("#draft").fill("survive transfers");
      await api("browser.tabs", { action: "pin", tab_id });
      await api("browser.tabs", { action: "mute", tab_id });
      for (let i = 0; i < Math.min(rounds, 8); i++) {
        await detachSource(app, tab_id);
        assert.equal(
          await page.locator("#draft").inputValue(),
          "survive transfers",
        );
        await api("browser.tabs", {
          action: "move",
          source_tab_id: tab_id,
          window_id: 1,
        });
        await until(
          async () =>
            (await api("state", { window_id: 1 })).windows.length === 1,
          "merged window",
        );
      }
      assert.equal(
        await page.locator("#draft").inputValue(),
        "survive transfers",
      );
      await api("browser.tabs", { action: "duplicate", tab_id });
      await create(app, "/end");
      await api("browser.tabs", { action: "activate", tab_id });
      return snapshot(await api("state"));
    });
    assert.equal(expected.length, 3);
    for (let i = 0; i < 2; i++) {
      await withDesktop(dir, async ({ api }) => {
        const restored = await api("state");
        assert.deepEqual(snapshot(restored), expected);
        assert.equal(restored.tabs.length, 4);
      });
    }
  });
});

test("large restores keep duplicates and flags aligned over two launches", async () => {
  const count = Math.min(50, rounds * 3);
  const saved = Array.from({ length: count === 50 ? 52 : count }, (_, i) => ({
    url: origin + "/restore/" + Math.floor(i / 2),
    pinned: i % 5 === 0,
    muted: i % 3 === 0,
    active: i === count - 1,
  }));
  const expected = saved
    .slice(0, count)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  await withProfile(
    {
      restore_tabs: true,
      saved_tabs: saved.map((item) => item.url),
      saved_tab_flags: saved.map(({ pinned, muted, active }) => ({
        pinned,
        muted,
        active,
      })),
    },
    async (dir) => {
      for (let launch = 0; launch < 2; launch++) {
        await withDesktop(dir, async ({ api, pages }) => {
          await until(
            () =>
              pages().filter((p) => p.url().startsWith(origin)).length ===
              count,
            "restored web views",
            30000,
          );
          const { tabs, active } = await api("state");
          assert.equal(tabs.length, count + 1);
          assert.deepEqual(
            tabs
              .filter((t) => t.url.startsWith(origin))
              .map(({ url, pinned, muted, id }) => ({
                url,
                pinned,
                muted,
                active: id === active,
              })),
            expected,
          );
        });
      }
    },
  );
});

browserTest(
  "delayed commands from the old window cannot change a transferred tab",
  async (app) => {
    const { api, request } = app;
    const { page, tab_id } = await create(app, "/ownership");
    await page.locator("#draft").fill("unsaved");
    const window_id = await detachSource(app, tab_id);
    const stale = { tab_id, window_id: 1 };
    const replies = [];
    for (const action of ["pin", "mute", "duplicate"])
      replies.push(await request("browser.tabs", { ...stale, action }));
    replies.push(
      await request("browser.navigate", { ...stale, url: origin + "/late" }),
    );
    const target = await api("state", { window_id });
    assert.equal(target.tabs[0].url, origin + "/ownership");
    assert(!target.tabs[0].pinned && !target.tabs[0].muted);
    assert.equal((await api("state", { window_id: 1 })).tabs.length, 1);
    assert.equal(await page.locator("#draft").inputValue(), "unsaved");
    assert(replies.every((r) => r.error));
    await api("browser.tabs", {
      action: "move",
      source_tab_id: tab_id,
      window_id: 1,
    });
    await until(
      async () => (await api("state")).windows.length === 1,
      "source closed",
    );
  },
);

browserTest(
  "closing a page settles only its outstanding DevTools calls",
  async (app) => {
    const { page, tab_id } = await create(app, "/wait-close");
    const other = await create(app, "/wait-other");
    const survivor = app
      .request("browser.wait", { tab_id: other.tab_id })
      .catch((error) => ({ error: error.message }));
    await other.page
      .locator('body[data-waiting="yes"]')
      .waitFor({ state: "attached", timeout: 5000 });
    let reply;
    const job = app.request("browser.wait", { tab_id }).then(
      (v) => {
        reply = v;
      },
      (e) => {
        reply = { disconnected: e.message };
      },
    );
    await page
      .locator('body[data-waiting="yes"]')
      .waitFor({ state: "attached", timeout: 5000 });
    await close(app, tab_id);
    await until(() => reply, "pending call canceled on close", 2500);
    await job;
    assert(reply.error);
    await other.page.evaluate(() => window.stop());
    assert.deepEqual(
      await until(() => survivor, "surviving call finished", 4000),
      { result: { ready: true } },
    );
    assert(
      (await app.api("browser.snapshot", { tab_id: other.tab_id })).result
        .elements.length,
    );
  },
);

async function crashTab(app, page, tab_id) {
  const session = await page.context().newCDPSession(page);
  const crashed = page.waitForEvent("crash", { timeout: 5000 });
  void session.send("Page.crash").catch(() => {});
  await crashed;
  await until(
    async () =>
      (await app.api("state")).tabs.find((t) => t.id === tab_id)?.crashed,
    "renderer termination published",
    3000,
  );
}

browserTest(
  "renderer failure leaves a reloadable tab and a responsive shell",
  async (app) => {
    const { page, tab_id } = await create(app, "/renderer");
    await crashTab(app, page, tab_id);
    const reload = app.shell.locator('#content [data-action="reload"]');
    await reload.click({ timeout: 5000 });
    await until(async () => {
      const tab = (await app.api("state")).tabs.find((t) => t.id === tab_id);
      return tab && !tab.crashed && !tab.loading;
    }, "renderer reload");
    await reload.waitFor({ state: "detached", timeout: 5000 });
    assert(
      (await app.api("browser.snapshot", { tab_id })).result.elements.length,
    );
    await close(app, tab_id);
  },
);

downloadTest(
  "cancel downloads after their source tab closes, then reuse the filename",
  async (app, dir) => {
    const { api } = app;

    for (let i = 0; i < Math.min(rounds, 8); i++) {
      const { page, tab_id } = await create(app, "/download/" + i);
      const row = await startDownload(app, page, "fixture.bin");
      await close(app, tab_id);
      await waitForRelease(page);
      await api("browser.downloads", { action: "cancel", id: row.id });
      await until(
        async () => (await readdir(join(dir, "downloads"))).length === 0,
        "no partial download",
      );
      await until(
        async () =>
          (await api("state")).downloads.some(
            (d) => d.id === row.id && d.canceled && !d.in_progress,
          ),
        "canceled transfer",
        3000,
      );
      await until(() => page.isClosed(), "download target released", 3500);
      await api("browser.downloads", { action: "remove", id: row.id });
    }
  },
);

browserTest(
  "unchanged tabs skip profile writes while a new visit still persists on close",
  async (app, dir) => {
    const { api } = app;
    const file = join(dir, "preferences.json");
    const stamp = async () => {
      const { ino, mtimeNs } = await stat(file, { bigint: true });
      return [ino, mtimeNs];
    };
    const { prefs_revision } = await api("state");
    const saved = await stamp();
    const { tab_id } = await api("browser.tabs", {
      action: "create",
      url: "gc://home",
      background: true,
    });
    await api("browser.tabs", { action: "pin", tab_id });
    await api("browser.tabs", { action: "mute", tab_id });
    await close(app, tab_id);
    assert.deepEqual(await stamp(), saved);
    assert.equal((await api("state", { prefs_revision })).prefs, null);
    const page = await create(app, "/new-visit");
    await until(
      async () =>
        (await api("state")).prefs.history[0]?.title === "Local stress fixture",
      "finished history entry",
    );
    await close(app, page.tab_id);
    const persisted = JSON.parse(await readFile(file, "utf8"));
    assert.equal(persisted.history[0].url, origin + "/new-visit");
    assert.equal(persisted.history[0].title, "Local stress fixture");
    assert.deepEqual(persisted.saved_tabs, []);
  },
  { restore_tabs: false },
);

browserTest(
  "history patches follow visits, late titles and truncation, then reset on deletion",
  async (app) => {
    const { api, shell } = app;
    const old = await api("state");
    const first = await create(app, "/first");
    const second = await create(app, "/second");
    await until(
      async () =>
        (await api("state")).prefs.history[0]?.title === "Local stress fixture",
      "both visits",
    );
    const middle = await api("state");
    await first.page.evaluate(() => (document.title = "Updated first visit"));
    await until(
      async () =>
        (await api("state")).prefs.history[1]?.title === "Updated first visit",
      "late title",
    );
    await close(app, first.tab_id);
    await close(app, second.tab_id);
    const latest = await api("state");
    const poll = ({ prefs_revision }) =>
      api("state", { prefs_revision, history_patch: true });
    for (const snapshot of [old, middle]) {
      const update = await poll(snapshot);
      const bytes = (data) => Buffer.byteLength(JSON.stringify(data));
      console.log("history bytes", bytes(latest), bytes(update));
      assert(bytes(update) < bytes(latest) / 10);
      assert.equal(update.prefs, null);
      const { entries, skip, length } = update.history_patch;
      assert.equal(entries.length, 2);
      assert.equal(length, 1000);
      assert.deepEqual(
        [...entries, ...snapshot.prefs.history.slice(skip)].slice(0, length),
        latest.prefs.history,
      );
    }
    // Exercise the actual shell consumer, including changes between polls.
    await api("browser.navigate", { tab_id: 1, url: "gc://history" });
    const visits = shell.locator(".link-entry");
    await visits.nth(1).filter({ hasText: "Updated first visit" }).waitFor();
    assert.equal(await visits.count(), 1000);
    assert.match(await visits.last().innerText(), /Synthetic course title 997/);
    await api("browser.history", { action: "clear" });
    const cleared = await poll(old);
    assert.deepEqual(cleared.prefs.history, []);
    assert(!cleared.history_patch);
    await visits.first().waitFor({ state: "detached" });
  },
  { history: historyFixture(1000) },
);

browserTest(
  "state polling can reuse preferences until a change, including title-only history changes",
  async (app) => {
    const { api } = app;
    const initial = await api("state");
    const poll = (prefs_revision) => api("state", { prefs_revision });
    assert.equal((await poll(initial.prefs_revision)).prefs, null);
    await api("preferences.patch", { notes: "first edit" });
    const edited = await poll(initial.prefs_revision);
    assert.equal(edited.prefs.notes, "first edit");
    const { page } = await create(app, "/history");
    const visited = await until(async () => {
      const s = await poll(edited.prefs_revision);
      return s.prefs?.history[0]?.title === "Local stress fixture" && s;
    }, "history committed");
    await page.evaluate(() => (document.title = "Second title"));
    await until(
      async () =>
        (await poll(visited.prefs_revision)).prefs?.history[0]?.title ===
        "Second title",
      "history title updated",
    );
    const current = await api("state");
    assert.equal((await poll(current.prefs_revision)).prefs, null);
    await api("browser.history", { action: "clear" });
    assert.deepEqual((await poll(current.prefs_revision)).prefs.history, []);
  },
);

browserTest(
  "a failed shell renderer can be reopened without losing the live tab",
  async (app) => {
    const { shell, api } = app;
    const { page, tab_id } = await create(app, "/survivor");
    await page.locator("#draft").fill("preserve");
    const session = await shell.context().newCDPSession(shell);
    let original = await shell.evaluate(() => performance.timeOrigin);
    for (let attempt = 0; attempt < 2; attempt++) {
      const crash =
        attempt === 0
          ? shell.waitForEvent("crash", { timeout: 5000 })
          : undefined;
      void session.send("Page.crash").catch(() => {});
      await crash;
      // The Playwright Page remains marked as crashed. Check the new document
      // over the original target's CDP session.
      original = await until(
        async () => {
          const result = await session
            .send("Runtime.evaluate", {
              expression:
                'document.querySelector("#address") && performance.timeOrigin',
              returnByValue: true,
            })
            .catch(() => null);
          const time = result?.result?.value;
          return time && time !== original && time;
        },
        "shell renderer restored after crash " + (attempt + 1),
        8000,
      );
      assert.equal((await api("state")).active, tab_id);
    }
    assert.equal(await page.locator("#draft").inputValue(), "preserve");
    await close(app, tab_id);
  },
);

async function detachSource(app, tab_id) {
  const { window_id } = await app.api("browser.tabs", {
    action: "detach",
    tab_id,
  });
  await until(
    async () => (await app.api("state", { window_id })).active === tab_id,
    "source moved",
  );
  return window_id;
}

async function checkDownloadedBytes(dir) {
  const saved = await readFile(join(dir, "downloads", "finished.bin"));
  assert(saved.equals(payload), "downloaded bytes differ from the fixture");
}

for (const closing of ["tab", "window", "view"])
  downloadTest(
    `a closed source ${closing} cannot leave a completed download pending`,
    async (app, dir) => {
      const { page, tab_id } = await create(app, "/finish");
      const row = await startDownload(app, page, "finished.bin");
      if (closing === "window") {
        const window_id = await detachSource(app, tab_id);
        await app.api("window.close", { window_id });
        await until(
          async () =>
            (await app.api("state", { window_id: 1 })).windows.length === 1,
          "source window closed",
        );
      } else if (closing === "view") {
        // Entering the extensions manager replaces a live page with a
        // permanent BrowserView, while keeping the tab and its ID.
        await app.api("browser.navigate", {
          window_id: 1,
          tab_id,
          url: "chrome://extensions/",
        });
        await until(async () => {
          const state = await app.api("state");
          return state.tabs.some(
            (t) => t.id === tab_id && t.url.startsWith("chrome://extensions/"),
          );
        }, "manager attached in the source tab");
      } else await close(app, tab_id);
      await waitForRelease(page);
      finishDownload();
      await until(
        async () =>
          (await readdir(join(dir, "downloads"))).includes("finished.bin"),
        "file finished",
        3000,
      );
      await until(
        async () =>
          (await app.api("state")).downloads.find(
            (d) =>
              d.id === row.id &&
              d.complete &&
              !d.in_progress &&
              d.received === d.total,
          ),
        "download completion",
        3500,
      );
      await until(() => page.isClosed(), "download target closed");
      await checkDownloadedBytes(dir);
      if (closing === "view") {
        assert.equal((await app.api("state")).active, tab_id);
        await close(app, tab_id);
      }
    },
  );

// Increase the number of scenarios for longer runs.
const pairCases = ["tab close"];
if (rounds >= 8)
  pairCases.push(
    "automatic window close",
    "move last tab",
    "renderer crash",
    "pause before close",
  );
for (const scenario of pairCases)
  downloadTest(
    `two downloads retain controls until both settle (${scenario})`,
    (app, dir) => exercisePair(app, dir, scenario),
  );

async function closePairSource(app, tab_id, page, scenario) {
  if (scenario === "renderer crash") await crashTab(app, page, tab_id);
  if (scenario !== "automatic window close" && scenario !== "move last tab")
    return close(app, tab_id);

  const window_id = await detachSource(app, tab_id);
  const local = (params) => app.api("browser.tabs", { window_id, ...params });
  // Either close the only tab or move a remaining tab out of the window
  // while the hidden download view is still attached to it.
  let remaining;
  if (scenario === "move last tab")
    remaining = await local({
      action: "create",
      url: "gc://home",
      background: true,
    });
  await local({ action: "close", tab_id });
  if (remaining) {
    await until(
      async () =>
        (await app.api("state", { window_id })).active === remaining.tab_id,
      "source tab removed",
    );
    await app.api("browser.tabs", {
      action: "move",
      window_id: 1,
      source_tab_id: remaining.tab_id,
    });
  }
  await until(
    async () => (await app.api("state", { window_id: 1 })).windows.length === 1,
    "empty window closed",
  );
}

async function exercisePair(app, dir, scenario) {
  const { page, tab_id } = await create(app, "/pair");
  const first = await startDownload(app, page, "fixture.bin");
  await page.locator("a").evaluate((el) => (el.href = "/finish.bin"));
  const second = await startDownload(app, page, "finished.bin");
  const command = (id, action) => app.api("browser.downloads", { action, id });
  const check = (id, predicate, label) =>
    until(
      async () =>
        (await app.api("state")).downloads.some(
          (d) => d.id === id && predicate(d),
        ),
      label,
      3500,
    );
  const pause = async () => {
    await command(second.id, "pause");
    await check(second.id, (d) => d.paused, "second download paused");
  };
  if (scenario === "pause before close") await pause();
  await closePairSource(app, tab_id, page, scenario);
  await waitForRelease(page);
  await command(first.id, "cancel");
  await check(first.id, (d) => d.canceled, "first download canceled");
  if (scenario === "pause before close")
    await check(second.id, (d) => d.paused, "source close preserved pause");
  else await pause();
  await command(second.id, "resume");
  await check(
    second.id,
    (d) => !d.paused && d.in_progress,
    "second download resumed",
  );
  finishDownload();
  await check(second.id, (d) => d.complete, "second download completed");
  await until(() => page.isClosed(), "last download target closed");
  assert.deepEqual(await readdir(join(dir, "downloads")), ["finished.bin"]);
  await checkDownloadedBytes(dir);
}

browserTest(
  "a crashed popup is dismissed and can be opened again",
  async (app) => {
    const open = async () => {
      await app.api("ui.popup.open", {
        kind: "downloads",
        width: 380,
        height: 400,
        window_id: 1,
      });
      const panel = await until(
        () =>
          app
            .pages()
            .find(
              (p) =>
                new URL(p.url() || "about:blank").searchParams.get(
                  "surface",
                ) === "downloads",
            ),
        "download popup",
      );
      await panel
        .locator("#download-list")
        .waitFor({ state: "attached", timeout: 6000 });
      return panel;
    };
    const panel = await open();
    const session = await until(
      () => panel.context().newCDPSession(panel),
      "popup CDP",
      5000,
    );
    const crash = panel.waitForEvent("crash", { timeout: 5000 });
    void session.send("Page.crash").catch(() => {});
    await crash;
    await until(() => panel.isClosed(), "dead popup closed", 3500);
    const next = await open();
    assert.notEqual(panel, next);
    await app.api("ui.popup.close", { kind: "downloads", window_id: 1 });
    await until(() => next.isClosed(), "replacement popup closed");
  },
);
