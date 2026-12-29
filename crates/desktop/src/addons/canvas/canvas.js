function canvasTools(
  options,
  gradeScale,
  dashboard,
  css,
  palette,
  siteCss,
  archive,
) {
  if (window !== top || location.origin !== "https://oc.sjtu.edu.cn") return;
  window[Symbol.for("gesus.canvas.first-view")]?.();
  const design = {
    search: true,
    card_tasks: true,
    course_plan: true,
    cover: "course",
    grades: "always",
    week_start: "monday",
    progress: "ring",
    outer_progress: "off",
    group_dates: false,
    accent: "browser",
    ...options.design,
  };
  const key = Symbol.for("gesus.canvas");
  const themeKey = Symbol.for("gesus.canvas.theme");
  window[themeKey]?.abort();
  delete window[themeKey];
  if (options.site || options.grades || options.dashboard || options.archive) {
    const controller = (window[themeKey] = new AbortController());
    const { signal } = controller;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const sheet = new CSSStyleSheet();
    // Some course tools render their tables in a separate Canvas document.
    // Only share palette values, never the user's background or the planner.
    const toolFrames =
      "#content iframe:is(.tool_launch, #tool_content):not(.user_content *)";
    const toolSheets = new WeakMap();
    let toolCss;
    function paintTool(frame) {
      const doc = frame.contentDocument;
      if (!doc || doc.location.origin !== location.origin) return;
      let style = toolSheets.get(doc);
      if (signal.aborted) {
        if (style) {
          doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(
            (s) => s !== style,
          );
          delete doc.documentElement.dataset.gesusCanvasTool;
        }
        return;
      }
      if (!style) {
        style = new doc.defaultView.CSSStyleSheet();
        toolSheets.set(doc, style);
        doc.adoptedStyleSheets.push(style);
      }
      doc.documentElement.dataset.gesusCanvasTool = "";
      style.replaceSync(toolCss);
    }
    const paint = () => {
      const dark =
        options.theme === "dark" ||
        (options.theme === "system" && media.matches);
      const mode = dark ? "dark" : "light";
      if (options.site && document.documentElement)
        document.documentElement.dataset.gesusCanvas = mode;
      const c = palette(
        design.accent === "browser" ? options.accent : design.accent,
        dark,
        options.style,
        options.background,
      );
      const props = Object.entries(c)
        .map(([k, v]) => `--gesus-${k}:${v};`)
        .join("");
      const photo =
        options.site && options.background === "photo" && options.photo
          ? `--gesus-photo:url("${options.photo}");`
          : "";
      const components =
        "#gesus-dashboard,#gesus-grades,#gesus-plan,#gesus-archive,#gesus-pack";
      sheet.replaceSync(`@media screen {${options.site ? ":root[data-gesus-canvas]," : ""}${components} {
        ${props}${photo}color-scheme: ${mode} !important;
        --gesus-cover-mix:${dark ? 44 : 84}%;
        --gesus-spacing:${options.style === "compact" ? 12 : 18}px;
      } ${options.site ? siteCss : ""} }`);
      if (options.site) {
        toolCss = `@media screen { :root[data-gesus-canvas-tool] { ${props} } ${siteCss} }`;
        document.querySelectorAll(toolFrames).forEach(paintTool);
      }
    };
    document.adoptedStyleSheets.push(sheet);
    paint();
    if (options.site)
      document.addEventListener(
        "load",
        ({ target }) => {
          if (target instanceof HTMLIFrameElement && target.matches(toolFrames))
            paintTool(target);
        },
        { capture: true, signal },
      );
    if (!document.documentElement) {
      // Apply the palette as soon as the root appears, before the rest of
      // the document and any slow dashboard scripts finish loading.
      const root = new MutationObserver(() => {
        if (!document.documentElement) return;
        root.disconnect();
        paint();
      });
      root.observe(document, { childList: true });
      signal.addEventListener("abort", () => root.disconnect());
    }
    if (options.theme === "system")
      media.addEventListener("change", paint, { signal });
    signal.addEventListener(
      "abort",
      () => {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
          (s) => s !== sheet,
        );
        if (document.documentElement)
          delete document.documentElement.dataset.gesusCanvas;
        if (options.site)
          document.querySelectorAll(toolFrames).forEach(paintTool);
      },
      { once: true },
    );
  }
  const say = (zh, en) => (options.en ? en : zh);
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const paths = {
    grade: "M3 4h18v16H3z M7 15v-3m5 3V8m5 7v-5",
    pin: "M8 3h8l-1 7 4 4H5l4-4z M12 14v7",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
    book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
    tasks: "M4 3h16v18H4z M8 8h8m-8 4h8m-8 4h4",
    download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    files: "M2 6h8l2 2h10v12H2z M2 6V4h8l2 2",
    news: "M4 9h4l12-5v16L8 15H4z M8 9v6m-3 0 2 6h4l-2-6",
    down: "m6 9 6 6 6-6",
    copy: "M8 8h13v13H8z M16 5V3H3v13h2",
    refresh: "M20 5v6h-6 M20 11A8 8 0 1 0 19 16",
    left: "m15 6-6 6 6 6",
    right: "m9 6 6 6-6 6",
    plus: "M5 12h14 M12 5v14",
    edit: "M4 16 16 4l4 4-12 12-5 1z M13 7l4 4",
    close: "m6 6 12 12 M6 18 18 6",
  };
  const icon = (name) =>
    `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
  const styles = new CSSStyleSheet();
  styles.replaceSync(css);
  // A planner remount or changing the site theme must not cancel a download.
  const archiveKey = Symbol.for("gesus.canvas.archive");
  const previousArchive = window[archiveKey];
  if (!options.archive || !archive || previousArchive?.en !== options.en) {
    previousArchive?.abort();
    delete window[archiveKey];
    if (options.archive && archive) {
      const controller = (window[archiveKey] = new AbortController());
      controller.en = options.en;
      archive({ signal: controller.signal, say, icon, styles });
    }
  }
  // Appearance updates must preserve filters, week, task drafts and grade estimates.
  const identity = () =>
    [
      options.grades,
      options.dashboard,
      design.course_plan,
      options.en,
      window.ENV?.current_user_id,
    ].join("/");
  if (window[key]?.identity === identity() && !window[key].signal.aborted) {
    window[key].update?.(design);
    window[key].mount();
    return;
  }
  window[key]?.abort();
  if (!options.grades && !options.dashboard) {
    delete window[key];
    return;
  }
  const owner = new AbortController();
  window[key] = owner;
  owner.identity = identity();
  owner.mount = mount;
  owner.update = (next) => {
    if (JSON.stringify(design) === JSON.stringify(next)) return;
    const previous = { ...design };
    Object.assign(design, next);
    owner.redraw?.(previous);
  };
  const { signal } = owner;
  let active,
    route,
    mounted = [];
  function make(id, life) {
    const host = document.createElement("section");
    host.id = "gesus-" + id;
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [styles];
    const el = document.createElement("div");
    el.className = "canvas";
    root.append(el);
    life.addEventListener("abort", () => host.remove(), { once: true });
    mounted.push(host);
    return { el, host };
  }
  // Keep the dashboard's own skeleton out of the handoff, including when
  // Canvas replaces its cards after mount. Do not touch native inline styles.
  const homeRoute = /^\/(?:dashboard\/?)?$/;
  const safeRegion =
    ':not(body, form, :has(form, dialog, [role="dialog"], #header, #right-side, #right-side-wrapper, #gesus-dashboard))';
  const regions =
    "#dashboard,#dashboard_page,#DashboardCard_Container,.ic-Dashboard";
  const mountTimeout = 8000;
  const curtain = new CSSStyleSheet();
  let fallback;
  function cover(on, timeout = 0) {
    clearTimeout(fallback);
    curtain.replaceSync(
      on
        ? `@media screen { html:not(:has(input[type=password])) :is(${regions},#dashboard_header_container)${safeRegion} {display:none!important} }`
        : "",
    );
    if (on && timeout) fallback = setTimeout(() => cover(false), timeout);
  }
  if (options.dashboard) {
    document.adoptedStyleSheets.push(curtain);
    if (homeRoute.test(location.pathname)) cover(true, mountTimeout);
    signal.addEventListener("abort", () => {
      clearTimeout(fallback);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (s) => s !== curtain,
      );
    });
  }
  function mount() {
    if (signal.aborted || !document.body) return;
    const current = location.pathname;
    if (
      route === current &&
      owner.identity === identity() &&
      mounted.every((h) => h.isConnected)
    )
      return;
    active?.abort();
    delete owner.redraw;
    route = current;
    owner.identity = identity();
    mounted = [];
    const grades =
      options.grades && /^\/courses\/\d+\/grades(?:\/\d+)?\/?$/.test(route);
    const home = options.dashboard && homeRoute.test(route);
    if (options.dashboard) cover(home, mountTimeout);
    const courseId =
      options.dashboard &&
      design.course_plan &&
      route.match(
        /^\/courses\/(\d+)(?:\/(?:home|assignments|quizzes|grades(?:\/\d+)?))?\/?$/,
      )?.[1];
    if (!home && !grades && !courseId) return;
    active = new AbortController();
    const life = active.signal;
    if (home)
      life.addEventListener("abort", () => cover(false), { once: true });
    const common = { say, icon, esc, signal: life, en: options.en };
    // Some Canvas views mount after DOMContentLoaded. Wait only for missing
    // mount points. The dashboard handles fallback if the API isn't ready.
    let timer, frame;
    const until = Date.now() + mountTimeout;
    function attach() {
      if (life.aborted) return;
      const findTarget = () =>
        home
          ? document.querySelector(`:is(${regions})${safeRegion}`) ||
            document.querySelector("#content")
          : document.querySelector(
              "#content, #grades_summary, #grade-summary-content, main",
            );
      const target = findTarget();
      // CSS exposes sign-in immediately. A transient prompt must not cancel
      // the bounded wait for the dashboard after the prompt is dismissed.
      if (
        !target ||
        (!grades && !window.ENV?.current_user_id) ||
        (home && document.querySelector("input[type=password]"))
      ) {
        if (Date.now() < until) timer = setTimeout(attach, 200);
        return;
      }
      const insert = (host, node = target) => {
        if (node.matches("table") || (home && node.id !== "content"))
          node.before(host);
        else node.prepend(host);
      };
      if (grades) {
        // Pages without a published scale must keep their original layout.
        // Create the host lazily and discard it again on withdrawal.
        gradeScale({
          ...common,
          attach: () => {
            const node = findTarget();
            if (!node) return null;
            const scale = make("grades", life);
            const heading = node.querySelector("#print-grades-container");
            if (heading) heading.after(scale.host);
            else insert(scale.host, node);
            return {
              el: scale.el,
              remove() {
                scale.host.remove();
                mounted = mounted.filter((h) => h !== scale.host);
              },
            };
          },
        });
      }
      if (!(home || courseId) || !window.ENV?.current_user_id) return;
      const board = home ? make("dashboard", life) : null;
      if (board) insert(board.host);
      const plan = make("plan", life);
      const dock = () => {
        watchSidebar?.();
        const side =
          document.querySelector("#right-side") ||
          document.querySelector("#right-side-wrapper");
        const right =
          side &&
          side.getBoundingClientRect().width >= 200 &&
          innerWidth >= 960 &&
          getComputedStyle(side).visibility !== "hidden";
        const parent = right ? side : board?.el.querySelector(".layout");
        const place = right ? "right" : board ? "inline" : "course";
        if (
          plan.host.dataset.placement === place &&
          plan.host.isConnected &&
          (!parent || parent === plan.host.parentNode)
        )
          return;
        plan.host.dataset.placement = place;
        if (right) side.prepend(plan.host);
        else if (parent) parent.append(plan.host);
        else insert(plan.host);
      };
      const watchSidebar = dashboard({
        ...common,
        ...board,
        cover,
        plan,
        design,
        watch: (fn) => {
          owner.redraw = fn;
        },
        courseId: courseId || null,
      });
      dock();
      const position = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (life.aborted) return;
          if (
            !target.isConnected ||
            (board && !board.host.isConnected) ||
            owner.identity !== identity()
          ) {
            route = null;
            mount();
          } else dock();
        });
      };
      window.addEventListener("resize", position, { signal: life });
      const observer = new MutationObserver(position);
      for (const node of new Set([
        target.parentElement,
        document.querySelector("#right-side-wrapper"),
        document.querySelector("#right-side"),
        document.querySelector("#main"),
        document.body,
      ])) {
        if (node)
          observer.observe(node, {
            childList: true,
            attributes: true,
            attributeFilter: ["class", "hidden", "style"],
          });
      }
      life.addEventListener("abort", () => observer.disconnect(), {
        once: true,
      });
    }
    life.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
      },
      { once: true },
    );
    attach();
  }
  signal.addEventListener("abort", () => active?.abort(), { once: true });
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", mount, {
      once: true,
      signal,
    });
  else mount();
  window.addEventListener("popstate", mount, { signal });
  window.navigation?.addEventListener("navigatesuccess", mount, { signal });
}
