import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
export async function atlasUI(browser) {
  const code = await readFile(
    new URL("../../crates/desktop/src/addons/atlas-login.js", import.meta.url),
    "utf8",
  );
  const p = await browser.newPage();
  const tabs =
    '<nav aria-label="Tabs"><button>Password</button><button onclick="this.textContent=\'Chosen\'">Questionnaire</button></nav>';
  await p.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<main></main>" }),
  );
  const open = async (url) => {
    await p.goto(url);
    await p.addScriptTag({ content: "(" + code + ")()" });
  };
  const origin = "https://atlas.gcers.org";
  try {
    for (const url of [
      origin + "/login?error=1",
      origin + ".example/login",
      "http://atlas.gcers.org/login",
      origin + "/course/45",
    ]) {
      await open(url);
      await p.locator("main").evaluate((el, t) => (el.innerHTML = t), tabs);
      assert.equal(await p.getByText("Chosen").count(), 0);
    }
    await p.evaluate((t) => {
      history.pushState(null, "", "/login");
      document.querySelector("main").innerHTML = t;
    }, tabs);
    await p.getByText("Chosen").waitFor({ timeout: 1500 });
    await p.evaluate(() => {
      history.pushState(null, "", "/");
      document.querySelector("main").innerHTML = "<button>Login</button>";
    });
    assert.equal(p.url(), origin + "/");
    await p.evaluate(() => {
      document.querySelector("main").innerHTML =
        '<button><span class="sr-only">Open user menu</span></button>';
    });
    await p.waitForURL(origin + "/course/45", { timeout: 2000 });
    // The official questionnaire returns into a new document in this tab.
    await open(origin + "/courses?code=MATH1560J&ignored=1");
    await p.evaluate((t) => {
      history.pushState(null, "", "/login");
      document.querySelector("main").innerHTML = t;
    }, tabs);
    await p.getByText("Chosen").waitFor({ timeout: 2000 });
    await open(origin + "/callback");
    await p.evaluate(() => {
      history.pushState(null, "", "/");
      document.querySelector("main").innerHTML =
        '<button><span class="sr-only">Open user menu</span></button>';
    });
    await p.waitForURL(origin + "/courses?code=MATH1560J", { timeout: 2000 });
    assert.equal(
      await p.evaluate(() => sessionStorage.getItem("gesus:atlas-return")),
      null,
    );
    for (const event of ["gesus:stop-login", "pointerdown"]) {
      await open(origin + "/login");
      await p.evaluate(
        ([event, t]) => {
          window.dispatchEvent(new Event(event));
          document.querySelector("main").innerHTML = t;
        },
        [event, tabs],
      );
      assert.equal(await p.getByText("Chosen").count(), 0);
    }
    await p.goto(origin + "/login");
    await p.evaluate((tabs) => {
      window.copies = 0;
      window.siteWrites = 0;
      // A pending system copy must not strand the automatic transition.
      Clipboard.prototype.writeText = () => {
        window.siteWrites++;
        return new Promise(() => {});
      };
      document.hasFocus = () => false;
      document.body.innerHTML =
        tabs +
        '<section><h3>Your One-Time Password</h3><button onclick="navigator.clipboard.writeText().then(()=>window.copies++)">Copy Code and Proceed</button></section>';
    }, tabs);
    await p.addScriptTag({ content: "(" + code + ")(true)" });
    await p.getByText("Chosen").waitFor({ timeout: 2000 });
    assert.equal(await p.evaluate(() => window.copies), 0);
    await p.evaluate(() => {
      document.hasFocus = () => true;
      for (let i = 0; i < 2; i++) window.dispatchEvent(new Event("focus"));
    });
    assert.equal(await p.evaluate(() => window.copies), 1);
    assert.equal(await p.evaluate(() => window.siteWrites), 0);
    await p.getByText("Copy Code and Proceed").click();
    assert.equal(await p.evaluate(() => window.siteWrites), 1);
    const questionnaire = await readFile(
      new URL(
        "../../crates/desktop/src/addons/atlas-questionnaire.js",
        import.meta.url,
      ),
      "utf8",
    );
    const survey = "https://wj.sjtu.edu.cn/q/fixture?otp_hint=00102030";
    const inject = async (url, html, remaining = 30000, returning = false) => {
      await p.goto(url);
      await p.evaluate((html) => {
        window.submissions = 0;
        document.body.innerHTML = html;
      }, html);
      await p.addScriptTag({
        content: `(${questionnaire})(${remaining},${returning})`,
      });
      await p.waitForTimeout(70);
    };
    const form = `<label>请输入8位随机码<input oninput="document.querySelector('button').disabled=false"></label><button disabled onclick="window.submissions++">提交</button>`;
    for (const [url, html, remaining] of [
      [survey, form, 0],
      [survey + ".", form],
      [survey.replace(".cn/", ".cn.example.org/"), form],
      [survey, form + "<input>"],
      [survey, form + "<input type=password>"],
      [survey, form.replace("请输入8位随机码", "请输入年龄")],
      [survey, "重置密码" + form],
      [survey, '<div role="alert">请先确认</div>' + form],
      [survey, '<div class="ant-alert-error" role="alert">Atlas</div>' + form],
      [survey, '<div role="alert" class="alert-info">随机码错误</div>' + form],
      [survey, '<form action="https://example.com">' + form + "</form>"],
    ]) {
      await inject(url, html, remaining);
      assert.equal(await p.evaluate(() => window.submissions), 0);
      assert.equal(await p.locator("input").first().inputValue(), "");
    }
    const login = '<button onclick="window.submissions++">登录</button>';
    await inject(survey, form, 30000, true);
    assert.equal(await p.evaluate(() => window.submissions), 0);
    for (const invalid of [
      login + login,
      "登录即同意授权" + login,
      "<form>" + login + "</form>",
    ]) {
      await inject(survey, invalid);
      assert.equal(await p.evaluate(() => window.submissions), 0);
    }
    await inject(survey, login);
    assert.equal(await p.evaluate(() => window.submissions), 1);
    await p.evaluate(() => document.body.append(document.createElement("hr")));
    assert.equal(await p.evaluate(() => window.submissions), 1);
    await inject(survey, form, 30000, true);
    assert.equal(await p.evaluate(() => window.submissions), 1);
    await inject(survey, form, 30000, true);
    assert.equal(await p.evaluate(() => window.submissions), 0);
    await inject(survey, "");
    await p.evaluate((html) => {
      window.dispatchEvent(new Event("gesus:stop-login"));
      document.body.innerHTML = html;
    }, form);
    await p.waitForTimeout(60);
    assert.equal(await p.locator("input").inputValue(), "");
    await inject(
      survey,
      '<div role="alert" hidden>错误</div><div role="alert" class="alert-info">登录提示</div>' +
        form,
    );
    assert.equal(await p.locator("input").inputValue(), "00102030");
    assert.equal(await p.evaluate(() => window.submissions), 1);
    await p.evaluate(() => document.body.append(document.createElement("div")));
    assert.equal(await p.evaluate(() => window.submissions), 1);
  } finally {
    await p.close();
  }
}
