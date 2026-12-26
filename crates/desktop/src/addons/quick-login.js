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
  const routes = {
    degree: [
      "degree.gc.sjtu.edu.cn",
      /^\/(?:home\/?)?$/,
      "a[href]",
      /^\/user\/login(?:\/[\w-]+)?\/?$/,
    ],
    bpm: [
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
  if (
    !rule ||
    rule[0] !== host ||
    !rule[1].test(location.pathname) ||
    (site === "other" &&
      Object.entries(routes).some(
        ([key, row]) => key !== "other" && row[0] === host,
      )) ||
    /logout|sign[-_]?out|error|failed|denied/i.test(
      location.pathname + location.search + location.hash + document.referrer,
    ) ||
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
  const { signal } = controller;
  const stop = () => {
    controller.abort();
    clearTimeout(timer);
    observer.disconnect();
  };
  const timer = setTimeout(stop, 8000);
  const observer = new MutationObserver(check);
  for (const name of ["pagehide", "pointerdown", "keydown", "gesus:stop-login"])
    window.addEventListener(name, stop, { capture: true, signal });
  function check() {
    if (signal.aborted || !document.body || !rule[1].test(location.pathname))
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
  // BPM registers the click handler after parsing.
  if (site === "bpm" && document.readyState !== "complete")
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
