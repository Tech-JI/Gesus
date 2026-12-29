// Called once by CEF, only for a same-tab handoff from Atlas's login page.
// Use the university form's own controls. Never read the clipboard, jAccount
// credentials or the Cloudflare widget.
function atlasQuestionnaire(remaining, returning = false) {
  if (
    window !== top ||
    !Number.isFinite(remaining) ||
    remaining <= 0 ||
    remaining > 120000
  )
    return;
  const url = new URL(location.href);
  if (
    url.origin !== "https://wj.sjtu.edu.cn" ||
    url.username ||
    url.password ||
    !/^\/q\/[\w-]{1,80}\/?$/.test(url.pathname) ||
    !/^\?otp_hint=\d{8}$/.test(url.search) ||
    url.hash
  )
    return;
  // An SSO round trip creates a new document. Allow one return only if
  // this tab actually left through the questionnaire's login control.
  const resumeKey = "gesus:atlas-wj-return";
  try {
    const saved = sessionStorage.getItem(resumeKey);
    sessionStorage.removeItem(resumeKey);
    if (returning) {
      const resume = JSON.parse(saved);
      if (resume?.path !== url.pathname || !(resume.until > Date.now())) return;
    }
  } catch {
    if (returning) return;
  }
  const ctl = new AbortController();
  const signal = ctl.signal;
  const deadline = Date.now() + remaining;
  let filled,
    signingIn = false;
  function signIn(control) {
    if (returning || signingIn || filled) return;
    signingIn = true;
    try {
      sessionStorage.setItem(
        resumeKey,
        JSON.stringify({ path: url.pathname, until: deadline }),
      );
    } catch {
      return stop();
    }
    // Some deployments switch to the form without replacing this document.
    control.click();
  }
  const visible = (el) =>
    !el.closest("[hidden],[inert],[aria-hidden=true]") &&
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    el.getClientRects().length > 0;
  const label = (el) => (el.innerText || el.value || "").replace(/\s/g, "");
  const observer = new MutationObserver(check);
  const timer = setTimeout(stop, remaining);
  function stop() {
    ctl.abort();
    observer.disconnect();
    clearTimeout(timer);
  }
  function check() {
    if (signal.aborted) return;
    if (Date.now() >= deadline || location.href !== url.href) return stop();
    if (!document.body || document.hidden) return;
    if (
      document.querySelector(
        "input[type=password],iframe[src*='challenges.cloudflare.com']",
      )
    )
      return;
    // The portal also marks informational and hidden validation messages as
    // alerts. Stop on visible errors, warnings and ambiguous notifications.
    for (const notice of document.querySelectorAll(
      "[role=alert],.el-message--error,.ant-message-error,.alert-danger",
    )) {
      if (!visible(notice) || !label(notice)) continue;
      if (
        notice.matches(
          ".el-message--error,.ant-message-error,.alert-danger,.ant-alert-error,.ant-alert-warning,.el-alert--error,.el-alert--warning",
        ) ||
        !notice.matches(
          ".alert-info,.alert-primary,.ant-alert-info,.el-alert--info",
        ) ||
        /失败|过期|错误|异常|限制|无效|重试|警告|禁止|不允许|已提交|已截止|请确认|error|failed|invalid|expired|warning/i.test(
          label(notice),
        )
      )
        return;
    }
    const fields = [
      ...document.querySelectorAll(
        "input:not([type=hidden]),textarea,select,[contenteditable=true]",
      ),
    ].filter(visible);
    const buttons = [
      ...document.querySelectorAll(
        "button,a[href],[role=button],input[type=submit],.weui-btn,.submit-btn,.submit",
      ),
    ].filter(visible);
    if (!fields.length && !document.querySelector('form input[type="text"]')) {
      if (
        returning ||
        signingIn ||
        /同意|授权|注册|重置|consent|signup|resetpassword/i.test(
          document.body.innerText.replace(/\s/g, ""),
        )
      )
        return;
      const login = buttons.filter(
        (b) =>
          b instanceof HTMLButtonElement &&
          !b.form &&
          !b.matches(":disabled,[aria-disabled=true],[formaction]") &&
          /^(?:jaccount)?(?:登录|登陆|login|signin)$/i.test(label(b)),
      );
      if (login.length === 1) return signIn(login[0]);
      const links = buttons.filter((n) =>
        /^(?:(?:使用|通过)?jaccount(?:统一认证)?(?:登录|登陆)|(?:login|signin)withjaccount)$/i.test(
          label(n),
        ),
      );
      if (links.length === 1 && links[0] instanceof HTMLAnchorElement) {
        const a = links[0],
          target = new URL(a.href);
        if (
          !target.username &&
          !target.password &&
          !a.hasAttribute("download") &&
          (!a.target || a.target === "_self") &&
          ((target.origin === url.origin &&
            /^\/(?:login|auth\/jaccount|jaccountlogin)\/?$/.test(
              target.pathname,
            )) ||
            (target.origin === "https://jaccount.sjtu.edu.cn" &&
              target.pathname === "/oauth2/authorize" &&
              new URLSearchParams(target.search)
                .get("redirect_uri")
                ?.startsWith(url.origin + "/")))
        ) {
          signIn(a);
        }
      }
      return;
    }
    const inputs = fields.filter(
      (n) => !n.matches("input[type=submit],input[type=button]"),
    );
    const input = inputs[0];
    if (
      inputs.length !== 1 ||
      !input.matches(
        "textarea,input:not([type]),input[type=text],input[type=tel],input[type=number]",
      ) ||
      input.disabled ||
      input.readOnly ||
      (filled
        ? input !== filled || input.value !== url.searchParams.get("otp_hint")
        : !!input.value)
    )
      return;
    const heading = document.body.innerText.replace(/\s/g, "");
    if (
      !/(?:请输入|填写)?(?:8|八)位(?:随机码|验证码|一次性密码)|8[- ]?digit(?:randomcode|verificationcode|one-timepassword|otp)/i.test(
        heading,
      ) ||
      /重置密码|注册账号|重设密码|resetpassword|signup/i.test(heading)
    )
      return;
    const submit = buttons.filter((b) =>
      /^(?:提交|提交问卷|确认提交|submit)$/i.test(label(b)),
    );
    if (submit.length !== 1) return;
    const btn = submit[0];
    if (
      btn instanceof HTMLAnchorElement &&
      !btn.getAttribute("href")?.startsWith("#")
    )
      return;
    if (btn.form && btn.form !== input.form) return;
    if (
      input.form &&
      (new URL(input.form.action).origin !== url.origin ||
        (input.form.target && input.form.target !== "_self"))
    )
      return;
    if (btn.hasAttribute("formaction") || btn.hasAttribute("formtarget"))
      return;
    if (filled) {
      if (
        !btn.matches(":disabled,[aria-disabled=true]") &&
        input.validity.valid
      ) {
        stop();
        btn.click();
      }
      return;
    }
    if (signingIn) {
      try {
        sessionStorage.removeItem(resumeKey);
      } catch {
        return stop();
      }
    }
    filled = input;
    const proto =
      input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(
      input,
      url.searchParams.get("otp_hint"),
    );
    for (const event of ["input", "change"])
      input.dispatchEvent(new Event(event, { bubbles: true }));
    requestAnimationFrame(check);
  }
  for (const event of [
    "pointerdown",
    "keydown",
    "pagehide",
    "gesus:stop-login",
  ])
    window.addEventListener(event, stop, { capture: true, signal });
  document.addEventListener("visibilitychange", check, { signal });
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden", "class", "disabled", "aria-disabled", "style"],
  });
  check();
}
