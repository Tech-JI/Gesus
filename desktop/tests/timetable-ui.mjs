import { defaults, sizeWidget } from "../src/model.ts";
import assert from "node:assert/strict";
import { join } from "node:path";

export async function timetableUI(browser, url, dir) {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 910 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(5000);
  await page.clock.install({ time: new Date("2026-12-24T04:00:00Z") });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const prefs = defaults();
  prefs.campus_consent = true;
  const state = {
    prefs,
    native: true,
    version: "0.0.0-dev",
    tabs: [{ id: 1, url: "gc://home", revision: 1, title: "Home" }],
    active: 1,
    auth: { status: "saved", cookie_count: 1 },
    events: [],
    downloads: [],
  };
  const classes = [
    ["高等数学", "东中院 201", "MATH1560J", [1, 4, 5]],
    ["工程力学", "东上院 302", "ME2110J", [2, 4]],
    ["大学物理", "上院 105", "PHYS2400J", [1, 3, 4]],
    ["电路分析", "电院 3-101", "ECE2150J", [3, 4, 5]],
    ["学术写作", "东下院 208", "ENGR1000J", [1, 4]],
    ["工程导论", "龙宾楼 200", "ENGR1010J", [2, 4]],
  ].flatMap(([title, room, code, days], i) =>
    days.map((day) => ({
      title,
      room,
      code,
      day,
      period: i === 5 ? "11-13" : i * 2 + 1 + "-" + (i * 2 + 2),
      weeks: "1-16周",
      teacher: "王老师",
    })),
  );
  let reads = 0;
  await page.addInitScript(
    () =>
      (window.__GC_BOOT__ = { endpoint: location.origin, token: "fixture" }),
  );
  await page.route("**/api", (route) => {
    const { method, params } = route.request().postDataJSON();
    if (method === "preferences.patch") Object.assign(prefs, params);
    if (method === "campus.query" && params.service === "schedule") {
      reads++;
      return route.fulfill({ json: { result: { classes } } });
    }
    return route.fulfill({
      json: method === "state" ? state : { ok: true, prefs },
    });
  });
  const widget = page.locator('[data-widget="schedule"]');
  const action = (cmd) => widget.locator(`.tt-tools [data-study="${cmd}"]`);
  const rows = widget.locator(".tt-row");
  const shot = (name) =>
    widget.screenshot({ path: join(dir, "timetable-" + name + ".png") });
  async function checkLayout(label) {
    const clipped = await widget.evaluate((el) => {
      const check = [
        ".tt-tools",
        ".tt-tools button",
        ".tt-strip",
        ".study-list",
        ".tt-row",
        ".tt-subject b",
        ".tt-room",
        ".tt-block b",
        ".tt-block small",
      ];
      return [...el.querySelectorAll(check.join(","))]
        .filter(
          (n) =>
            n.scrollWidth > n.clientWidth + 1 ||
            n.scrollHeight > n.clientHeight + 1,
        )
        .map((n) => [
          n.className,
          n.innerText.slice(0, 24),
          n.clientWidth,
          n.scrollWidth,
          n.clientHeight,
          n.scrollHeight,
        ]);
    });
    assert.deepEqual(clipped, [], label + JSON.stringify(clipped));
  }
  try {
    for (const [name, width, height, lang, theme] of [
      ["compact", 1, 5, "zh-CN", "light"],
      ["wide", 2, 5, "zh-CN", "light"],
      ["dark", 1, 4, "en-US", "dark"],
    ]) {
      prefs.widgets = [sizeWidget({ id: "schedule", width, height })];
      prefs.language = lang;
      prefs.theme = theme;
      await page.goto(url);
      await rows.nth(5).waitFor();
      await page.evaluate(() => document.fonts.ready);
      const before = reads;
      await shot(name + "-day");
      await checkLayout(name + " day");
      assert.equal(await rows.count(), 6);
      assert.match(await rows.first().innerText(), /08:00/);
      assert.match(await rows.last().innerText(), /18:00/);
      assert.equal(
        await widget.locator("[data-atlas],[data-study=log]").count(),
        0,
      );
      await action("week").click();
      await widget.locator(".tt-grid").waitFor();
      await shot(name + "-week");
      await checkLayout(name + " week");
      assert.equal(await widget.locator(".tt-block").count(), classes.length);
      assert.equal(await page.locator("dialog[open]").count(), 0);
      await widget.locator(".tt-block").first().click();
      assert.equal(await rows.count(), 3);
      await widget.locator('[data-day="4"]').click();
      await rows.nth(5).click();
      const dialog = page.locator("dialog[open]");
      assert.match(await dialog.locator(".tt-target").innerText(), /ENGR1010J/);
      assert.doesNotMatch(await dialog.innerText(), /Atlas/i);
      await page.keyboard.press("Escape");
      await action("previous").click();
      await widget
        .locator('[data-day="4"]')
        .filter({ hasText: "17" })
        .waitFor();
      await action("today").click();
      await widget.locator('[data-day="4"][aria-current="date"]').waitFor();
      assert.equal(reads, before);
    }
    await page.setViewportSize({ width: 870, height: 740 });
    await checkLayout("narrow day");
    await action("week").click();
    await checkLayout("narrow week");
    await action("day").click();
    await page.setViewportSize({ width: 1360, height: 910 });
    const persist = page.waitForResponse((response) => {
      if (
        !response.url().endsWith("/api") ||
        response.request().method() !== "POST"
      )
        return false;
      const { method, params } = response.request().postDataJSON();
      return (
        method === "preferences.patch" && params.schedule_week_view === true
      );
    });
    await action("week").click();
    await persist;
    await page.reload();
    await widget.locator(".tt-grid").waitFor();
    assert.equal(await action("week").getAttribute("aria-pressed"), "true");
    // Unscheduled and conflicting classes must remain accessible from the grid.
    classes.push(
      {
        ...classes[0],
        day: 4,
        title: "<长课程名> — 工程实践与计算机辅助设计",
        period: "2-3",
        weeks: "15",
      },
      { ...classes[0], day: 6, title: "待排实验", period: "待定" },
    );
    await page.reload();
    const clash = widget.locator('[data-tone="clash"]');
    assert.match(await clash.getAttribute("title"), /工程实践/);
    await clash.click();
    await rows.nth(6).waitFor();
    assert.equal(await widget.locator(".tt-row strong").count(), 3);
    await action("week").click();
    await widget.locator(".tt-note button").click();
    assert.match(await rows.innerText(), /待排实验/);
    await widget.locator('[data-day="4"]').click();
    await rows.last().scrollIntoViewIfNeeded();
    await widget.locator('[data-day="7"]').click();
    assert.equal(await rows.count(), 0);
    await widget.locator(".campus-state").waitFor();
    await widget.locator('[data-day="4"]').click();
    assert.equal(
      await widget.locator(".study-list").evaluate((el) => el.scrollTop),
      0,
    );
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
