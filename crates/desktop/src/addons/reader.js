function reader(settings, palette, createEngine) {
  const key = Symbol.for("gesus.reader");
  if (
    window !== top ||
    !["http:", "https:"].includes(location.protocol) ||
    !["text/html", "application/xhtml+xml"].includes(document.contentType) ||
    ["oc.sjtu.edu.cn", "jaccount.sjtu.edu.cn", "gesus.localhost"].includes(
      location.hostname.replace(/\.$/, ""),
    )
  )
    return;
  if (window[key]?.update) {
    window[key].update(settings);
    return;
  }
  const system = matchMedia("(prefers-color-scheme: dark)");
  const controller = new AbortController(),
    { signal } = controller;
  let root = document.documentElement;
  let api,
    marker,
    signature = "",
    timer;
  const active = () =>
    settings.mode === "dark" || (settings.mode === "system" && system.matches);
  // Check effective page surfaces before writing any CSS. Transparent roots
  // inherit the canvas colour from the browser or the page body.
  function isDark() {
    const body = getComputedStyle(document.body),
      html = getComputedStyle(root);
    for (const style of [body, html]) {
      const rgb = style.backgroundColor.match(
        /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/,
      );
      if (rgb && +(rgb[4] ?? 1) > 0.65)
        return 0.213 * rgb[1] + 0.715 * rgb[2] + 0.072 * rgb[3] < 112;
    }
    if (/^dark(?: only)?$/.test(html.colorScheme)) return true;
    if (!system.matches || !html.colorScheme.includes("dark")) return false;
    const rgb = body.color.match(/[\d.]+/g);
    return !!rgb && 0.213 * rgb[0] + 0.715 * rgb[1] + 0.072 * rgb[2] > 145;
  }
  function reset() {
    if (!api) return;
    // Do not tear down a subsequently installed extension's styles.
    if (
      marker &&
      document.querySelector('meta[name="darkreader"]') === marker
    ) {
      api.disable();
    }
    marker = api = undefined;
    signature = "";
  }
  function apply() {
    if (signal.aborted || !document.body || !document.head || !root) return;
    if (root.hasAttribute("data-gesus-booking") || !active()) {
      reset();
      return;
    }
    if (
      !api &&
      (root.hasAttribute("data-darkreader-mode") ||
        document.querySelector(
          'meta[name="darkreader"],meta[name="darkreader-lock"],.darkreader,embed[type="application/pdf"]',
        ) ||
        "DarkReader" in window ||
        (settings.skipDark && isDark()))
    )
      return;
    const next = JSON.stringify(settings);
    if (signature === next) return;
    const colors = palette(settings.accent, true, settings.style);
    const selectionColor = colors.soft;
    try {
      api ??= createEngine();
      api.enable(
        {
          brightness: settings.brightness,
          contrast: settings.contrast,
          sepia: settings.sepia,
          darkSchemeBackgroundColor: colors.bg,
          darkSchemeTextColor: colors.ink,
          selectionColor,
          scrollbarColor: "auto",
        },
        {
          invert: [],
          css: "",
          ignoreInlineStyle: ["video", "img", "canvas", "[type=color]"],
          ignoreImageAnalysis: ["*"],
          disableStyleSheetsProxy: true,
          disableCustomElementRegistryProxy: true,
        },
      );
      marker = document.querySelector('meta[name="darkreader"]');
      signature = next;
    } catch {
      // A restrictive document must remain usable in its original colours.
      if (!marker) marker = document.querySelector('meta[name="darkreader"]');
      reset();
    }
  }
  const observer = new MutationObserver((changes) => {
    if (!settings.skipDark || !active()) return;
    const relevant = changes.some(
      ({ target, attributeName: name, oldValue }) =>
        name !== "class" ||
        [target.className, oldValue].some((s) =>
          /dark|light|night|theme/i.test(s),
        ),
    );
    if (!relevant) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      reset();
      apply();
    }, 90);
  });
  function start() {
    root = document.documentElement;
    if (signal.aborted || !document.body || !root) return;
    const config = {
      attributes: true,
      attributeOldValue: true,
      attributeFilter: [
        "class",
        "data-theme",
        "data-color-mode",
        "data-bs-theme",
        "data-dark",
        "color-scheme",
      ],
    };
    observer.observe(root, config);
    observer.observe(document.body, config);
    apply();
  }
  window.addEventListener("gesus:booking-theme", apply, { signal });
  window[key] = {
    update(next) {
      if (next.skipDark && !settings.skipDark) reset();
      settings = next;
      apply();
    },
    stop() {
      controller.abort();
      clearTimeout(timer);
      observer.disconnect();
      reset();
      delete window[key];
    },
  };
  system.addEventListener(
    "change",
    () => {
      // A page can switch colours using only a prefers-color-scheme query.
      if (settings.skipDark) reset();
      apply();
    },
    { signal },
  );
  if (document.readyState !== "loading") return start();

  // A deferred script can keep DOMContentLoaded waiting while a light page
  // is already visible. Start as soon as the body and its styles are ready.
  // Keep the normal fallback for pending CSS and replaced document bodies.
  const early = new MutationObserver(tryEarly);
  function tryEarly() {
    if (!document.body || !document.head) return;
    early.disconnect();
    if (
      active() &&
      ![...document.querySelectorAll('link[rel~="stylesheet"]')].some(
        (link) => !link.disabled && !link.sheet,
      )
    )
      start();
  }
  if (active()) {
    early.observe(document, { childList: true, subtree: true });
    signal.addEventListener("abort", () => early.disconnect(), { once: true });
    tryEarly();
  }
  document.addEventListener(
    "DOMContentLoaded",
    () => {
      early.disconnect();
      // A deferred script can set native dark colours without changing any
      // theme attributes. Measure again without our early overrides.
      if (settings.skipDark) reset();
      start();
    },
    { once: true, signal },
  );
}
