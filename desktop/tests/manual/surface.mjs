import assert from "node:assert/strict";
import { defaults } from "../../src/model.ts";

// Hold the first poll open while a newer download action completes. A virtual
// clock makes overlap and teardown deterministic, even on a busy CI runner.
export async function surfaceUI(browser, url) {
  const page = await browser.newPage({ colorScheme: "light" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  const start = new Date("2026-12-24T04:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(+start + 1000));
  await page.addInitScript(
    (prefs) => {
      window.__GC_BOOT__ = { endpoint: location.origin, token: "fixture" };
      const transfer = {
        id: "1",
        name: "fixture.pdf",
        received: 1,
        total: 10,
        in_progress: true,
      };
      const current = {
        prefs,
        prefs_revision: 7,
        active: 1,
        native: true,
        tabs: [{ id: 1, url: "https://example.invalid/" }],
        downloads: [transfer],
        find: { active: 1, count: 3 },
      };
      const probe = (window.probe = { reads: [], channels: 0, checks: 0 });
      window.BroadcastChannel = class extends BroadcastChannel {
        constructor(name) {
          super(name);
          probe.channels++;
        }
        close() {
          super.close();
          probe.channels--;
        }
      };
      const fetch = window.fetch;
      window.fetch = async (url, options) => {
        if (url !== location.origin + "/api") return fetch(url, options);
        const { method, params } = JSON.parse(options.body);
        if (
          method === "ui.extensions.permissions" ||
          method === "ui.addons.status"
        ) {
          probe.checks++;
          return Response.json({ items: [], result: {} });
        }
        if (method === "browser.downloads")
          transfer.paused = params.action === "pause";
        if (method !== "state") return Response.json({ ok: true });
        const snapshot = structuredClone(current);
        probe.reads.push(params.prefs_revision);
        if (params.prefs_revision === current.prefs_revision)
          snapshot.prefs = null;
        if (probe.reads.length === 2)
          await new Promise((resolve, reject) => {
            probe.release = resolve;
            options.signal?.addEventListener(
              "abort",
              () => reject(options.signal.reason),
              { once: true },
            );
          });
        return Response.json(snapshot);
      };
    },
    { ...defaults(), theme: "system", campus_consent: false },
  );
  try {
    await page.goto(url + "/?surface=downloads");
    const pause = page.locator("[data-download=pause]");
    await pause.waitFor();
    await page.clock.runFor(1800);
    const overlap = await page.evaluate(() => window.probe.reads.length);
    await pause.dispatchEvent("click");
    const resume = page.locator("[data-download=resume]");
    await resume.waitFor();
    await page.evaluate(() => window.probe.release());
    await page.clock.runFor(50);
    const paused = await resume.count();
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pagehide")),
    );
    await page.clock.runFor(1500);
    await page.emulateMedia({ colorScheme: "dark" });
    const result = await page.evaluate(() => ({
      total: window.probe.reads.length,
      channels: window.probe.channels,
      theme: document.documentElement.dataset.theme,
      revisions: window.probe.reads.slice(1),
    }));
    assert.deepEqual(
      { overlap, paused, ...result },
      {
        overlap: 2,
        paused: 1,
        channels: 0,
        theme: "light",
        revisions: [7, 7],
        total: 3,
      },
    );
    await page.goto(url + "/?surface=find");
    await page.locator("#find-count").waitFor({ state: "attached" });
    await page.clock.runFor(500);
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide"));
      window.probe.release();
    });
    await page.clock.runFor(1500);
    assert.equal(await page.evaluate(() => window.probe.reads.length), 2);
    assert.equal(await page.evaluate(() => window.probe.channels), 0);
    await page.goto(url + "/?surface=find");
    await page.locator("#find-count").waitFor({ state: "attached" });
    await page.clock.runFor(26_100);
    assert.equal(
      await page.evaluate(() => window.probe.reads.length),
      3,
      "a stalled request times out and polling resumes without overlap",
    );
    await page.goto(url + "/?surface=address");
    await page.locator("#address-results").waitFor({ state: "attached" });
    assert.equal(
      await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pagehide"));
        return window.probe.channels;
      }),
      0,
    );
    await page.goto(url);
    await page.locator("#account-button").waitFor();
    const notice = (detail) =>
      page.evaluate(
        (detail) =>
          window.dispatchEvent(new CustomEvent("gesus:notice", { detail })),
        detail,
      );
    await notice("first");
    await page.clock.runFor(3000);
    await notice("second");
    await page.clock.runFor(600);
    assert.equal(await page.locator("#toast.show").textContent(), "second");
    await page.clock.runFor(3000);
    assert.equal(await page.locator("#toast.show").count(), 0);
    async function stopChecks() {
      await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pagehide"));
        window.dispatchEvent(new Event("gesus:extensions-changed"));
      });
      await page.clock.runFor(61_000);
      return page.evaluate(() => window.probe.checks);
    }
    const shell = await stopChecks();
    await page.goto(url + "/?surface=extensions");
    await page.locator(".extension-list [data-addon]").first().waitFor();
    assert.deepEqual([shell, await stopChecks()], [1, 1]);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
