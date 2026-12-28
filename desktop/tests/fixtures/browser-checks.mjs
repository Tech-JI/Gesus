import assert from "node:assert/strict";

export async function tabMenuChecks({
  shell,
  api,
  until,
  popup,
  click,
  browser,
  origin,
}) {
  const state = () => api("state");
  const first = (await state()).active;
  const open = async (id) => {
    const target = `#tabs .tab[data-tab="${id}"]`;
    await shell.locator(target).waitFor();
    await click(shell, target, false, "right");
    const menu = await popup("tab");
    await menu.locator('[data-cmd="close-tab"]').waitFor({ timeout: 4000 });
    assert.equal(new URL(menu.url()).searchParams.get("tab"), String(id));
    assert(
      await menu
        .locator("#app")
        .evaluate((el) => el.scrollHeight <= el.clientHeight),
    );
    return menu;
  };
  const run = async (menu, cmd) => {
    await click(menu, `[data-cmd="${cmd}"]`, true);
    await until(() => menu.isClosed(), "tab menu dismissed for " + cmd);
  };
  let menu = await open(first);
  assert(await menu.locator('[data-cmd="close-right"]').isDisabled());
  assert(await menu.locator('[data-cmd="close-others"]').isDisabled());
  await run(menu, "duplicate");
  const second = (await state()).active;
  assert.notEqual(first, second);
  await until(
    () => shell.locator(`.tab.active[data-tab="${second}"]`).count(),
    "duplicate active",
  );
  await run(await open(first), "pin");
  assert.equal((await state()).active, second);
  assert((await state()).tabs.find((t) => t.id === first).pinned);
  await until(
    () => shell.locator(`.tab.pinned[data-tab="${first}"]`).count(),
    "pin reflected in strip",
  );
  menu = await open(second);
  assert(await menu.locator('[data-cmd="close-others"]').isDisabled());
  await run(menu, "duplicate");
  const third = (await state()).active;
  await until(
    () => shell.locator(`.tab.active[data-tab="${third}"]`).count(),
    "third tab",
  );
  await run(await open(second), "mute");
  assert.equal((await state()).active, third);
  assert((await state()).tabs.find((t) => t.id === second).muted);
  await run(await open(second), "close-right");
  assert.deepEqual(
    (await state()).tabs.map((t) => t.id),
    [first, second],
  );
  await run(await open(first), "pin");
  await until(
    () => shell.locator(`.tab:not(.pinned)[data-tab="${first}"]`).count(),
    "unpin reflected in strip",
  );
  await run(await open(first), "close-others");
  assert.deepEqual(
    (await state()).tabs.map((t) => t.id),
    [first],
  );
  assert.equal((await state()).active, first);

  const { tab_id: manager } = await api("ui.extensions.open");
  menu = await open(manager);
  assert(await menu.locator('[data-cmd="duplicate"]').isDisabled());
  await api("ui.popup.close");
  await until(() => menu.isClosed(), "manager popup dismissed");
  assert.equal(
    (await api("browser.tabs", { action: "duplicate", tab_id: manager }))
      .tab_id,
    manager,
  );
  assert.deepEqual(
    (await state()).tabs.map((t) => t.id),
    [first, manager],
  );
  await api("browser.tabs", { action: "close", tab_id: manager });

  const draft = async (n) => {
    const url = origin + "/?draft=" + n;
    const { tab_id } = await api("browser.tabs", { action: "create", url });
    const page = await until(
      () =>
        browser
          .contexts()[0]
          .pages()
          .find((p) => p.url() === url),
      "unsaved page",
    );
    await page.locator("#hit").waitFor({ timeout: 4000 });
    const box = await page.locator("#hit").boundingBox();
    const rect = (await api("debug.window")).requested;
    await api("debug.pointer", {
      x: Math.round(rect.x + box.x + box.width / 2),
      y: Math.round(rect.y + box.y + box.height / 2),
    });
    await page.waitForFunction(
      () => document.querySelector("#hit").textContent === "Clicked",
      null,
      { timeout: 4000 },
    );
    await page.evaluate(() => {
      window.onbeforeunload = (event) => {
        event.preventDefault();
        event.returnValue = "";
      };
    });
    return { page, tab_id };
  };
  const pages = [await draft(1)];
  const blank = await api("browser.tabs", {
    action: "create",
    url: "gc://home",
  });
  const decide = async (cmd, active, leave) => {
    await shell
      .locator(`.tab.active[data-tab="${active}"]`)
      .waitFor({ timeout: 4000 });
    const before = (await state()).tabs.map((t) => t.id);
    const panel = await open(first);
    const [prompt, dialogs] = await Promise.all([
      shell.waitForEvent("dialog", { timeout: 5000 }),
      Promise.all(
        pages.map(({ page }) => page.waitForEvent("dialog", { timeout: 5000 })),
      ),
      run(panel, cmd),
    ]);
    assert.equal(prompt.type(), "confirm");
    assert(prompt.message().includes("关闭这些标签页"));
    assert(prompt.message().includes(pages.length + " 个标签页"));
    for (const d of dialogs) assert.equal(d.type(), "beforeunload");
    assert.deepEqual(
      (await state()).tabs.map((t) => t.id),
      before,
    );
    if (leave) {
      await prompt.accept();
      await until(
        async () => (await state()).tabs.length === 1,
        "approved tab group",
      );
      assert.equal((await state()).active, first);
    } else {
      await prompt.dismiss();
      for (const { page } of pages)
        assert.equal(await page.locator("#hit").textContent(), "Clicked");
      assert.deepEqual(
        (await state()).tabs.map((t) => t.id),
        before,
      );
      assert.equal((await state()).active, active);
    }
  };
  await decide("close-right", blank.tab_id, false);
  pages.push(await draft(2));
  await decide("close-others", pages[1].tab_id, false);
  await decide("close-others", pages[1].tab_id, true);
}

export async function downloadChecks({
  shell,
  api,
  until,
  popup,
  click,
  web,
  slow,
}) {
  const button = '[data-action="downloads-popup"]';
  await shell
    .locator(button + '[data-transfer="active"]')
    .waitFor({ timeout: 4000 });
  const arrow = shell.locator(button + " > .ui-icon");
  const pauseMark = shell.locator(button + " .download-paused");
  assert.match(await shell.locator(button + " strong").innerText(), /^\d+%$/);
  assert(await arrow.isHidden());
  assert(await pauseMark.isHidden());
  const checkAlignment = async () => {
    const box = await shell.locator(button).boundingBox();
    const meter = await shell
      .locator(button + " .download-meter")
      .boundingBox();
    assert(meter.width <= box.width && meter.height <= box.height);
    for (const [coord, size] of [
      ["x", "width"],
      ["y", "height"],
    ])
      assert(
        Math.abs(meter[coord] + meter[size] / 2 - box[coord] - box[size] / 2) <
          0.6,
      );
    return box;
  };
  const box = await checkAlignment();
  await click(shell, button);
  let panel = await popup("downloads");
  await panel.locator(".file-title strong").waitFor({ timeout: 4000 });
  assert.match(await panel.locator(".file-title strong").innerText(), /^\d+%$/);
  const rect = (await api("debug.window")).popup.rect;
  assert(
    rect.y >= box.y + box.height &&
      Math.abs(rect.x + rect.width - box.x - box.width) < 1,
  );
  const action = async (name) => {
    const selector = `[data-download="${name}"][data-id="${slow.id}"]`;
    await panel.locator(selector).waitFor({ timeout: 4000 });
    await click(panel, selector, true);
  };
  const transfer = async () =>
    (await api("state")).downloads.find((d) => d.id === slow.id);
  await action("pause");
  await until(
    async () => (await transfer()).paused,
    "pause from downloads panel",
  );
  await shell
    .locator(button + '[data-transfer="paused"]')
    .waitFor({ timeout: 4000 });
  assert(await arrow.isHidden());
  assert(await pauseMark.isVisible());
  const paused = await transfer();
  await api("preferences.patch", { toolbar: { edge: "right", visible: true } });
  await shell.locator('#toolbar[data-edge="right"]').waitFor({ timeout: 4000 });
  await until(() => panel.isClosed(), "dismiss panel after toolbar moves");
  const moved = await checkAlignment();
  await click(shell, button);
  panel = await popup("downloads");
  const side = (await api("debug.window")).popup.rect;
  assert(side.x + side.width <= moved.x);
  await action("resume");
  await until(
    async () => (await transfer()).received > paused.received,
    "transfer resumed from panel",
  );
  await action("cancel");
  await until(async () => (await transfer()).canceled, "cancel from panel");
  assert.equal((await transfer()).name, "slow.bin");
  await shell
    .locator(button + " .download-meter")
    .waitFor({ state: "hidden", timeout: 4000 });
  assert(await arrow.isVisible());
  assert(await pauseMark.isHidden());
  await api("ui.popup.close");
  await until(() => panel.isClosed(), "downloads panel closed");
  await api("preferences.patch", { toolbar: { edge: "top", visible: true } });
  await shell.locator('#toolbar[data-edge="top"]').waitFor({ timeout: 4000 });
  await web.locator("#slow").click();
  const again = await until(
    async () =>
      (await api("state")).downloads.find(
        (d) => d.in_progress && d.received > 0,
      ),
    "download after cancel",
  );
  assert.equal(again.name, "slow.bin");
  await api("browser.downloads", { action: "cancel", id: again.id });
  await until(
    async () =>
      (await api("state")).downloads.find((d) => d.id === again.id)?.canceled,
    "cancel second transfer",
  );
  await api("browser.downloads", { action: "remove", id: again.id });
}
