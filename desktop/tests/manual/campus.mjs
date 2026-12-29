// These are ordinary desktop pages served by Vite. All API responses come
// from the shared synthetic fixture, including when a request is held open.
import assert from "node:assert/strict";
import { sizeWidget } from "../../src/model.ts";
import { campusPage } from "../campus-ui.mjs";
import { canvasFixture, fixtureDay } from "../fixtures/canvas.mjs";
import { normalizeCanvas } from "../../src/canvas-data.ts";

const refresh = "[data-widget=schedule] .tt-tools [data-study=retry-schedule]";
const showWeek = "[data-widget=schedule] .tt-tools [data-study=expand]";
const ready = ".study-list .tt-row";
const reply = (json) => (route) => route.fulfill({ json });
function hold(replies, service) {
  const { promise, resolve, reject } = Promise.withResolvers();
  replies.set(service, (route, _, json) => {
    replies.delete(service);
    resolve({ route, json });
  });
  async function wait() {
    const timer = setTimeout(
      () => reject(Error("No request for " + service)),
      5500,
    );
    try {
      return await promise;
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    wait,
    async release(response) {
      const { route, json } = await wait();
      await route.fulfill({ json: response ?? json });
      await (await route.request().response())?.finished();
    },
  };
}

async function consentRetry({ page, prefs, replies, calls }, url) {
  prefs.campus_consent = null;
  replies.set("overlay", (route) => route.abort("internetdisconnected"));
  const pending = hold(replies, "auth.consent");
  await page.goto(url);
  const consent = page.locator("#campus-consent");
  const check = consent.locator("input");
  const accept = consent.locator('[value="allow"]');
  const decline = consent.locator('[value="decline"]');
  await check.check();
  await accept.click();
  await pending.wait();
  const locked = await check.isDisabled();
  await pending.release({ error: "Could not save consent" });
  await consent
    .getByRole("alert")
    .filter({ hasText: "Could not save consent" })
    .waitFor();
  assert.deepEqual(
    [
      locked,
      await check.isEnabled(),
      await accept.isEnabled(),
      await decline.isEnabled(),
    ],
    [true, true, true, true],
  );
  await check.uncheck();
  assert(await accept.isDisabled());
  replies.set("auth.consent", (route, p) => {
    prefs.campus_consent = p.allow;
    return route.fulfill({ json: { ok: true } });
  });
  await decline.click();
  await consent.waitFor({ state: "detached" });
  assert.equal(prefs.campus_consent, false);
  assert.equal(calls.schedule, undefined);
}

async function dashboardEdits({ page, prefs, state, replies }, url) {
  prefs.widgets = [sizeWidget({ id: "notes", width: 2 })];
  state.prefs_revision = 1;
  replies.set("state", (route, params) =>
    route.fulfill({
      json: {
        ...state,
        prefs: params.prefs_revision === state.prefs_revision ? null : prefs,
      },
    }),
  );
  const patch = hold(replies, "preferences.patch");
  await page.goto(url);
  const notes = page.locator("#notes");
  await notes.fill("first window");
  const local = structuredClone((await patch.wait()).json);
  // Another window saves after the local patch but before its response arrives.
  prefs.notes = "second window";
  state.prefs_revision = 3;
  state.auth.status = "connected";
  const refresh = () =>
    page.evaluate(() => window.dispatchEvent(new Event("gesus:tab-transfer")));
  await refresh();
  await page.locator("#account-button[data-status=connected]").waitFor();
  assert.equal(await notes.inputValue(), "first window");
  await patch.release(local);
  await notes.blur();
  await refresh();
  await page.waitForFunction(
    () => document.querySelector("#notes").value === "second window",
  );
}

async function independent({ page, replies, calls }, url) {
  const hours = hold(replies, "second_class");
  const grades = hold(replies, "degree");
  await page.goto(url);
  await page.locator(ready).first().waitFor();
  await page.locator(".activity-list button").first().waitFor();
  await page
    .locator(".credit-widget")
    .filter({ hasText: "MyDegree" })
    .waitFor();
  assert.equal(await page.locator(".hours-bar").count(), 0);
  await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().endsWith("/api") &&
        r.request().postDataJSON().params.service === "activities",
    ),
    page.locator("[data-action=activity-refresh]").click(),
  ]);
  assert.equal(calls.activities, 2);
  assert.equal(calls.second_class, 1);
  await hours.release();
  await grades.release();
  await page.locator(".hours-bar").waitFor();
  assert.equal(calls.mydegree, 1);
}

async function transport({ page, prefs, replies, calls }, url) {
  // Clash indicators intentionally depend on the timetable.
  prefs.activity_filters.conflict = "off";
  replies.set("schedule", reply({ result: {} }));
  await page.goto(url);
  const study = page.locator(".study");
  await study.filter({ hasText: "Sync failed" }).waitFor();
  await page.locator(".hours-bar").waitFor();
  await page
    .locator(".credit-widget")
    .filter({ hasText: "MyDegree" })
    .waitFor();
  const other = await page.evaluateHandle(() => [
    document.querySelector(".activity-list"),
    document.querySelector(".credit-widget"),
  ]);
  const initial = { ...calls };
  for (const failure of [
    (route) => route.abort("timedout"),
    (route) => route.abort("internetdisconnected"),
    (route) => route.fulfill({ status: 503, body: "busy" }),
    (route) => route.fulfill({ body: "not-json" }),
    reply({ error: "session expired", status: "needs_login" }),
    reply({ result: { year: 2026, term: 12, classes: [] } }),
    reply({ result: { classes: [null] } }),
    reply({ result: { classes: [{ day: 2, period: "3-4" }] } }),
    reply({
      result: { classes: [{ day: 2, period: [], title: "Bad period" }] },
    }),
    reply({
      result: { classes: [{ day: [2], period: "3-4", title: "Bad day" }] },
    }),
    reply({ status: "needs_login", result: { classes: [] } }),
  ]) {
    replies.delete("schedule");
    await page.locator(refresh).click();
    await page.locator(ready).first().waitFor();
    await study
      .filter({ hasText: "Refresh failed" })
      .waitFor({ state: "hidden" });
    replies.set("schedule", failure);
    await page.locator(refresh).click();
    await study.filter({ hasText: "Refresh failed" }).waitFor();
    assert.match(await study.innerText(), /Engineering Design/);
    assert(await other.evaluate((nodes) => nodes.every((n) => n?.isConnected)));
  }
  for (const key of ["activities", "second_class", "mydegree", "degree"])
    assert.equal(calls[key], initial[key], key);
}

async function stalledRead({ page, replies, calls }, url) {
  const stalled = hold(replies, "schedule");
  await page.goto(url);
  await stalled.wait();
  await page.locator(".hours-bar").waitFor();
  await page.clock.fastForward(26_000);
  const study = page.locator(".study");
  await study.filter({ hasText: "Sync failed" }).waitFor();
  replies.set("schedule", (route, _, json) => {
    for (const row of json.result.classes) row.title = "Recovered course";
    return route.fulfill({ json });
  });
  await page.locator(refresh).click();
  await study.filter({ hasText: "Recovered course" }).waitFor();
  await stalled.release();
  assert.match(await study.innerText(), /Recovered course/);
  assert.equal(calls.schedule, 2);
  assert.equal(calls.second_class, 1);
}

async function identity({ page, replies, state, calls }, url) {
  state.auth.revision = 11;
  await page.goto(url);
  await page.locator(ready).first().waitFor();
  await page.locator(".hours-bar").waitFor();
  const pending = hold(replies, "schedule");
  await page.locator(refresh).click();
  await pending.wait();
  await page.locator("#todo-text").fill("keep editing");
  const update = () =>
    page.evaluate(() => window.dispatchEvent(new Event("gesus:tab-transfer")));
  // Same cookie count, no Canvas identity, and the dashboard editor has focus.
  const previous = { ...calls };
  state.auth.revision++;
  replies.set("schedule", (route, _, json) => {
    for (const row of json.result.classes) row.title = "New account";
    return route.fulfill({ json });
  });
  await update();
  await page.locator(".study").filter({ hasText: "New account" }).waitFor();
  await pending.release();
  for (const key of ["degree", "mydegree", "second_class", "schedule"])
    assert.equal(calls[key], previous[key] + 1, key);
  await page.locator(showWeek).click();
  await page
    .locator(".week-detail")
    .filter({ hasText: "New account" })
    .waitFor();
  assert.doesNotMatch(
    await page.locator(".study").innerText(),
    /Engineering Design/,
  );
  assert.equal(await page.locator("#todo-text").inputValue(), "keep editing");
  const count = calls.schedule;
  state.auth.status = "offline";
  await update();
  await page.locator("#account-button[data-status=offline]").waitFor();
  assert.match(await page.locator(".study").innerText(), /New account/);
  for (const status of ["needs_login", "signing_in", "signed_out"]) {
    state.auth.status = status;
    await update();
    await page
      .locator('#account-button[data-status="' + status + '"]')
      .waitFor();
    await page.locator(".study-list [data-study=login]").waitFor();
    assert.equal(
      await page
        .locator("dialog[open] .week-detail,.hours-bar,.credit-widget")
        .count(),
      0,
    );
    assert.equal(calls.schedule, count);
  }
  state.auth.status = "saved";
  await update();
  await page.locator(ready).first().waitFor();
  assert.equal(calls.schedule, count + 1);
  state.prefs.campus_consent = false;
  await update();
  await page.locator(".study-list [data-study=login]").waitFor();
}

async function terms({ page, replies, calls }, url) {
  await page.goto(url);
  await page.locator(ready).first().waitFor();
  await page.locator(showWeek).click();
  const term = page.locator("#study-term");
  const slow = hold(replies, "schedule");
  await term.selectOption("2026-12");
  await slow.wait();
  replies.set("schedule", (route, p, json) => {
    for (const row of json.result.classes) row.title = "Summer result";
    return route.fulfill({
      json: { result: { ...json.result, year: p.year, term: p.term } },
    });
  });
  await term.selectOption("2026-16");
  await page
    .locator(".week-detail")
    .filter({ hasText: "Summer result" })
    .waitFor();
  await slow.release();
  assert.match(await page.locator(".week-detail").innerText(), /Summer result/);
  await term.selectOption("2026-12");
  await page
    .locator(".week-detail")
    .filter({ hasText: "Engineering Design" })
    .waitFor();
  await term.selectOption("2026-16");
  await page
    .locator(".week-detail")
    .filter({ hasText: "Summer result" })
    .waitFor();
  assert.equal(calls.schedule, 3);
}

async function diningMidnight({ page, prefs, replies, calls }, url) {
  prefs.widgets = [sizeWidget({ id: "dining", width: 2 })];
  await page.clock.setSystemTime(new Date("2026-12-24T15:59:50Z"));
  await page.goto(url);
  const meal = page.locator(".meal-caption");
  await meal.filter({ hasText: "#1 · 1F" }).waitFor();
  await page.locator('[data-meal="200"]').click();
  await meal.filter({ hasText: "#2 · 1F" }).waitFor();
  const stale = hold(replies, "dining-200");
  await page.locator("[data-meal=refresh]").click();
  await stale.wait();
  for (const id of [100, 200]) {
    replies.set("dining-" + id, (route, _, json) => {
      json.result.subs[0].name = "New day";
      return route.fulfill({ json });
    });
  }
  // Bring the app back to the foreground after Shanghai midnight, before
  // the previous request reaches the local HTTP timeout.
  await page.clock.fastForward(15_000);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await meal.filter({ hasText: "#2 · New day" }).waitFor();
  await stale.release();
  await page.locator('[data-meal="100"]').click();
  await meal.filter({ hasText: "#1 · New day" }).waitFor();
  await page.locator('[data-meal="200"]').click();
  await meal.filter({ hasText: "#2 · New day" }).waitFor();
  assert.equal(calls["dining-all"], 3);
  assert.equal(calls["dining-100"], 2);
  assert.equal(calls["dining-200"], 3);
  replies.set("dining-all", reply({ result: [{ id: 150 }], checked: 1 }));
  await page.locator("[data-meal=refresh]").click();
  await page.locator(".meal-meta").filter({ hasText: "Last update" }).waitFor();
  assert.equal(calls["dining-150"], undefined);
  await meal.filter({ hasText: "#2 · New day" }).waitFor();
}

async function malformed({ page, replies }, url) {
  replies.set("mydegree", reply({ result: { groups: [{ courses: null }] } }));
  replies.set("degree", (route, _, json) => {
    json.result.grades[0].code = "101";
    const courses = json.result.plan.groups[0].courses;
    courses[0] = { ...courses[0], code: 101 };
    return route.fulfill({ json });
  });
  replies.set("second_class", reply({ result: { hours: 12 } }));
  replies.set("dining-all", reply({ result: "unexpected response" }));
  replies.set("registration", reply({}));
  replies.set("schedule", (route, _, json) => {
    json.result.classes[0].code = 101;
    return route.fulfill({ json });
  });
  await page.goto(url);
  await page
    .locator(".credit-widget")
    .filter({ hasText: "SJTU estimate" })
    .waitFor();
  await page.locator(".activity-list button").first().waitFor();
  await page.getByText("Transcript unavailable").waitFor();
  await page
    .getByText("Dining service unavailable", { exact: false })
    .waitFor();
  await page.locator("[data-study=report]").click();
  await page.locator(".credit-report [data-study=toggle-grades]").click();
  await page.locator(".credit-report").filter({ hasText: "✓ A" }).waitFor();
  await page.keyboard.press("Escape");
  await page.locator(showWeek).click();
  await page
    .locator(".week-detail .tt-block b")
    .filter({ hasText: /^101$/ })
    .waitFor();
  await page.locator(".week-detail [data-study=log]").click();
  await page
    .locator(".gc-log")
    .filter({ hasText: "Check your GC login" })
    .waitFor();
  await page.keyboard.press("Escape");
  replies.clear();
  await page.locator("[data-action=activity-refresh]").click();
  await page.locator(".hours-bar").waitFor();
  await page.locator("[data-meal=refresh]").click();
  await page.locator(".meal-plot").waitFor();
  replies.set("activities", reply({ result: { items: [{}] } }));
  replies.set("dining-100", reply({ result: { subs: [null] } }));
  await page.locator("[data-action=activity-refresh]").click();
  await page
    .locator(".activity-actions [data-action=activity-login]")
    .waitFor();
  await page.locator(".activity-list button").first().waitFor();
  await page.locator("[data-meal=refresh]").click();
  await page.locator(".meal-meta").filter({ hasText: "Last update" }).waitFor();
  await page.locator(".meal-plot").waitFor();
}

async function calendarSnapshots({ page, prefs, replies, state }, url) {
  prefs.widgets = ["assignments", "notices", "upcoming"].map((id) =>
    sizeWidget({ id, width: 2 }),
  );
  // A malformed public channel must not prevent Canvas notices from updating.
  replies.set("gc_notices", reply({ result: {} }));
  replies.set(
    "jwc_notices",
    reply({ result: { items: [{ id: "7", title: "Incomplete" }] } }),
  );
  prefs.todos = [];
  const data = normalizeCanvas(canvasFixture(), fixtureDay);
  state.campus_revision = 1;
  state.campus = { canvas: { data, updated_at: 1 } };
  await page.goto(url);
  const count = page.locator(".todo-rings > div > span");
  await count.filter({ hasText: "8/8" }).waitFor();
  await page
    .locator(".notice-info")
    .filter({ hasText: "Registrar · Unavailable" })
    .filter({ hasText: "GC News · Unavailable" })
    .waitFor();
  const observed = [];
  replies.set("state", (route, params) => {
    observed.push(params.campus_revision);
    const same = params.campus_revision === state.campus_revision;
    return route.fulfill({
      json: { ...state, campus: same ? null : state.campus },
    });
  });
  const refresh = () =>
    page.evaluate(() => window.dispatchEvent(new Event("gesus:tab-transfer")));
  state.auth.status = "connected";
  await refresh();
  await page.locator("#account-button[data-status=connected]").waitFor();
  assert.equal(
    observed.at(-1),
    1,
    "send the version of the displayed calendar",
  );
  assert.equal(await count.innerText(), "8/8");
  // Two workers can complete in the same millisecond. Only the revision changes.
  const notice = page.locator('[data-widget="notices"] .announcement');
  await notice
    .filter({ hasText: data.announcements[0].title })
    .first()
    .waitFor();
  data.announcements[0].title = "Updated notice";
  data.assignments.length = 2;
  state.campus_revision++;
  await refresh();
  await count.filter({ hasText: "2/2" }).waitFor();
  await notice.filter({ hasText: "Updated notice" }).waitFor();
  // Clearing a different account's tasks must not discard a local draft.
  await page.locator('[data-canvas-tab="done"]').click();
  const task = page
    .locator(".bc-task-list")
    .filter({ hasText: data.assignments[0].title });
  const event = page.locator(".upcoming-list").filter({ hasText: "两天活动" });
  await task.waitFor();
  await event.waitFor();
  await page.locator('[data-action="canvas-add"]').click();
  const draft = page.locator('#canvas-add-task [name="title"]');
  const date = page.locator('#canvas-add-task [name="date"]');
  await date.fill("2027-03-02");
  await draft.fill("work in progress");
  await draft.evaluate((el) => el.setSelectionRange(2, 6));
  data.user_id = "offline-user-8";
  data.assignments.length = 1;
  data.announcements = [];
  state.campus_revision++;
  await refresh();
  await count.filter({ hasText: "1/1" }).waitFor();
  assert.equal(await notice.count(), 0);
  state.prefs.campus_consent = false;
  state.campus = {};
  state.campus_revision++;
  await refresh();
  await count.filter({ hasText: "0/0" }).waitFor();
  assert.equal(await draft.inputValue(), "work in progress");
  await task.waitFor({ state: "detached" });
  await event.waitFor({ state: "detached" });
  assert.equal(await date.inputValue(), "2027-03-02");
  assert.deepEqual(
    await draft.evaluate((el) => [
      document.activeElement === el,
      el.selectionStart,
      el.selectionEnd,
    ]),
    [true, 2, 6],
  );
}

async function canvasChange({ page, replies, state }, url) {
  state.canvas = { status: "ready", revision: 1 };
  await page.addInitScript(() => {
    const any = AbortSignal.any.bind(AbortSignal);
    window.combinedSignals = [];
    AbortSignal.any = (signals) => {
      const signal = any(signals);
      window.combinedSignals.push(signal);
      return signal;
    };
  });
  const source = hold(replies, "canvas.source");
  const stored = [];
  replies.set("canvas.store", (route, p) => {
    stored.push([p.revision, p.data.user_id]);
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(url);
  await source.wait();
  state.canvas.revision = 2;
  state.auth.status = "connected";
  replies.set("canvas.source", reply({ source: canvasFixture(), revision: 2 }));
  await page.evaluate(() =>
    window.dispatchEvent(new Event("gesus:tab-transfer")),
  );
  await page.locator("#account-button[data-status=connected]").waitFor();
  const store = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api") &&
      r.request().postDataJSON().method === "canvas.store",
  );
  await Promise.all([source.release({ error: "old request failed" }), store]);
  assert.deepEqual(stored, [[2, "offline-user-7"]]);
  const cdp = await page.context().newCDPSession(page);
  const { result } = await cdp.send("Runtime.evaluate", {
    expression:
      "Math.max(...window.combinedSignals.map(signal => getEventListeners(signal).abort?.length ?? 0))",
    includeCommandLineAPI: true,
  });
  await cdp.detach();
  assert.equal(result.value, 0, "completed worker released its abort listener");
  assert.doesNotMatch(
    await page.locator("#toast").innerText(),
    /old request failed/,
  );
}

async function canvasTeardown({ page, replies, state }, url) {
  state.canvas = { status: "ready", revision: 1 };
  replies.set("canvas.source", reply({ source: canvasFixture(), revision: 1 }));
  await page.addInitScript(() => {
    // First paint must not depend on receiving the intersection callback.
    window.IntersectionObserver = class extends IntersectionObserver {
      observe() {}
    };
    window.Worker = class {
      postMessage() {
        document.body.dataset.parsing = "yes";
      }
      terminate() {
        delete document.body.dataset.parsing;
      }
    };
  });
  await page.goto(url);
  await page.locator('body[data-parsing="yes"]').waitFor({ state: "attached" });
  await page.locator(".hall canvas[width]").waitFor({ timeout: 2500 });
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    ),
  );
  assert.equal(await page.locator("body").getAttribute("data-parsing"), "yes");
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pagehide")),
  );
  assert.equal(await page.locator("body").getAttribute("data-parsing"), null);
  const cdp = await page.context().newCDPSession(page);
  const { result } = await cdp.send("Runtime.evaluate", {
    expression: `["#motion", ".hall canvas"].flatMap(sel =>
      Object.keys(getEventListeners(document.querySelector(sel))))`,
    includeCommandLineAPI: true,
    returnByValue: true,
  });
  await cdp.detach();
  assert.deepEqual(result.value, [], "disposed homepage drawing handlers");
}

export async function campusFailuresUI(browser, url, timezoneId) {
  for (const run of [
    consentRetry,
    dashboardEdits,
    independent,
    transport,
    stalledRead,
    identity,
    terms,
    diningMidnight,
    malformed,
    calendarSnapshots,
    canvasChange,
    canvasTeardown,
  ]) {
    const fixture = await campusPage(browser, url, timezoneId);
    const { prefs, page, errors } = fixture;
    prefs.language = "en-US";
    prefs.widgets = ["schedule", "degree", "activities", "dining", "todos"].map(
      (id) => sizeWidget({ id, width: 2 }),
    );
    try {
      await run(fixture, url);
      assert.deepEqual(errors, []);
    } catch (error) {
      throw new Error(
        "Campus scenario " + run.name + " failed. " + errors.join(", "),
        { cause: error },
      );
    } finally {
      await page.close();
    }
  }
}
