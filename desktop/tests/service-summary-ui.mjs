import assert from "node:assert/strict";
import { join } from "node:path";
// All amounts, names and counts are synthetic. Never take screenshots of live records.
export async function serviceSummaryUI(browser, url, dir) {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
  try {
    await page.route("**/__service_summary_test", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta charset="utf-8"><main style="width:300px;margin:8px"></main>',
      }),
    );
    await page.goto(new URL("/__service_summary_test", url).href);
    for (const en of [false, true]) {
      const checked = await page.evaluate(async (en) => {
        await import("/src/style.css");
        const { setLanguage } = await import("/src/i18n.ts");
        const { cardReport, serviceWidget } = await import(
          "/src/service-summary.ts"
        );
        document.documentElement.dataset.theme = en ? "dark" : "light";
        setLanguage(en ? "en-US" : "zh-CN");
        const mock = {
          card: {
            balance: { status: "ready", balanceCents: 7240 },
            bill: {
              status: "ready",
              totalCents: 1600,
              count: 2,
              days: [{ day: "2026-10-22", cents: 1600 }],
              merchants: [
                { name: en ? "Dining Hall" : "学生餐厅", cents: 1100 },
                { name: en ? "Campus Cafe" : "校园咖啡厅", cents: 500 },
              ],
            },
            updated: 1791000000,
          },
          mail: { status: "ready", unread: 0, updated: 1791000000 },
        };
        const p = {
          campus_consent: true,
          card_spending: true,
          mail_unread: true,
        };
        document.querySelector("main").innerHTML =
          `<section class="ss-report">${cardReport(p, mock)}</section>`;
        const invalid = structuredClone(mock);
        invalid.card.bill.merchants[0].name = "<b>test</b>";
        return [
          !cardReport(p, invalid).includes("<b>test</b>"),
          !serviceWidget("mail", p, {
            mail: { status: "unavailable" },
          }).includes(">0<"),
          !serviceWidget("card", p, mock).includes("mail.sjtu.edu.cn"),
          !serviceWidget("mail", p, mock).includes("card.sjtu.edu.cn"),
          serviceWidget("mail", p, {
            mail: { ...mock.mail, busy: true },
          }).includes("disabled"),
          !serviceWidget("card", p, {
            card: { balance: { status: "needs_login", balanceCents: 999 } },
          }).includes("9.99"),
          !cardReport({ ...p, card_spending: false }, mock).includes("72.40"),
          !cardReport({ ...p, campus_consent: false }, mock).includes("72.40"),
          !serviceWidget("mail", { ...p, mail_unread: false }, mock).includes(
            "ss-letter",
          ),
          serviceWidget("mail", p, {
            mail: { status: "needs_login" },
          }).includes("service-login"),
          serviceWidget("card", p, {
            card: { balance: { status: "needs_action" } },
          }).includes("card.sjtu.edu.cn"),
        ].every(Boolean);
      }, en);
      assert(checked);
      assert.equal(await page.locator(".ss-entry b").count(), 0);
      assert.match(await page.locator(".ss-lists").innerText(), /2026-10-22/);
      for (const el of await page.locator(".ss-report button").all())
        await el.click({ trial: true });
      assert(
        await page
          .locator("main")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
      await page.screenshot({
        path: join(dir, en ? "service-en.png" : "service-zh.png"),
      });
    }
  } finally {
    await page.close();
  }
}
