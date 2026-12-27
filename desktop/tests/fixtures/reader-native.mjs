import assert from "node:assert/strict";
export async function checkReader({
  api,
  until,
  context,
  origin,
  shell,
  click,
  popup,
}) {
  const old = (await api("state")).prefs;
  const reader = { ...old.web_reader, mode: "auto", sites: {} };
  await api("preferences.patch", { theme: "dark", web_reader: reader });
  const url = origin + "/reading?course=private";
  const { tab_id } = await api("browser.tabs", { action: "create", url });
  const page = await until(
    () => context.pages().find((p) => p.url() === url),
    "reader page",
  );
  await page.locator("#hit").waitFor();
  const dark = async () =>
    page.evaluate(
      () => document.documentElement.dataset.darkreaderMode === "dynamic",
    );
  await until(dark, "dynamic theme in a real view");
  await page.evaluate(() => {
    document.querySelector("#hit").textContent = "Unsubmitted draft";
    const controller = window[Symbol.for("gesus.reader")];
    const update = controller.update;
    window.readerUpdates = 0;
    controller.update = (settings) => {
      window.readerUpdates++;
      update(settings);
    };
  });
  await api("preferences.patch", {
    web_reader: { ...reader, sites: { "another.example": false } },
  });
  await api("preferences.patch", { web_reader: reader });
  assert.equal(await page.evaluate(() => window.readerUpdates), 0);
  await until(
    () => shell.locator(`.tab.active[data-tab="${tab_id}"]`).count(),
    "reader tab",
  );
  await click(shell, '[data-action="menu"]');
  const menu = await popup("menu");
  await menu
    .locator('[data-cmd="reader-site"][data-enable="false"]')
    .waitFor({ timeout: 4500 });
  await click(menu, '[data-cmd="reader-site"]', true);
  await until(async () => !(await dark()), "site exception");
  const host = new URL(url).hostname;
  assert.deepEqual((await api("state")).prefs.web_reader.sites, {
    [host]: false,
  });
  assert.equal(await page.locator("#hit").innerText(), "Unsubmitted draft");
  assert.equal(await page.locator(".darkreader").count(), 0);
  await until(
    async () => !(await api("debug.window")).popup,
    "reader menu closed",
  );
  await click(shell, '[data-action="menu"]');
  await click(await popup("menu"), '[data-cmd="reader-settings"]', true);
  await shell.locator("#reader-detail[open]").waitFor({ timeout: 4000 });
  await shell.locator("[data-clear-reader]").click();
  await until(dark, "site reset while webpage is in background");
  await shell.locator("#reader-mode").selectOption("off");
  await until(async () => !(await dark()), "global reader disable");
  await shell.locator("#reader-mode").selectOption("always");
  await until(dark, "global reader enable");
  const color = () =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const original = await color();
  await shell.locator("[data-reader=sepia]").press("End");
  await until(
    async () =>
      (await api("state")).prefs.web_reader.sepia === 60 &&
      (await color()) !== original,
    "reader slider saved",
  );
  await shell.locator("#reader-reset").click();
  await until(
    async () =>
      (await api("state")).prefs.web_reader.sepia === 0 &&
      (await color()) === original,
    "reader slider reset",
  );
  const active = (await api("state")).active;
  await api("browser.tabs", { action: "close", tab_id: active });
  await api("preferences.patch", { theme: "light", web_reader: reader });
  await until(async () => !(await dark()), "reader follows browser light mode");
  await api("browser.tabs", { action: "close", tab_id });
  await api("preferences.patch", {
    theme: old.theme,
    web_reader: old.web_reader,
  });
  console.log(
    "Native reader activation, background updates, site exclusion and clean removal verified",
  );
}
