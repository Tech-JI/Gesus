// Linux CEF benchmark. Each trial gets the same disposable, offline profile.
import assert from "node:assert/strict";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { historyFixture, until, withDesktop, withProfile } from "./desktop.mjs";
import { canvasFixture } from "../fixtures/canvas.mjs";
import { normalizeCanvas } from "../../src/canvas-data.ts";
import { addDays, shanghaiDay } from "../../src/calendar.ts";

assert.equal(process.platform, "linux", "Process metrics need Linux /proc");
const { sample, ticks } = await import("./linux-processes.mjs");
const { values } = parseArgs({
  options: {
    baseline: { type: "string" },
    runs: { type: "string", default: "5" },
    seconds: { type: "string", default: "10" },
    history: { type: "string", default: "1000" },
    canvas: { type: "string", default: "0" },
    motion: { type: "boolean", default: false },
    tabs: { type: "string", default: "0" },
  },
});
const runs = Number(values.runs),
  seconds = Number(values.seconds),
  entries = Number(values.history),
  tabs = Number(values.tabs),
  assignments = Number(values.canvas);
assert(Number.isSafeInteger(runs) && runs > 0);
assert(Number.isSafeInteger(seconds) && seconds > 0);
assert(Number.isSafeInteger(tabs) && tabs >= 0);
assert(Number.isSafeInteger(entries) && entries >= 0 && entries <= 1000);
assert(
  Number.isSafeInteger(assignments) && assignments >= 0 && assignments <= 1800,
);

const history = historyFixture(entries);
let cache;
if (assignments) {
  const today = shanghaiDay();
  // Exercise both upcoming deadlines and completed work across a semester.
  const offsets = Array.from({ length: assignments }, (_, i) => {
    const day = Math.floor(i / 2) % 60;
    return i % 2 ? -day - 1 : day;
  });
  const source = canvasFixture(
    undefined,
    offsets.map((day) => addDays(today, day)),
  );
  source.range = { start: addDays(today, -60), end: addDays(today, 60) };
  source.planner.forEach((task, i) => {
    task.submissions.graded = offsets[i] < 0;
  });
  delete source.feed_url;
  const data = normalizeCanvas(source, today);
  assert.equal(
    data.assignments.filter((t) => t.done).length,
    Math.floor(assignments / 2),
  );
  data.normalized_at = 0;
  cache = JSON.stringify({ source, data });
}
const round = (n) => Math.round(n * 100) / 100;
// Isolate the cost of changing only the tab strip, without loading a website
// or changing history. Gesus saves preferences by replacing the file.
async function measureTabs(api, profile) {
  const file = join(profile, "preferences.json");
  let previous = await stat(file, { bigint: true });
  let replacements = 0,
    bytes = 0;
  async function change(params) {
    const result = await api("browser.tabs", { window_id: 1, ...params });
    const current = await stat(file, { bigint: true });
    if (current.ino !== previous.ino || current.mtimeNs !== previous.mtimeNs) {
      replacements++;
      bytes += Number(current.size);
    }
    previous = current;
    return result;
  }
  const start = performance.now();
  for (let i = 0; i < tabs; i++) {
    const { tab_id } = await change({
      action: "create",
      url: "gc://home",
      background: true,
    });
    await change({ action: "close", tab_id });
  }
  const tabMs = round(performance.now() - start);
  assert.equal((await api("state")).tabs.length, 1);
  return { tabMs, profileReplacements: replacements, profileBytes: bytes };
}

async function measure({ shell, pid, started, api }, profile) {
  const button = shell.locator("#motion");
  const before = await button.getAttribute("aria-label");
  await button.click();
  assert.notEqual(await button.getAttribute("aria-label"), before);
  const interactiveMs = performance.now() - started;
  const interactiveMark = await shell.evaluate(() => performance.now());
  const expected = values.motion ? "Pause particles" : "Play particles";
  if (before === expected) await button.click();
  assert.equal(await button.getAttribute("aria-label"), expected);
  await shell.evaluate(() => document.fonts.ready);
  await shell.waitForFunction(
    () => performance.getEntriesByName("first-contentful-paint").length,
  );
  const startupMs =
    (await shell.evaluate(
      () =>
        performance.timeOrigin +
        performance.getEntriesByName("first-contentful-paint")[0].startTime,
    )) -
    (performance.timeOrigin + started);
  assert(startupMs > 0);
  let calendarReadyMs;
  if (assignments) {
    // The disposable cache is atomically replaced on worker completion. Asking
    // the bridge for a full state repeatedly would compete with the shell.
    const normalized = await until(async () => {
      const { data } = JSON.parse(
        await readFile(join(profile, "canvas-cache.json"), "utf8"),
      );
      if (!data.normalized_at) return false;
      assert.equal(data.assignments.length, assignments);
      assert.equal(
        data.assignments.filter((t) => t.done).length,
        Math.floor(assignments / 2),
      );
      return data.normalized_at;
    }, "Canvas worker finished normalizing the offline fixture");
    calendarReadyMs = round(normalized - (performance.timeOrigin + started));
    assert(calendarReadyMs > 0);
  }
  await delay(1000);
  const initial = await shell.evaluate((mark) => {
    performance.setResourceTimingBufferSize(10000);
    const entries = performance.getEntriesByType("resource");
    performance.clearResourceTimings();
    return entries.filter((e) => e.startTime <= mark).length + 1; // include navigation
  }, interactiveMark);
  const start = sample(pid);
  await delay(seconds * 1000);
  const end = sample(pid);
  const idle = await shell.evaluate(() => {
    const all = performance.getEntriesByType("resource");
    const api = all.filter((r) => new URL(r.name).pathname === "/api");
    return {
      requests: all.length,
      apiRequests: api.length,
      apiBytes: api.reduce((n, r) => n + r.encodedBodySize, 0),
    };
  });
  assert.equal(
    (await api("state")).prefs.history.length,
    entries,
    "profile history size",
  );
  assert(idle.apiRequests && idle.apiBytes, "Expected shell polling traffic");
  let elapsed = 0;
  for (const [id, time] of end.cpu) elapsed += time - (start.cpu.get(id) || 0);
  return {
    startupMs: round(startupMs),
    interactiveMs: round(interactiveMs),
    ...(assignments ? { calendarReadyMs } : {}),
    rssMiB: round(end.rss / 2 ** 20),
    browserRssMiB: round(end.browserRss / 2 ** 20),
    processes: end.cpu.size,
    cpuPercent: round((100000 * elapsed) / ticks / (end.time - start.time)),
    startupRequests: initial,
    ...idle,
    bytesPerApi: round(idle.apiBytes / idle.apiRequests),
    ...(tabs ? await measureTabs(api, profile) : {}),
  };
}

const trials = [],
  baseline = [];
async function trial(group, i) {
  const before = group === baseline;
  const sample = await withProfile(
    { history, campus_consent: !!cache, canvas_auto_sync: false },
    async (dir) => {
      if (cache)
        await writeFile(join(dir, "canvas-cache.json"), cache, { mode: 0o600 });
      return withDesktop(dir, (app) => measure(app, dir), {
        binary: before ? values.baseline : undefined,
      });
    },
  );
  console.error(before ? "baseline" : "current", i + 1, JSON.stringify(sample));
  group.push(sample);
}
// Alternate order to reduce bias from filesystem warming or competing workloads.
for (let i = 0; i < runs; i++) {
  if (values.baseline && i % 2 === 0) await trial(baseline, i);
  await trial(trials, i);
  if (values.baseline && i % 2 !== 0) await trial(baseline, i);
}
function median(group, pairedWith) {
  return Object.fromEntries(
    Object.keys(group[0]).map((key) => {
      const sorted = group
        .map((row, i) => row[key] - (pairedWith?.[i][key] ?? 0))
        .sort((a, b) => a - b);
      return [
        key,
        round(
          (sorted[Math.floor((runs - 1) / 2)] + sorted[Math.floor(runs / 2)]) /
            2,
        ),
      ];
    }),
  );
}
console.log(
  JSON.stringify(
    {
      runs,
      seconds,
      history: entries,
      canvas: assignments,
      motion: values.motion,
      tabs,
      median: median(trials),
      trials,
      baseline: values.baseline
        ? { median: median(baseline), trials: baseline }
        : undefined,
      pairedMedianDelta: values.baseline ? median(trials, baseline) : undefined,
    },
    null,
    2,
  ),
);
