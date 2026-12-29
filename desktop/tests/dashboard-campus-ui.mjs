import { defaults, sizeWidget } from "../src/model.ts";
import assert from "node:assert/strict";
import { join } from "node:path";

export async function dashboardCampusUI(browser, url, dir) {
  for (const en of [false, true]) {
    const page = await browser.newPage({
      viewport: en ? { width: 720, height: 610 } : { width: 1400, height: 900 },
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    const prefs = defaults();
    prefs.language = en ? "en-US" : "zh-CN";
    prefs.theme = en ? "dark" : "light";
    prefs.campus_consent = true;
    prefs.mail_unread = true;
    prefs.card_spending = true;
    prefs.widgets = [
      "activities",
      "schedule",
      "calendar",
      "assignments",
      "notices",
      "links",
    ].map((id) =>
      sizeWidget({
        id,
        width: ["assignments", "notices"].includes(id) ? 2 : 1,
        enabled: true,
      }),
    );
    const id = "227617947760201728";
    const canvas = {
      assignments: [],
      feedback: [],
      events: [],
      user_id: "mock",
      name: "Test",
      announcements: [
        {
          id: "3",
          title: "Studio rescheduled",
          text: "Class postponed",
          course: "Undergraduate",
          at: "2026-12-23",
          url: "",
          unread: true,
        },
      ],
      normalized_at: 1,
    };
    const state = {
      prefs,
      native: true,
      version: "test",
      active: 1,
      tabs: [{ id: 1, url: "gc://home", revision: 1, title: "Home" }],
      auth: { status: "saved", cookie_count: 1 },
      services: {
        card: {
          balance: { status: "ready", balanceCents: 7240 },
          bill: {
            status: "ready",
            totalCents: 4650,
            count: 6,
            days: [
              { day: "2026-12-24", cents: 2200 },
              { day: "2026-12-23", cents: 1450 },
              { day: "2026-12-22", cents: 1000 },
            ],
            merchants: [
              { name: en ? "Dining Hall" : "学生餐厅", cents: 2550 },
              { name: en ? "Campus Cafe" : "校园咖啡厅", cents: 1450 },
              { name: en ? "Campus Store" : "校园超市", cents: 650 },
            ],
          },
          updated: 1798084800,
        },
        mail: { status: "ready", unread: 109, updated: 1798084800 },
      },
      campus: { canvas: { data: canvas } },
      events: [],
      downloads: [],
    };
    const data = {
      schedule: {
        classes: [
          {
            day: 4,
            period: "7-8",
            weeks: "1-18周",
            title: "Design",
            room: "A",
            code: "ENGR",
          },
        ],
      },
      second_class: { count: 0, hours: 0, sections: {}, records: [] },
      activities: {
        items: [
          {
            id: 1,
            name: "Art club",
            place: "A",
            time: ["2026-12-24 18:00", "2026-12-24 19:00"],
            window: [],
          },
        ],
      },
      gc_events: {
        items: [
          {
            source: "gc",
            id,
            name: "Robotics workshop",
            place: "GC Hall",
            time: ["2026-12-24 14:30", null],
            window: [],
          },
        ],
      },
      gc_notices: {
        items: [
          {
            id: "5",
            title: "College news",
            text: "学院动态",
            at: "2026-12-21",
            url: "https://gc.sjtu.edu.cn/cn/news/",
          },
        ],
      },
      jwc_notices: {
        items: [
          {
            id: "3",
            title: "关于抢选暂停的紧急通知",
            text: "时间另行通知。",
            at: "2026-12-20",
            url: "https://jwc.sjtu.edu.cn/",
          },
        ],
      },
    };
    await page.clock.install({ time: new Date("2026-12-24T04:00:00Z") });
    await page.addInitScript(() => {
      window.__GC_BOOT__ = { endpoint: location.origin, token: "fixture" };
    });
    await page.route("**/api", (route) => {
      const { method, params } = route.request().postDataJSON();
      if (method === "preferences.patch") Object.assign(prefs, params);
      if (method === "academicCalendar.cache")
        return route.fulfill({
          json: {
            cache: {
              years: [],
              checked: "2026-12-24",
              noticesChecked: "2026-12-24",
            },
          },
        });
      if (method.startsWith("academicCalendar."))
        return route.fulfill({ json: { error: "offline" } });
      return route.fulfill({
        json:
          method === "state"
            ? state
            : method === "campus.query"
              ? { result: data[params.service] }
              : { ok: true, prefs },
      });
    });
    const locate = (s) => page.locator(s);
    const shot = (name) =>
      page.screenshot({
        path: join(dir, `dashboard-${name}-${en ? "en" : "zh"}.png`),
      });
    const edit = locate('[data-action="edit"]');
    const close = locate('[data-action="dialog-close"]');
    const gear = (widget) =>
      locate(`[data-widget="${widget}"] .widget-settings`);
    try {
      await page.goto(url);
      const activity = locate(
        `.activity-list [data-open="https://events.gc.sjtu.edu.cn/activities/${id}"]`,
      );
      await activity.locator(".conflict").waitFor();
      const badge = locate("#account-button");
      assert.equal(await badge.getAttribute("data-unread"), "99+");
      assert.match(await badge.getAttribute("aria-label"), /109/);
      await edit.click();
      await shot("edit");
      const order = () =>
        locate(".widget-grid > [data-widget]").evaluateAll((nodes) =>
          nodes.map((n) => n.dataset.widget),
        );
      const original = await order();
      for (const control of await locate(
        ".widget-controls > *, .widget-remove",
      ).all())
        await control.click({ trial: true });
      for (const widget of [
        "calendar",
        "links",
        "activities",
        "assignments",
        "notices",
      ]) {
        const button = gear(widget);
        if (widget === "calendar") {
          await Promise.all([
            page.waitForRequest(
              (request) =>
                request.url().endsWith("/api") &&
                request.postDataJSON().method === "academicCalendar.refresh",
              { timeout: 4000 },
            ),
            button.click(),
          ]);
          continue;
        }
        await button.click();
        if (widget === "links") {
          await locate(".shortcut-options").waitFor();
          await close.click();
        } else if (widget === "activities") {
          await shot("activities");
          await locate("#activity-settings [name=conflict]").selectOption(
            "hide",
          );
          await locate("#activity-settings .filled").click();
          await activity.waitFor({ state: "detached" });
          await button.click();
          assert.equal(
            await locate("#activity-settings [name=conflict]").inputValue(),
            "hide",
          );
          await locate("#activity-settings [name=conflict]").selectOption(
            "off",
          );
          await locate("#activity-settings .filled").click();
          await activity.waitFor();
          assert.equal(await activity.locator("strong").count(), 0);
        } else if (widget === "assignments") {
          assert.equal(await locate("#notice-settings").count(), 0);
          assert.equal(
            await locate(
              '[data-widget="assignments"] [data-action="canvas-settings"]:visible',
            ).count(),
            1,
          );
          await locate(
            '#dialog [role="switch"][data-pref="canvas_auto_sync"]',
          ).waitFor();
          await locate("#dialog").screenshot({
            path: join(dir, `task-options-${en ? "en" : "zh"}.png`),
          });
          await locate('#dialog-body [data-action="dialog-close"]').click();
        } else {
          await locate("#notice-settings [name=topics]").fill("抢选");
          await locate("#notice-settings [name=gc]").uncheck();
          await shot("notices");
          await Promise.all([
            page.waitForResponse(
              (response) =>
                response.url().endsWith("/api") &&
                response.request().postDataJSON().params?.notice_filters
                  ?.topics === "抢选",
              { timeout: 3000 },
            ),
            locate("#notice-settings .filled").click(),
          ]);
        }
      }
      assert.deepEqual(await order(), original);
      await edit.click();
      await page.reload();
      await activity.waitFor();
      assert.equal(await activity.locator("strong").count(), 0);
      await locate('[data-study="focus"]').click();
      await locate("#focus-duration").selectOption("30");
      await locate(".focus-study li").first().waitFor();
      await shot("focus");
      await locate(".focus-links button").first().click({ trial: true });
      await close.click();
      assert.equal(
        await locate('[data-widget="assignments"] .announcement').count(),
        0,
      );
      assert.equal(
        await locate('[data-canvas-tab="announcements"]').count(),
        0,
      );
      await locate('[data-widget="notices"]').scrollIntoViewIfNeeded();
      await locate(".announcement").nth(1).waitFor();
      assert.equal(await locate(".announcement").count(), 2);
      assert.match(await locate(".announcement").first().innerText(), /抢选/);
      await shot("feed");
      const cards = locate('[data-widget="notices"]');
      await cards.screenshot({
        path: join(dir, `campus-notices-${en ? "en" : "zh"}.png`),
      });
      await cards.locator("[data-dismiss]").first().click();
      assert.equal(await cards.locator(".announcement").count(), 1);
      await cards.locator('[data-action="restore-announcements"]').click();
      assert.equal(await cards.locator(".announcement").count(), 2);
      await gear("notices").click();
      assert.equal(
        await locate("#notice-settings [name=topics]").inputValue(),
        "抢选",
      );
      await close.click();
      assert.equal(
        await locate("#content").evaluate(
          (el) => el.scrollWidth > el.clientWidth,
        ),
        false,
      );
      prefs.campus_consent = false;
      await page.reload();
      await cards.locator('[data-action="campus-privacy"]').waitFor();
      assert.equal(await cards.locator(".announcement").count(), 0);
      prefs.campus_consent = true;
      state.tabs[0].url = "gc://settings/addons";
      await page.reload();
      await locate("#login-sites").waitFor();
      assert.equal(
        await locate(
          '.settings-card :is([data-pref="card_spending"],[data-pref="mail_unread"],[data-pin-service],#service-summary)',
        ).count(),
        0,
      );
      assert.doesNotMatch(
        await locate(".settings-card").innerText(),
        /校园卡|交大邮箱|SJTU Mail|Campus card/i,
      );
      prefs.widgets = ["card", "mail", "connections"].map((id) =>
        sizeWidget({ id, width: 1 }),
      );
      state.tabs[0].url = "gc://home";
      await page.reload();
      await locate('[data-action="card-details"]').click();
      const report = locate("#dialog[open] .ss-report");
      assert.match(await report.innerText(), /72\.40/);
      assert.equal(await report.locator(".ss-entry").count(), 6);
      assert.match(await report.innerText(), /46\.50/);
      assert.doesNotMatch(
        await locate('[data-widget="connections"]').innerText(),
        /72\.40|109/,
      );
      state.services.mail.unread = 0;
      state.services.card.balance.balanceCents = 7150;
      await report.locator('[data-action="services-refresh"]').click();
      await locate("#account-button:not([data-unread])").waitFor();
      await report.getByText("¥71.50").waitFor();
      assert.match(await locate('[data-widget="card"]').innerText(), /71\.50/);
      assert.equal(
        await locate('[data-widget="mail"] .ss-metric strong').textContent(),
        "0",
      );
      assert(await report.evaluate((el) => el.scrollWidth <= el.clientWidth));
      await close.click();
      await shot("split");
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
  const page = await browser.newPage({
    viewport: { width: 720, height: 560 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(5000);
  try {
    await page.goto(url);
    const input = page.locator("#address");
    const options = page.locator("#address-results [role=option]");
    for (const [query, target] of [
      ["@校 空教室", "https://ids.sjtu.edu.cn/build/gofreeRoomPage"],
      ["@gc math1560j", "https://atlas.gcers.org/courses?code=MATH1560J"],
      ["@校 找不到这项", "https://gcers.org/"],
    ]) {
      await input.click();
      await input.fill("");
      await input.pressSequentially(query);
      await options.first().waitFor();
      assert.equal(await options.first().getAttribute("title"), target);
      if (query.includes("math")) {
        await page.screenshot({ path: join(dir, "dashboard-address.png") });
        await options.first().click();
      } else await input.press("Enter");
      await page.waitForFunction(
        (t) => document.querySelector("#address").value === t,
        target,
        { timeout: 3000 },
      );
    }
  } finally {
    await page.close();
  }
}
