import { defaults, sizeWidget } from "../src/model.ts";
import assert from "node:assert/strict";
import { join } from "node:path";

// Mock only the desktop bridge. Never sign in or call a campus site in CI.
export async function plannerUI(browser, url, dir) {
  const page = await browser.newPage({
    viewport: { width: 1290, height: 850 },
    reducedMotion: "reduce",
  });
  const errors = [],
    lookups = [],
    opened = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.clock.install({ time: new Date("2026-12-28T06:00:00Z") });
  const prefs = defaults();
  prefs.campus_consent = true;
  prefs.widgets = [
    sizeWidget({ id: "planner", width: 1, height: 4 }),
    sizeWidget({ id: "schedule", width: 2 }),
  ];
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
  const scope = "c".repeat(64);
  const times = [
    ["08:00", "08:45"],
    ["08:55", "09:40"],
    ["10:00", "10:45"],
    ["10:55", "11:40"],
    ["12:00", "12:45"],
    ["12:55", "13:40"],
    ["14:00", "14:45"],
    ["14:55", "15:40"],
    ["16:00", "16:45"],
    ["16:55", "17:40"],
    ["18:00", "18:45"],
  ];
  const axes = times.map(([beginTime, endTime]) => ({ beginTime, endTime }));
  const sections = [1, 2, 3].map((i) => ({
    termId: "spring",
    termName: "SP2027",
    lessonTaskId: "class" + i,
    courseId: "a",
    courseCode: "AI1201",
    courseName: "人工智能基础（A）",
    lessonClassName: "SP2027-" + i,
    teacherName: i === 3 ? "晏老师" : "黄老师",
    professionLimit: 0,
    maxNum: "90",
    studentNum: i === 2 ? 91 : 90,
    totalCredit: 3,
    token: String(i).repeat(64),
  }));
  function meeting(lessonTaskId, date, n) {
    return {
      termId: "spring",
      lessonTaskId,
      lessonDate: "2027-02-" + date,
      sectionBeginTime: times[n][0],
      sectionEndTime: times[n][1],
      adjustStatus: 0,
    };
  }
  const existing = (id, code, title, dates, n) =>
    dates.flatMap((d) =>
      [n, n + 1].map((i) => ({
        ...meeting(id, d, i),
        courseId: id,
        courseCode: code,
        courseName: title,
        lessonClassName: "SP2027-1",
      })),
    );
  const snapshot = {
    scope,
    confirmed: ["y", "z"],
    preview: {
      success: true,
      data: { electTurn: { electTurnId: "r" }, lessonTasks: sections },
    },
    axis: { success: true, data: { sections: { am: axes, pm: [], em: [] } } },
    occupied: {
      data: {
        draft: [],
        drop: [],
        elected: [],
        studied: [
          ...existing("x", "ECE2800J", "程序设计与数据结构", [17, 24], 1),
          ...existing("y", "HIS1020J", "全球视野中的中国历史", [19, 26], 4),
          ...existing("z", "POL2610J", "中国的周边外交", [18, 25], 6),
        ],
      },
    },
  };
  sections.push({
    ...sections[0],
    courseCode: "ART2010J",
    courseName: "科学、艺术与哲学",
    courseId: "art",
    lessonTaskId: "art1",
    lessonClassName: "Science, Art and PhilosophySP2027",
    teacherName: "",
    token: "9".repeat(64),
  });
  let mode = "closed";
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
    if (method === "browser.tabs") opened.push(p.url);
    if (method === "ui.atlas" && p.directory)
      json = { result: [{ code: "AI1201", id: 89 }] };
    else if (method === "ui.atlas") {
      assert.equal(p.code, "AI1201");
      json = {
        result: {
          count: 2,
          results: [
            { course_code: "AI1201J", id: 17 },
            {
              course_code: "AI1201",
              id: 45,
              review_count: 17,
              last_offered: "25FA",
            },
          ],
        },
      };
    }
    if (method === "campus.query" && p.service === "schedule")
      json = { result: { classes: [] } };
    if (method === "campus.query" && p.service === "planner") {
      lookups.push(p.kind);
      assert(["rounds", "preview", "calendar"].includes(p.kind));
      if (mode === "login") json = { status: "needs_login" };
      else if (mode === "busy") json = { status: "gc_busy" };
      else if (mode === "offline") json = { status: "unavailable" };
      else if (p.kind === "rounds")
        json = {
          result:
            mode === "closed"
              ? []
              : [
                  {
                    electTurnId: "r",
                    electTurnName: "2027 Spring (Round A-1)",
                    beginTime: "2026-12-28 13:00",
                    endTime: "2027-01-11 13:00",
                  },
                ],
        };
      else if (p.kind === "preview") json = { result: snapshot };
      else if (mode === "partial" && p.section === "class3")
        json = { status: "unavailable" };
      else {
        const data = (p.section === "class2" ? [17, 24] : [18, 25]).flatMap(
          (d) => [0, 1].map((n) => meeting(p.section, d, n)),
        );
        json = { result: { success: true, total: data.length, data } };
      }
    }
    await route.fulfill({ json });
  });
  const start = page.locator("[data-planner-entry]");
  const act = (name, id = "") =>
    page
      .locator(
        '[data-plan="' + name + '"]' + (id ? '[data-id="' + id + '"]' : ""),
      )
      .first()
      .click();
  try {
    await page.goto(url);
    await start.filter({ hasText: "选课社区未开放" }).waitFor();
    await page.screenshot({ path: join(dir, "planner-entry.png") });
    await start.click();
    await page
      .locator(".cp-note")
      .filter({ hasText: "当前非选课期" })
      .waitFor();
    mode = "login";
    await act("retry");
    await page.locator("[data-plan=login]").waitFor();
    await page.keyboard.press("Escape");
    mode = "offline";
    await start.click();
    await page.locator(".cp-note").filter({ hasText: "检查网络" }).waitFor();
    mode = "busy";
    await act("retry");
    await page
      .locator(".cp-note")
      .filter({ hasText: "服务暂时出错" })
      .waitFor();
    mode = "open";
    await act("retry");
    await page.locator("[data-search]").waitFor();
    await page.mouse.click(5, 6);
    await page.locator("#dialog").waitFor({ state: "hidden" });
    await start.filter({ hasText: "本轮已录取 2 个班" }).waitFor();
    const receipt = await start.innerText();
    assert(receipt.includes("中国的周边外交") && receipt.includes("HIS1020J"));
    assert(!receipt.includes("ECE2800J"));
    assert.match(receipt, /GC.*录取/s);
    assert.match(receipt, /不含本机方案/);
    assert.match(receipt, /14:00/);
    await page.screenshot({ path: join(dir, "planner-enrolled.png") });
    const cached = lookups.length;
    await page.locator("[data-planner-open]").click();
    await act("expand", "art");
    const single = page.locator('[data-plan="section"][data-id="art1"]');
    assert((await single.innerText()).includes("单班"));
    assert(!(await single.innerText()).includes("PhilosophySP2027"));
    await page.screenshot({ path: join(dir, "planner-sections.png") });
    assert.match(
      await page.locator(".cp-boundary").innerText(),
      /不会提交选课/,
    );
    await page.locator("[data-search]").fill("nonexistent");
    assert.match(await page.locator(".cp-tabs").innerText(), /0\/2/);
    assert.match(await page.locator(".cp-list").innerText(), /没有匹配/);
    await act("clear");
    assert.equal(await page.locator("[data-search]").inputValue(), "");
    await page.locator("[data-search]").fill("AI1201");
    assert.match(await page.locator(".cp-tabs").innerText(), /1\/2/);
    assert.equal(lookups.length, cached);
    await act("expand", "a");
    assert.equal(lookups.includes("calendar"), false);
    await act("facts");
    await page.locator(".cp-facts").filter({ hasText: "17 条评价" }).waitFor();
    assert.match(
      await page.locator(".cp-facts").innerText(),
      /GC 课程说明[\s\S]+25FA/,
    );
    assert.match(
      await page.locator(".cp-capacity.cp-warning").innerText(),
      /91\/90.*超容量/,
    );
    assert.match(await page.locator(".cp-hint").innerText(), /选课资格或候补/);
    await act("compare");
    await page
      .locator('[data-plan="section"][data-id="class3"]')
      .filter({ hasText: "08:00" })
      .waitFor();
    assert.equal(lookups.filter((x) => x === "calendar").length, 3);
    await page
      .locator(".cp-section")
      .filter({ hasText: "冲突 ECE2800J" })
      .waitFor();
    assert.match(
      await page.locator(".cp-section").first().innerText(),
      /共 2 天 · 3 小时/,
    );
    await page
      .locator(".cp-expanded")
      .screenshot({ path: join(dir, "planner-compare.png") });
    await page.locator("[data-search]").fill("");
    await act("section", "class2");
    await page.locator(".cp-block.overlap").first().waitFor();
    const preview = await page.locator(".cp-footer").innerText();
    assert.match(preview, /2\/4/);
    assert.match(preview, /预览/);
    assert.match(preview, /2 个上课日.*2027-02-17.*2027-02-24/);
    assert.equal(prefs.course_plans?.[scope], undefined);
    assert(
      await page
        .locator(".cp-block.overlap b")
        .evaluateAll((labels) =>
          labels.every((el) => el.scrollWidth <= el.clientWidth),
        ),
    );
    await page.screenshot({ path: join(dir, "planner-week.png") });
    mode = "busy";
    await act("retry");
    await page
      .locator(".cp-footer")
      .filter({ hasText: "仍显示上次" })
      .waitFor();
    assert.equal(await page.locator("[data-search]").inputValue(), "");
    assert(await page.locator(".cp-block.overlap").first().isVisible());
    mode = "open";
    const before = lookups.length;
    await act("next");
    await act("jump");
    await act("add");
    assert.match(await page.locator(".cp-footer").innerText(), /本机方案/);
    assert.equal(lookups.length, before);
    await act("section", "class3");
    await page
      .locator(".cp-footer")
      .filter({ hasText: "未发现重叠" })
      .waitFor();
    await act("add");
    await act("plan");
    assert.equal(await page.locator("[data-plan=remove]").count(), 1);
    await page.waitForTimeout(500);
    assert.deepEqual(prefs.course_plans[scope], ["3".repeat(64)]);
    await page.keyboard.press("Escape");
    assert(!(await start.innerText()).includes("AI1201"));
    prefs.theme = "dark";
    await page.reload();
    await start.click();
    await act("plan");
    await page.locator('[data-plan="remove"][data-id="class3"]').waitFor();
    await page.screenshot({ path: join(dir, "planner-dark.png") });
    await page.setViewportSize({ width: 620, height: 840 });
    await act("toggle");
    assert(await page.locator(".cp-week").isVisible());
    assert(
      await page
        .locator(".cp-toolbar span")
        .evaluate(
          (el) =>
            el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight) * 2,
        ),
    );
    await page.screenshot({ path: join(dir, "planner-narrow.png") });
    await act("toggle");
    // Editing other courses during a calendar outage must preserve a saved section.
    sections.push({
      ...sections[0],
      lessonTaskId: "class4",
      courseId: "b",
      courseCode: "TC3000J",
      courseName: "科技写作与交流",
      token: "4".repeat(64),
    });
    mode = "partial";
    await act("retry");
    await page
      .locator(".cp-footer")
      .filter({ hasText: "时间待核对" })
      .waitFor();
    await act("expand", "b");
    await act("section", "class4");
    await page.locator("[data-plan=add]").waitFor();
    assert.equal(await page.locator(".cp-clear").count(), 0);
    await act("add");
    await page.waitForTimeout(500);
    assert.deepEqual(prefs.course_plans[scope], [
      "3".repeat(64),
      "4".repeat(64),
    ]);
    mode = "open";
    await act("retry");
    await act("plan");
    assert.equal(await page.locator(".cp-warning").count(), 0);
    await act("remove", "class4");
    await act("remove", "class3");
    await act("catalog");
    await act("atlas");
    await page.locator("dialog").first().waitFor({ state: "hidden" });
    assert.equal(opened.at(-1), "https://atlas.gcers.org/course/45");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
