import assert from "node:assert/strict";
import { join } from "node:path";
import { defaults } from "../src/model.ts";

export async function serviceWidgetsUI(browser, url, dir) {
  for (const en of [false, true]) {
    const page = await browser.newPage({
      viewport: en ? { width: 720, height: 740 } : { width: 1280, height: 800 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const prefs = defaults();
    assert(
      !prefs.widgets.some((w) => w.enabled && ["card", "mail"].includes(w.id)),
    );
    Object.assign(prefs, {
      widgets: [],
      language: en ? "en-US" : "zh-CN",
      theme: en ? "dark" : "light",
      campus_consent: true,
      mail_unread: true,
      card_spending: true,
    });
    const merchant = en ? "Dining Hall" : "学生餐厅";
    const state = {
      prefs,
      native: true,
      version: "test",
      active: 1,
      tabs: [{ id: 1, url: "gc://home", revision: 1, title: "Home" }],
      auth: { status: "saved", cookie_count: 1 },
      services: {
        card: {
          balance: { status: "ready", balanceCents: 7240 },
          bill: {
            status: "ready",
            totalCents: 4650,
            count: 2,
            days: [
              { day: "2026-12-24", cents: 3200 },
              { day: "2026-12-23", cents: 1450 },
            ],
            merchants: [
              { name: merchant, cents: 3200 },
              { name: en ? "Campus Cafe" : "校园咖啡厅", cents: 1450 },
            ],
          },
          updated: 1798084800,
        },
        mail: { status: "ready", unread: 3, updated: 1798084800 },
      },
      campus: {},
      events: [],
      downloads: [],
    };
    const refreshes = [];
    await page.clock.install({ time: new Date("2026-12-24T04:00:00Z") });
    await page.addInitScript(() => {
      window.__GC_BOOT__ = { endpoint: location.origin, token: "fixture" };
    });
    const origin = new URL(url).origin;
    await page.route("**/*", (route) => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin !== origin) return route.abort();
      if (target.pathname !== "/api") return route.continue();
      const { method, params } = request.postDataJSON();
      if (method === "preferences.patch") Object.assign(prefs, params);
      if (method === "ui.services.refresh") refreshes.push(params.service);
      return route.fulfill({
        json: method === "state" ? state : { ok: true, prefs },
      });
    });

    const widget = (id) => page.locator(`[data-widget="${id}"]`);
    const edit = page.locator('[data-action="edit"]');
    const close = page.locator('.dialog-head [data-action="dialog-close"]');
    const dialog = page.locator("#dialog[open]");
    const add = async (id) => {
      await page.locator('.hero [data-action="library"]').click();
      const toggle = dialog.locator(`[data-toggle-widget="${id}"]`);
      assert.equal(await toggle.getAttribute("aria-pressed"), "false");
      await toggle.click();
      assert.equal(await toggle.getAttribute("aria-pressed"), "true");
      await close.click();
      await widget(id).waitFor();
    };
    const clickAndWait = async (button, method, matches = () => true) => {
      await Promise.all([
        page.waitForResponse((r) => {
          if (!r.url().endsWith("/api")) return false;
          const body = r.request().postDataJSON();
          return body.method === method && matches(body.params);
        }),
        button.click(),
      ]);
    };
    try {
      await page.goto(url);
      await edit.click();
      const card = widget("card");
      const mail = widget("mail");
      await add("card");
      assert.equal(await mail.count(), 0);
      await add("mail");
      await edit.click();
      assert.match(await card.innerText(), /72\.40/);
      assert.match(await card.innerText(), /46\.50/);
      assert.match(await mail.innerText(), /\b3\b/);
      await mail
        .locator('[data-open="https://mail.sjtu.edu.cn/"]')
        .click({ trial: true });
      for (const id of ["card", "mail"]) {
        const panel = widget(id);
        assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
        await clickAndWait(
          panel.locator(
            `[data-action="services-refresh"][data-service="${id}"]`,
          ),
          "ui.services.refresh",
        );
      }
      assert.deepEqual(refreshes, ["card", "mail"]);
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: join(dir, `service-widgets-${en ? "en" : "zh"}.png`),
      });
      const a = await card.boundingBox(),
        b = await mail.boundingBox();
      if (!en) {
        assert.equal(a.y, b.y);
        assert.equal(a.height, b.height);
        await page.screenshot({
          path: join(dir, "campus-sync.png"),
          clip: {
            x: a.x - 12,
            y: a.y - 12,
            width: b.x + b.width - a.x + 24,
            height: a.height + 24,
          },
        });
      }
      await card.locator('[data-action="card-details"]').click();
      assert((await dialog.textContent()).includes(merchant));
      await dialog.screenshot({
        path: join(dir, `card-report-${en ? "en" : "zh"}.png`),
      });
      await close.click();

      await edit.click();
      for (const [id, key, other] of [
        ["card", "card_spending", "mail_unread"],
        ["mail", "mail_unread", "card_spending"],
      ]) {
        await widget(id).locator(`[data-action="${id}-settings"]`).click();
        const input = dialog.locator(`input[data-pref="${key}"]`);
        assert(await input.isChecked());
        assert.equal(
          await dialog.locator("#card-csv").count(),
          id === "card" ? 1 : 0,
        );
        if (id === "card") {
          await dialog.locator("#card-csv").setInputFiles({
            name: "sample.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(
              '日期,商户,金额,交易类型\n2026-12-01,"<b>店,名</b>",-12.34,消费\n2026-12-02,别处,52,充值',
            ),
          });
          await dialog
            .locator("#card-import")
            .getByText(/12\.34/)
            .first()
            .waitFor();
          assert.equal(
            await dialog.locator("#card-import .ss-entry b").count(),
            0,
          );
          assert.match(
            await dialog.locator("#card-import").innerText(),
            /<b>店,名<\/b>/,
          );
          assert.match(await card.innerText(), /72\.40/);
        }
        await dialog.screenshot({
          path: join(dir, `${id}-settings-${en ? "en" : "zh"}.png`),
        });
        assert.equal(
          await dialog.locator(`input[data-pref="${other}"]`).count(),
          0,
        );
        for (const enabled of [false, true]) {
          await clickAndWait(
            input,
            "preferences.patch",
            (patch) => patch[key] === enabled,
          );
          assert.equal(prefs[key], enabled);
          assert.equal(prefs[other], true);
          assert.equal(
            await widget(id).locator(".ss-values").count(),
            enabled ? 1 : 0,
          );
          assert(
            await widget(id === "card" ? "mail" : "card")
              .locator(".ss-values")
              .isVisible(),
          );
        }
        await close.click();
      }
      await mail.locator("select[data-height]").selectOption("2");
      await card.locator("select[data-height]").selectOption("5");
      await card.locator("select[data-width]").selectOption("2");
      await edit.click();
      assert.equal(await card.getAttribute("data-width"), "2");
      assert.equal(await mail.getAttribute("data-width"), "1");
      assert(await card.locator(".ss-days").isVisible());
      for (const panel of [card, mail]) {
        const size = await panel
          .locator(".widget-body")
          .evaluate((el) => [
            el.scrollWidth - el.clientWidth,
            el.scrollHeight - el.clientHeight,
          ]);
        assert(
          size.every((n) => n <= 1),
          JSON.stringify({ en, size }),
        );
      }
      await edit.click();
      await card.locator(".widget-remove").click();
      await card.waitFor({ state: "detached" });
      assert(await mail.isVisible());
      await add("card");
      await mail.locator(".widget-remove").click();
      await mail.waitFor({ state: "detached" });
      assert(await card.isVisible());
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
}
