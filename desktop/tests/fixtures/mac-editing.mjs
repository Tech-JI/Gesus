import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export const photo = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGMQDd4HQQxwFgBBBgbligvUGwAAAABJRU5ErkJggg==",
  "base64",
);

// Keep clipboard tests self-contained. The debug browser routes context-menu
// writes to its own memory, and the renderer cancels all default edit events.
export async function editKeys(page, selector, api) {
  const field = page.locator(selector).first();
  await field.fill("Gesus 编辑");
  await field.evaluate((el) => {
    const lifetime = new AbortController();
    el.controller = lifetime;
    el.edits = [];
    for (const name of ["copy", "cut", "paste"]) {
      document.addEventListener(
        name,
        (event) => {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (event.target === el) el.edits.push(name);
        },
        { capture: true, signal: lifetime.signal },
      );
    }
  });
  try {
    // Exercise the AppKit responder path separately from CDP key events.
    await field.evaluate((el) => el.setSelectionRange(1, 2));
    assert(
      (await api("debug.mac_select_all")).handled,
      "AppKit selector " + selector,
    );
    await page.waitForFunction(
      (selector) => {
        const field = document.querySelector(selector);
        return (
          field.selectionStart === 0 &&
          field.selectionEnd === field.value.length
        );
      },
      selector,
      { timeout: 1800 },
    );
    await field.evaluate((el) => el.setSelectionRange(1, 2));
    await field.press("Meta+a");
    assert.deepEqual(
      await field.evaluate((e) => [e.selectionStart, e.selectionEnd]),
      [0, 8],
      selector + " select all",
    );
    for (const [key, action] of [
      ["c", "copy"],
      ["x", "cut"],
      ["v", "paste"],
    ]) {
      await field.press("Meta+" + key);
      await page.waitForFunction(
        ({ selector, action }) =>
          document.querySelector(selector).edits.includes(action),
        { selector, action },
        { timeout: 3000 },
      );
    }
    assert.deepEqual(await field.evaluate((e) => e.edits), [
      "copy",
      "cut",
      "paste",
    ]);
    await field.press("End");
    await page.keyboard.type("!");
    const edited = await field.inputValue();
    await field.press("Meta+z");
    await page.waitForFunction(
      ({ selector, edited }) =>
        document.querySelector(selector).value !== edited,
      { selector, edited },
      { timeout: 3000 },
    );
    await field.press("Shift+Meta+z");
    await page.waitForFunction(
      ({ selector, edited }) =>
        document.querySelector(selector).value === edited,
      { selector, edited },
      { timeout: 3000 },
    );
  } finally {
    await field.evaluate((el) => el.controller.abort()).catch(() => {});
  }
}

export async function macEditingChecks({
  api,
  until,
  shell,
  click,
  context,
  origin,
  downloads,
  popup,
}) {
  const { menus, isolated } = await api("debug.mac");
  assert(isolated);
  const en = !!menus.Edit;
  for (const entry of en
    ? ["File", "Edit", "View", "History", "Bookmarks", "Tab", "Window", "Help"]
    : ["文件", "编辑", "显示", "历史记录", "书签", "标签页", "窗口", "帮助"])
    assert(menus[entry], entry);
  assert((menus.Edit || menus.编辑).length >= 8);
  await api("browser.navigate", { url: "gc://home" });
  await shell.locator("#notes").waitFor({ timeout: 3500 });
  await shell.locator("#notes").scrollIntoViewIfNeeded();
  await click(shell, "#notes");
  await delay(100);
  await editKeys(shell, "#notes", api);
  await shell.locator("#notes").fill("");
  await api("preferences.patch", {
    download_directory: downloads,
    ask_download_location: false,
  });
  const { tab_id } = await api("browser.tabs", {
    action: "create",
    url: origin + "/edit",
  });
  const page = await until(
    () => context.pages().find((p) => p.url() === origin + "/edit"),
    "editing page",
  );
  await page.waitForLoadState("domcontentloaded");
  await page.evaluate(() => {
    document.body.innerHTML =
      '<input id="edit" style="display:block;width:350px;height:55px"><img id="picture" width="200" height="130" src="/photo.png"><p><a id="link" href="/file">Sample download</a></p><canvas id="sketch" width=90 height=60></canvas>';
    document.querySelector("#sketch").getContext("2d").fillRect(0, 0, 80, 55);
  });
  await page.locator("#picture").evaluate((el) => el.decode());
  await until(
    () => shell.locator(`.tab.active[data-tab="${tab_id}"]`).count(),
    "image tab",
  );
  const pointer = async (target, selector, button = "right", index) => {
    const r = await target.locator(selector).boundingBox();
    const offset =
      target === shell ? { x: 0, y: 0 } : (await api("debug.window")).requested;
    const zoom =
      target === shell
        ? 1
        : (await api("state")).tabs.find((t) => t.id === tab_id).zoom / 100;
    await api("debug.pointer", {
      x: Math.round(offset.x + (r.x + r.width / 2) * zoom),
      y: Math.round(offset.y + (r.y + r.height / 2) * zoom),
      button,
      link_menu_index: index,
    });
    await delay(100);
  };
  const getMenu = async (target, selector, expected) => {
    await pointer(target, selector);
    const { items } = await api("debug.menu");
    // CEF's menu model includes access-key markers that AppKit omits.
    const labels = items.map((item) => item.label.replace(/&(?=\w)/g, ""));
    assert(
      labels.some((label) => expected.test(label)),
      selector + " " + JSON.stringify(items),
    );
    return labels;
  };
  const imageMenu = await getMenu(page, "#picture", /图片另存为|Save image as/);
  const imageCommand = async (regex) => {
    const index = imageMenu.findIndex((label) => regex.test(label));
    assert(index >= 0, regex.toString());
    await pointer(page, "#picture", "right", index);
  };
  await imageCommand(/复制图片地址|Copy image address/);
  assert.equal((await api("debug.menu")).clipboard.text, origin + "/photo.png");
  await imageCommand(/^复制图片$|^Copy image$/);
  await until(
    async () => (await api("debug.menu")).clipboard?.width === 3,
    "decoded pixels",
  );
  assert.deepEqual((await api("debug.menu")).clipboard, {
    width: 3,
    height: 2,
    rgba: [21, 83, 190, 255],
  });
  await imageCommand(/图片另存为|Save image as/);
  await until(
    async () =>
      (await api("state")).downloads.some(
        (d) => d.complete && d.path?.endsWith("/photo.png"),
      ),
    "save image as",
  );
  assert.deepEqual(await readFile(join(downloads, "photo.png")), photo);
  await imageCommand(/二维码|QR code/);
  await shell.locator("dialog[open] .share-qr svg").waitFor({ timeout: 3500 });
  await shell.locator("dialog[open]").evaluate((dialog) => dialog.close());
  await until(async () => !(await api("debug.window")).modal, "dismiss QR");
  await imageCommand(/在新标签页中打开图片|Open image in new tab/);
  await until(
    async () =>
      (await api("state")).tabs.some((t) => t.url === origin + "/photo.png"),
    "open image",
  );
  assert.equal((await api("state")).active, tab_id);
  const imageTab = (await api("state")).tabs.find(
    (t) => t.url === origin + "/photo.png",
  );
  await api("browser.tabs", { action: "close", tab_id: imageTab.id });
  const linkMenu = await getMenu(
    page,
    "#link",
    /复制链接地址|Copy link address/,
  );
  await pointer(
    page,
    "#link",
    "right",
    linkMenu.findIndex((s) => /复制链接地址|Copy link address/.test(s)),
  );
  assert.equal((await api("debug.menu")).clipboard.text, origin + "/file");
  const beforeLink = new Set((await api("state")).downloads.map((d) => d.id));
  const saveLink = linkMenu.findIndex((s) => /链接另存为|Save link as/.test(s));
  assert(saveLink >= 0);
  await pointer(page, "#link", "right", saveLink);
  const linked = await until(
    async () =>
      (await api("state")).downloads.find(
        (d) =>
          !beforeLink.has(d.id) &&
          d.complete &&
          d.path?.startsWith(downloads + "/"),
      ),
    "save link as without overwriting an existing name",
  );
  assert.equal(
    await readFile(linked.path, "utf8"),
    "GC native download test\n",
  );
  const canvasMenu = await getMenu(page, "#sketch", /图片另存为|Save image as/);
  await pointer(
    page,
    "#sketch",
    "right",
    canvasMenu.findIndex((s) => /^复制图片$|^Copy image$/.test(s)),
  );
  await until(
    async () => (await api("debug.menu")).clipboard?.width === 90,
    "canvas pixels",
  );

  // Preview widgets often use an object URL or a data URI. Exercise those
  // paths with the same bytes as the HTTP image and a different clipboard.
  for (const kind of ["blob", "data"]) {
    const source = await page
      .locator("#picture")
      .evaluate(async (img, kind) => {
        const blob = await (await fetch("/photo.png")).blob();
        const url =
          kind === "blob"
            ? URL.createObjectURL(blob)
            : await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.readAsDataURL(blob);
              });
        img.src = url;
        await img.decode();
        return url;
      }, kind);
    const labels = await getMenu(page, "#picture", /图片另存为|Save image as/);
    const run = async (re) => {
      const index = labels.findIndex((s) => re.test(s));
      assert(index >= 0, kind + " " + labels.join(", "));
      await pointer(page, "#picture", "right", index);
    };
    await run(/复制图片地址|Copy image address/);
    assert.equal((await api("debug.menu")).clipboard.text, source);
    await run(/^复制图片$|^Copy image$/);
    await until(
      async () => (await api("debug.menu")).clipboard?.width === 3,
      kind + " image pixels",
    );
    const ids = new Set((await api("state")).downloads.map((d) => d.id));
    await run(/图片另存为|Save image as/);
    const download = await until(
      async () =>
        (await api("state")).downloads.find(
          (d) => !ids.has(d.id) && d.complete,
        ),
      kind + " image download",
    );
    assert.deepEqual(await readFile(download.path), photo);
    await page.locator("#picture").evaluate(async (img) => {
      URL.revokeObjectURL(img.src);
      img.src = "/photo.png";
      await img.decode();
    });
  }

  await pointer(page, "#edit", "left");
  await editKeys(page, "#edit", api);
  await getMenu(page, "#edit", /^全选$|Select [Aa]ll/);
  await click(shell, "#address");
  await delay(100);
  await editKeys(shell, "#address", api);
  await shell.keyboard.press("Escape");
  const address = shell.locator("#address");
  await address.press("Meta+a");
  await until(
    () =>
      address.evaluate(
        (el) =>
          document.activeElement === el &&
          el.value.length > 0 &&
          el.selectionStart === 0 &&
          el.selectionEnd === el.value.length,
      ),
    "selected URL before opening menu",
  );
  const omnibox = await getMenu(shell, "#address", /粘贴并前往|Paste and go/);
  const { items: addressItems } = await api("debug.menu");
  for (const action of [/剪切|Cut/, /复制|Copy/, /删除|Delete/]) {
    assert(
      addressItems.some((item, i) => item.enabled && action.test(omnibox[i])),
      "enabled for selected URL: " + action,
    );
  }
  assert(
    omnibox.findIndex((s) => /删除|Delete/.test(s)) <
      omnibox.findIndex((s) => /全选|Select [Aa]ll/.test(s)),
  );
  for (const regex of [
    /复制|Copy/,
    /剪切|Cut/,
    /粘贴|Paste/,
    /全选|Select [Aa]ll/,
    /撤销|Undo/,
    /管理搜索引擎|Manage search engines/,
  ])
    assert(
      omnibox.some((s) => regex.test(s)),
      regex.toString(),
    );
  assert(omnibox.includes(en ? "Cut" : "剪切"));
  const originalLanguage = (await api("state")).prefs.language;
  await api("preferences.patch", { language: en ? "zh-CN" : "en-US" });
  await until(
    async () => !!(await api("debug.mac")).menus[en ? "编辑" : "Edit"],
    "localized application menu",
  );
  const switched = await getMenu(shell, "#address", en ? /^剪切$/ : /^Cut$/);
  assert(switched.includes(en ? "复制" : "Copy"));
  assert(switched.includes(en ? "管理搜索引擎" : "Manage search engines"));
  await api("preferences.patch", { language: originalLanguage });
  await until(
    async () => !!(await api("debug.mac")).menus[en ? "Edit" : "编辑"],
    "restore application menu",
  );
  await click(shell, '[data-action="menu"]');
  const menu = await popup("menu");
  await menu.locator('[data-cmd="find"]').click({ timeout: 3000 });
  const find = await popup("find");
  await find.locator("#find-text").waitFor();
  await click(find, "#find-text", true);
  await delay(100);
  await editKeys(find, "#find-text", api);
  await api("ui.popup.close");
  await imageCommand(/复制图片地址|Copy image address/);
  await click(shell, "#address");
  await pointer(
    shell,
    "#address",
    "right",
    omnibox.findIndex((s) => /粘贴并前往|Paste and go/.test(s)),
  );
  await until(
    async () =>
      (await api("state")).tabs.find((t) => t.id === tab_id).url ===
      origin + "/photo.png",
    "paste and go",
  );
  const bing = "https://www.bing.com/images/search?view=detailV2";
  const intercepted = async (route) =>
    route.fulfill(
      route.request().url().endsWith("/test.png")
        ? { contentType: "image/png", body: photo }
        : {
            contentType: "text/html",
            body: '<style>img,#mask {position:absolute;left:60px;top:45px;width:350px;height:200px;}img{pointer-events:none}</style><img src="/test.png"><div id="mask"></div>',
          },
    );
  await context.route("https://www.bing.com/**", intercepted);
  await api("browser.navigate", { url: bing, tab_id });
  await page.locator("#mask").waitFor({ timeout: 3500 });
  await page.locator("img").evaluate((el) => el.decode());
  const preview = await getMenu(page, "#mask", /图片另存为|Save image as/);
  assert.match(preview[0], /在新标签页中打开图片|Open image in new tab/);
  assert.match(preview[1], /图片另存为|Save image as/);
  await pointer(
    page,
    "#mask",
    "right",
    preview.findIndex((s) => /复制图片地址|Copy image address/.test(s)),
  );
  await until(
    async () =>
      (await api("debug.menu")).clipboard.text ===
      "https://www.bing.com/test.png",
    "image behind viewer controls",
  );
  await pointer(
    page,
    "#mask",
    "right",
    preview.findIndex((s) => /智能镜头|Lens/.test(s)),
  );
  await shell.locator("dialog[open] #lens-confirm").waitFor({ timeout: 3500 });
  assert.equal(
    await shell.locator(".share-source").innerText(),
    "https://www.bing.com/test.png",
  );
  await shell.locator("dialog[open]").evaluate((dialog) => dialog.close());
  await until(async () => !(await api("debug.window")).modal, "dismiss Lens");

  // Clicking the transparent layer must save the decoded image's source,
  // not the search HTML. Keep the download entirely inside the fixture.
  await page.locator("img").evaluate(
    async (img, src) => {
      img.src = src;
      await img.decode();
    },
    "data:image/png;base64," + photo.toString("base64"),
  );
  const beforePreview = new Set(
    (await api("state")).downloads.map((d) => d.id),
  );
  await pointer(
    page,
    "#mask",
    "right",
    preview.findIndex((s) => /图片另存为|Save image as/.test(s)),
  );
  const savedPreview = await until(
    async () =>
      (await api("state")).downloads.find(
        (d) => !beforePreview.has(d.id) && d.complete,
      ),
    "save image behind viewer controls",
  );
  assert.deepEqual(await readFile(savedPreview.path), photo);
  await context.unroute("https://www.bing.com/**", intercepted);
  await api("browser.tabs", { action: "close", tab_id });
  console.log(
    "macOS menus, edit commands in four surfaces, copy pixels/URL, save image, canvas and local QR verified",
  );
}
