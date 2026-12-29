import assert from "node:assert/strict";

// Widget opt-ins must never install panels on school websites.
export async function studentServicesNative(page, api) {
  const node = page.locator("#gesus-student-services");
  const card = "https://weixin.sjtu.edu.cn/xxzx/sjtu-net/ecard/ecardbill.php";
  await page.goto(card);
  assert.equal(await node.count(), 0);
  const widgets = (await api("state")).prefs.widgets;
  await api("preferences.patch", {
    card_spending: true,
    widgets: [
      ...widgets,
      ...["card", "mail"].map((id) => ({
        id,
        width: 1,
        enabled: true,
        height: 3,
      })),
    ],
  });
  const saved = (await api("state")).prefs.widgets;
  assert(
    ["card", "mail"].every((id) => saved.some((w) => w.id === id && w.enabled)),
  );
  assert.equal(await node.count(), 0);
  assert.equal((await api("auth.consent", { allow: true })).error, undefined);
  assert.equal(await node.count(), 0);
  await page.goto("https://mail.sjtu.edu.cn/");
  assert.equal(await node.count(), 0);
  await api("preferences.patch", { mail_unread: true });
  assert.equal(await node.count(), 0);
  await page.reload();
  assert.equal(await node.count(), 0);
  await api("preferences.patch", { mail_unread: false });
  assert.equal(await node.count(), 0);
  await page.goto(card);
  assert.equal(await node.count(), 0);
  await api("auth.consent", { allow: false });
  assert.equal(await node.count(), 0);
  await page.goto("https://jaccount.sjtu.edu.cn/");
  assert.equal(await node.count(), 0);
  await api("preferences.patch", { card_spending: false, widgets });
}
