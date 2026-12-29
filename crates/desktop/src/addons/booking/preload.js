// Install before parsing the adapters and their styles. Keep the native layout
// measurable for both calendar libraries even when there is no body yet.
function bookingPreload(theme, en) {
  const key = Symbol.for("gesus.booking.preload");
  if (window !== top || document.contentType !== "text/html" || window[key])
    return;
  const lab = location.origin === "https://labbooking.gc.sjtu.edu.cn";
  const library = location.origin === "https://libseat.sjtu.edu.cn";
  if (!lab && !library && location.origin !== "https://booking.gc.sjtu.edu.cn")
    return;
  function route() {
    if (library) {
      if (location.pathname !== "/") return "";
      const path = location.hash.split("?")[0].replace(/\/$/, "");
      if (path === "#/ic/home") return "home";
      if (path === "#/ic/commonSeat") return "common";
      return /^#\/ic\/seatPredetermine\/\d+$/.test(path) ? "map" : "";
    }
    const path = location.pathname.replace(/\/$/, "");
    if (path === (lab ? "/v6/booking/lab" : "/web/resource/ROOM/blocks"))
      return "board";
    if (path === (lab ? "/v6/booking/lab-form" : "/web/resource/ROOM/bookings"))
      return "form";
    return "";
  }
  const sheet = new CSSStyleSheet();
  let colors,
    timer,
    previous,
    ready = false;
  function finish() {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (s) => s !== sheet,
    );
  }
  function paint() {
    const dark =
      theme === "dark" ||
      (theme === "system" &&
        matchMedia("(prefers-color-scheme: dark)").matches);
    const bg = colors?.bg || (dark ? "#111c2b" : "#f2f6fc");
    const accent = colors?.accent || (dark ? "#9abfff" : "#275ec5");
    const muted = colors?.muted || (dark ? "#adc1dc" : "#576d89");
    const label = library
      ? en
        ? "Loading library seats…"
        : "正在加载图书馆座位…"
      : en
        ? "Loading bookings…"
        : "正在加载预约…";
    sheet.replaceSync(`@media screen {
      html:not(:has(input[type="password"]))::after {
        content: "${label}" !important;
        position: fixed !important; inset: 0 !important; z-index: 2147483647 !important;
        display: grid !important; place-items: center !important;
        background:
          linear-gradient(${accent} 0 0) calc(50% - 14px) calc(50% - 27px) / 12px 4px no-repeat,
          linear-gradient(${accent} 0 0) 50% calc(50% - 27px) / 12px 4px no-repeat,
          linear-gradient(${accent} 0 0) calc(50% + 14px) calc(50% - 27px) / 12px 4px no-repeat,
          ${bg} !important;
        color: ${muted} !important;
        font: 500 14px system-ui, sans-serif !important;
      }
    }`);
  }
  function wait(original = false, missing = false) {
    const next = route();
    const id = next === "map" ? location.hash : next;
    if (previous === id && !(missing && ready)) {
      if (original) finish();
      return;
    }
    previous = id;
    ready = false;
    finish();
    if (!next || original) return;
    paint();
    // A missing adapter, changed DOM or stalled request must leave the site usable.
    timer = setTimeout(finish, 4000);
    document.adoptedStyleSheets.push(sheet);
  }
  window[key] = {
    route,
    wait,
    finish,
    mounted() {
      ready = true;
      finish();
    },
    update(palette, english) {
      colors = palette;
      en = english;
      if (timer) paint();
    },
    stop() {
      finish();
      delete window[key];
    },
  };
  wait();
}
