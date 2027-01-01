import { checkBrowser } from "./browser.mjs";
import { checkLanguages } from "./languages.mjs";
// Offline shell + page fixtures. All requests, including Canvas, are routed locally.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "../../desktop/node_modules/playwright-core/index.mjs";

const shell = "https://gesus.invalid";
const site = "https://oc.sjtu.edu.cn";
const errors = [];
const root = new URL("../build/generated/shell/", import.meta.url);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
});
const widgets =
  "links calendar upcoming assignments notices schedule dining notes planner degree activities card mail todos countdown focus bookmarks downloads clock connections search reading".split(
    " ",
  );
const seen = [];
const context = await browser.newContext({
  locale: "zh-CN",
  isMobile: true,
  hasTouch: true,
  viewport: { width: 360, height: 780 },
  reducedMotion: "reduce",
});
context.on("page", (page) =>
  page.on("pageerror", (e) => errors.push(e.message)),
);

async function serveFixture(route) {
  const url = new URL(route.request().url());
  if (url.origin === shell && /^\/(assets\/)?[\w.-]+$/.test(url.pathname)) {
    const file = url.pathname.slice(1);
    return route.fulfill({
      body: await readFile(new URL(file, root)),
      contentType: {
        html: "text/html",
        js: "application/javascript",
        svg: "image/svg+xml",
        css: "text/css",
      }[file.split(".").at(-1)],
    });
  }
  if (url.origin === site) {
    if (url.pathname.startsWith("/api/"))
      return route.fulfill({
        json: url.pathname.endsWith("/courses")
          ? [{ id: 42, name: "工程数学", course_code: "MATH" }]
          : [],
      });
    return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><title>Canvas</title><main id="content"><div id="dashboard"></div></main><script>window.ENV={current_user_id:42}</script>',
    });
  }
  return route.abort();
}
await context.route("**/*", serveFixture);
const page = await context.newPage();
page.setDefaultTimeout(5000);
await page.clock.setFixedTime(new Date("2026-11-10T11:10:00+08:00"));
const step = async (fn) => page.evaluate(fn);
const capture = async (name, target = page) => {
  if (!process.env.SCREENSHOTS) return;
  await target.screenshot({
    path: process.env.SCREENSHOTS + "/" + name + ".png",
    animations: "disabled",
  });
};
const tap = (selector) => page.locator(selector).first().tap();
const api = (method, params = {}) =>
  page.evaluate(
    async ([method, params]) => {
      const result = await window.__GC_PREVIEW_API__(method, params);
      dispatchEvent(new Event("gesus:tab-transfer"));
      return result;
    },
    [method, params],
  );
async function route(name) {
  await api("browser.navigate", { url: "gc://" + name });
  await page.waitForFunction(
    (n) => document.getElementById("content")?.dataset.route === n,
    name.split("/")[0],
  );
}
async function fits(label) {
  const issues = await step(() =>
    [
      ...document.querySelectorAll(
        "#content, .widget, .widget-body, .settings-card, .settings-detail, .browser-manager, .phone-agenda, .plan-dates, .plan-grid, .plan-row, .phone-profile, .page-content, .academic-calendar, .month-grid,dialog[open],#dialog[open] #dialog-body,#toolbar,#phone-nav",
      ),
    ]
      .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
      .map((n) => [
        n.closest("[data-widget]")?.dataset.widget,
        n.id || n.className,
        n.scrollWidth,
        n.clientWidth,
      ]),
  );
  assert.deepEqual(issues, [], label + " " + JSON.stringify(issues));
}
try {
  await page.addInitScript(() => {
    window.scripts = [];
    window.calls = [];
    window.Gesus = {
      post(raw) {
        const { method, key, params } = JSON.parse(raw);
        if (method === "script") window.scripts.push(params);
        else window.calls.push({ method, params });
        if (!key) return;
        let value = "null",
          error;
        if (method === "read") {
          const url = new URL(params.url);
          if (url.origin === "https://oc.sjtu.edu.cn") {
            const data = url.pathname.endsWith("/profile")
              ? {
                  id: 42,
                  name: "Fixture",
                  calendar: { ics: "/feeds/calendars/test.ics" },
                }
              : url.pathname.endsWith("/courses")
                ? [{ id: 42, name: "工程数学" }]
                : url.pathname.endsWith("/planner/items")
                  ? [
                      {
                        plannable_type: "assignment",
                        plannable_id: 55,
                        course_id: 42,
                        plannable: { title: "移动端测试作业", id: 55 },
                        html_url: "/courses/42/assignments/55",
                      },
                    ]
                  : [];
            value = {
              text: url.pathname.endsWith(".ics")
                ? "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR"
                : "while(1);" + JSON.stringify(data),
              link: "",
            };
          } else if (
            url.hostname === "i.sjtu.edu.cn" &&
            url.pathname.includes("kbcx")
          ) {
            value = {
              text: JSON.stringify({
                kbList: [
                  ["高等数学", "周一", 1, "1-2"],
                  ["大学物理", "周三", 3, "3-4"],
                  ["工程导论", "周四", 4, "5-6"],
                  ["线性代数", "周五", 5, "3-4"],
                ].map(([kcmc, , xqj, jcs]) => ({
                  kcmc,
                  xqj,
                  jcs,
                  zcd: "1-20周",
                  cdmc: "东上院 201",
                  xm: "示例教师",
                  kch: "MA101",
                })),
              }),
            };
          } else error = "offline";
        }
        queueMicrotask(() => window.phoneEvent("reply", { key, value, error }));
      },
    };
  });
  await page.goto(shell + "/index.html");
  await page.waitForSelector("#phone-nav");
  assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".titlebar")).display === "none",
  );
  assert.equal(
    await step(() =>
      window.calls.some(
        (x) => x.method === "read" && x.params.url.includes("oc.sjtu.edu.cn"),
      ),
    ),
    false,
  );
  await capture("home");
  assert.equal(await page.locator("#phone-nav md-navigation-tab").count(), 3);
  await tap("[data-nav=agenda]");
  await page.waitForSelector(".plan-days");
  await capture("week");
  assert.equal(await page.locator(".plan-days button").count(), 7);
  const selectedDay = () =>
    page
      .locator(".plan-days [aria-pressed=true]")
      .getAttribute("data-calendar-day");
  const beforeSwipe = await selectedDay();
  await step(() => {
    for (const [type, clientX] of [
      ["pointerdown", 240],
      ["pointerup", 80],
    ]) {
      document.querySelector(".plan-dates").dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 42,
          pointerType: "touch",
          isPrimary: true,
          clientX,
          clientY: 200,
        }),
      );
    }
  });
  assert.notEqual(await selectedDay(), beforeSwipe);
  await tap("[data-calendar-today]");
  assert.equal(await selectedDay(), beforeSwipe);
  for (const view of ["schedule", "month", "week", "month"]) {
    await tap("[data-view=" + view + "]");
    await page.waitForSelector("[data-view=" + view + "][selected]");
    await fits(view);
    assert.equal(await selectedDay(), beforeSwipe);
  }
  assert.ok((await page.locator(".monthly .plan-days button").count()) >= 28);
  await tap(".monthly .plan-days button[aria-current=date]");
  await tap("[data-action=agenda-add]");
  await page.locator("#agenda-add-task [name=title]").fill("图书馆小组讨论");
  await tap("#agenda-add-task [type=submit]");
  await page.waitForSelector(".plan-row.task");
  await page.waitForSelector(".plan-days [aria-pressed=true] .event-dot");
  await capture("calendar");
  await tap(".plan-row [data-todo]");
  await page.waitForSelector(".plan-row.done");
  await tap(".plan-row [data-delete-todo]");
  await tap("[data-nav=tabs]");
  await tap("[data-activate-id='1']");
  await page.waitForSelector(".widget-grid");
  await tap("[data-action=canvas-add]");
  await page.locator("#canvas-add-task [name=title]").fill("手机端本机待办");
  await tap("#canvas-add-task [type=submit]");
  await page.getByText("手机端本机待办", { exact: true }).first().waitFor();
  await page.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem("gesus-preview") || "{}").todos
        ?.length === 1,
  );
  await page.reload();
  await page.getByText("手机端本机待办", { exact: true }).first().waitFor();
  await tap("[data-nav=profile]");
  await page.waitForSelector(".phone-profile");
  await capture("profile");
  await tap("[data-phone-cmd=tools]");
  await tap("[data-cmd=canvas-plus]");
  await page.waitForSelector("#canvas-options");
  await capture("canvas-plus");
  await tap("[data-settings-open=addons]");
  await page.waitForSelector("#login-sites");
  await route("settings/extensions");
  await page.locator("#script-file").setInputFiles({
    name: "demo.user.js",
    mimeType: "text/javascript",
    buffer: Buffer.from(
      "// ==UserScript==\n// @name Sample\n// @match https://example.org/*\n// @grant none\n// ==/UserScript==\ndocument.title='Sample'",
    ),
  });
  await page.waitForSelector("[data-script]");
  assert.equal(await page.isChecked("[data-script]"), false);
  page.once("dialog", (dialog) => dialog.accept());
  await tap("[data-script]");
  await page.waitForSelector("[data-script]:checked");
  for (const host of [
    "*.example.org",
    "jaccount.sjtu.edu.cn",
    "gesus.invalid",
  ]) {
    await page.locator("#script-file").setInputFiles({
      name: "invalid.user.js",
      mimeType: "text/javascript",
      buffer: Buffer.from(
        "// ==UserScript==\n// @name Invalid\n// @match https://" +
          host +
          "/*\n// @grant none\n// ==/UserScript==",
      ),
    });
  }
  assert.equal(await page.locator("[data-script]").count(), 1);
  await route("home");
  await tap("[data-action=edit]");
  await tap("[data-action=library]");
  assert.equal(await page.locator(".catalog-card").count(), 22);
  await fits("widget picker");
  await tap("#dialog [data-action=dialog-close]");
  await tap("[data-action=edit]");
  await api("preferences.patch", {
    widgets: widgets.map((id) => ({ id, enabled: true, width: 2 })),
  });
  await page.waitForFunction(
    () => document.querySelectorAll(".widget-grid>.widget").length === 22,
  );
  const sizes = [
    [320, 680, "zh-CN"],
    [360, 780, "zh-CN"],
    [412, 890, "en-US"],
    [740, 360, "en-US"],
  ];
  for (const theme of ["dark", "light"])
    for (const [width, height, language] of process.argv.includes("--quick")
      ? sizes.slice(0, 1)
      : sizes) {
      await page.setViewportSize({ width, height });
      await api("preferences.patch", { language, theme });
      await page.waitForFunction(
        (t) => document.documentElement.dataset.theme === t,
        theme,
      );
      for (const name of [
        "home",
        "calendar",
        "bookmarks",
        "downloads",
        "reading",
        "history",
        ...[
          "appearance",
          "appearance/reader",
          "startup",
          "downloads",
          "languages",
          "privacy",
          "gc",
          "addons",
          "extensions",
          "about",
          "canvas",
          "booking",
        ].map((s) => "settings/" + s),
      ]) {
        await route(name);
        await fits(theme + " " + width + " " + name);
        seen.push(name);
      }
    }
  await page.setViewportSize({ width: 360, height: 780 });
  await api("preferences.patch", { language: "zh-CN" });
  await route("home");
  await tap("[data-nav=profile]");
  await tap("[data-phone-cmd=account]");
  await page.waitForSelector("#campus-consent");
  await fits("consent");
  await tap("#consent-check");
  await tap('#campus-consent [value="allow"]');
  await page.waitForFunction(
    () => document.querySelector("#content").dataset.route === "web",
  );
  const { active } = await api("state");
  assert.deepEqual(
    await page.evaluate(() =>
      window.calls
        .filter((x) => x.method === "load" && x.params.mySjtu)
        .map((x) => x.params),
    ),
    [
      {
        id: active,
        url: "https://oc.sjtu.edu.cn/login/openid_connect",
        mySjtu: true,
      },
    ],
  );
  await page.evaluate(
    (id) =>
      window.phoneEvent("page", {
        id,
        url: "https://oc.sjtu.edu.cn/",
        title: "Canvas",
        event: "finish",
        back: false,
        forward: false,
      }),
    active,
  );
  await page.waitForFunction(() =>
    window.scripts.some((s) => s.source.includes("function canvasTools")),
  );
  const source = await step(
    () =>
      window.scripts.find((s) => s.source.includes("function canvasTools"))
        .source,
  );
  const canvas = await context.newPage();
  canvas.setDefaultTimeout(4500);
  await canvas.goto(site);
  await canvas.evaluate(source);
  await canvas.waitForSelector("#gesus-dashboard");
  await canvas.waitForSelector("#gesus-plan .add");
  for (const width of [320, 360, 412]) {
    await canvas.setViewportSize({ width, height: 780 });
    assert.equal(
      await canvas.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
  await canvas.locator("#gesus-plan .add").tap();
  await canvas.locator('#gesus-plan [name="title"]').fill("工程数学复习");
  await canvas.locator("#gesus-plan form button").first().tap();
  await canvas.getByText("工程数学复习").first().waitFor();
  await canvas.setViewportSize({ width: 360, height: 780 });
  await canvas.evaluate(() => window.scrollTo(0, 0));
  await capture("canvas", canvas);
  await api("preferences.patch", { theme: "dark" });
  const darkSource = await (
    await page.waitForFunction(
      () =>
        window.scripts.find(
          (s) =>
            s.source.includes("function canvasTools") &&
            s.source.includes('"theme":"dark"'),
        )?.source,
    )
  ).jsonValue();
  await canvas.evaluate(darkSource);
  await canvas.waitForSelector('html[data-gesus-canvas="dark"]');
  await canvas.waitForSelector("#gesus-plan .add");
  await capture("canvas-dark", canvas);
  for (const subpath of [
    "assignments/1",
    "grades",
    "modules",
    "files",
    "pages/1",
  ]) {
    await canvas.goto(site + "/courses/42/" + subpath);
    await canvas.evaluate(() => {
      document.getElementById("content").innerHTML =
        '<h1>AssignmentWithAVeryLongTitleOnMobileDevices</h1><div class="user_content"><table style="width:1100px"><tr><td style="min-width:900px">Course material</td></tr></table></div>';
    });
    for (const script of [source, darkSource]) {
      await canvas.evaluate(script);
      for (const width of [320, 360, 412]) {
        await canvas.setViewportSize({ width, height: 740 });
        assert.equal(
          await canvas.evaluate(() => document.documentElement.scrollWidth),
          width,
          subpath,
        );
      }
    }
  }
  const s = await api("state");
  assert.equal(s.campus?.canvas?.data.user_id, "42");
  assert.equal(s.campus.canvas.data.assignments[0].title, "移动端测试作业");
  assert.equal(JSON.stringify(s.campus).includes("/feeds/calendars"), false);
  assert.ok(
    await step(() =>
      window.calls.some(
        (x) =>
          x.method === "load" &&
          x.params.url === "https://oc.sjtu.edu.cn/login/openid_connect",
      ),
    ),
  );
  await api("preferences.patch", { language: "zh-CN" });
  await tap("[data-nav=agenda]");
  await tap("[data-view=schedule]");
  await page.waitForSelector(".plan-grid button");
  await tap(".plan-grid button");
  await page.waitForSelector("#calendar-details .plan-row.class");
  await page.waitForFunction(
    () => !document.querySelector("#toast")?.getAnimations().length,
  );
  await page.locator("#toast").evaluate((el) => (el.hidden = true));
  await page.locator("#content").evaluate((el) => (el.scrollTop = 0));
  await capture("schedule-dark");
  await api("preferences.patch", { theme: "light" });
  await page.waitForSelector('html[data-theme="light"]');
  await capture("schedule");
  for (const [width, height] of [
    [320, 680],
    [360, 780],
    [412, 890],
    [740, 360],
  ]) {
    await page.setViewportSize({ width, height });
    await fits("timetable " + width);
  }
  await page.setViewportSize({ width: 360, height: 780 });
  assert.ok(
    !(await step(() =>
      window.calls.some((x) => x.method === "close" && x.params.id !== 1),
    )),
  );
  await tap("[data-nav=tabs]");
  await fits("tabs");
  await tap("[data-activate-id='1']");
  await page.waitForSelector(".widget-grid");
  await api("auth.consent", { allow: false, clear_cache: true });
  assert.equal((await api("state")).campus, undefined);
  assert.equal(
    await step(() => localStorage.getItem("gesus-canvas-data")),
    null,
  );
  await api("preferences.patch", { theme: "dark", restore_tabs: true });
  const { tab_id: id } = await api("browser.tabs", {
    action: "create",
    url: "https://example.org/",
  });
  async function finish(url, marker) {
    await page.evaluate(
      ([id, url]) =>
        window.phoneEvent("page", {
          id,
          url,
          title: "Test",
          event: "finish",
          back: false,
          forward: false,
        }),
      [id, url],
    );
    if (marker)
      await page.waitForFunction(
        ([url, marker]) =>
          window.scripts.some(
            (s) => s.url === url && s.source.includes(marker),
          ),
        [url, marker],
      );
  }
  await finish("https://example.org/", "document.title='Sample'");
  await finish("https://example.org.invalid/", "function detectMedia");
  await finish("https://booking.gc.sjtu.edu.cn/", "function bookingTools");
  await finish("https://labbooking.gc.sjtu.edu.cn/", "function bookingTools");
  await finish("https://libseat.sjtu.edu.cn/", "function bookingTools");
  await finish("https://make.sjtu.edu.cn/", "function projectPlus");
  await finish("https://oc.sjtu.edu.cn.invalid/", "function detectMedia");
  await finish("https://jaccount.sjtu.edu.cn/login?code=private");
  await finish(
    "https://example.org/#access_token=private",
    "function detectMedia",
  );
  const scripts = await step(() => window.scripts);
  for (const { source } of scripts) new Function(source);
  assert.equal(
    scripts.filter((s) => s.source.includes("document.title='Sample'")).length,
    2,
  );
  assert.ok(scripts.some((s) => s.source.includes("function reader(")));
  assert.ok(
    !scripts.some(
      (s) =>
        s.url.includes("jaccount.sjtu") ||
        (s.url.includes(".invalid") &&
          s.source.includes("function canvasTools")),
    ),
  );
  assert.ok(
    !(await step(() =>
      ["gesus-tabs", "gesus-preview"].some((k) =>
        localStorage.getItem(k).includes("=private"),
      ),
    )),
  );
  await finish("https://example.org/article", "function detectMedia");
  await page.reload();
  await page.waitForSelector("#phone-nav");
  const restored = await api("state");
  assert.equal(
    restored.tabs.find((t) => t.id === restored.active).url,
    "https://example.org/article",
  );
  await tap("[data-nav=tabs]");
  await tap("[data-phone-cmd=new]");
  await page.waitForSelector(".widget-grid");
  await api("preferences.patch", { restore_tabs: false });
  await page.reload();
  await page.waitForSelector(".widget-grid");
  const clean = await api("state");
  assert.deepEqual(
    clean.tabs.map((t) => t.url),
    ["gc://home"],
  );
  await page.close();
  await checkBrowser(context, capture);
  await checkLanguages(browser, serveFixture);
  assert.deepEqual(errors, []);
  console.log(
    seen.length +
      " route/viewport checks, 22 widgets, tasks, scripts, tabs and offline Canvas passed",
  );
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
