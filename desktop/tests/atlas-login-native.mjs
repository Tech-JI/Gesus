import assert from "node:assert/strict";

export async function atlasLoginNative(page, api) {
  const atlas = "https://atlas.gcers.org";
  const survey = "https://wj.sjtu.edu.cn/q/fixture?otp_hint=00102030";
  const original = (await api("state")).prefs;
  const settings = {
    quick_login: original.quick_login,
    quick_login_sites: original.quick_login_sites,
    atlas_auto_submit: original.atlas_auto_submit,
  };
  let visits = 0,
    attempts = 0;
  const route = async (r) => {
    const url = new URL(r.request().url());
    let body = "";
    if (url.hostname === "jaccount.sjtu.edu.cn") {
      body =
        '<script>location.replace("https://wj.sjtu.edu.cn/login/callback?code=fixture-session")</script>';
    } else if (
      url.hostname === "wj.sjtu.edu.cn" &&
      url.pathname === "/login/callback"
    ) {
      body = `<script>location.replace("${survey}")</script>`;
    } else if (url.hostname === "wj.sjtu.edu.cn" && ++attempts === 2) {
      body =
        "<button onclick=\"location.href='https://jaccount.sjtu.edu.cn/oauth2/authorize'\">登录</button>";
    } else if (url.hostname === "wj.sjtu.edu.cn") {
      body = `<main><div class="ant-alert-info" role="alert">登录说明</div><label>请输入8位随机码<input></label><button id="submit" onclick="if(document.querySelector('input').value==='00102030')location.href='${atlas}/callback?action=login&answer_id=fixture'">提交</button></main>`;
    } else if (url.pathname === "/course/45") {
      visits++;
      body =
        visits === 1
          ? '<nav><a href="/login">Login</a></nav>'
          : "<strong>Signed in</strong>";
    } else if (url.pathname === "/callback") {
      body = `<script>setTimeout(()=>{history.pushState(null,'','/');document.body.innerHTML='<button><span class="sr-only">Open user menu</span></button>'},120)</script>`;
    } else if (url.pathname === "/login") {
      body = `<nav aria-label="Tabs"><button>Password</button><button onclick="document.querySelector('section').hidden=false">Questionnaire</button></nav>
      <section hidden><h3>Your One-Time Password</h3><button id="proceed" disabled onclick="location.href='${survey}'">Copy Code and Proceed</button></section>`;
    }
    return r.fulfill({
      contentType: "text/html;charset=utf-8",
      body: "<!doctype html>" + body,
    });
  };
  const urls = [
    atlas + "/**",
    "https://wj.sjtu.edu.cn/**",
    "https://jaccount.sjtu.edu.cn/**",
  ];
  for (const u of urls) await page.route(u, route);
  try {
    await api("preferences.patch", {
      quick_login: true,
      quick_login_sites: ["atlas"],
      atlas_auto_submit: true,
    });
    await page.goto(survey);
    await page.locator("input").waitFor({ timeout: 3500 });
    await page.waitForTimeout(120);
    assert.equal(await page.locator("input").inputValue(), "");
    await page.goto(atlas + "/course/45");
    await page.locator("section:not([hidden])").waitFor({ timeout: 4000 });
    assert.equal(attempts, 1);
    await page.locator("#proceed").evaluate((btn) => (btn.disabled = false));
    await page.getByText("Signed in").waitFor({ timeout: 5000 });
    assert.equal(visits, 2);
    assert.equal(attempts, 3);
    const result = await api("state");
    assert(
      !JSON.stringify([
        result.prefs.history,
        result.tabs,
        result.recently_closed,
      ]).includes("00102030"),
    );
    assert(!JSON.stringify(result.prefs.history).includes("answer_id="));
    assert(!JSON.stringify(result.prefs.history).includes("fixture-session"));
  } finally {
    for (const u of urls) await page.unroute(u, route);
    await api("preferences.patch", settings);
  }
}
