function quickLogin(site) {
  if (
    window !== top ||
    location.protocol !== "https:" ||
    location.port ||
    !location.hostname.endsWith(".sjtu.edu.cn") ||
    location.hostname === "jaccount.sjtu.edu.cn"
  )
    return;
  const host = location.hostname;
  const status = { path: location.pathname, state: "skipped" };
  window[Symbol.for("gesus.quick-login")] = status;
  const gcApps = host === "i.gc.sjtu.edu.cn";
  const routes = {
    degree: [
      "degree.gc.sjtu.edu.cn",
      /^\/(?:home\/?)?$/,
      "a[href]",
      /^\/user\/login(?:\/[\w-]+)?\/?$/,
    ],
    bpm: gcApps
      ? [host, /^\/login\/?$/, "button[type=button]"]
      : [
          "bpm.gc.sjtu.edu.cn",
          /^\/account\/signin\/?$/i,
          "button#btnJISSO[type=button]",
        ],
    latex: [
      host === "latex-en.sjtu.edu.cn" ? host : "latex.sjtu.edu.cn",
      /^\/login\/?$/,
      "a[href]",
      /^\/jaccountlogin\/?$/,
    ],
    canvas: [
      "oc.sjtu.edu.cn",
      /^\/login(?:\/canvas)?\/?$/,
      "a[href]",
      /^\/login\/openid_connect\/?$/,
    ],
    academics: [
      "i.sjtu.edu.cn",
      /^\/xtgl\/login_slogin\.html$/,
      "a[href]",
      /^\/jaccountlogin\/?$/,
    ],
    other: [
      host,
      /^\/(?:(?:[\w-]+\/)*(?:login|sign[-_]?in|auth|index)(?:\.html?)?\/?)?$/i,
      "a[href]",
      /^\/(?:auth\/jaccount|jaccountlogin|login\/jaccount|jaccount\/login)\/?$/i,
    ],
  };
  const rule = routes[site];
  const isLogoutOrError = () =>
    /logout|sign[-_]?out|error|failed|denied/i.test(
      location.pathname + location.search + location.hash + document.referrer,
    );
  if (
    !rule ||
    rule[0] !== host ||
    // GC APPs can route from / to /login without loading another document.
    (!rule[1].test(location.pathname) &&
      !(gcApps && location.pathname === "/")) ||
    (site === "other" &&
      Object.entries(routes).some(
        ([key, row]) => key !== "other" && row[0] === host,
      )) ||
    isLogoutOrError() ||
    performance.getEntriesByType("navigation")[0]?.type === "back_forward"
  )
    return;
  const stamp = "gesus:provider-at";
  try {
    if (Date.now() - Number(sessionStorage.getItem(stamp)) < 60000) return;
  } catch {
    return;
  }
  const controller = new AbortController();
  status.state = "watching";
  const { signal } = controller;
  const stop = () => {
    status.state = "stopped";
    controller.abort();
    clearTimeout(timer);
    observer.disconnect();
  };
  const timer = setTimeout(stop, 8000);
  const observer = new MutationObserver(check);
  for (const name of ["pagehide", "pointerdown", "keydown", "gesus:stop-login"])
    window.addEventListener(name, stop, { capture: true, signal });
  function check() {
    if (
      signal.aborted ||
      !document.body ||
      !rule[1].test(location.pathname) ||
      isLogoutOrError()
    )
      return;
    if (
      document.querySelector(
        '[role="alert"]:not(:empty),.alert-danger:not(:empty),.login-error:not(:empty)',
      )
    )
      return;
    for (const entry of document.querySelectorAll(rule[2])) {
      if (
        entry.matches(":disabled,[aria-disabled=true],[download]") ||
        entry.closest("[hidden],[inert],[aria-hidden=true]") ||
        !entry.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }) ||
        !entry.getClientRects().length
      )
        continue;
      if (gcApps && !/^login\s+with\s+jaccount$/i.test(entry.innerText.trim()))
        continue;
      if (entry instanceof HTMLAnchorElement) {
        if (!URL.canParse(entry.href, location.href)) continue;
        const url = new URL(entry.href, location.href);
        if (
          url.origin !== location.origin ||
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          !rule[3].test(url.pathname) ||
          (entry.target && entry.target !== "_self")
        )
          continue;
      }
      if (
        site === "other" &&
        !/^(?:使用|通过|用|loginwith|signinwith|loginvia)?jaccount(?:登录|登陆|login|signin)?$/i.test(
          entry.innerText.replace(/\s/g, ""),
        )
      )
        continue;
      stop();
      try {
        sessionStorage.setItem(stamp, String(Date.now()));
      } catch {
        return;
      }
      status.path = location.pathname;
      status.state = "selected";
      entry.click();
      return;
    }
  }
  function begin() {
    if (signal.aborted) return;
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["href", "hidden", "disabled", "class"],
    });
    check();
  }
  // The original BPM site registers the click handler after parsing.
  if (site === "bpm" && !gcApps && document.readyState !== "complete")
    window.addEventListener("load", () => setTimeout(begin, 0), {
      once: true,
      signal,
    });
  else if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", begin, {
      once: true,
      signal,
    });
  else begin();
}
