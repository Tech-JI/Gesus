// Exercise the embedded UI contract without using a personal profile or campus network.
import { defaults, sizeWidget } from "../src/model.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
export async function campusUI(browser, url, dir) {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 1170 },
    reducedMotion: "reduce",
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
  let offline = false;
  const issues = new Map();
  let dining = false;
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
  await page.route("**/api", async (route) => {
    const { method, params: p } = route.request().postDataJSON();
    let json = { ok: true };
    if (method === "campus.query" || method === "dining.query") {
      const service = p.service || "dining-" + (p.id || "all");
      calls[service] = (calls[service] || 0) + 1;
      if (issues.has(service))
        return route.fulfill({
          json: { error: "unavailable", status: issues.get(service) },
        });
      if (offline && service === "schedule")
        return route.fulfill({ json: { error: "offline" } });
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
            gpa: "3.982",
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
    await route.fulfill({ json });
  });
  try {
    await page.goto(url);
    await page.locator(".meal-plot").waitFor();
    assert.match(
      await page.locator('[data-sync-info="dining"]').getAttribute("title"),
      /楼层 · 缓存过期/,
    );
    await page.locator(".study-list .slot").first().waitFor();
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
    dining = true;
    await page.locator("[data-meal=refresh]").click();
    await page.locator(".meal-halls b").first().waitFor();
    await page.locator(".meal-caption button").click();
    await page.locator(".dining-floor-row").waitFor();
    await page.keyboard.press("Escape");
    const activeDay = page.locator('.week-strip button[aria-pressed="true"]');
    assert.equal(
      await page.locator('.week-strip button[tabindex="0"]').count(),
      1,
    );
    assert.match(await activeDay.ariaSnapshot(), /2026-12-24.*星期四.*2 次课/);
    await activeDay.press("End");
    assert.equal(await activeDay.getAttribute("data-day"), "7");
    await activeDay.press("ArrowRight");
    assert.equal(await activeDay.getAttribute("data-day"), "1");
    assert.equal(await activeDay.evaluate((el) => el.matches(":focus")), true);
    await page.emulateMedia({ forcedColors: "active", contrast: "more" });
    await activeDay.press("ArrowLeft");
    assert(
      await activeDay.evaluate((el) => {
        const style = getComputedStyle(el);
        return (
          el.matches(":focus-visible") &&
          style.outlineStyle !== "none" &&
          parseFloat(style.outlineWidth) >= 2
        );
      }),
    );
    await activeDay.press("Home");
    for (let i = 0; i < 3; i++) await activeDay.press("ArrowRight");
    assert.equal(
      await activeDay.getAttribute("aria-controls"),
      "study-day-classes",
    );
    await page.emulateMedia({
      forcedColors: "none",
      contrast: "no-preference",
    });
    await page.locator("[data-widget=schedule] [data-study=week]").click();
    await page.locator(".week-detail [data-study=log]").click();
    await page.locator(".gc-log [data-atlas]").first().waitFor();
    assert.equal(await page.locator("[data-study=reuse]").count(), 0);
    await page.keyboard.press("Escape");
    await page.locator("[data-widget=schedule] [data-study=week]").click();
    assert.equal(
      await page
        .locator(
          ".week-matrix button:not([data-study=show-slot]), [data-study=draft], .week-detail .planned",
        )
        .count(),
      0,
    );
    assert(
      !/模拟|Old draft/.test(await page.locator(".week-detail").innerText()),
    );
    await page.locator(".week-detail [data-atlas]").first().waitFor();
    const week = page.locator(".week-detail");
    assert.match(await week.innerText(), /10:00–11:40/);
    await page.screenshot({ path: join(dir, "timetable.png") });
    const firstClass = week.locator("[data-study=show-slot]").first();
    assert.equal(
      await firstClass.getAttribute("aria-controls"),
      "study-slot-0",
    );
    assert.match(
      await firstClass.ariaSnapshot(),
      /ENGR 101.*Engineering Design.*A101.*星期一.*10:00/,
    );
    await page.emulateMedia({ forcedColors: "active", contrast: "more" });
    await firstClass.focus();
    assert.equal(
      await firstClass.evaluate(
        (el) => getComputedStyle(el.closest("td")).borderTopWidth,
      ),
      "2px",
    );
    await page.screenshot({ path: join(dir, "timetable-contrast.png") });
    await page.keyboard.press("Enter");
    assert.match(
      await week.locator(".slot:focus").innerText(),
      /Engineering Design/,
    );
    assert.match(
      await week.locator(".slot:focus").ariaSnapshot(),
      /group .*Engineering Design.*10:00–11:40/,
    );
    await page.emulateMedia({
      forcedColors: "none",
      contrast: "no-preference",
    });
    await week.locator("[data-study=list]").click();
    assert.equal(await week.locator(".week-matrix").count(), 0);
    assert.equal(await week.locator(".slot").count(), 5);
    await week.locator("#study-zoom").selectOption("150");
    assert.equal(
      await week
        .locator(".week-content")
        .evaluate((el) => getComputedStyle(el).zoom),
      "1.5",
    );
    await page.setViewportSize({ width: 520, height: 780 });
    assert(
      await page
        .locator("#dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await page.screenshot({ path: join(dir, "timetable-list.png") });
    await page.setViewportSize({ width: 1360, height: 1170 });
    await week.locator("#study-week").selectOption("16");
    assert.match(
      await week.locator(".week-notice").first().innerText(),
      /2027-01-01/,
    );
    await week.locator("[data-study=today]").click();
    await week.locator("#study-zoom").selectOption("100");
    await week.locator("[data-study=list]").click();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(450);
    for (const theme of ["light", "dark"]) {
      prefs.theme = theme;
      prefs.language = "en-US";
      await page.reload();
      await page.locator(".meal-plot").waitFor();
      await page.locator(".study-list .slot").first().waitFor();
      assert.match(await activeDay.ariaSnapshot(), /Thursday.*2 classes/);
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
    const gradeToggle = widget.locator("[data-study=toggle-grades]");
    assert.doesNotMatch(await widget.textContent(), /3\.982/);
    await gradeToggle.click();
    assert.match(await widget.textContent(), /3\.982/);
    await gradeToggle.press("Enter");
    assert.doesNotMatch(await widget.textContent(), /3\.982/);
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
    const mark = report.locator(".course-line b").first();
    assert.equal(await mark.textContent(), "•••");
    await report.locator("[data-study=toggle-grades]").click();
    assert.equal(await mark.textContent(), "A");
    await report.locator("[data-study=toggle-grades]").click();
    assert.equal(await mark.textContent(), "•••");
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
      "connections",
    ].map((id) => sizeWidget({ id, width: 2 }));
    await page.reload();
    await page.locator(".teaching-weeks").waitFor();
    await page.locator(".hours-bar").waitFor();
    await page.locator(".meal-plot").waitFor();
    await page.locator(".study-list .slot").first().waitFor();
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
    await page.locator("[data-widget=schedule] [data-study=week]").click();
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
    offline = true;
    await page
      .locator("[data-widget=schedule] [data-study=retry-schedule]")
      .click();
    await page.locator(".study").filter({ hasText: "刷新失败" }).waitFor();
    assert((await page.locator(".study-list .slot").count()) > 0);
    const source = (id) => page.locator(`[data-sync-info="${id}"]`);
    await source("connections").click();
    const details = page.locator(".connection-details");
    assert.match(await details.innerText(), /jAccount/);
    assert.match(await details.innerText(), /Canvas ICS/);
    assert.match(
      await details.locator('[data-sync-panel="schedule"]').innerText(),
      /无法连接/,
    );
    assert.equal(await details.locator("[data-sync-retry]").count(), 5);
    await page.keyboard.press("Escape");
    await source("schedule").click();
    assert.match(
      await page.locator("[data-sync-panel]").innerText(),
      /无法连接/,
    );
    offline = false;
    await page.locator("[data-sync-retry]").click();
    await source("schedule").filter({ hasNotText: "刷新失败" }).waitFor();
    for (const [widget, service, status, text] of [
      ["activities", "second_class", "needs_login", "登录已失效"],
      ["degree", "mydegree", "timeout", "请求超时"],
      ["dining", "dining-all", "offline", "无法连接"],
    ]) {
      issues.set(service, status);
      await source(widget).click();
      await page.locator("[data-sync-retry]").click();
      await source(widget).filter({ hasText: "刷新失败" }).waitFor();
      await source(widget).click();
      const panel = page.locator("[data-sync-panel]");
      assert((await panel.innerText()).includes(text));
      assert.match(await panel.innerText(), /缓存/);
      issues.delete(service);
      await page.locator("[data-sync-retry]").click();
      await source(widget).filter({ hasNotText: "刷新失败" }).waitFor();
    }
    const midday = { ...calls };
    await page.clock.fastForward(12 * 60 * 60_000);
    await page.waitForTimeout(550);
    for (const k of ["degree", "mydegree", "second_class", "schedule"])
      assert.equal(calls[k], midday[k] + 1, k);
    // A second window replaces credentials without changing cookie count
    // or Canvas metadata. A local editor must not defer the account change.
    const previous = { ...calls };
    await page.locator("#todo-text").fill("local draft");
    course.title = "New account course";
    state.auth.revision = 2;
    await page
      .locator(".study-list")
      .filter({ hasText: course.title })
      .waitFor();
    for (const k of ["degree", "mydegree", "second_class", "schedule"])
      assert.equal(calls[k], previous[k] + 1, k);
    assert.equal(await page.locator("#todo-text").inputValue(), "local draft");
    await page.locator("[data-action=activity-report]").click();
    state.auth.status = "signing_in";
    await page
      .locator("dialog[open] .activity-report")
      .waitFor({ state: "detached" });
    assert.equal(
      await page
        .locator(".credit-widget,.study-list .slot,.hours-bar:visible")
        .count(),
      0,
    );
    state.auth.status = "needs_login";
    await page.locator("#account-button[data-status=needs_login]").waitFor();
    assert.equal(calls.schedule, previous.schedule + 1);

    prefs.widgets = ["assignments", "upcoming"].map((id) =>
      sizeWidget({ id, width: 2 }),
    );
    state.auth.status = "saved";
    state.campus = {
      canvas: {
        data: {
          user_id: "one",
          assignments: [
            {
              id: "fixture",
              title: "Old account task",
              done: false,
              source: "canvas",
            },
          ],
          announcements: [],
          events: [
            {
              title: "Old account event",
              all_day: true,
              start: "2026-12-25",
              end: "2026-12-26",
            },
          ],
        },
      },
    };
    await page.reload();
    const oldTask = page
      .locator(".bc-task-list")
      .filter({ hasText: "Old account task" });
    const oldEvent = page
      .locator(".upcoming-list")
      .filter({ hasText: "Old account event" });
    await oldTask.waitFor();
    await oldEvent.waitFor();
    await page.locator("[data-action=canvas-add]").click();
    const title = page.locator("#canvas-add-task [name=title]");
    const date = page.locator("#canvas-add-task [name=date]");
    await date.fill("2027-03-02");
    await title.fill("keep this draft");
    await title.evaluate((el) => el.setSelectionRange(2, 6));
    prefs.campus_consent = false;
    state.campus = {};
    state.auth = { status: "signed_out", cookie_count: 0 };
    await oldTask.waitFor({ state: "detached" });
    await oldEvent.waitFor({ state: "detached" });
    assert.equal(await title.inputValue(), "keep this draft");
    assert.equal(await date.inputValue(), "2027-03-02");
    assert.deepEqual(
      await title.evaluate((el) => [
        document.activeElement === el,
        el.selectionStart,
        el.selectionEnd,
      ]),
      [true, 2, 6],
    );
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
