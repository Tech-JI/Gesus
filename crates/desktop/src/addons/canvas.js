function canvasTools(options, gradeScale, dashboard, css) {
  if (window !== top || location.origin !== "https://oc.sjtu.edu.cn") return;
  const key = Symbol.for("gesus.canvas");
  window[key]?.abort();
  if (!options.grades && !options.dashboard) {
    delete window[key];
    return;
  }
  const owner = new AbortController();
  window[key] = owner;
  const { signal } = owner;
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
    files: "M2 6h8l2 2h10v12H2z M2 6V4h8l2 2",
    news: "M4 9h4l12-5v16L8 15H4z M8 9v6m-3 0 2 6h4l-2-6",
    down: "m6 9 6 6 6-6",
    copy: "M8 8h13v13H8z M16 5V3H3v13h2",
    refresh: "M20 5v6h-6 M20 11A8 8 0 1 0 19 16",
    left: "m15 6-6 6 6 6",
    right: "m9 6 6 6-6 6",
    plus: "M5 12h14 M12 5v14",
    close: "m6 6 12 12 M6 18 18 6",
  };
  const icon = (name) =>
    `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
  let active, route;
  function mount() {
    if (signal.aborted || route === location.pathname) return;
    active?.abort();
    route = location.pathname;
    const grades =
      options.grades && /^\/courses\/\d+\/grades(?:\/\d+)?\/?$/.test(route);
    const home = options.dashboard && /^\/(?:dashboard\/?)?$/.test(route);
    if (!home && !grades) return;
    active = new AbortController();
    const life = active.signal;
    const host = document.createElement("section");
    host.id = grades ? "gesus-grades" : "gesus-dashboard";
    const root = host.attachShadow({ mode: "open" });
    const styles = new CSSStyleSheet();
    styles.replaceSync(css);
    root.adoptedStyleSheets = [styles];
    const container = document.createElement("div");
    container.className = "canvas";
    root.append(container);
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const theme = () =>
      container.classList.toggle(
        "dark",
        options.theme === "dark" ||
          (options.theme === "system" && dark.matches),
      );
    theme();
    dark.addEventListener("change", theme, { signal: life });
    life.addEventListener("abort", () => host.remove(), { once: true });
    const draw = grades ? gradeScale : dashboard;
    // Some Canvas views mount after DOMContentLoaded.
    let timer;
    const until = Date.now() + 8000;
    function attach() {
      if (life.aborted) return;
      const target = grades
        ? document.querySelector(
            "#content, #grades_summary, #grade-summary-content, main",
          )
        : document.querySelector(
            "#dashboard, #dashboard_page, #DashboardCard_Container, .ic-Dashboard, #content",
          );
      if (target && (grades || window.ENV?.current_user_id)) {
        if (target.matches("table") || (home && target.id !== "content"))
          target.before(host);
        else target.prepend(host);
        draw({
          el: container,
          host,
          say,
          icon,
          esc,
          signal: life,
          en: options.en,
        });
      } else if (Date.now() < until) timer = setTimeout(attach, 200);
    }
    life.addEventListener("abort", () => clearTimeout(timer), { once: true });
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
