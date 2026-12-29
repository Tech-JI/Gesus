// Atlas and jAccount own the verification steps. Wait for the login
// page's normal continuation button. Never inspect a challenge or its token.
function atlasLogin(autoSubmit = false) {
  if (window !== top || location.origin !== "https://atlas.gcers.org") return;
  if (location.username || location.password) return;
  let auto =
      autoSubmit === true &&
      !/logout|sign[-_]?out|error|denied|failed/i.test(document.referrer) &&
      performance.getEntriesByType("navigation")[0]?.type !== "back_forward",
    continued = false,
    opening = false;
  const key = Symbol.for("gesus.atlas");
  window[key]?.();
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  function course(url) {
    if (!url || url.origin !== location.origin || url.username || url.password)
      return;
    if (/^\/course\/[1-9]\d{0,14}\/?$/.test(url.pathname)) return url.pathname;
    const code = url.searchParams.get("code");
    if (
      url.pathname === "/courses" &&
      code &&
      /^[a-z\d _.-]{1,48}$/i.test(code)
    )
      return "/courses?code=" + encodeURIComponent(code);
  }
  let previous = location.pathname,
    destination = course(new URL(location.href)),
    switched = false,
    expires = 0;
  const login = () => /^\/login\/?$/.test(location.pathname);
  if (login() && document.referrer)
    destination = course(new URL(document.referrer));
  const returnKey = "gesus:atlas-return";
  const cooldown = "gesus:atlas-start";
  function begin() {
    try {
      const last = Number(sessionStorage.getItem(cooldown));
      if (Date.now() - last < 60000) return false;
      sessionStorage.setItem(cooldown, String(Date.now()));
      return true;
    } catch {
      return false;
    }
  }
  function forget() {
    try {
      sessionStorage.removeItem(returnKey);
    } catch {}
  }
  // Questionnaire verification leaves the site. Retain only the public
  // course path in this tab, and consume it once on the site's callback.
  if (
    previous === "/callback" &&
    ["login", null].includes(new URLSearchParams(location.search).get("action"))
  ) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(returnKey));
      if (
        saved &&
        saved.until > Date.now() &&
        saved.until <= Date.now() + 15 * 60000
      ) {
        destination = course(new URL(saved.course, location.origin));
        expires = saved.until;
      }
    } catch {}
    forget();
  }
  function check() {
    const here = location.pathname;
    if (here !== previous) {
      const leavingLogin =
        previous === "/callback" || /^\/login\/?$/.test(previous);
      previous = here;
      switched = false;
      continued = false;
      if (!login()) {
        if (!leavingLogin || here !== "/")
          destination = course(new URL(location.href));
      }
    }
    if (!login()) {
      if (
        auto &&
        destination &&
        course(new URL(location.href)) &&
        !opening &&
        !document.hidden &&
        !location.hash &&
        !/logout|denied|failed|error/i.test(location.search + document.referrer)
      ) {
        const link = [
          ...document.querySelectorAll(
            'nav a[href="/login"],main a[href="/login"]',
          ),
        ].find(
          (a) =>
            /^log in$|^login$|^sign in$/i.test(a.innerText.trim()) &&
            a.getClientRects().length &&
            a.checkVisibility() &&
            a.href === location.origin + "/login" &&
            !a.target,
        );
        if (
          link &&
          ![...document.querySelectorAll("button .sr-only")].some(
            (e) => e.textContent.trim() === "Open user menu",
          )
        ) {
          opening = true;
          if (!begin()) return;
          expires = Date.now() + 15 * 60000;
          link.click();
          return;
        }
      }
      if (here !== "/" || !destination || Date.now() > expires) return;
      // Wait for the authenticated menu, not simply a change of URL.
      if (
        [...document.querySelectorAll("button .sr-only")].some(
          (e) => e.textContent.trim() === "Open user menu",
        )
      ) {
        const target = destination;
        destination = undefined;
        forget();
        location.replace(target);
      }
      return;
    }
    if (
      switched &&
      auto &&
      !continued &&
      !document.hidden &&
      // Continue only while the user is on the login page.
      document.hasFocus() &&
      expires > Date.now() &&
      !location.search &&
      !location.hash &&
      !document.querySelector(
        "#password, input[type=password], [role=alert]:not(:empty),.bg-red-50",
      )
    ) {
      const header = [...document.querySelectorAll("h3")].find(
        (el) =>
          el.innerText.trim() === "Your One-Time Password" &&
          el.checkVisibility(),
      );
      const btn = header?.parentElement?.querySelector("button");
      if (
        btn &&
        btn.innerText.trim() === "Copy Code and Proceed" &&
        !btn.disabled &&
        !btn.form &&
        btn.getClientRects().length &&
        btn.checkVisibility()
      ) {
        // The site already attaches its hint to the next URL. Its optional
        // clipboard write can stall without a recent gesture and would replace
        // the user's clipboard. Suppress only this synchronous copy. Never read
        // a value, grant clipboard permission or affect later manual clicks.
        const clipboard = navigator.clipboard;
        if (
          !clipboard ||
          !Object.isExtensible(clipboard) ||
          Object.hasOwn(clipboard, "writeText")
        )
          return;
        continued = true;
        Object.defineProperty(clipboard, "writeText", {
          configurable: true,
          value: async () => {},
        });
        try {
          btn.click();
        } finally {
          delete clipboard.writeText;
        }
      }
    }
    if (
      switched ||
      /error|logout|denied|failed/i.test(location.search + location.hash)
    )
      return;
    const buttons = [
      ...document.querySelectorAll('nav[aria-label="Tabs"] button'),
    ];
    const which = buttons.find((b) => b.textContent.trim() === "Questionnaire");
    if (
      !which ||
      !buttons.some((b) => b.textContent.trim() === "Password") ||
      which.disabled ||
      which.form ||
      !which.checkVisibility()
    )
      return;
    switched = true;
    expires = Date.now() + 15 * 60000;
    which.click();
  }
  const observer = new MutationObserver(check);
  const stop = (event) => {
    if (
      event?.type === "pagehide" &&
      login() &&
      destination &&
      expires > Date.now()
    ) {
      try {
        sessionStorage.setItem(
          returnKey,
          JSON.stringify({ course: destination, until: expires }),
        );
      } catch {}
    } else forget();
    observer.disconnect();
    controller.abort();
    delete window[key];
  };
  window[key] = stop;
  for (const event of ["pagehide", "gesus:stop-login"])
    window.addEventListener(event, stop, options);
  for (const event of ["pointerdown", "keydown"])
    window.addEventListener(
      event,
      (event) => {
        if (login()) {
          if (
            event.type === "keydown" ||
            !event.target?.closest?.('iframe[src*="challenges.cloudflare.com"]')
          )
            auto = false;
          switched = true;
          expires = Date.now() + 15 * 60000;
        } else if (location.pathname === "/") {
          destination = undefined;
        } else {
          opening = true;
          destination = course(new URL(location.href));
        }
      },
      options,
    );
  window.addEventListener("focus", check, options);
  document.addEventListener("visibilitychange", check, options);
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["disabled", "hidden"],
  });
  window.navigation?.addEventListener("navigatesuccess", check, options);
  check();
}
