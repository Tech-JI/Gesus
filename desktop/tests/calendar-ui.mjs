import { defaults, sizeWidget } from "../src/model.ts";
import assert from "node:assert/strict";
import { join } from "node:path";

// A stale personal calendar should remain usable without making a live request.
export async function calendarUI(browser, url, dir) {
  const page = await browser.newPage({
    viewport: { width: 1320, height: 960 },
    timezoneId: "America/New_York",
    reducedMotion: "reduce",
  });
  const errors = [],
    reads = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5500);
  await page.clock.install({ time: new Date("2026-12-23T16:10:00Z") });
  const prefs = defaults();
  prefs.campus_consent = true;
  prefs.language = "en-US";
  prefs.theme = "dark";
  const course = 'AI1201 "A" & B';
  const title = "Long & distinct course title <check> ".repeat(5).trim();
  const at = Date.parse("2026-12-22T05:30:00Z");
  const state = {
    prefs,
    native: true,
    version: "0.0.0-dev",
    tabs: [{ id: 1, url: "gc://calendar", revision: 1, title: "Calendar" }],
    active: 1,
    auth: { status: "offline", cookie_count: 1 },
    canvas: {
      subscribed: true,
      status: "offline",
      // A newer fetch has not been normalized yet. Age the displayed copy.
      ics_updated_at: at + 3600000,
      revision: 1,
    },
    campus: {
      canvas: {
        updated_at: at,
        data: {
          user_id: "fixture",
          normalized_at: at,
          ics_updated_at: at,
          events: [
            {
              title,
              course,
              start: "2026-12-23T16:30:00Z",
              end: "2026-12-23T17:30:00Z",
              url: "",
              all_day: false,
            },
            {
              title: "Final report",
              course: "Project",
              start: "2026-12-24",
              end: "2026-12-26",
              url: "",
              all_day: true,
            },
          ],
        },
      },
    },
    events: [],
    downloads: [],
  };
  await page.addInitScript(() => {
    window.__GC_BOOT__ = { endpoint: location.origin, token: "fixture" };
  });
  await page.route("**/api", async (route) => {
    const { method, params } = route.request().postDataJSON();
    if (method === "campus.refresh") reads.push(params);
    if (method === "preferences.patch") {
      Object.assign(prefs, params);
      return route.fulfill({ json: { prefs } });
    }
    await route.fulfill({ json: method === "state" ? state : { ok: true } });
  });
  try {
    await page.goto(url);
    const details = page.locator(".day-detail");
    const day = page.locator(".month-day[aria-pressed=true]");
    const filter = page.locator("#calendar-filter");
    const mode = page.locator("#calendar-view");
    assert.equal(await day.getAttribute("data-calendar-day"), "2026-12-24");
    assert.equal(await day.getAttribute("aria-current"), "date");
    assert.equal(await day.getAttribute("aria-controls"), "calendar-details");
    assert.equal(await page.locator('.month-day[tabindex="0"]').count(), 1);
    const spoken = await day.ariaSnapshot();
    assert.match(spoken, /2026-12-24.*Thursday.*00:30.*Final report.*All day/);
    assert.match(
      await page.locator(".month-grid").getAttribute("aria-describedby"),
      /calendar-keys/,
    );
    assert.equal(await details.locator(".day-event").count(), 2);
    assert.match(await details.innerText(), /00:30/);
    assert.match(await details.innerText(), /All day/);
    assert.match(
      await page.locator(".calendar-personal-status").innerText(),
      /Canvas offline.*Stale cache.*13:30/,
    );
    await day.press("ArrowRight");
    assert.equal(await day.getAttribute("data-calendar-day"), "2026-12-25");
    assert.equal(await day.evaluate((e) => e.matches(":focus")), true);
    assert.equal(await details.locator(".day-event").count(), 1);
    await day.press("ArrowRight");
    assert.equal(await details.locator(".day-event").count(), 0);
    await day.press("ArrowDown");
    assert.equal(await day.getAttribute("data-calendar-day"), "2027-01-02");
    assert.match(await details.innerText(), /Main campus/);
    await page.locator("[data-calendar-today]").click();
    await filter.selectOption("course:" + course);
    assert.equal(await details.locator(".day-event").count(), 1);
    assert.equal(await details.locator(".day-event b").innerText(), title);
    await mode.selectOption("list");
    assert.equal(await page.locator(".calendar-list-day").count(), 1);
    await page.screenshot({ path: join(dir, "calendar-course.png") });
    await filter.selectOption("gc");
    assert.equal(
      await page
        .locator(".calendar-list-day")
        .filter({ hasText: "Final report" })
        .count(),
      0,
    );
    await filter.selectOption("canvas");
    await mode.selectOption("week");
    assert.equal(await page.locator(".calendar-list-day").count(), 7);
    await page.setViewportSize({ width: 560, height: 840 });
    await page.locator("#calendar-zoom").selectOption("150");
    const content = page.locator("#content");
    assert(
      await content.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await page.screenshot({ path: join(dir, "calendar-week.png") });
    await page.locator('[data-calendar-step="1"]').click();
    assert.equal(
      await page
        .locator(".calendar-list-day[aria-pressed=true]")
        .getAttribute("data-calendar-day"),
      "2026-12-31",
    );
    await mode.selectOption("month");
    await page.locator('[data-calendar-step="1"]').click();
    assert.equal(await day.getAttribute("data-calendar-day"), "2027-01-01");
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/api") &&
          response.request().postDataJSON().method === "campus.refresh",
      ),
      page.locator('[data-action="canvas-refresh"]').click(),
    ]);
    assert.equal(reads.length, 1);
    assert.equal(reads[0].start_date, "2026-12-25");
    await page.emulateMedia({ forcedColors: "active", contrast: "more" });
    await day.press("PageUp");
    assert.equal(await day.getAttribute("data-calendar-day"), "2026-12-01");
    assert.deepEqual(
      await day.evaluate((el) => {
        const style = getComputedStyle(el);
        return [
          el.matches(":focus-visible"),
          style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2,
          style.borderTopWidth,
        ];
      }),
      [true, true, "2px"],
    );
    await day.press("End");
    assert.equal(await day.getAttribute("data-calendar-day"), "2026-12-06");
    await day.press("Home");
    assert.equal(await day.getAttribute("data-calendar-day"), "2026-11-30");
    await page.screenshot({ path: join(dir, "calendar-contrast.png") });
    prefs.language = "zh-CN";
    await page.reload();
    assert.match(await day.ariaSnapshot(), /星期四.*00:30.*全天/);
    assert.match(await details.innerText(), /全天/);
    await page.emulateMedia({
      forcedColors: "none",
      contrast: "no-preference",
    });
    state.tabs[0].url = "gc://settings/languages";
    await page.reload();
    await page
      .getByRole("combobox", { name: "浏览器语言" })
      .selectOption("en-US");
    assert.match(
      await page.locator(".settings-detail").innerText(),
      /Shanghai time.*24-hour clock.*America\/New_York/,
    );
    assert.equal(
      await page.getByRole("button", { name: "Minimize", exact: true }).count(),
      1,
    );
    assert.equal(
      await page
        .locator('#dialog [data-action="dialog-close"]')
        .getAttribute("aria-label"),
      "Close",
    );
    // The same instant falls on different dates in New York and Shanghai.
    prefs.widgets = ["clock", "todos", "assignments"].map((id) =>
      sizeWidget({ id, width: 2 }),
    );
    state.tabs[0].url = "gc://home";
    state.canvas.message = "当前无法连接学校，正在显示本机缓存。";
    Object.assign(state.campus.canvas.data, {
      api_updated_at: at,
      assignments: [
        {
          id: "1",
          title: "Deadline",
          course: "Test",
          due_at: "2026-12-23T16:30:00Z",
          done: false,
        },
      ],
      announcements: [],
      warnings: [
        "ICS 暂时无法刷新，日历沿用上次本机缓存。",
        "最近反馈暂时不可用",
      ],
    });
    await page.reload();
    assert.match(await page.locator("#clock").innerText(), /11:10/);
    assert.match(
      await page.locator(".task-details").innerText(),
      /2026-12-24 00:30/,
    );
    assert.match(
      await page.locator(".bc-connection").textContent(),
      /13:30.*cached data.*Recent feedback is unavailable/,
    );
    assert.equal(
      await page.getByRole("textbox", { name: "New task" }).count(),
      1,
    );
    assert.doesNotMatch(
      await page.locator(".home-content").innerText(),
      /\p{Script=Han}/u,
    );
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
