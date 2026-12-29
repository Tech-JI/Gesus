import { atlasUI } from "./atlas-ui.mjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

const source = (name) =>
  readFile(
    new URL("../../crates/desktop/src/addons/" + name, import.meta.url),
    "utf8",
  );
export async function addonsUI(browser, url, dir) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 920 },
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  const shot = (name) => page.screenshot({ path: join(dir, name + ".png") });
  await page.goto(url);
  const panel = page.frameLocator("#preview-popup");
  await page.locator("#addons-button").click();
  await panel.locator('[data-addon="canvas_plus"]').waitFor();
  assert.equal(await panel.locator("[data-addon]").count(), 4);
  await panel
    .locator('[data-addon="project_plus"][data-cmd="project-plus"]')
    .waitFor();
  assert.equal(await panel.locator('[data-cmd="media"]').count(), 0);
  assert.equal(await page.locator("#login-sites").count(), 0);
  await page
    .locator("#preview-popup")
    .screenshot({ path: join(dir, "extensions.png") });
  await panel.locator('[data-addon="canvas_plus"]').click();
  const plusSettings = page.locator("#canvas-options");
  await plusSettings.waitFor();
  await shot("canvas-plus");
  await page.locator('[data-canvas-accent="sage"]').click();
  await plusSettings.locator('[data-design="cover"]').selectOption("compact");
  await plusSettings.locator('[data-design="grades"]').selectOption("hidden");
  await plusSettings.locator('[data-design="progress"]').selectOption("bar");
  await plusSettings.locator('[data-design="group_dates"]').check();
  await plusSettings.locator('[data-pref="canvas_grades"]').uncheck();
  assert.equal(await page.locator(".cp-cover b,.cp-grade").count(), 0);
  await page
    .locator('#canvas-preview[data-progress="bar"][data-cover="compact"]')
    .waitFor();
  await shot("canvas-plus-moss");
  await plusSettings.locator('[data-pref="canvas_plus"]').uncheck();
  assert(await plusSettings.locator('[data-design="cover"]').isDisabled());
  await page.locator(".canvas-off").waitFor();
  await page.locator(".settings-back").click();
  const master = page.locator('[data-pref="canvas_plus"]');
  assert(!(await master.isChecked()));
  await master.check();
  await page.locator('[data-settings-open="canvas"]').click();
  await plusSettings.waitFor();
  assert.equal(
    await plusSettings.locator('[data-design="cover"]').inputValue(),
    "compact",
  );
  assert(
    !(await plusSettings.locator('[data-pref="canvas_grades"]').isChecked()),
  );
  await plusSettings.locator('[data-pref="canvas_grades"]').check();
  await page.locator("[data-reset-canvas]").click();
  await page.locator(".cp-cover b").first().waitFor();
  await page.locator(".settings-back").click();
  await page.locator("#addons-button").click();
  await panel.locator('[data-addon="booking_plus"]').click();
  const booking = page.locator("#booking-options");
  const rooms = booking.locator('[data-pref="booking_rooms"]');
  const library = booking.locator('[data-pref="booking_library"]');
  const labs = booking.locator('[data-pref="booking_labs"]');
  const enabled = booking.locator('[data-pref="booking_plus"]');
  const duration = booking.locator("#booking-duration");
  await booking.waitFor();
  await page.locator("#booking-preview .bp-row").first().waitFor();
  await shot("booking-plus");
  assert(await library.isChecked());
  assert(
    await booking
      .locator('[data-open="https://libseat.sjtu.edu.cn/#/ic/home"]')
      .isVisible(),
  );
  await labs.uncheck();
  await rooms.uncheck();
  await page.locator("#booking-preview .bp-seats").waitFor();
  await library.uncheck();
  assert.equal(await page.locator("#booking-preview .bp-seats").count(), 0);
  await rooms.check();
  await duration.selectOption("90");
  await enabled.uncheck();
  assert(await duration.isDisabled());
  assert.equal(await page.locator("#booking-preview .bp-row").count(), 0);
  await enabled.check();
  await page.locator(".settings-back").click();
  await page.locator('[data-settings-open="booking"]').click();
  await booking.waitFor();
  assert.equal(await duration.inputValue(), "90");
  assert(!(await labs.isChecked()));
  assert(!(await library.isChecked()));
  await library.check();
  await labs.check();
  await duration.selectOption("60");
  await page.locator(".settings-back").click();
  const login = page.locator('[data-pref="quick_login"]'),
    latex = page.locator('[data-login-site="latex"]');
  const studentOptions = page.locator(
    '.settings-card :is([data-pref="card_spending"],[data-pref="mail_unread"],[data-pin-service],#service-summary)',
  );
  assert.equal(await studentOptions.count(), 0);
  assert(!(await login.isChecked()));
  assert(await latex.isDisabled());
  await login.check();
  const atlas = page.locator('[data-login-site="atlas"]');
  assert(!(await atlas.isChecked()));
  const submit = page.locator('[data-pref="atlas_auto_submit"]');
  assert(await submit.isDisabled());
  await atlas.check();
  assert(!(await submit.isChecked()));
  await submit.check();
  await atlasUI(browser);
  assert(await latex.isEnabled());
  assert(!(await latex.isChecked()));
  await latex.check();
  await page.locator('[data-login-site="canvas"]').uncheck();
  await page.locator('[data-pref="media_tools"]').uncheck();
  await page.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem("gesus-preview"))?.media_tools === false,
  );
  await page.reload();
  await page.locator("#addons-button").click();
  await panel.locator('[data-addon="quick_login"]').waitFor();
  assert.equal(await panel.locator('[data-addon="media_tools"]').count(), 0);
  await panel.locator('[data-cmd="addons"]').click();
  await login.waitFor();
  assert.equal(await studentOptions.count(), 0);
  assert(await login.isChecked());
  assert(await latex.isChecked());
  assert(await atlas.isChecked());
  assert(await submit.isChecked());
  assert(!(await page.locator('[data-login-site="canvas"]').isChecked()));
  assert(!(await page.locator('[data-pref="media_tools"]').isChecked()));
  await page.locator('[data-pref="media_tools"]').check();
  await latex.uncheck();
  await page.locator('[data-login-site="canvas"]').check();
  await page.mouse.move(5, 85);
  await page.evaluate(() => document.fonts.ready);
  await shot("addons");
  async function geometry() {
    const values = await page
      .locator(".settings-card input[type=checkbox]")
      .evaluateAll((rows) =>
        rows.map((row) => {
          const r = row.getBoundingClientRect(),
            label = row.parentElement.getBoundingClientRect();
          return [
            r.width,
            r.height,
            Math.abs(r.top + r.height / 2 - label.top - label.height / 2),
            row.getAttribute("role"),
          ];
        }),
      );
    assert.equal(values.length, 13);
    for (const [w, h, dy, role] of values) {
      assert.deepEqual([w, h], role === "switch" ? [36, 20] : [18, 18]);
      assert(dy < 1, `off-center by ${dy}${role}`);
    }
    assert(
      await page
        .locator("#content")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
  }
  await geometry();
  await page.setViewportSize({ width: 720, height: 560 });
  await page.locator('[data-settings-section="appearance"]').click();
  await page.locator("#theme").selectOption("dark");
  await page.locator("#font-size").press("End");
  await page.locator('[data-settings-section="languages"]').click();
  await page.locator("#language").selectOption("en-US");
  await page.locator('[data-settings-section="addons"]').click();
  await page.locator("#login-sites").waitFor();
  await geometry();
  await shot("addons-narrow");
  assert.equal(await studentOptions.count(), 0);
  assert.match(
    await page.locator(".settings-detail").innerText(),
    /Choose jAccount automatically/,
  );
  await page.locator('[data-settings-open="canvas"]').click();
  await plusSettings.waitFor();
  await shot("canvas-plus-narrow");
  assert(
    await page
      .locator("#content")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await page.locator(".settings-back").click();
  const initial = await page
    .locator("#tabs [data-tab]")
    .first()
    .elementHandle();
  for (let i = 0; i < 11; i++) await page.keyboard.press("Control+t");
  await page.waitForFunction(
    () => document.querySelectorAll("#tabs .tab").length === 12,
  );
  assert(await initial.evaluate((el) => el.isConnected));
  assert(await page.evaluate(() => document.activeElement?.id === "address"));
  const strip = page.locator("#tabs");
  assert(
    await strip.evaluate(
      (list) =>
        list.scrollLeft > 0 &&
        list.querySelector(".active").getBoundingClientRect().right <=
          list.getBoundingClientRect().right + 1,
    ),
  );
  await strip.locator(".active").press("Home");
  await page.waitForFunction(
    () => document.querySelector("#tabs .active").dataset.tab === "1",
  );
  await strip.locator(".active").press("ArrowRight");
  assert.equal(
    await strip.locator("[data-tab]").nth(1).getAttribute("aria-selected"),
    "true",
  );
  await strip.locator(".active").press("Delete");
  await page.waitForFunction(
    () => document.querySelectorAll("#tabs .tab").length === 11,
  );
  assert(await initial.evaluate((el) => el.isConnected));
  const bar = await strip.boundingBox();
  const plus = await strip.locator(".newtab").boundingBox();
  assert(plus.x + plus.width <= bar.x + bar.width + 1);
  const first = await initial.boundingBox();
  await page.mouse.move(first.x + 12, first.y + 14);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width - 10, first.y + 14, { steps: 6 });
  await page.waitForFunction(
    () => document.querySelector("#tabs").scrollLeft > 80,
  );
  assert.equal(await strip.locator("[data-insert]").count(), 1);
  await page.mouse.up();
  await page.waitForFunction(
    () => document.querySelector("#tabs [data-tab]").dataset.tab !== "1",
  );
  assert.equal(await page.locator(".tab-drag-ghost,[data-insert]").count(), 0);
  assert(await initial.evaluate((el) => el.isConnected));
  await page.mouse.wheel(0, -1300);
  await page.waitForFunction(
    () => document.querySelector("#tabs").scrollLeft === 0,
  );
  await page.keyboard.press("Control+,");
  await page.locator('[data-dock="tabs"]').selectOption("left");
  assert.equal(await strip.getAttribute("aria-orientation"), "vertical");
  await strip.locator(".active").press("End");
  await page.waitForFunction(
    () =>
      document.querySelector("#tabs .active") ===
      Array.from(document.querySelectorAll("#tabs .tab")).at(-1),
  );
  const bottomTab = await strip.locator(".active").boundingBox();
  const newTab = await strip.locator(".newtab").boundingBox();
  assert(
    bottomTab.y + bottomTab.height <= newTab.y + 1,
    JSON.stringify({ bottomTab, newTab }),
  );
  await strip.locator(".active").press("ArrowDown");
  await page.waitForFunction(
    () =>
      document.querySelector("#tabs .active") ===
      document.querySelector("#tabs .tab"),
  );
  assert.deepEqual(errors, []);
  await page.close();

  const [init, grades, board, css, provider, site] = await Promise.all(
    [
      "canvas/canvas.js",
      "canvas/grades.js",
      "canvas/dashboard.js",
      "canvas/canvas.css",
      "quick-login.js",
      "canvas/site.css",
    ].map(source),
  );
  const school = await browser.newPage({
    viewport: { width: 1240, height: 790 },
    reducedMotion: "reduce",
  });
  school.on("pageerror", (error) => errors.push(error.message));
  school.setDefaultTimeout(4500);
  const scheme = [
    ["A+", 0.8906],
    ["A", 0.838],
    ["A-", 0.8],
    ["B+", 0.73],
    ["B", 0.65],
    ["B-", 0.61],
    ["C+", 0.5],
    ["C", 0.4],
    ["C-", 0],
  ];
  const courses = [
    ["MATH2560J", "Honors Calculus IV", 89.06],
    ["ECE2800J", "Programming and Data Structures", 94.2],
    ["PHYS2400J", "Physics II", 82],
    ["MECH2110J", "Introduction to Solid Mechanics", null],
    ["ENGR1000J", "Introduction to Engineering", 97],
    ["HUM2010J", "History of Science", 85.5],
  ].map(([course_code, name, computed_current_score], i) => ({
    id: i + 1,
    course_code,
    name,
    enrollments: [{ type: "student", computed_current_score }],
  }));
  const tasks = [
    "Problem Set 06",
    "Lab 3 · Binary trees",
    "Prelab report",
    "Midterm review",
    "Team presentation",
  ].map((title, i) => ({
    course_id: i + 1,
    plannable: { title },
    plannable_type: "assignment",
    plannable_date: `2026-12-${21 + i}T08:00:00Z`,
    submitted: false,
    submissions: { graded: i < 2 },
    html_url: `/courses/${i + 1}/assignments/1`,
  }));
  const pageOptions = {
    dashboard: true,
    grades: true,
    theme: "system",
    en: false,
  };
  await school.clock.install({ time: new Date("2026-12-23T12:00:00Z") });
  const palette = (
    await readFile(new URL("../src/palette.js", import.meta.url), "utf8")
  ).replace("export default ", "");
  pageOptions.site = true;
  const injectCanvas = (options) =>
    `(${init})(${JSON.stringify(options)},${grades},${board},${JSON.stringify(css)},${palette},${JSON.stringify(site)})`;
  const contents = injectCanvas(pageOptions);
  await school.addInitScript({ content: contents });
  let unavailable = false;
  await school.route("**/*", async (route) => {
    const { pathname, origin } = new URL(route.request().url());
    assert.equal(origin, "https://oc.sjtu.edu.cn");
    assert.equal(route.request().method(), "GET");
    if (pathname.startsWith("/api/v1/")) {
      if (unavailable) return route.fulfill({ status: 403, body: "" });
      return route.fulfill({
        json: pathname.endsWith("/courses")
          ? courses
          : pathname.endsWith("/items")
            ? tasks
            : [
                {
                  grade: 9,
                  course_id: 1,
                  assignment: { name: "Problem Set 05" },
                },
              ],
      });
    }
    return route.fulfill({
      contentType: "text/html;charset=utf-8",
      body: `<!doctype html><style>body{margin:28px;background:#f6f8fc} main{max-width:1200px;margin:auto}#grades_summary{font:16px system-ui} @media(prefers-color-scheme:dark){body{background:#161b22;color:white}}</style>
      <script>window.ENV={current_user_id:17,grading_scheme:${JSON.stringify(scheme)}};</script>
      <main id="content">${pathname === "/" ? '<div id="dashboard">Original</div>' : '<div id="grades_summary"><div class="final_grade">总评 <span class="grade">88.40%</span> <span id="final_letter_grade_text" class="letter_grade">A</span></div></div>'}</main>`,
    });
  });
  const gradesPage = "https://oc.sjtu.edu.cn/courses/15/grades";
  await school.goto(gradesPage);
  assert.equal(await school.locator(".bands button").count(), 9);
  const expand = () => school.locator("#gesus-grades summary").click();
  assert(!(await school.locator(".bands").isVisible()));
  await expand();
  const output = school.locator(".try output");
  assert.match(await output.innerText(), /^A .*0\.66/);
  await school.screenshot({ path: join(dir, "grades.png") });
  const total = (score, grade) =>
    school.evaluate(
      ([score, grade]) => {
        document.querySelector(".final_grade .grade").textContent = score;
        document.querySelector(".letter_grade").textContent = grade;
      },
      [score, grade],
    );
  await total("89.06%", "A");
  assert.match(await output.innerText(), /页面等级 A$/);
  await total("89.06%", "A+");
  assert.equal(await output.locator("b").innerText(), "A+");
  await school.locator(".try input").fill("82");
  await total("65%", "B");
  assert.equal(await output.locator("b").innerText(), "A-");
  await school.locator(".try .current").click();
  assert.equal(await output.locator("b").innerText(), "B");
  for (const [label, min] of scheme) {
    await school.locator(".try input").fill((100 * min).toFixed(4));
    assert.equal(await output.locator("b").innerText(), label);
  }
  await school.locator(".try input").fill("89.0599");
  assert.equal(await output.locator("b").innerText(), "A");
  await school.locator("[data-band='0']").click();
  assert.equal(await school.locator(".try input").inputValue(), "89.06");
  await school.evaluate(() => {
    window.ENV.grading_scheme = [["A", null]];
    history.pushState(null, "", "/courses/2/grades");
  });
  const scaleHost = school.locator("#gesus-grades");
  await scaleHost.waitFor({ state: "detached", timeout: 3500 });
  await school.evaluate(() => {
    delete window.ENV.grading_scheme;
  });
  await total("88.40%", "A");
  await school.clock.fastForward(1800);
  assert.equal(await scaleHost.count(), 0);
  await school.screenshot({ path: join(dir, "grades-unpublished.png") });
  await school.evaluate(
    (scheme) => (window.ENV.grading_scheme = { grading_scheme: scheme }),
    scheme,
  );
  await school.clock.fastForward(1800);
  await expand();
  await school.locator(".bands button").first().waitFor({ timeout: 3000 });
  assert.equal(await scaleHost.count(), 1);
  assert.match(await output.innerText(), /^A .*0\.66/);
  await school.screenshot({ path: join(dir, "grades-published.png") });
  await school.locator(".try input").fill("82");
  await school.evaluate(
    () => (window.ENV.grading_scheme.grading_scheme[0][1] = 0.91),
  );
  await school.clock.fastForward(1800);
  assert.equal(await school.locator(".try input").inputValue(), "82");
  assert.match(
    await school.locator(".bands button").first().innerText(),
    /91%/,
  );
  await school.evaluate(
    () =>
      (window.ENV.grading_scheme = [
        ["A", 0.8],
        ["B", 0.8],
      ]),
  );
  await school.clock.fastForward(1800);
  await scaleHost.waitFor({ state: "detached", timeout: 3000 });
  assert.equal(await school.locator(".bands").count(), 0);

  // The course route, ENV and grade summary can change at different times.
  // Test the scale alone, without the planner's dashboard observer.
  await school.evaluate(injectCanvas({ ...pageOptions, dashboard: false }));
  assert.equal(await school.locator("#gesus-plan").count(), 0);
  await school.evaluate((scheme) => {
    window.ENV.COURSE_ID = "2";
    window.ENV.grading_scheme = scheme;
  }, scheme);
  await school.clock.fastForward(1800);
  assert.equal(await scaleHost.count(), 1);
  await school.evaluate(() => history.pushState(null, "", "/courses/3/grades"));
  await school.clock.fastForward(1800);
  assert.equal(
    await scaleHost.count(),
    0,
    "the previous course's scale must not leak",
  );
  await school.evaluate(() => {
    document.querySelector("#content").remove();
    window.ENV = {
      COURSE_ID: 3,
      grading_scheme: [
        ["Pass", 0.7],
        ["Fail", 0],
      ],
    };
  });
  await school.clock.fastForward(1800);
  assert.equal(await scaleHost.count(), 0);
  await school.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<main id="content"><div id="grades_summary"><div class="final_grade"><span class="grade">79%</span><span class="letter_grade">Pass</span></div></div></main>',
    );
  });
  await school.clock.fastForward(1800);
  await scaleHost.waitFor({ timeout: 2500 });
  await expand();
  assert.equal(await output.locator("b").innerText(), "Pass");
  await school.evaluate(() => {
    document.querySelector("#grades_summary").outerHTML =
      '<div id="grades_summary"><div class="final_grade"><span class="grade">50%</span><span class="letter_grade">Fail</span></div></div>';
  });
  await school.clock.fastForward(1800);
  assert.equal(await output.locator("b").innerText(), "Fail");
  await school.evaluate(
    injectCanvas({ ...pageOptions, dashboard: false, grades: false }),
  );
  assert.equal(
    await scaleHost.count(),
    0,
    "the grade switch removes the panel",
  );
  await school.goto("https://oc.sjtu.edu.cn/");
  await school.locator(".grid article").first().waitFor();
  await school.locator(".feedback b").first().waitFor();
  await school.locator(".ring").filter({ hasText: "40%" }).waitFor();
  assert.equal(
    await school.locator(".cover .result").first().getAttribute("href"),
    "/courses/1/grades",
  );
  assert.equal(await school.locator(".grid article").count(), 6);
  assert.equal(await school.locator(".ring").innerText(), "40%");
  assert.equal(await school.locator(".cover b").count(), 5);
  await school.screenshot({ path: join(dir, "courses.png") });
  await school.locator(".privacy").click();
  await school.locator(".cover b").first().waitFor({ state: "detached" });
  assert.equal(await school.locator(".cover b").count(), 0);
  assert.equal(await school.locator(".feedback b").count(), 0);
  await school.locator("[data-pin='2']").click();
  await school.locator('[data-pin="2"][aria-pressed="true"]').waitFor();
  assert.equal(
    await school.locator(".name small").first().innerText(),
    "ECE2800J",
  );
  await school.locator(".search input").fill("calculus");
  assert.equal(await school.locator(".grid article").count(), 1);
  await school.locator(".search input").fill("");
  await school.locator(".original").click();
  await school.locator("#dashboard").waitFor();
  assert(await school.locator("#dashboard").isVisible());
  await school.locator(".original").click();
  await school.locator("#dashboard").waitFor({ state: "hidden" });
  assert(!(await school.locator("#dashboard").isVisible()));
  await school.locator(".add").click();
  await school.locator("form input[name=title]").fill("Local only <b>test</b>");
  await school.locator("form button").click();
  await school.locator("[data-note]").check();
  await school.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem("gesus:dashboard:17") || "{}").notes?.[0]
        ?.done,
  );
  await school.reload();
  assert(await school.locator("[data-note]").isChecked());
  assert.equal(
    await school.locator(".tasks label b").innerText(),
    "Local only <b>test</b>",
  );
  assert.equal(await school.locator(".cover b").count(), 0);
  await school.locator(".next").click();
  await school.locator(".tasks .empty").waitFor();
  await school.locator(".prev").click();
  await school.locator("[data-delete]").click();
  await school.locator("[data-note]").waitFor({ state: "detached" });
  await school.locator(".privacy").click();
  await school.locator(".cover b").first().waitFor();
  await school.emulateMedia({ colorScheme: "dark" });
  await school.setViewportSize({ width: 760, height: 860 });
  await school.screenshot({
    path: join(dir, "courses-dark.png"),
    fullPage: true,
  });
  assert(
    await school.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  unavailable = true;
  await school.reload();
  await school.locator(".notice").filter({ hasText: "无法读取课程" }).waitFor();
  assert(await school.locator("#dashboard").isVisible());
  assert.match(
    await school.locator(".course-read.warning").innerText(),
    /登录状态与访问权限/,
  );
  unavailable = false;
  await school.locator(".refresh").click();
  await school.locator(".grid article").first().waitFor();
  assert.equal(await school.locator(".course-read.warning").count(), 0);
  await school.close();

  const check = async (site, path, html, expected = 1) => {
    const tab = await browser.newPage();
    tab.on("pageerror", (e) => errors.push(e.message));
    await tab.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<script>window.selected=[];document.addEventListener("click",e=>{e.preventDefault();window.selected.push(e.target.id)});</script>${html}`,
      }),
    );
    await tab.addInitScript({
      content: `(${provider})(${JSON.stringify(site)})`,
    });
    await tab.goto(path);
    await tab.waitForTimeout(140);
    assert.deepEqual(
      await tab.evaluate(() => window.selected),
      expected ? ["expected"] : [],
      path,
    );
    if (expected) {
      await tab.reload();
      await tab.waitForTimeout(120);
      assert.deepEqual(
        await tab.evaluate(() => window.selected),
        [],
        "No redirect loops",
      );
    }
    await tab.close();
  };
  await check(
    "bpm",
    "https://bpm.gc.sjtu.edu.cn/account/signin?returnurl=/jibpm",
    `<form><button>Log In</button></form><button type="button" id="btnJISSO" onclick="this.id='expected'">Login with Jaccount</button>`,
  );
  const gcApps = "https://i.gc.sjtu.edu.cn";
  const gcLogin =
    '<button type="button" id="expected"><span>Login with jAccount</span></button>';
  await check(
    "bpm",
    gcApps + "/login",
    `<button type="button">Login with jAccount help</button>
     <button type="button" disabled>Login with jAccount</button>${gcLogin}`,
  );
  await check(
    "bpm",
    gcApps + "/",
    `<body><script>setTimeout(() => {
      history.replaceState(null, "", "/login");
      document.body.innerHTML = '${gcLogin}';
    }, 40)</script></body>`,
  );
  await check("bpm", gcApps + "/", gcLogin, 0);
  await check("bpm", gcApps + "/login?error=denied", gcLogin, 0);
  await check(
    "bpm",
    gcApps + "/login",
    '<button type="button">Login</button>',
    0,
  );
  await check(
    "other",
    gcApps + "/login",
    '<a href="/auth/jaccount">Login with jAccount</a>',
    0,
  );
  await check(
    "degree",
    "https://degree.gc.sjtu.edu.cn/",
    '<a href="/user/login" hidden>Login</a><a id="expected" href="/user/login/Lw--">Login</a><a href="/user/login">Login</a>',
  );
  await check(
    "latex",
    "https://latex.sjtu.edu.cn/login",
    '<button>登录</button><a id="expected" href="/jaccountlogin">使用jAccount登录</a>',
  );
  await check(
    "canvas",
    "https://oc.sjtu.edu.cn/login/canvas",
    '<a id="expected" href="/login/openid_connect"><div id="jaccount"></div></a>',
  );
  await check(
    "academics",
    "https://i.sjtu.edu.cn/xtgl/login_slogin.html",
    '<a id="expected" href="/jaccountlogin">通过jAccount登录</a>',
  );
  await check(
    "other",
    "https://pan.sjtu.edu.cn/login",
    `<script>setTimeout(()=>document.body.innerHTML='<a id="expected" href="/auth/jaccount">Login with jAccount</a>',40)</script><body></body>`,
  );
  await check(
    "other",
    "https://pan.sjtu.edu.cn/login",
    '<a href="https://example.com/auth/jaccount">Login with jAccount</a><button>Login</button>',
    0,
  );
  await check(
    "other",
    "https://pan.sjtu.edu.cn/logout/",
    '<a href="/auth/jaccount">Login with jAccount</a>',
    0,
  );
  await check(
    "other",
    "https://pan.sjtu.edu.cn/login",
    '<a href="/auth/jaccount?next=https://example.com">Login with jAccount</a>',
    0,
  );
  await check(
    "other",
    "https://pan.sjtu.edu.cn/account/",
    '<a href="/auth/jaccount">Login with jAccount</a>',
    0,
  );
  await check(
    "degree",
    "https://degree.gc.sjtu.edu.cn/?logout=1",
    '<a href="/user/login">Login</a>',
    0,
  );
  await check(
    "other",
    "https://jaccount.sjtu.edu.cn/login",
    '<a href="/jaccountlogin">jAccount</a>',
    0,
  );
  await check(
    "other",
    "https://latex.sjtu.edu.cn/login",
    '<a href="/jaccountlogin">使用jAccount登录</a>',
    0,
  );
  assert.deepEqual(errors, []);
}
