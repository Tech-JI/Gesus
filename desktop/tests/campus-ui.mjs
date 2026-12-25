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
    dining = true;
    await page.locator("[data-meal=refresh]").click();
    await page.locator(".meal-halls b").first().waitFor();
    await page.locator(".meal-caption button").click();
    await page.locator(".dining-floor-row").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("[data-study=week]").click();
    await page.locator(".week-detail [data-study=log]").click();
    await page.locator("[data-study=reuse]").click();
    assert.equal(
      await page.locator("#study-form [name=title]").inputValue(),
      course.title,
    );
    await page.keyboard.press("Escape");
    await page.locator("[data-study=week]").click();
    await page.locator(".week-matrix [data-period='9'][data-day='3']").click();
    assert.equal(
      await page.locator("#study-form [name=start]").inputValue(),
      "9",
    );
    assert.equal(
      await page.locator("#study-form [name=day]").inputValue(),
      "3",
    );
    await page.keyboard.press("Escape");
    await page.locator("[data-study=draft]").click();
    await page.locator("#study-search input").fill("ENGR");
    await page.locator("#study-search button").click();
    await page.locator("[data-study=choose]").click();
    assert.equal(
      await page.locator("#study-form [name=title]").inputValue(),
      course.title,
    );
    await page.locator("#study-form [name=start]").fill("3");
    await page.locator("#study-form [name=end]").fill("4");
    await page.locator("#study-form button[type=submit]").click();
    assert.match(await page.locator("#study-warning").innerText(), /冲突/);
    await page.locator("#study-form [name=start]").fill("7");
    await page.locator("#study-form [name=end]").fill("8");
    await page.locator("#study-form button[type=submit]").click();
    await page.locator(".week-detail .draft button").click();
    await page.locator("#study-form [name=title]").fill("Workshop");
    await page.locator("#study-form button[type=submit]").click();
    await page.locator(".week-detail .draft button").click();
    assert.equal(
      await page.locator("#study-form [name=title]").inputValue(),
      "Workshop",
    );
    await page.locator("[data-study=remove]").click();
    assert.equal(await page.locator(".week-detail .draft").count(), 0);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(450);
    for (const theme of ["light", "dark"]) {
      prefs.theme = theme;
      prefs.language = "en-US";
      await page.reload();
      await page.locator(".meal-plot").waitFor();
      await page.locator(".study-list .slot").first().waitFor();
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
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
