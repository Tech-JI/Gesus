import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Use a routed, offline origin so that even the cookie jar belongs only to
// this test. The sidebar + explicit native white backgrounds reproduce the
// mixed light/dark page that a shadow-root-only test misses.
export async function canvasSiteUI(browser, dir) {
  const [init, grades, board, css, site, palette, archive, firstView] =
    await Promise.all(
      [
        "canvas/canvas.js",
        "canvas/grades.js",
        "canvas/dashboard.js",
        "canvas/canvas.css",
        "canvas/site.css",
        "../../../../desktop/src/palette.js",
        "canvas/archive.js",
        "first-view.js",
      ].map((file) =>
        readFile(
          new URL("../../crates/desktop/src/addons/" + file, import.meta.url),
          "utf8",
        ),
      ),
    );
  const settings = {
    dashboard: true,
    archive: true,
    grades: true,
    en: false,
    theme: "system",
    accent: "#406a45",
    style: "soft",
    background: "grid",
    site: true,
  };
  const code = (changes) =>
    `(${init})(${JSON.stringify({ ...settings, ...changes })},${grades},${board},${JSON.stringify(css)},${palette.replace("export default ", "")},${JSON.stringify(site)},${archive})`;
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
    if (path === "/tools/interaction")
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: '<div class="el-table" style="background:white"><div class="el-table__empty-block">暂无数据</div></div>',
      });
    if (path === "/brand/mark.png")
      return route.fulfill({
        path: fileURLToPath(
          new URL("./fixtures/sjtu-canvas-mark.png", import.meta.url),
        ),
      });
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
      :root{--ic-brand-header-image:url("/brand/mark.png")}
      .ic-app-header{background:#374758;width:74px;position:fixed;inset:0 auto 0 0;color:white;display:flex;flex-direction:column;gap:16px;text-align:center}
      .ic-app-header__logomark{height:75px;background:var(--ic-brand-header-image) center/contain no-repeat}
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
    <header id="header" class="ic-app-header"><div class="ic-app-header__logomark-container"><a href="/" class="ic-app-header__logomark" aria-label="上海交通大学"></a></div>${["账户", "控制面板", "课程", "小组", "日历", "收件箱", "历史", "帮助"].map((item, i) => `<div class="ic-app-header__menu-list-item ${i === (course ? 2 : 1) ? "ic-app-header__menu-list-item--active" : ""}"><a class="ic-app-header__menu-list-link" href="/">${item}</a></div>`).join("")}</header>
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
    if (path.startsWith("/courses/")) {
      const plan = page.locator("#right-side #gesus-plan");
      assert((await plan.boundingBox()).height <= 46);
      assert(!(await plan.locator(".tasks").isVisible()));
      await plan.locator("summary").click();
    }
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
    const logo = main.locator(".ic-app-header__logomark");
    const logoImage = () =>
      logo.evaluate((e) => getComputedStyle(e).backgroundImage);
    assert.match(await logoImage(), /brand\/mark\.png/);
    assert.equal(await logo.innerText(), "");
    await main.locator(".grid article").first().waitFor();
    assert.equal((await tasks(main)).length, 5);
    assert.match(
      await main.locator(".course-read").innerText(),
      /Canvas 课程.*UTC\+8/,
    );
    assert.match(
      await main.locator(".week-read").innerText(),
      /Canvas 计划.*UTC\+8/,
    );
    assert.match(
      await main.locator(".scope").innerText(),
      /整周统计.*Canvas 4.*本机 1/,
    );
    assert.match(await main.locator(".task label small").innerText(), /本机/);
    assert.match(
      await main.locator(".result").first().getAttribute("title"),
      /当前成绩/,
    );
    await main.locator(".search input").fill("Discrete");
    assert.equal(await main.locator(".matches").innerText(), "1 / 6");
    await main.locator(".search input").fill("missing");
    assert.equal(await main.locator(".matches").innerText(), "0 / 6");
    assert(await main.locator(".grid .empty").isVisible());
    await main.locator(".clear-search").click();
    assert.equal(await main.locator(".grid article").count(), 6);
    assert(
      await main.locator(".search input").evaluate((e) => e.matches(":focus")),
    );
    await main.locator("#right-side").evaluate((side) =>
      side.insertAdjacentHTML(
        "beforeend",
        `<ul class="todo-list">
      <li id="duplicate"><a href="/courses/1/assignments/4">Problem Set 3</a></li>
      <li id="unique"><a href="/courses/1/assignments/4">Problem Set 3</a><button>Dismiss</button></li></ul>`,
      ),
    );
    assert(await main.locator("#duplicate").isHidden());
    assert(await main.locator("#unique").isVisible());
    await main.locator("#right-side-wrapper").evaluate((wrapper) => {
      const replacement = wrapper.cloneNode(true);
      replacement.querySelector("#gesus-plan").remove();
      replacement
        .querySelector("#duplicate")
        .removeAttribute("data-gesus-duplicate");
      wrapper.replaceWith(replacement);
    });
    await main.locator("#right-side #gesus-plan .task").first().waitFor();
    assert(await main.locator("#duplicate").isHidden());
    await main.locator("#duplicate a").evaluate((a) => {
      a.textContent += " · due tomorrow";
    });
    assert(await main.locator("#duplicate").isVisible());
    await main.locator("#duplicate a").evaluate((a) => {
      a.textContent = "Problem Set 3";
    });
    assert(await main.locator("#duplicate").isHidden());
    assert.equal(await main.locator(".ring").innerText(), "20%");
    await main.locator("[data-filter=done]").click();
    assert.equal(await main.locator(".ring").innerText(), "20%");
    assert.equal((await tasks(main)).length, 1);
    assert(await main.locator("#duplicate").isVisible());
    await main.locator("[data-filter=all]").click();
    assert(await main.locator("#duplicate").isHidden());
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
    assert.match(await logoImage(), /brand\/mark\.png/);
    await main.emulateMedia({ colorScheme: "dark" });
    await main.waitForFunction(
      () =>
        getComputedStyle(
          document
            .querySelector("#gesus-plan")
            .shadowRoot.querySelector(".canvas"),
        ).colorScheme === "dark",
    );
    assert.equal(await main.locator(".outer-label").count(), 0);
    await paint(main, { design: { outer_progress: "month" } });
    await main
      .locator(".outer-label")
      .filter({ hasText: "2026-12 · 1 项待确认" })
      .waitFor();
    assert.equal((await tasks(main)).length, 5);
    planner[0].submitted = false;
    await main.route("**/planner/items?*", (route) => {
      const q = new URL(route.request().url()).searchParams;
      if (
        q.get("start_date") === "2016-01-01" &&
        q.get("end_date") === "2036-12-31"
      )
        return route.fulfill({
          json: [
            ...planner,
            {
              ...planner[1],
              plannable_date: "2026-03-15T08:00:00Z",
              html_url: "/courses/2/quizzes/2",
            },
          ],
        });
      return route.fallback();
    });
    await paint(main, { design: { outer_progress: "all" } });
    await main
      .locator(".outer-label")
      .filter({ hasText: "全部计划 · 2 / 6" })
      .waitFor();
    await main.unroute("**/planner/items?*");
    assert.equal((await tasks(main)).length, 5);
    await main
      .locator("#gesus-plan")
      .screenshot({ path: join(dir, "canvas-double.png") });
    await main.route("**/planner/items?*", (route) => {
      const start = new URL(route.request().url()).searchParams.get(
        "start_date",
      );
      return start === "2026-12-01"
        ? route.fulfill({ status: 403 })
        : route.fallback();
    });
    await paint(main, { design: { outer_progress: "month" } });
    await main.locator(".outer-label").filter({ hasText: "不可用" }).waitFor();
    await main.locator(".task").filter({ hasText: "Problem Set 3" }).waitFor();
    await main.unroute("**/planner/items?*");
    await paint(main, {});
    await main.locator(".task").filter({ hasText: "Problem Set 3" }).waitFor();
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
    assert(await main.locator("#recent_feedback").isHidden());
    assert(await main.locator(".privacy").isDisabled());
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
    assert(await main.locator("#duplicate").isVisible());
    assert(!(await main.locator("#gesus-plan").isVisible()));
    await main.locator(".original").click();
    await main.locator("#gesus-plan").waitFor();
    await main.clock.fastForward(6 * 60000);
    assert.match(
      await main.locator(".course-read.warning").innerText(),
      /过期/,
    );
    assert.match(await main.locator(".week-read.warning").innerText(), /过期/);
    const one = await create("/courses/1");
    assert.deepEqual(await tasks(one), ["Problem Set 3", "Office hours"]);
    await paint(one, { design: { course_plan: false } });
    assert.equal(await one.locator("#gesus-plan").count(), 0);
    await paint(one, {});
    await one.locator("#gesus-plan summary").click();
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
    assert.match(
      await one.locator(".week-read.warning").innerText(),
      /读取失败.*上次成功/,
    );
    assert.deepEqual(await tasks(one), [
      "Proof by induction",
      "Proof revision",
    ]);
    failed = false;
    await one.locator(".refresh").click();
    await one.locator(".task").filter({ hasText: "Problem Set 3" }).waitFor();
    assert.equal(await one.locator(".week-read.warning").count(), 0);
    await one.setViewportSize({ width: 720, height: 900 });
    await one.locator("#content #gesus-plan").waitFor();
    assert.equal(await one.locator("#gesus-plan").count(), 1);
    const move = (path) =>
      one.evaluate(
        (path) => history.pushState({}, "", "/courses/2/" + path),
        path,
      );
    const plan = one.locator("#gesus-plan");
    await move("quizzes/");
    await plan.locator("summary").click();
    await one.locator(".task").filter({ hasText: "Quiz 5" }).waitFor();
    assert.deepEqual(await tasks(one), ["Quiz 5"]);
    await move("modules");
    await plan.waitFor({ state: "detached" });
    const before = requests.length;
    for (const path of [
      "announcements",
      "users",
      "files",
      "discussion_topics",
      "assignments/syllabus",
      "assignments/4",
      "quizzes/7",
      "quizzes/7/take",
      "external_tools/1",
      "interaction",
    ]) {
      await move(path);
      assert.equal(await plan.count(), 0, path);
    }
    assert.equal(requests.length, before, "unrelated pages never fetch a plan");
    await courseLayouts(one, dir, paint, bg);
    await archiveChecks(ctx, origin, dir);
    await paint(main, { site: false });
    assert.equal(await bg(main, "#right-side"), "rgb(255, 255, 255)");
    await paint(main, {
      site: false,
      grades: false,
      dashboard: false,
      archive: false,
    });
    assert.equal(await main.locator("#gesus-plan,#gesus-dashboard").count(), 0);
    assert(await main.locator("#dashboard").isVisible());
    await dashboardPaint(browser, firstView, code, dir);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}

// Execute only the renderer's first-view script at document creation, then
// deliver the full adapter separately, as on a slow browser process.
async function dashboardPaint(browser, firstView, code, dir) {
  const page = await browser.newPage({
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.setDefaultTimeout(4000);
  const origin = "https://oc.sjtu.edu.cn";
  const url = origin + "/dashboard";
  const native = page.locator("#dashboard");
  const original = page.locator(".original");
  const loading = page.locator(".placeholders");
  const disable = () =>
    page.evaluate(
      code({ dashboard: false, grades: false, site: false, archive: false }),
    );
  const color = () =>
    page
      .locator("#application")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let fail = true;
  try {
    await page.clock.install({ time: new Date("2026-12-23T08:00:00Z") });
    await page.addInitScript({ content: `(${firstView})("system")` });
    await page.route("**/*", async (route) => {
      const request = route.request(),
        target = new URL(request.url());
      assert.equal(target.origin, origin);
      assert.equal(request.method(), "GET");
      if (target.pathname.startsWith("/api/")) {
        if (!target.pathname.endsWith("/courses"))
          return route.fulfill({ json: [] });
        await gate;
        return fail
          ? route.fulfill({ status: 503 })
          : route.fulfill({ json: [{ id: 1, name: "Example" }] });
      }
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<!doctype html>
      <style>html,body,#application,#content{background:white;color:#111}</style>
      <script>window.ENV={current_user_id:17}</script>
      <div id="application"><header id="header">Navigation</header>
      <div class="ic-Dashboard"><main id="content"><div id="dashboard">Native cards</div></main>
      <aside id="right-side">Original announcements</aside></div>
      <div class="ic-Dashboard"><form><button>Sign in</button></form></div></div>
      <script>
        window.initialStyles = [
          getComputedStyle(document.querySelector('#application')).backgroundColor,
          getComputedStyle(document.querySelector('#dashboard')).visibility
        ];
      </script>`,
      });
    });
    for (const [scheme, background] of [
      ["light", "rgb(242, 246, 252)"],
      ["dark", "rgb(17, 28, 43)"],
    ]) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(url);
      assert.deepEqual(await page.evaluate(() => window.initialStyles), [
        background,
        "hidden",
      ]);
      assert.equal(await color(), background);
      assert(await native.isHidden());
      for (const selector of ["#header", "#right-side", "form button"])
        assert(await page.locator(selector).isVisible());
      await disable();
      assert(await native.isVisible());
      assert.equal(await color(), "rgb(255, 255, 255)");
    }
    await page.goto(origin + "/courses/1");
    assert(await native.isVisible());
    assert.equal(await color(), "rgb(255, 255, 255)");
    await page.goto(url);
    await page.evaluate(() =>
      document.body.insertAdjacentHTML("beforeend", '<input type="password">'),
    );
    assert(await native.isVisible());
    assert.equal(await color(), "rgb(255, 255, 255)");
    await page.evaluate(code());
    assert(await native.isVisible());
    assert.equal(await page.locator("#gesus-dashboard").count(), 0);
    await page.goto(url);
    await page.clock.fastForward(4100);
    assert(
      await native.isVisible(),
      "Early styles expire if the adapter never arrives",
    );
    await page.goto(url);
    await page.evaluate(() => delete window.ENV);
    await page.evaluate(code({ site: false }));
    assert.equal(await color(), "rgb(255, 255, 255)");
    await page.clock.fastForward(8100);
    assert(await native.isVisible(), "No account context, no curtain");
    assert.equal(await page.locator("#gesus-dashboard").count(), 0);
    await page.goto(url);
    await page.evaluate(code());
    await loading.waitFor();
    assert(await native.isHidden());
    assert(await original.isVisible());
    await page.evaluate(() =>
      document
        .querySelector("#content")
        .insertAdjacentHTML(
          "beforeend",
          '<div id="DashboardCard_Container">Late skeleton</div>',
        ),
    );
    assert(await page.locator("#DashboardCard_Container").isHidden());
    await page.clock.fastForward(8200);
    assert(await native.isHidden(), "Slow course reads keep a single skeleton");
    assert(await page.locator("#right-side").isVisible());
    await page.screenshot({ path: join(dir, "canvas-loading.png") });
    await original.click();
    await native.waitFor();
    assert(await loading.isHidden());
    release();
    await original.click();
    await page.locator(".notice").filter({ hasText: "无法读取课程" }).waitFor();
    assert(await native.isVisible());
    assert(await loading.isHidden());
    fail = false;
    await page.locator(".refresh").click();
    await page.locator(".grid article").waitFor();
    assert(await native.isHidden());
    await original.click();
    await native.waitFor();
    assert(await page.locator("#DashboardCard_Container").isVisible());
    await page.reload();
    await page.evaluate(code());
    assert(await native.isVisible(), "Remember explicit original mode");
    assert(await loading.isHidden());
    await original.click();
    await page.locator(".grid article").waitFor();
    await disable();
    assert(await native.isVisible());
    assert.equal(await page.locator("#gesus-dashboard").count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    release();
    await page.close();
  }
}

// Reproduce percentage-only grades with Canvas's default scheme still present,
// and tables with explicit native colours outside the standard ic-Table class.
async function courseLayouts(page, dir, paint, bg) {
  const plan = page.locator("#gesus-plan");
  const scale = page.locator("#gesus-grades");
  const shot = (name) => page.screenshot({ path: join(dir, name + ".png") });
  const width = async (width) => {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `overflow at ${width}px`,
    );
  };
  await paint(page, { theme: "light" });
  await width(1300);
  await page.addStyleTag({
    content: `
    #grade-summary-content table {min-width: 560px}
    #print-grades-container, #GradeSummarySelectMenuGroup > div {display:flex; align-items:end; justify-content:space-between}
    #GradeSummarySelectMenuGroup > div {justify-content:start; margin-bottom:40px}
    #GradeSummarySelectMenuGroup select {display:block; padding:7px 14px; font:inherit; border:1px solid gray; width:220px}
    .summary, .summary td, .summary th, .el-table, .el-table th, .el-table td, .el-table__empty-block {background:white;color:#909399}
    .el-table, .el-table td, .el-table th { border:1px solid #ddd }
    .el-table table {width:100%;border-collapse:collapse}
    .el-table__empty-block {padding:16px; text-align:center}
    .ig-header,.ig-row {padding:12px;border:1px solid #ccc}
  `,
  });
  await page.evaluate(() => {
    document.querySelector("#section-tabs .active").classList.remove("active");
    document
      .querySelector("#section-tabs")
      .insertAdjacentHTML(
        "beforeend",
        '<a href="/courses/2/interaction" class="active">Interaction</a>',
      );
    document.querySelector("#breadcrumbs").append(" / 答题互动");
    document.querySelector("#content").innerHTML = `
      <div class="el-table el-table--border"><div class="el-table__header-wrapper">
      <table><thead><tr><th>序号</th><th>题目</th><th>类型</th><th>创建时间</th></tr></thead></table></div>
      <div class="el-table__body-wrapper"><div class="el-table__empty-block"><span class="el-table__empty-text">暂无数据</span></div></div></div>`;
    document.querySelector("#right-side-wrapper").hidden = true;
  });
  await paint(page, { theme: "dark" });
  for (const sel of [".el-table", ".el-table th", ".el-table__empty-block"])
    assert.notEqual(await bg(page, sel), "rgb(255, 255, 255)", sel);
  await shot("canvas-interaction-dark");
  await page.locator("#content").evaluate((content) => {
    const frame = document.createElement("iframe");
    frame.className = "tool_launch";
    frame.src = "/tools/interaction";
    content.append(frame);
  });
  const tool = page.frameLocator(".tool_launch");
  await tool.locator("html[data-gesus-canvas-tool]").waitFor();
  assert.notEqual(await bg(tool, ".el-table"), "rgb(255, 255, 255)");
  assert.equal(
    await tool.locator("[data-gesus-canvas], #gesus-plan").count(),
    0,
  );
  await paint(page, { site: false });
  assert.equal(await bg(tool, ".el-table"), "rgb(255, 255, 255)");
  await paint(page, { theme: "dark" });
  await page.evaluate(() => {
    history.pushState({}, "", "/courses/3/assignments");
    document.querySelector("#section-tabs .active").classList.remove("active");
    document
      .querySelector("#section-tabs a[href$='/assignments']")
      .classList.add("active");
    document.querySelector("#breadcrumbs").lastChild.textContent =
      " / Assignments";
    document.querySelector("#content").innerHTML = `
      <div class="header-bar"><input placeholder="Search for Assignment"></div>
      <section class="item-group-container"><h2 class="ig-header">Undated Assignments</h2>
      <div class="ig-row"><a href="#">Final</a></div><div class="ig-row"><a href="#">Mid</a></div></section>`;
  });
  await plan.locator("summary").filter({ hasText: "暂无" }).waitFor();
  assert((await plan.boundingBox()).height <= 46);
  await shot("canvas-assignments-empty");
  await plan.locator("summary").press("Enter");
  for (const sel of [".ring", ".filters", ".tasks"])
    assert(!(await plan.locator(sel).isVisible()));
  await plan.locator(".add").click();
  await plan.locator("[name=title]").fill("Review");
  await width(390);
  await plan.locator("form button").click();
  await plan.locator(".task").waitFor();
  await plan.locator("summary").click();
  await width(1300);
  await paint(page, { en: true });
  await plan.locator("summary").filter({ hasText: "1 open" }).waitFor();
  assert((await plan.boundingBox()).height <= 46);
  await width(390);
  await plan.locator("summary").click();
  await plan.locator(".task").waitFor();
  assert(
    await plan.locator("aside").evaluate((e) => e.scrollWidth <= e.clientWidth),
  );
  await width(1300);
  await paint(page, { theme: "light" });
  await page.evaluate(() => {
    window.ENV.grading_scheme = [
      ["A", 0.94],
      ["A-", 0.9],
      ["B+", 0.87],
      ["B", 0.84],
      ["B-", 0.8],
      ["C+", 0.77],
      ["C", 0.74],
      ["C-", 0.7],
      ["D+", 0.67],
      ["D", 0.64],
      ["D-", 0.61],
      ["F", 0],
    ];
    history.pushState({}, "", "/courses/4/grades/17");
    document.querySelector("#section-tabs .active").classList.remove("active");
    document
      .querySelector("#section-tabs a[href$='/grades']")
      .classList.add("active");
    document.querySelector("#breadcrumbs").lastChild.textContent = " / Grades";
    document.querySelector("#right-side-wrapper").hidden = false;
    document.querySelector("#right-side").innerHTML = `
      <div id="student-grades-right-content"><div class="student_assignment final_grade">Total: <span class="grade">52.4%</span></div>
      <button class="Button btn" id="show_all_details_button">Show All Details</button>
      <div id="assignments-not-weighted"><h2>Assignments are weighted by group:</h2>
      <table class="summary"><thead><tr><th>Group</th><th>Weight</th></tr></thead>
      <tbody>${[
        ["Final", 50],
        ["Mid", 40],
        ["作业", 0],
        ["Quiz", 10],
        ["Bonus", 1],
        ["Total", 101],
      ]
        .map(([group, n]) => `<tr><th>${group}</th><td>${n}%</td></tr>`)
        .join("")}</tbody></table>
      <div id="only_consider_graded_assignments_wrapper"><input type="checkbox" checked> Calculate based only on graded assignments</div></div></div>`;
    document.querySelector("#content").innerHTML = `
      <div id="grade-summary-content">
      <div id="print-grades-container" style="margin-bottom:2.25rem"><h1>Grades for Student</h1><button class="btn">Print Grades</button></div>
      <div id="GradeSummarySelectMenuGroup"><div><label>Course<select><option>Discrete Mathematics</option></select></label>
      <label>Arrange By<select><option>Due Date</option></select></label><button class="btn" type="submit">Apply</button></div></div>
      <div id="assignments"><table id="grades_summary" class="ic-Table">
      <thead><tr><th>Name</th><th>Due</th><th>Status</th><th>Score</th><th>Out of</th></tr></thead>
      <tbody>${[
        "Assignment 1",
        "Assignment 2",
        "Quiz 1",
        "Assignment 3",
        "Quiz 2",
        "Assignment 4",
      ]
        .map(
          (name, i) =>
            `<tr class="student_assignment"><th scope="row" class="title"><a href="#">${name}</a></th><td>Oct ${3 + i * 4} by 11:59pm</td><td></td><td class="assignment_score"><span class="grade">${name.startsWith("Quiz") ? 10 : 100}</span></td><td>${name.startsWith("Quiz") ? 10 : 100}</td></tr>`,
        )
        .join("")}
      <tr class="final_grade"><th>Total</th><td colspan="2"></td><td class="grade">52.4%</td><td></td></tr></tbody></table></div></div>`;
  });
  await page.locator("#right-side #gesus-plan summary").waitFor();
  await page.clock.fastForward(1800);
  assert.equal(await scale.count(), 0);
  assert.equal(
    await page.locator(".final_grade .grade").first().innerText(),
    "52.4%",
  );
  await shot("canvas-grades-percent");
  await paint(page, { theme: "dark" });
  for (const sel of [
    ".summary th",
    ".summary td",
    "#grades_summary th",
    "#student-grades-right-content",
  ])
    assert.notEqual(await bg(page, sel), "rgb(255, 255, 255)", sel);
  await page
    .locator("#student-grades-right-content .final_grade")
    .evaluate((e) =>
      e.insertAdjacentHTML(
        "beforeend",
        ' (<span id="final_letter_grade_text" class="letter_grade">–</span>)',
      ),
    );
  await page.clock.fastForward(1800);
  assert.equal(await scale.count(), 0);
  await page.evaluate(() => {
    window.ENV.course_active_grading_scheme = {
      data: [
        { name: "Pass", value: 0.5 },
        { name: "Fail", value: 0 },
      ],
    };
    document.querySelector("#final_letter_grade_text").textContent = "Pass";
  });
  await scale.locator("summary").waitFor();
  assert((await scale.boundingBox()).height <= 46);
  await scale.locator("summary").click();
  assert.equal(await scale.locator(".bands button").count(), 2);
  await shot("canvas-grades-published-dark");
  await page
    .locator("#final_letter_grade_text")
    .evaluate((e) => (e.hidden = true));
  await scale.waitFor({ state: "detached" });
  await page.evaluate(() => {
    window.ENV.hide_final_grades = true;
    document.querySelector("#final_letter_grade_text").hidden = false;
  });
  await page.clock.fastForward(1800);
  assert.equal(await scale.count(), 0);
  for (const size of [1024, 720, 390]) await width(size);
  assert(
    await page
      .locator("#grades_summary .assignment_score")
      .first()
      .evaluate(
        (e) =>
          e.getBoundingClientRect().right <=
          document.querySelector("#assignments").getBoundingClientRect().right,
      ),
  );
  await shot("canvas-grades-narrow");
  await paint(page, { site: false });
  assert.equal(await bg(page, ".summary td"), "rgb(255, 255, 255)");
}

async function archiveChecks(ctx, origin, dir) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(3500);
  await page.setViewportSize({ width: 360, height: 680 });
  let attempts = 0,
    mode = "ok",
    downloads = 0;
  page.on("download", () => downloads++);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, origin);
    const p = url.pathname;
    if (p === "/courses/1/files")
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: '<script>window.ENV={current_user_id:17}</script><main id="content"><a href="/courses/1/files/folder/labs">Labs</a></main>',
      });
    if (p.endsWith("/download")) {
      attempts++;
      if (mode === "denied") return route.fulfill({ status: 403 });
      if (mode === "cancel") return route.abort();
      return route.fulfill({
        contentType: "application/octet-stream",
        body: "abc",
      });
    }
    if (p.endsWith("by_path")) return route.fulfill({ json: [{ id: 1 }] });
    if (p.endsWith("by_path/labs"))
      return route.fulfill({ json: [{ id: 1 }, { id: 2, name: "labs" }] });
    if (p.endsWith("/1/folders"))
      return route.fulfill({ json: [{ id: 2, name: "labs" }] });
    if (p.endsWith("/2/folders"))
      return route.fulfill({
        json: [{ id: mode === "cycle" ? 2 : 3, name: "空" }],
      });
    if (p.endsWith("/2/files")) {
      const second = url.searchParams.has("page");
      return route.fulfill({
        headers: second
          ? {}
          : { Link: "<" + origin + p + '?page=2>; rel="next"' },
        json: [
          {
            id: second ? 5 : 4,
            display_name: "../x.txt",
            size: 3,
            locked_for_user: mode === "locked",
            url:
              mode === "external"
                ? "https://elsewhere.invalid/files/4/download"
                : "/files/" + (second ? 5 : 4) + "/download?verifier=test",
          },
        ],
      });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto(origin + "/courses/1/files");
  const course = page.locator("#gesus-archive button"),
    popup = page.locator("#gesus-pack");
  const wait = page.waitForEvent("download");
  await course.click();
  const result = await wait;
  await result.saveAs(join(dir, "Canvas-1.zip"));
  assert.equal(result.suggestedFilename(), "Canvas-1.zip");
  const bytes = await readFile(join(dir, "Canvas-1.zip"));
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length - 12), 5);
  let pos = bytes.readUInt32LE(bytes.length - 6);
  for (const name of [
    "Canvas-1/",
    "Canvas-1/labs/",
    "Canvas-1/labs/空/",
    "Canvas-1/labs/.._x.txt",
    "Canvas-1/labs/.._x (2).txt",
  ]) {
    assert.equal(bytes.readUInt32LE(pos), 0x02014b50);
    const end = pos + 46 + bytes.readUInt16LE(pos + 28);
    assert.equal(bytes.toString("utf8", pos + 46, end), name);
    if (name.endsWith(".txt"))
      assert.equal(bytes.readUInt32LE(pos + 16), 0x352441c2);
    pos = end;
  }
  mode = "denied";
  await page.locator("a").click({ button: "right" });
  assert.equal(await popup.locator("strong").innerText(), "labs");
  await page.screenshot({ path: join(dir, "canvas-folder.png") });
  await popup.getByText("打包此文件夹").click();
  await popup.getByText(/HTTP 403/).waitFor();
  await page.screenshot({ path: join(dir, "canvas-folder-error.png") });
  const before = attempts;
  for (mode of ["locked", "external"]) {
    await course.click();
    await popup.getByText(/请检查权限/).waitFor();
    assert.equal(attempts, before);
  }
  mode = "cycle";
  await course.click();
  await popup.getByText(/数据不完整/).waitFor();
  mode = "cancel";
  await page.route("**/folders/by_path?*", async (route) => {
    assert(await course.isDisabled());
    await popup.getByText("取消").click();
    await route.abort();
  });
  await course.click();
  await popup.getByText("已取消").waitFor();
  assert.equal(downloads, 1);
  await page.close();
}
