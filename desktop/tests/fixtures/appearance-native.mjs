import assert from "node:assert/strict";
import { waitForShell } from "./shell.mjs";
import { choosePhoto } from "../appearance-ui.mjs";

export async function appearanceNative({
  api,
  browser,
  shell,
  until,
  context,
}) {
  const before = await api("state", { window_id: 1 });
  const id = before.active;
  const address = "https://oc.sjtu.edu.cn/courses/782/grades";
  const fixture = (route) =>
    route.fulfill({
      contentType: "text/html;charset=utf-8",
      body: '<!doctype html><html><head><title>Theme sample</title><script>window.ENV={grading_scheme:[["A",0.85],["B",0]]};</script></head><body style="background:white"><main id="content">Reading <span id="final_letter_grade_text">A</span></main></body></html>',
    });
  await context.route("https://oc.sjtu.edu.cn/**", fixture);
  const { tab_id } = await api("browser.tabs", {
    window_id: 1,
    action: "create",
    url: address,
  });
  const page = await until(
    () => context.pages().find((p) => p.url() === address),
    "theme sample page",
  );
  const grade = page.locator("#gesus-grades input");
  await page.locator("#gesus-grades summary").click({ timeout: 5000 });
  await grade.fill("84.25", { timeout: 5000 });
  const { window_id } = await api("window.new", { window_id: 1 });
  const other = await waitForShell(browser, {
    acceptCampus: false,
    windowId: window_id,
  });
  other.setDefaultTimeout(5500);
  await api("browser.navigate", { window_id, url: "gc://settings/appearance" });
  await other.locator('[data-mode="dark"]').click();
  await other.locator('[data-swatch="#963d89"]').click();
  await other.locator('[data-style="soft"]').click();
  await other.locator(".toolbar-settings summary").click();
  await other.locator('[data-toolbar-button="history"]').check();
  const accent = await other.locator("html").getAttribute("data-accent");
  await shell.waitForFunction(
    (accent) => document.documentElement.dataset.accent === accent,
    accent,
    { timeout: 5000 },
  );
  await shell
    .locator('#toolbar [data-quick="history"]')
    .waitFor({ timeout: 5000 });
  await page.waitForFunction(
    (accent) =>
      document.documentElement.dataset.gesusCanvas === "dark" &&
      getComputedStyle(document.documentElement)
        .getPropertyValue("--gesus-accent")
        .trim() === accent,
    accent,
    { timeout: 5000 },
  );
  assert.equal(await grade.inputValue(), "84.25");
  assert.equal(await page.locator(".darkreader").count(), 0);
  const photoSet = async () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--gesus-photo")
        .includes("data:image/webp"),
    );
  await choosePhoto(other);
  await until(
    async () =>
      (await api("state", { window_id: 1 })).prefs.background === "photo",
    "native image saved",
  );
  assert.equal(await photoSet(), false);
  await other.locator("#canvas-photo").check();
  await until(photoSet, "Canvas opted in for current image");
  assert.equal(await grade.inputValue(), "84.25");
  const state = await api("state", { window_id: 1 });
  assert.equal(state.prefs.canvas_photo, state.photo_id);
  assert(!JSON.stringify(state).includes("data:image/webp"));
  await choosePhoto(other, "#fed321");
  await until(
    async () => !(await photoSet()),
    "replacement image must require new consent",
  );
  await until(
    async () =>
      (await api("state", { window_id: 1 })).prefs.canvas_photo === "",
    "previous image permission cleared",
  );
  await other.locator("[data-remove-photo]").click();
  await until(
    async () => !(await api("state", { window_id: 1 })).photo_id,
    "background removal",
  );
  await api("window.close", { window_id });
  await until(async () => other.isClosed(), "closing appearance window");
  await api("browser.tabs", { window_id: 1, action: "close", tab_id });
  await api("browser.tabs", { window_id: 1, action: "activate", tab_id: id });
  const fields = [
    "accent_color",
    "appearance_style",
    "theme",
    "toolbar_buttons",
    "background",
    "canvas_photo",
  ];
  await api("preferences.patch", {
    window_id: 1,
    ...Object.fromEntries(fields.map((k) => [k, before.prefs[k]])),
  });
  await context.unroute("https://oc.sjtu.edu.cn/**", fixture);
  await until(
    () => shell.locator(`.tab.active[data-tab="${id}"]`).count(),
    "return from settings",
  );
  console.log(
    "Native multi-window palette, toolbar, unsaved grade and per-image Canvas permission verified",
  );
}
