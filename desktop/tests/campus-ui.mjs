// Exercise the embedded UI contract without using a personal profile or campus network.
import { defaults, sizeWidget } from "../src/model.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
export async function campusPage(browser, url, timezoneId) {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 1170 },
    reducedMotion: "reduce",
    timezoneId,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install({ time: new Date("2026-12-24T04:00:00Z") });
  page.setDefaultTimeout(5500);
  const prefs = defaults();
  prefs.campus_consent = true;
  prefs.course_drafts = [
    {
      id: "old",
      title: "Old draft",
      term: "2026-3",
      period: "7-8",
      day: 4,
      weeks: "1-18",
    },
  ];
  prefs.widgets = prefs.widgets.map(sizeWidget);
  prefs.todos = [
    { id: "a", text: "Library", done: false },
    { id: "b", text: "Studio", done: true },
  ];
  const course = {
    title: "Engineering Design",
    code: "ENGR 101",
    credits: "4",
  };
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
  const calls = {};
  const replies = new Map();
  const settings = { dining: false };
  const halls = [17, 34, 26, 43, 22, 16, 27, 18].map((rate, i) => ({
    rate,
    id: (i + 1) * 100,
    isOpen: 1,
  }));
  const yesterday = [
    6, 7, 9, 13, 12, 14, 16, 14, 15, 17, 21, 22, 24, 30, 34, 37, 33, 29, 30, 27,
    26, 23, 18, 17, 13, 12, 14, 11, 8, 6,
  ].map((rate, i) => ({
    rate,
    time:
      "2026-12-23 " +
      (11 + Math.floor(i / 15)) +
      ":" +
      String((i * 4) % 60).padStart(2, "0"),
  }));
  await page.addInitScript(() => {
    window.__GC_BOOT__ = { endpoint: location.origin, token: "fixture" };
  });
  const origin = new URL(url).origin;
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  await page.route(origin + "/api", async (route) => {
    const { dining } = settings;
    const { method, params: p } = route.request().postDataJSON();
    let json = { ok: true };
    if (method === "campus.query" || method === "dining.query") {
      const service = p.service || "dining-" + (p.id || "all");
      calls[service] = (calls[service] || 0) + 1;
    }
    if (method === "state") json = state;
    if (method === "preferences.patch") {
      Object.assign(prefs, p);
      json = { prefs };
    }
    if (method === "dining.query") {
      json = {
        checked: Date.parse(
          dining ? "2026-12-24T04:00:00Z" : "2026-12-23T19:00:00Z",
        ),
        result: p.id
          ? {
              scheduleStatus: dining ? 1 : 0,
              scheduleDesc: dining ? "Lunch" : "Non-Dining Hours",
              subs: [
                { name: "1F", isOpen: 1, yesterday, latest: { rate: 22 } },
              ],
            }
          : halls.map((h) => ({ ...h, rate: dining ? h.rate : 0 })),
      };
    }
    if (method === "campus.query") {
      const schedule = {
        classes: [1, 2, 4, 4, 5].map((day, i) => ({
          ...course,
          day,
          period: i === 3 ? "5-6" : "3-4",
          weeks: "1-16周",
          room: "A" + (101 + i),
          ...(i === 4 ? { title: "Calculus", code: "MATH1560J" } : {}),
          ...(i === 3 ? { title: "Linear Algebra", code: "MATH 102" } : {}),
        })),
      };
      json = {
        result: {
          schedule,
          activities: {
            items: [
              "机器人设计工作坊",
              "周末室内乐",
              "校园摄影展",
              "绿色校园志愿活动",
            ].map((name, i) => ({
              name,
              id: i + 1,
              sponsor: "学生社团",
              place: "闵行校区",
              time: ["2026-12-27 14:00:00", "2026-12-27 16:00:00"],
              window: ["2026-12-19 12:00:00", "2026-12-26 12:00:00"],
              capacity: 60,
              taken: 20 + i * 9,
            })),
          },
          second_class: {
            hours: 36,
            count: 3,
            sections: {
              lectures: 5,
              culture: 2,
              practice: 1,
              volunteer: 3,
              scholarships: 1,
              awards: 0,
            },
            records: ["社区志愿", "科创实践", "劳动教育"].map(
              (category, i) => ({
                category,
                hours: 18 - 6 * i,
                date: "2026-11-01",
                title: ["社区服务", "创意工坊", "校园园艺"][i],
              }),
            ),
          },
          registration: {
            windows: [
              { title: "Spring round", start: "December", end: "January" },
            ],
            courses: [{ ...course, term: "Fall" }],
          },
          mydegree: {
            groups: [
              {
                name: "Engineering Foundation",
                required: 12,
                counted: 6,
                sufficient: false,
                issues: [
                  "Only 1 out of at least 2 courses have been chosen among PHYS 1, PHYS 2.",
                ],
                courses: [{ ...course, grade: "A" }],
              },
              {
                name: "Electives",
                required: 0,
                counted: 0,
                sufficient: false,
                issues: [],
                courses: [],
              },
              {
                name: "Not For Credit",
                required: null,
                counted: 0,
                sufficient: true,
                issues: [],
                courses: [],
              },
            ],
          },
          catalog: { total: 1, courses: [course] },
          degree: {
            grades: [{ ...course, grade: "A" }],
            plan: {
              required: 16,
              groups: [
                {
                  name: "Foundation",
                  required: 8,
                  courses: [
                    course,
                    {
                      ...course,
                      title: "Physics",
                      code: "PHY 1",
                      type: "Elective",
                    },
                  ],
                },
              ],
            },
          },
        }[p.service],
      };
    }
    const reply = replies.get(
      method === "dining.query"
        ? "dining-" + (p.id || "all")
        : p.service || method,
    );
    if (reply) return reply(route, p, json);
    await route.fulfill({ json });
  });
  return { page, prefs, state, calls, replies, settings, errors };
}

export async function campusUI(browser, url, dir) {
  const { page, prefs, calls, replies, settings, errors } = await campusPage(
    browser,
    url,
  );
  try {
    await page.goto(url);
    await page.locator(".meal-plot").waitFor();
    await page.locator(".study-list .tt-row").first().waitFor();
    assert.match(
      await page.locator(".meal-meta strong").innerText(),
      /非用餐时段/,
    );
    assert(!/0%/.test(await page.locator(".meal-halls").innerText()));
    await page.locator('[data-meal="200"]').click();
    await page.locator('[data-meal="200"][aria-pressed=true]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(dir, "campus-night.png") });
    await page.locator('[data-meal="100"]').click();
    await page.locator('[data-meal="200"]').click();
    assert.equal(calls["dining-100"], 1);
    assert.equal(calls["dining-200"], 1);
    settings.dining = true;
    await page.locator("[data-meal=refresh]").click();
    await page.locator(".meal-halls b").first().waitFor();
    await page.locator(".meal-caption button").click();
    await page.locator(".dining-floor-row").waitFor();
    await page.keyboard.press("Escape");
    await page
      .locator("[data-widget=schedule] .tt-tools [data-study=expand]")
      .click();
    await page.locator(".week-detail [data-study=log]").click();
    await page.locator(".gc-log .course-line").first().waitFor();
    await page.locator("dialog[open]:has(.gc-log)").screenshot({
      path: join(dir, "gc-registration.png"),
    });
    assert.equal(await page.locator("[data-study=reuse]").count(), 0);
    await page.keyboard.press("Escape");
    await page
      .locator("[data-widget=schedule] .tt-tools [data-study=expand]")
      .click();
    assert.equal(
      await page
        .locator(
          ".week-detail [data-atlas], [data-study=draft], .week-detail .planned",
        )
        .count(),
      0,
    );
    assert(
      !/模拟|Old draft/.test(await page.locator(".week-detail").innerText()),
    );
    await page.locator(".week-detail .tt-block").first().waitFor();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(450);
    for (const theme of ["light", "dark"]) {
      prefs.theme = theme;
      prefs.language = "en-US";
      await page.reload();
      await page.locator(".meal-plot").waitFor();
      await page.locator(".study-list .tt-row").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(dir, "campus-" + theme + ".png") });
    }
    prefs.widgets[prefs.widgets.length - 1] = sizeWidget({
      id: "degree",
      width: 2,
    });
    await page.reload();
    const widget = page.locator(".credit-widget");
    await widget.locator("[data-study=report]").waitFor();
    assert.match(await widget.innerText(), /1 \/ 2 groups met/);
    const widths = (root) =>
      root
        .locator(".credit-meter i")
        .evaluateAll((bars) => bars.map((bar) => bar.style.width));
    assert.deepEqual(await widths(widget), ["50%", "100%"]);
    const tracks = await widget.locator(".credit-meter").evaluateAll((meters) =>
      meters.map((meter) => {
        const { left, right } = meter.getBoundingClientRect();
        return [left, right];
      }),
    );
    assert(tracks[0][1] > tracks[0][0]);
    assert.deepEqual(tracks[0], tracks[1]);
    await widget.locator("[data-study=report]").click();
    const report = page.locator(".credit-report");
    assert.match(await report.innerText(), /0 \/ 0 · Met/);
    assert.deepEqual(await widths(report), ["50%", "100%"]);
    assert.match(
      await page.locator(".credit-report").innerText(),
      /Foundation/,
    );
    assert.match(await page.locator(".credit-report").innerText(), /PHYS 1/);
    await page.locator("[data-study=sjtu]").click();
    await page.locator(".credit-report summary").nth(1).click();
    assert.match(await page.locator(".credit-report").innerText(), /Physics/);
    await page.keyboard.press("Escape");
    for (const width of [860, 560]) {
      await page.setViewportSize({ width, height: 1250 });
      assert(
        await page
          .locator(".meal")
          .evaluate((e) => e.clientWidth >= e.scrollWidth),
      );
    }
    await page.setViewportSize({ width: 1360, height: 1000 });
    const grip = page.locator(".task-divider");
    // Wait for the dialog to release the pointer and the responsive grid to
    // settle. A visible separator can still be covered or moving after resize.
    await grip.hover();
    const box = await grip.boundingBox();
    const ring = page.locator(".todo-rings");
    const initial = (await ring.boundingBox()).width;
    await page.mouse.down();
    await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 7 });
    await page.mouse.up();
    const ratio = Number(await grip.getAttribute("aria-valuenow"));
    assert(ratio > 28);
    assert((await ring.boundingBox()).width > initial);
    await page.waitForTimeout(480);
    await page.reload();
    assert.equal(Number(await grip.getAttribute("aria-valuenow")), ratio);
    await grip.press("Home");
    assert.equal(await grip.getAttribute("aria-valuenow"), "16");
    await page.waitForTimeout(480);
    prefs.widgets = [
      sizeWidget({ id: "calendar", width: 1 }),
      sizeWidget({ id: "notes", width: 1 }),
    ];
    await page.reload();
    const header = page.locator("[data-widget=notes] .widget-head");
    await header.hover({ position: { x: 10, y: 7 } });
    const bounds = await header.boundingBox();
    const grid = await page.locator(".widget-grid").boundingBox();
    await page.mouse.down();
    await page.mouse.move(grid.x + grid.width - 25, bounds.y + 7, { steps: 9 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    await page.reload();
    const moved = await page.locator("[data-widget=notes]").boundingBox();
    assert(Math.abs(moved.x + moved.width - grid.x - grid.width) < 3);
    assert(Math.abs(moved.y - grid.y) < 3);
    prefs.widgets = [sizeWidget({ id: "assignments", width: 1, height: 8 })];
    await page.reload();
    await grip.waitFor({ state: "visible" });
    await grip.press("End");
    assert.equal(await grip.getAttribute("aria-valuenow"), "52");
    assert(
      await page
        .locator(".bc-tabs")
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    );
    await grip.dblclick();
    assert.equal(await grip.getAttribute("aria-valuenow"), "24");
    prefs.language = "zh-CN";
    prefs.theme = "light";
    prefs.widgets = [
      sizeWidget({ id: "activities", width: 2, height: 6 }),
      sizeWidget({ id: "schedule", width: 2, height: 6 }),
    ];
    await page.reload();
    await page.locator(".hours-bar").waitFor();
    await page.locator(".activity-list button").first().waitFor();
    await page.setViewportSize({ width: 1360, height: 735 });
    await page.screenshot({ path: join(dir, "activities.png") });
    await page.locator("[data-action=activity-list]").click();
    assert.equal(
      await page.locator(".activity-browse .activity-list button").count(),
      4,
    );
    await page.keyboard.press("Escape");
    assert(await page.locator("[data-action=activity-refresh]").isVisible());
    await page.locator("[data-action=activity-report]").click();
    assert.match(await page.locator(".activity-report").innerText(), /36/);
    assert.equal(await page.locator(".activity-report article").count(), 3);
    await page.screenshot({ path: join(dir, "hours.png") });
    await page.keyboard.press("Escape");
    await page.locator("[data-action=activity-settings]").click();
    await page.locator("#activity-settings [name=include]").fill("摄影，志愿");
    await page.locator("#activity-settings [name=exclude]").fill("绿色");
    await page.locator("#activity-settings [name=strict]").check();
    await page.locator("#activity-settings .filled").click();
    await page.waitForTimeout(500);
    await page.reload();
    await page.locator(".activity-list button").first().waitFor();
    assert.equal(await page.locator(".activity-list button").count(), 1);
    assert.match(await page.locator(".activity-list").innerText(), /摄影/);
    // A local dashboard action must leave other widgets mounted. Simulate a
    // whole day without repeatedly running the browser's background poll.
    prefs.widgets = [
      "calendar",
      "schedule",
      "degree",
      "activities",
      "dining",
      "focus",
      "todos",
      "assignments",
    ].map((id) => sizeWidget({ id, width: 2 }));
    await page.reload();
    await page.locator(".teaching-weeks").waitFor();
    await page.locator(".hours-bar").waitFor();
    await page.locator(".meal-plot").waitFor();
    await page.locator(".study-list .tt-row").first().waitFor();
    await page.locator(".credit-total").first().waitFor();
    const stable = await page.evaluateHandle(() => [
      document.querySelector(".teaching-track i.is-filled"),
      document.querySelector(".study"),
      document.querySelector(".hall canvas"),
      document.querySelector(".credit-widget"),
    ]);
    const before = { ...calls };
    await page.locator("[data-action=focus]").click();
    await page.locator("#todo-text").fill("widget isolation");
    await page.locator("#todo-text").press("Enter");
    await page
      .locator(".todos")
      .filter({ hasText: "widget isolation" })
      .waitFor();
    await page.locator("[data-action=edit]").click();
    await page.locator("[data-action=edit]").click();
    assert(
      await stable.evaluate((nodes) =>
        nodes.every((node) => node?.isConnected),
      ),
    );
    assert.deepEqual(calls, before);
    await page
      .locator("[data-widget=schedule] .tt-tools [data-study=expand]")
      .click();
    const week = page.locator("#study-week");
    await week.selectOption("1");
    const shift = page.locator(".week-detail .calendar-source");
    assert.match(await shift.innerText(), /GC 补上 10-02/);
    const calc = page
      .locator(".week-detail .tt-row")
      .filter({ hasText: "MATH1560J" });
    assert.equal(await calc.count(), 2);
    assert.match(
      await page
        .locator(".tt-details")
        .filter({ has: page.locator(".tt-row", { hasText: "MATH1560J" }) })
        .last()
        .locator("h3")
        .innerText(),
      /周日/,
    );
    const originalSize = page.viewportSize();
    await page.setViewportSize({ width: 1360, height: 1220 });
    const dialog = page.locator("dialog[open]:has(.week-detail)");
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await dialog.screenshot({ path: join(dir, "gc-makeup.png") });
    await page.setViewportSize({ width: 620, height: 840 });
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await page.screenshot({ path: join(dir, "gc-makeup-narrow.png") });
    await page.setViewportSize(originalSize);
    await week.selectOption("3");
    assert.equal(await calc.count(), 0);
    assert.match(
      await shift.allInnerTexts().then((parts) => parts.join(" ")),
      /GC 已调至 09-20/,
    );
    await page.locator(".week-detail [data-study=today]").click();
    const selector = page.locator("#study-term");
    const original = await selector.inputValue();
    await selector.selectOption({ index: 0 });
    await page
      .locator(".week-detail .micro")
      .filter({ hasText: "交大教学" })
      .waitFor();
    await selector.selectOption(original);
    await page.locator(".week-detail [data-study=today]").click();
    await page.keyboard.press("Escape");
    assert.equal(calls.schedule, before.schedule + 1);
    await page.clock.fastForward(16 * 60_000);
    await page.waitForTimeout(400);
    assert.equal(calls.activities, before.activities + 1);
    assert.equal(calls["dining-all"], before["dining-all"] + 1);
    for (const k of ["degree", "mydegree", "second_class"])
      assert.equal(calls[k], before[k]);
    assert.equal(calls.schedule, before.schedule + 1);
    replies.set("schedule", (route) =>
      route.fulfill({ json: { error: "offline" } }),
    );
    await page
      .locator("[data-widget=schedule] [data-study=retry-schedule]")
      .click();
    await page.locator(".study").filter({ hasText: "刷新失败" }).waitFor();
    assert((await page.locator(".study-list .tt-row").count()) > 0);
    replies.delete("schedule");
    const midday = { ...calls };
    await page.clock.fastForward(12 * 60 * 60_000);
    await page.waitForTimeout(550);
    for (const k of ["degree", "mydegree", "second_class", "schedule"])
      assert.equal(calls[k], midday[k] + 1, k);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
