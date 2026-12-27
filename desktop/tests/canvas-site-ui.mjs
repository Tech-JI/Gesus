import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Use a routed, offline origin so that even the cookie jar belongs only to
// this test. The sidebar + explicit native white backgrounds reproduce the
// mixed light/dark page that a shadow-root-only test misses.
export async function canvasSiteUI(browser, dir) {
  const [init, grades, board, css, site, palette] = await Promise.all(
    [
      "canvas.js",
      "grades.js",
      "dashboard.js",
      "canvas.css",
      "site.css",
      "../../../../desktop/src/palette.js",
    ].map((file) =>
      readFile(
        new URL("../../crates/desktop/src/addons/" + file, import.meta.url),
        "utf8",
      ),
    ),
  );
  const settings = {
    dashboard: true,
    grades: true,
    en: false,
    theme: "system",
    accent: "#406a45",
    style: "soft",
    background: "grid",
    site: true,
  };
  const code = (changes) =>
    `(${init})(${JSON.stringify({ ...settings, ...changes })},${grades},${board},${JSON.stringify(css)},${palette.replace("export default ", "")},${JSON.stringify(site)})`;
  const ctx = await browser.newContext({
    colorScheme: "dark",
    reducedMotion: "reduce",
    viewport: { width: 1360, height: 900 },
  });
  const errors = [],
    requests = [];
  let failed = false;
  const origin = "https://oc.sjtu.edu.cn";
  const courses = [
    "Discrete Mathematics",
    "Honors Calculus IV",
    "Physics Lab II",
    "Introduction to Logic Design",
    "Physics II",
    "Programming and Data Structures",
  ].map((name, i) => ({
    id: i + 1,
    name,
    course_code: [
      "MATH2030J",
      "MATH2560J",
      "PHYS2410J",
      "ECE2700J",
      "PHYS2400J",
      "ECE2800J",
    ][i],
    enrollments: [{ type: "student", computed_current_score: 95 - i * 3 }],
  }));
  const planner = [
    {
      course_id: 1,
      plannable_type: "assignment",
      plannable: { title: "Problem Set 3" },
      html_url: "/courses/1/assignments/4",
    },
    {
      course_id: 2,
      plannable_type: "quiz",
      plannable: { title: "Quiz 5" },
      html_url: "/courses/2/quizzes/5",
      submissions: { graded: true },
    },
    {
      plannable_type: "planner_note",
      plannable: { course_id: 1, title: "Office hours" },
    },
    {
      plannable_type: "planner_note",
      plannable: { title: "Personal reminder" },
    },
  ].map((row, i) => ({
    ...row,
    plannable_date: `2026-12-${22 + i}T08:00:00Z`,
  }));
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, origin);
    assert.equal(route.request().method(), "GET");
    const path = url.pathname;
    if (path.startsWith("/api/")) {
      requests.push(url);
      if (path.endsWith("items") && failed)
        return route.fulfill({ status: 503, body: "" });
      return route.fulfill({
        json: path.endsWith("courses")
          ? courses
          : path.endsWith("items")
            ? planner
            : [],
      });
    }
    const course = path.startsWith("/courses/");
    return route.fulfill({
      contentType: "text/html;charset=utf-8",
      body: `<!doctype html>
    <style>
      *{box-sizing:border-box} body{background:white;font:15px/1.5 system-ui;margin:0;color:#263644}#application{background:#fff;min-height:100vh;padding-left:74px}
      #wrapper,#content,#right-side,#breadcrumbs{background-color:#fff;color:#111}a{color:#0085ef;text-decoration:none}
      .ic-app-header{background:#374758;width:74px;position:fixed;inset:0 auto 0 0;color:white;display:flex;flex-direction:column;gap:16px;text-align:center;padding-top:20px}
      .ic-app-header a{display:block;color:white;padding:12px 0;font-size:13px}#header .ic-app-header__menu-list-item--active a{background:white;color:#247}
      #main{display:flex;gap:30px;padding:26px} #content{min-width:0;flex:1}#breadcrumbs{font-size:18px;margin:0 26px;padding:18px 0;border-bottom:1px solid #ccd}
      #right-side-wrapper{width:256px}#left-side{width:156px}#section-tabs a{display:block;padding:8px 10px}#section-tabs .active{border-left:3px solid}
      #right-side h3,h2{font-size:16px;border-bottom:1px solid #ccd;padding-bottom:8px}#right-side .muted{color:#777}
      .btn,input{font:inherit;background:#f5f5f5;border:1px solid #ddd;padding:7px 11px;border-radius:5px;color:black}
      .btn-primary{background:#2572bc;color:white}.table{width:100%;border-collapse:collapse;background:white;color:#000}td,th{text-align:left;padding:12px;border-bottom:1px solid #ddd}
      @media(max-width:960px){#right-side-wrapper,#left-side{display:none}#main{padding:12px}}
    </style>
    <script>window.ENV={current_user_id:17};if (!localStorage.getItem("gesus:dashboard:17")) localStorage.setItem("gesus:dashboard:17",JSON.stringify({notes:[{day:"2026-12-24",title:"Legacy",url:"https://not-a-course.invalid/"}]}));</script>
    <div id="application">
    <header id="header" class="ic-app-header"><b>交大</b>${["账户", "控制面板", "课程", "小组", "日历", "收件箱", "历史", "帮助"].map((item, i) => `<div class="ic-app-header__menu-list-item ${i === (course ? 2 : 1) ? "ic-app-header__menu-list-item--active" : ""}"><a class="ic-app-header__menu-list-link" href="/">${item}</a></div>`).join("")}</header>
    <div id="wrapper">${course ? '<div id="breadcrumbs"><a href="/courses/1">MATH2030J</a>  /  Discrete Mathematics</div>' : ""}
    <div id="main">${course ? '<div id="left-side"><nav id="section-tabs"><a class="active" href="/courses/1">Home</a><a href="/courses/1/assignments">Assignments</a><a href="/courses/1/grades">Grades</a><a href="/courses/1/files">Files</a></nav></div>' : ""}
    <main id="content">${
      course
        ? `<h1>Discrete Mathematics</h1><h2>Recent activity</h2>
    <table class="table" id="grades_summary"><thead><tr><th>Assignments</th><th>Status</th></tr></thead><tbody><tr><td><a href="/courses/1/assignments/4">Problem Set 3</a></td><td>Due Dec 22</td></tr><tr><td>Problem Set 2</td><td class="text-success">Submitted</td></tr></tbody></table>
    <p><input placeholder="Search assignments"> <button class="btn btn-primary">Search</button></p>
    <div class="user_content"><p style="color: black">Review your proof before submission.</p><div style="background:rgb(219, 72, 8);color:white;width:74px;height:20px" id="art"></div></div>`
        : '<div id="dashboard">Native</div>'
    }</main>
    <aside id="right-side-wrapper"><div id="right-side"><h3>即将发生</h3><a href="/courses/1">Report · Solar cells</a><div class="muted">Physics Lab II · 12 月 31 日</div>
    <div id="recent_feedback"><h3>最近反馈</h3><p><a href="/courses/1/grades">Final Exam</a><br>16 分，满分 130 分</p></div>
    <button class="btn">查看评分</button></div></aside></div></div></div>`,
    });
  });
  await ctx.addInitScript({ content: code() });
  const create = async (path) => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    page.setDefaultTimeout(4000);
    await page.clock.install({ time: new Date("2026-12-23T08:00:00Z") });
    await page.goto(origin + path);
    await page.locator("#right-side #gesus-plan .task").first().waitFor();
    return page;
  };
  const paint = (p, changes) => p.evaluate(code(changes));
  const bg = (p, selector) =>
    p
      .locator(selector)
      .first()
      .evaluate((e) => getComputedStyle(e).backgroundColor);
  const tasks = (p) => p.locator("#gesus-plan .task b").allInnerTexts();
  const add = async (p, title) => {
    await p.locator("#gesus-plan .add").click();
    await p.locator("#gesus-plan [name=title]").fill(title);
    await p.locator("#gesus-plan form button").click();
    await p.locator(".task").filter({ hasText: title }).first().waitFor();
  };
  try {
    const main = await create("/");
    await main.locator(".grid article").first().waitFor();
    assert.equal((await tasks(main)).length, 5);
    assert.equal(await main.locator(".tasks a[href*='invalid']").count(), 0);
    for (const sel of [
      "html",
      "body",
      "#wrapper",
      "#content",
      "#header",
      "#right-side",
      ".btn",
      "#gesus-plan .canvas",
    ])
      assert.notEqual(await bg(main, sel), "rgb(255, 255, 255)", sel);
    assert.equal(
      await main
        .locator("#gesus-plan .canvas")
        .evaluate((e) => getComputedStyle(e).colorScheme),
      "dark",
    );
    await main.screenshot({ path: join(dir, "canvas-site-dark.png") });
    await main.emulateMedia({ colorScheme: "light" });
    await main.waitForFunction(
      () =>
        getComputedStyle(
          document
            .querySelector("#gesus-plan")
            .shadowRoot.querySelector(".canvas"),
        ).colorScheme === "light",
    );
    await main.screenshot({ path: join(dir, "canvas-site-light.png") });
    await main.emulateMedia({ colorScheme: "dark" });
    await main.waitForFunction(
      () =>
        getComputedStyle(
          document
            .querySelector("#gesus-plan")
            .shadowRoot.querySelector(".canvas"),
        ).colorScheme === "dark",
    );
    const newDesign = {
      accent: "sage",
      cover: "compact",
      search: false,
      card_tasks: false,
      grades: "hidden",
      progress: "bar",
      group_dates: true,
    };
    await paint(main, { design: newDesign });
    assert(!(await main.locator(".search").first().isVisible()));
    assert(!(await main.locator(".due").first().isVisible()));
    assert.equal(await main.locator(".result").count(), 0);
    assert((await main.locator(".day-header").count()) > 0);
    assert.equal(
      await main.locator(".summary").getAttribute("data-progress"),
      "bar",
    );
    assert.equal(
      (await main.locator(".cover").first().boundingBox()).height,
      54,
    );
    await main.screenshot({ path: join(dir, "canvas-site-compact.png") });
    await paint(main, {});
    assert(await main.locator(".search").first().isVisible());
    assert(await main.locator(".due").first().isVisible());
    await main.locator(".privacy").click();
    await main.locator("#recent_feedback").waitFor({ state: "hidden" });
    await main.locator(".privacy").click();
    await main.locator("#recent_feedback").waitFor();
    await main.locator(".original").click();
    await main.locator("#dashboard").waitFor();
    assert(!(await main.locator("#gesus-plan").isVisible()));
    await main.locator(".original").click();
    await main.locator("#gesus-plan").waitFor();
    const one = await create("/courses/1");
    assert.deepEqual(await tasks(one), ["Problem Set 3", "Office hours"]);
    await paint(one, { design: { course_plan: false } });
    assert.equal(await one.locator("#gesus-plan").count(), 0);
    await paint(one, {});
    await one.locator("#gesus-plan .task").first().waitFor();
    assert(
      requests.some(
        (u) => u.searchParams.get("context_codes[]") === "course_1",
      ),
    );
    assert.equal(
      requests.filter((u) => u.pathname.endsWith("/courses")).length,
      1,
    );
    assert.equal(await bg(one, "#art"), "rgb(219, 72, 8)");
    assert.notEqual(await bg(one, "#grades_summary"), "rgb(255, 255, 255)");
    await one.screenshot({ path: join(dir, "canvas-course-dark.png") });
    await add(one, "Proof draft");
    await main.locator(".task").filter({ hasText: "Proof draft" }).waitFor();
    await main
      .locator(".task")
      .filter({ hasText: "Proof draft" })
      .locator("input")
      .check();
    await one
      .locator(".task.done")
      .filter({ hasText: "Proof draft" })
      .waitFor();
    await one.locator("[data-edit]").click();
    await one.locator("[name=title]").fill("Proof revision");
    await paint(one, { theme: "light", accent: "#942954", style: "compact" });
    assert.equal(
      await one.locator("[name=title]").inputValue(),
      "Proof revision",
    );
    await one.locator("form button").click();
    await main.locator(".task").filter({ hasText: "Proof revision" }).waitFor();
    await one.screenshot({ path: join(dir, "canvas-course-light.png") });
    const two = await create("/courses/2/assignments");
    assert.deepEqual(await tasks(two), ["Quiz 5"]);
    await Promise.all([
      add(two, "Calculus workbook"),
      add(one, "Proof by induction"),
    ]);
    await main
      .locator(".task")
      .filter({ hasText: "Calculus workbook" })
      .waitFor();
    await main
      .locator(".task")
      .filter({ hasText: "Proof by induction" })
      .waitFor();
    await two.locator("[data-filter=open]").click();
    assert.deepEqual(await tasks(two), ["Calculus workbook"]);
    await two.locator("[data-delete]").click();
    await main
      .locator(".task")
      .filter({ hasText: "Calculus workbook" })
      .waitFor({ state: "detached" });
    failed = true;
    await one.locator(".refresh").click();
    await one.locator(".notice").filter({ hasText: "不可用" }).waitFor();
    assert.deepEqual(await tasks(one), [
      "Proof by induction",
      "Proof revision",
    ]);
    failed = false;
    await one.locator(".refresh").click();
    await one.locator(".task").filter({ hasText: "Problem Set 3" }).waitFor();
    await one.setViewportSize({ width: 720, height: 900 });
    await one.locator("#content #gesus-plan").waitFor();
    assert.equal(await one.locator("#gesus-plan").count(), 1);
    await one.evaluate(() => history.pushState({}, "", "/courses/2/modules"));
    await one.locator(".task").filter({ hasText: "Quiz 5" }).waitFor();
    assert.deepEqual(await tasks(one), ["Quiz 5"]);
    await one.evaluate(() =>
      history.pushState({}, "", "/courses/2/quizzes/7/take"),
    );
    await one.locator("#gesus-plan").waitFor({ state: "detached" });
    await paint(main, { site: false });
    assert.equal(await bg(main, "#right-side"), "rgb(255, 255, 255)");
    await paint(main, { site: false, grades: false, dashboard: false });
    assert.equal(await main.locator("#gesus-plan,#gesus-dashboard").count(), 0);
    assert(await main.locator("#dashboard").isVisible());
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}
