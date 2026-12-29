function bookingTools(options, adapter, palette, css, siteCSS) {
  if (
    window !== top ||
    document.contentType !== "text/html" ||
    ![
      "https://booking.gc.sjtu.edu.cn",
      "https://labbooking.gc.sjtu.edu.cn",
      "https://libseat.sjtu.edu.cn",
    ].includes(location.origin)
  )
    return;
  const key = Symbol.for("gesus.booking");
  const preload = window[Symbol.for("gesus.booking.preload")];
  if (!preload) return;
  if (window[key]?.update) {
    window[key].update(options);
    return;
  }
  const library = location.hostname === "libseat.sjtu.edu.cn";
  const lab = location.hostname === "labbooking.gc.sjtu.edu.cn";
  const glyphs = {
    monitor:
      '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z"/>',
    calendar:
      '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 2v6m8-6v6M4 11h16m-11 4h2m2 0h2m-6 3h2"/>',
    back: '<path d="m14 6-6 6 6 6"/>',
    forward: '<path d="m10 6 6 6-6 6"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v1"/>',
    reload: '<path d="M20 7v5h-5M19.5 12a7.5 7.5 0 1 1-2-5.1L20 9"/>',
    door: '<path d="M4 21h16M6 21V4l10-2v19M16 5h3v16M12 12h.1" />',
    library:
      '<path d="M3 4h4v16H3zM9 4h4v16H9zM15 6l3-1 4 14-3 1zM3 8h4m2 8h4"/>',
    flask:
      '<path d="M9 3h6M10 3v6L4 19q-.8 2 1.5 2h13q2.3 0 1.5-2L14 9V3M8 13h8M10 17h.1M14 15h.1"/>',
    users:
      '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M16 5a3.5 3.5 0 0 1 0 6.5M18 14q4 1 4 6"/>',
    right: '<path d="M4 12h16M14 6l6 6-6 6"/>',
    book: '<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>',
    pointer: '<path d="M5 3l15 10-7 1-4 6z"/>',
    expand: '<path d="M6 8l6-5 6 5M6 16l6 5 6-5"/>',
  };
  const icon = (name) =>
    `<svg viewBox="0 0 24 24" aria-hidden="true">${glyphs[name]}</svg>`;
  function art() {
    // The axonometric view changes with the type of space.
    const chair = `<g id="chair"><path d="M0 0v13m17-11v11M-9-4V8M7 4v12"/><path class="fill" d="M-10-6l12-6 16 8L6 3zM6 3v-13l12-6v12Z"/><path d="M9-8l6-3"/></g>`;
    const room = `<defs>${chair}</defs>
    <g transform="translate(140 62) scale(-1 1)"><use href="#chair" x="36" y="-8"/><use href="#chair" x="12" y="4"/></g>
    <path d="M36 56v25m61-41v21m39-1v22M76 77v23"/>
    <path class="fill" d="M31 54l66-32 47 24v5L78 84 31 59z"/><path d="M31 54l47 24 66-32M78 78v6"/>
    <path class="shade" d="M58 54l17-8 14 7-17 8zM105 46l10-5 11 5-10 5z"/>
    <path class="fill" d="M68 59l-2-14 16-8 2 14zM68 59l14 7 16-8-14-7z"/><path d="M75 58l8-4 8 4-8 4z"/>
    <use href="#chair" x="90" y="84"/><use href="#chair" x="116" y="71"/>
    <path class="fill" d="M37 68l13 6 14-7-13-6zM37 68v-14l13 6v14z"/><path d="M37 68v13m13-7v13m14-20v12"/>
    <path class="fill" d="M109 8l38 19v26l-38-19z"/><path d="M113 14l30 15v17l-30-15zm5 14 7-2 4 5 8 1M129 44v7m-9-4 18 9"/>
    <path d="M154 67q-3-14-12-16 3 13 12 16zm0 0q0-18 10-20-1 11-10 20zM147 68h14l-2 11q-5 4-10 0z"/>`;
    const bench = `<path d="M37 55v25m42-4v24m66-56v25M37 79l42 22 66-33"/><path class="fill" d="M34 51l68-34 46 23v6L79 80 34 57z"/><path d="M34 51l45 23 69-34M79 74v6"/>
    <path class="fill" d="M86 21l24-12 28 14v20l-24 12-28-14zM86 21l28 14 24-12m-24 12v20"/><path class="shade" d="M90 27l13 7v11l-13-7z"/><path d="M92 34l3 2 1-4 3 8 2-1m17 0 15-8m-15 13 15-8"/>
    <circle cx="108" cy="39" r="2"/><circle cx="108" cy="45" r="2"/>
    <path class="fill" d="M55 49l16-8 28 14-16 8z"/><path d="M61 49l11-5 20 10-11 5zM73 50q-13-16-14-4t-9 5m36 1q6 13 14 5t8-12"/>
    <path d="M127 67v17l-22 11v-18m5 5 10-5M47 63v12l22 11V74m-16-3 8 4"/>
    <path class="fill" d="M62 26q0-5 6-3l11 6v8l-6-3-2 10-8-4 3-10-4-1z"/><path d="M67 23l-3-6 7-3 4 11m-7 19-4 6"/>
    <path d="M145 64v18m-11-10v17m24-18v17"/><ellipse class="fill" cx="146" cy="69" rx="14" ry="7"/>`;
    return `<svg class="art" aria-hidden="true" viewBox="0 0 176 110"><g opacity=".34"><path d="M5 75l120-60M34 97l132-66M61 107l115-57M40 30l119 60M23 47l113 57M36 80l54 27"/></g>${lab ? bench : room}</svg>`;
  }

  const t = (zh, en) => (options.en ? en : zh);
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
  const pad = (n) => String(n).padStart(2, "0");
  const clock = (h) => `${pad(Math.floor(h))}:${pad((h % 1) * 60)}`;
  const range = (a, b) => clock(a) + "–" + clock(b);
  const duration = (d) =>
    [
      d >= 1 ? `${Math.floor(d)} ${t("小时", "h")}` : "",
      d % 1 ? `${Math.round((d % 1) * 60)} ${t("分钟", "min")}` : "",
    ]
      .filter(Boolean)
      .join(" ");
  const controller = new AbortController(),
    { signal } = controller;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const narrow = matchMedia("(max-width: 880px)");
  const host = document.createElement("div");
  host.id = "gesus-booking";
  host.toggleAttribute("data-lab", lab);
  const root = host.attachShadow({ mode: "open" });
  const $ = (id) => root.getElementById(id);
  const sheet = new CSSStyleSheet(),
    pageSheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];
  const urls = [
    "https://booking.gc.sjtu.edu.cn/web/resource/ROOM/blocks",
    "https://labbooking.gc.sjtu.edu.cn/v6/booking/lab",
    "https://libseat.sjtu.edu.cn/#/ic/home",
  ];
  const current = library ? 2 : Number(lab);
  const now = () => {
    const d = new Date(Date.now() + 8 * 3600000);
    return {
      date: d.toISOString().slice(0, 10),
      time: d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600,
    };
  };
  // Only the rendered page is observable. Keep its original read time across
  // local sorting, theme changes and unrelated DOM mutations.
  let samplePage,
    sampleKey,
    sampledAt,
    loading = false;
  function sample(key, busy = false) {
    if (samplePage !== location.href) {
      samplePage = location.href;
      sampleKey = sampledAt = undefined;
    }
    loading = busy;
    if (!busy && key !== undefined && sampleKey !== key) {
      sampleKey = key;
      sampledAt = Date.now();
    }
    showSample();
  }
  function showSample() {
    const el = $("snapshot");
    if (!el) return;
    const age = sampledAt
      ? Math.max(0, Math.floor((Date.now() - sampledAt) / 60000))
      : 0;
    const stamp =
      sampledAt &&
      new Date(sampledAt + 8 * 3600000)
        .toISOString()
        .slice(0, 16)
        .replace("T", " ");
    const state = !navigator.onLine
      ? t("离线，请联网后刷新", "Offline. Reconnect and refresh.")
      : loading
        ? t("正在读取原站…", "Reading site…")
        : age >= 5
          ? t(
              "排期可能已变化，请刷新",
              "Availability may have changed. Refresh to check.",
            )
          : "";
    el.classList.toggle("warning", !navigator.onLine || age >= 5);
    const message = [
      location.hostname,
      stamp &&
        `${t("页面快照", "Page snapshot")} ${stamp} UTC+8 · ${age} ${t("分钟前", "min ago")}`,
      state,
      !sampledAt && !loading && t("尚无有效快照", "No verified snapshot yet"),
    ]
      .filter(Boolean)
      .join(" · ");
    if (el.textContent !== message) el.textContent = message;
  }
  const ageTimer = setInterval(showSample, 60000);
  signal.addEventListener("abort", () => clearInterval(ageTimer));
  for (const event of ["online", "offline"])
    window.addEventListener(event, showSample, { signal });
  function header() {
    const names = [
      t("会议室", "Rooms"),
      t("实验室", "Labs"),
      t("图书馆", "Library"),
    ];
    return `<header><div class="wrap bar">
      <h1>${icon("calendar")}${t("预约助手", "Booking Plus")}</h1>
      <nav>${urls.map((url, i) => `<button data-url="${i}" aria-pressed="${i === current}">${icon(["door", "flask", "library"][i])}${names[i]}</button>`).join("")}</nav>
      <div class="actions"><button id="refresh" title="${t("刷新页面", "Refresh")}">${icon("reload")}</button>
      <button class="outline" id="original">${icon("book")}${t("原版与菜单", "Original site")}</button></div>
    </div><div class="wrap" id="snapshot" role="status"></div></header>`;
  }
  if (library) {
    theme();
    document.adoptedStyleSheets.push(pageSheet);
    system.addEventListener("change", theme, { signal });
    const page = adapter({
      host,
      root,
      header,
      urls,
      t,
      icon,
      esc,
      appearance,
      preload,
      sample,
      now,
      signal,
    });
    window[key] = {
      update(next) {
        options = next;
        theme();
        page.refresh();
      },
      stop() {
        controller.abort();
        page.stop();
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
          (s) => s !== pageSheet,
        );
        delete window[key];
      },
    };
    return;
  }
  const site = adapter(lab, clock);
  let data,
    aside,
    mode = "",
    original = false,
    frame,
    timer,
    waiting,
    drag,
    locked,
    signature = "",
    pending,
    quickButton;
  const s = {
    key: "",
    start: 0,
    end: 0,
    query: "",
    capacity: 0,
    device: "",
    stars: false,
    free: options.free,
    topic: "",
  };
  const saved = "gesus.booking.favourites";
  let stars = new Set();
  try {
    const values = JSON.parse(localStorage.getItem(saved));
    if (Array.isArray(values))
      stars = new Set(
        values.filter((v) => typeof v === "string").slice(0, 300),
      );
  } catch {}
  function theme() {
    const dark =
      options.theme === "dark" ||
      (options.theme === "system" && system.matches);
    const colors = palette(
      options.accent,
      dark,
      options.style,
      options.background,
    );
    preload.update(colors, options.en);
    host.toggleAttribute("data-dark", dark);
    host.toggleAttribute("data-compact", options.style === "compact");
    for (const [name, value] of Object.entries(colors))
      host.style.setProperty("--" + name, value);
    host.style.colorScheme = dark ? "dark" : "light";
    const vars = Object.entries(colors)
      .map(([k, v]) => `--bp-${k}:${v}`)
      .join(";");
    pageSheet.replaceSync(
      `@media screen {html[data-gesus-booking]{color-scheme:${dark ? "dark" : "light"};${vars}}${siteCSS}}`,
    );
  }
  function appearance(active) {
    const el = document.documentElement;
    if (!el) return;
    const next = active ? (library ? "library" : lab ? "lab" : "room") : "";
    if ((el.dataset.gesusBooking || "") === next) return;
    if (active) el.dataset.gesusBooking = next;
    else delete el.dataset.gesusBooking;
    window.dispatchEvent(new Event("gesus:booking-theme"));
  }
  function lock(enabled) {
    const app = enabled ? document.getElementById("root") : null;
    if (locked && locked !== app) {
      locked.inert = false;
      locked = null;
    }
    if (app && !app.inert) {
      locked = app;
      app.inert = true;
    }
  }
  function elapsed() {
    const time = now();
    return data.date < time.date
      ? 22
      : data.date === time.date
        ? Math.min(22, time.time)
        : 0;
  }
  const lookup = () => data.resources.find((r) => r.key === s.key && !r.group);
  const hit = (r, a = s.start, b = s.end) =>
    a < elapsed()
      ? [data.open, Math.min(data.close, Math.ceil(elapsed() * 4) / 4), "past"]
      : r.events.find(([start, end]) => start < b && end > a);
  const firstFree = (r, after, length = s.end - s.start) => {
    for (let a = after; a + length <= data.close; a += 0.25)
      if (!hit(r, a, a + length)) return a;
  };
  const nextStart = () => Math.max(data.open, Math.ceil(elapsed() * 4) / 4);
  const span = () => s.end - s.start || options.minutes / 60;
  function defaultSlot(entries) {
    // Never move backwards from closing time to make a duration fit.
    const length = options.minutes / 60;
    const after = nextStart();
    s.start = s.end = 0;
    for (const r of entries) {
      const first = firstFree(r, after, length);
      if (first && (!s.start || first < s.start)) {
        s.start = first;
        s.end = first + length;
        if (first === after) break;
      }
    }
    const selected = lookup();
    if (!s.start || !selected || hit(selected)) s.key = "";
  }
  const isFree = (r) => !!s.start && !hit(r);
  const labels = () => ({
    selected: t("预览", "Preview"),
    view: t("查看", "View"),
    free: t("空闲", "Free"),
    closed: t("不可用", "Closed"),
    past: t("已过", "Past"),
    unknown: t("原站限制", "Restricted"),
    own: t("我发起的", "Mine"),
    invited: t("我参与的", "Joined"),
    busy: t("已预订", "Busy"),
    pending: t("待审批", "Pending"),
  });
  const deviceName = (name) =>
    options.en
      ? name
      : {
          "Wireless Projector": "无线投影",
          "Cable Projector": "有线投影",
          Feishu: "飞书",
        }[name] || name;
  const meta = (r) =>
    [r.size ? r.size + t(" 人", " seats") : "", ...r.devices.map(deviceName)]
      .filter(Boolean)
      .join(" · ");
  const geometry = (a, b) =>
    `left:${((a - 8) * 100) / 14}%;width:${((b - a) * 100) / 14}%`;
  const resourceAt = (i) => data.resources[Number(i)];
  const parentOf = (r) =>
    r.parent ? data.resources.find((p) => p.key === r.parent) : undefined;
  function expandForFilter() {
    if (!lab || !(s.query.trim() || s.stars || s.free)) return;
    // The site mounts workstation rows only after expanding a group.
    document
      .querySelector(".fc-datagrid-header button:has(.arco-icon-plus)")
      ?.click();
  }
  function renderBoard() {
    host.dataset.view = "board";
    const heading = t("预约助手", "Booking Plus");
    const searchLabel = lab
      ? t("搜索实验室或工位", "Search labs")
      : t("搜索房号或名称", "Search rooms");
    const devices = [...new Set(data.resources.flatMap((r) => r.devices))];
    if (!devices.includes(s.device)) s.device = "";
    root.innerHTML = `<div class="app">${header()}
 <main class="wrap">
 <section class="week">
 <div class="month">${icon("calendar")}<strong id="month"></strong><button class="outline" id="today">${t("今天", "Today")}</button></div>
 <button id="prev" class="square" title="${t("前七天", "Previous week")}">${icon("back")}</button><div id="days"></div>
 <button id="next" class="square" title="${t("后七天", "Next week")}">${icon("forward")}</button>
 </section>
 <div class="workspace"><section class="panel" aria-label="${heading}">
 <div class="filters">
 <label class="search">${icon("search")}<input type="search" id="query" aria-label="${searchLabel}" placeholder="${searchLabel}" value="${esc(s.query)}"></label>
 <span id="matches" role="status"></span>
 ${
   lab
     ? `<button class="outline" id="expand">${icon("expand")}${t("全部展开 / 收起", "Expand / collapse")}</button>`
     : `<label class="filter">${icon("users")}<select id="capacity" aria-label="${t("人数", "Seats")}"><option value="0">${t("人数不限", "Seats")}</option>${[4, 6, 8, 10, 20, 40].map((n) => `<option value="${n}" ${s.capacity === n ? "selected" : ""}>${n}${t(" 人以上", "+")}</option>`).join("")}</select></label>
 <label class="filter">${icon("monitor")}<select id="device" aria-label="${t("设备", "Equipment")}"><option value="">${t("全部设备", "Equipment")}</option>${devices.map((d) => `<option value="${esc(d)}" ${s.device === d ? "selected" : ""}>${esc(deviceName(d))}</option>`).join("")}</select></label>`
 }
 <button id="stars" class="outline" aria-pressed="${s.stars}">${icon("star")}${t("收藏", "Saved")}</button>
 <label class="availability"><input id="free" type="checkbox" ${s.free ? "checked" : ""}><span></span>${t("只看空闲", "Free only")}<b id="count"></b></label>
 </div>
 <div id="noSlot" role="status" hidden></div>
 <div class="scroll"><div id="axis" class="row"></div><div id="rows"></div></div>
 <footer><div id="key"></div><span class="tip">${icon("pointer")}${t("点击或拖动选时", "Click or drag to select")}</span></footer>
 </section>
 <aside class="panel" id="detail"><button class="square" id="dismiss" title="${t("收起", "Close")}">${icon("close")}</button>
 <div id="summary"></div><div class="form">
 <div id="date"></div><div class="times"><label>${t("开始时间", "Start")}<select id="start"></select></label>${icon("right")}<label>${t("结束时间", "End")}<select id="end"></select></label></div>
 <div id="quick"></div><div id="conflict" role="status" hidden></div>
 <div id="hiddenSelection" hidden>${t("当前选择已被筛选隐藏", "Selection hidden by filters")} <button class="link" id="reveal">${t("定位", "Show")}</button></div>
 <section id="roomFields">
 <label class="topic">${lab ? t("标题", "Title") : t("会议主题", "Meeting subject")}<input id="topic" placeholder="${t("可在下一步填写", "Or enter on the next page")}" ${lab ? 'maxlength="50"' : ""} value="${esc(s.topic)}"></label>
 ${lab ? `<div id="labInfo"></div>` : `<button class="link" id="frequent">${icon("users")}${t("选择常用参会人", "Frequent participants")}${icon("forward")}</button>`}</section>
 <div id="notice">${icon("info")}${t("当前仅为预览。请在原站核对时间、资格与审批要求，手动提交并查看结果。", "Preview only. Check time, eligibility and approvals on the original site, then submit there and verify the result.")}</div>
 <button class="primary" id="review"></button><div id="error" role="alert"></div></div></aside></div>
 <button class="primary" id="float"></button><div id="bubble" hidden></div></main></div>`;
    const weekStart = data.index - (data.index % 7);
    const dt = new Date(data.date + "T12:00:00Z");
    $("month").textContent = dt.toLocaleDateString(
      options.en ? "en-US" : "zh-CN",
      { year: "numeric", month: "long", timeZone: "UTC" },
    );
    $("days").innerHTML = data.days
      .slice(weekStart, weekStart + 7)
      .map((el, i) => {
        const date = new Date(+dt + (weekStart + i - data.index) * 86400000);
        return `<button data-day="${weekStart + i}" aria-pressed="${weekStart + i === data.index}"><span>${date.toLocaleDateString(options.en ? "en-US" : "zh-CN", { weekday: "short", timeZone: "UTC" })}</span><b>${date.getUTCDate() === 1 ? date.getUTCMonth() + 1 + "/1" : pad(date.getUTCDate())}</b></button>`;
      })
      .join("");
    $("prev").disabled = weekStart === 0;
    $("next").disabled = weekStart + 7 >= data.days.length;
    $("key").innerHTML = [
      "selected",
      "busy",
      "own",
      ...(lab ? ["invited"] : []),
      "pending",
      "closed",
    ]
      .map((v) => `<span><i class="${v}"></i>${labels()[v]}</span>`)
      .join("");
    sample(signature);
    update();
  }

  function visibleRows() {
    const q = s.query.trim().toLowerCase();
    const matches = (r) =>
      [r.name, meta(r), parentOf(r)?.name].join(" ").toLowerCase().includes(q);
    const sort = (rows) =>
      options.stars
        ? rows.sort(
            (a, b) => Number(stars.has(b.key)) - Number(stars.has(a.key)),
          )
        : rows;
    const entries = sort(
      data.resources.filter(
        (r) =>
          !r.group &&
          matches(r) &&
          (!s.stars || stars.has(r.key)) &&
          (!s.capacity || r.size >= s.capacity) &&
          (!s.device || r.devices.includes(s.device)),
      ),
    );
    $("count").textContent = entries.filter(isFree).length;
    const show = entries.filter((r) => !s.free || !s.start || isFree(r));
    if (!lab) return show;
    const list = [];
    const groups = data.resources.filter((r) => !r.parent);
    if (options.stars) {
      const saved = new Set(
        entries.filter((c) => stars.has(c.key)).map((c) => c.parent || c.key),
      );
      groups.sort(
        (a, b) => Number(saved.has(b.key)) - Number(saved.has(a.key)),
      );
    }
    for (const r of groups) {
      if (!r.group) {
        if (show.includes(r)) list.push(r);
        continue;
      }
      const children = show.filter((c) => c.parent === r.key);
      if (
        children.length ||
        (!s.stars &&
          matches(r) &&
          (!s.free ||
            !s.start ||
            r.group.classList.contains("fc-icon-plus-square")))
      )
        list.push(r, ...children);
    }
    return list;
  }
  function rowHTML(r) {
    const id = data.resources.indexOf(r);
    if (r.group) {
      const children = data.resources.filter((c) => c.parent === r.key);
      const count = children.filter(isFree).length;
      return `<button class="group row" data-group="${id}" aria-expanded="${!!children.length}"><span>${icon(children.length ? "down" : "forward")}${esc(r.name)}</span>
  <small>${children.length ? `${count} / ${children.length} ${labels().free}` : t("展开工位", "Show stations")}</small></button>`;
    }
    const active = s.key === r.key,
      conflict = s.start && hit(r);
    const status = !s.start
      ? "view"
      : conflict
        ? conflict[2]
        : active
          ? "selected"
          : "free";
    const info = lab
      ? parentOf(r)?.name || range(data.open, data.close)
      : meta(r);
    const label = labels();
    const block = ([a, b, type]) =>
      `<span class="block ${type}" data-label="${label[type]}" style="${geometry(a, b)}"><span>${type === "selected" ? range(a, b) : label[type]}</span></span>`;
    const description = `${esc(r.name)} · ${esc(info)} · ${label[status]}${s.start ? " " + range(s.start, s.end) : ""}`;
    return `<div class="row resource ${active ? "active" : ""} ${r.parent ? "child" : ""}">
  <div class="identity">
  <button class="star square" data-star="${id}" aria-label="${t("收藏", "Save")} ${esc(r.name)}" aria-pressed="${stars.has(r.key)}">${icon("star")}</button>
  <button class="name" data-id="${id}" aria-pressed="${active}" title="${description}" aria-label="${description}${r.approve ? " · " + t("需审批", "Approval required") : ""}">
  <span><strong>${esc(r.name)}</strong>${r.approve ? `<em>${t("需审批", "Approval")}</em>` : ""}</span>
  <small>${esc(info || t("容量未标明", "Capacity unknown"))}</small></button></div>
  <div class="track" data-track="${id}" role="img" aria-label="${[description, ...r.events.map(([a, b, type]) => range(a, b) + " " + label[type])].join(" · ")}">
  ${elapsed() > 8 ? `<span class="past-time" style="${geometry(8, elapsed())}"></span>` : ""}
  <div class="window ${conflict ? "occupied" : ""}" ${s.start ? "" : "hidden"} style="${geometry(s.start, s.end)}">${!active && !conflict ? icon("check") + `<span>${label.free}</span>` : ""}</div>
  ${r.events.map(block).join("")}${active && isFree(r) ? block([s.start, s.end, "selected"]) : ""}</div>
  <button class="mobile ${status}" data-id="${id}">${label[status]}${icon("forward")}</button>
 </div>`;
  }
  function update() {
    const today = todayIndex();
    $("today").dataset.day = today;
    $("today").disabled = !data.days[today];
    const r = lookup(),
      list = visibleRows();
    const selection = s.start
      ? range(s.start, s.end)
      : t("未选时段", "No time selected");
    const closed = nextStart() >= data.close;
    $("matches").textContent = s.query.trim()
      ? list.length + t(" 项结果", " results")
      : "";
    $("free").disabled = !s.start;
    $("free").checked = !!s.start && s.free;
    $("noSlot").hidden = !!s.start;
    $("noSlot").textContent = closed
      ? t(
          "当天已无可选时段，请选择下一开放日。",
          "No time left on this date. Choose the next open day.",
        )
      : data.resources.every((r) => r.group)
        ? t("展开实验室查看工位空闲时段。", "Expand a lab to check free times.")
        : t(
            `当前资源没有连续 ${duration(span())} 的空闲时段，请调整起止时间或选择其他日期。`,
            `No ${duration(span())} opening for the displayed resources. Adjust the times or select another day.`,
          );
    $("hiddenSelection").hidden = !r || list.includes(r);
    const hours = Array.from(
      { length: 15 },
      (_, i) => `<b style="left:${(i * 100) / 14}%">${pad(8 + i)}</b>`,
    ).join("");
    $("axis").innerHTML =
      `<div class="identity">${lab ? t("实验室 / 工位", "Labs") : t("会议室", "Rooms")} <span>${selection}</span></div><div class="hours">${hours}<div style="${geometry(s.start, s.end)}"></div></div>`;
    $("rows").innerHTML =
      list.map(rowHTML).join("") ||
      `<div class="empty">${t("未找到匹配的资源", "No matching resources")}<button class="link" id="clear">${t("清空筛选", "Clear filters")}</button></div>`;
    const title = r?.name || t("选择资源", "Select a resource");
    const code =
      parentOf(r || {})?.name.split(" ")[0] ||
      title.match(/^\d+[A-Z/]*\b/i)?.[0] ||
      "";
    const desc = code && !r?.parent ? title.slice(code.length) : title;
    $("summary").innerHTML =
      `<div><span>${lab ? t("实验室预览", "Lab preview") : t("会议室预览", "Room preview")}</span><h2>${esc(code)}${r?.approve ? `<em>${t("需审批", "Approval")}</em>` : ""}</h2><strong>${esc(desc)}</strong><small>${esc(r ? meta(r) : "")}</small></div>${art()}`;
    $("date").innerHTML =
      `${icon("calendar")}<b>${data.date}</b><span>${s.start ? duration(span()) : selection}</span>`;
    const times = (a, b) =>
      Array.from(
        { length: (b - a) * 4 + 1 },
        (_, i) => `<option value="${a + i / 4}">${clock(a + i / 4)}</option>`,
      ).join("");
    const none = '<option value="0" disabled>—</option>';
    $("start").innerHTML = s.start
      ? times(data.open, data.close - 0.25)
      : none + times(nextStart(), data.close - 0.25);
    $("start").disabled = !s.start && closed;
    $("end").innerHTML = s.start ? times(s.start + 0.25, data.close) : none;
    $("end").disabled = !s.start;
    $("start").value = s.start;
    $("end").value = s.end;
    $("quick").innerHTML = [0.5, 1, 1.5, 2]
      .map(
        (n) =>
          `<button data-length="${n}" ${!s.start || s.start + n > data.close ? "disabled" : ""} aria-pressed="${s.end - s.start === n}">${n < 1 ? duration(n) : n + t(" 小时", " h")}</button>`,
      )
      .join("");
    const conflict = s.start && r && hit(r),
      next = conflict && firstFree(r, s.start + 0.25);
    $("conflict").hidden = !conflict;
    $("conflict").innerHTML = conflict
      ? `${range(conflict[0], conflict[1])} ${labels()[conflict[2]]} ${next ? `<button class="link" data-at="${next}">${t("改到", "Move to")} ${range(next, next + s.end - s.start)}</button>` : t("请换资源或调整时间。", "Choose another room or time.")}`
      : "";
    if (lab)
      $("labInfo").textContent =
        t("开放时间 ", "Hours ") + range(data.open, data.close);
    $("review").disabled =
      !s.start || !r || !!conflict || !list.includes(r) || waiting != null;
    $("review").innerHTML =
      t("前往原站填写预约", "Open original form") + icon("right");
    if ($("frequent")) $("frequent").disabled = $("review").disabled;
    $("float").innerHTML =
      `${esc(code || title.slice(0, 10))}　${selection}<span>${t("预约详情", "Details")}${icon("right")}</span>`;
    $("error").textContent = "";
  }
  function selectTime(a, b, clipped = false) {
    s.start = a;
    s.end = b;
    if (lookup() && hit(lookup())) s.free = false;
    $("free").checked = s.free;
    update();
    if (clipped)
      $("error").textContent = t(
        "已到开放时间上限，请核对结束时间。",
        "Closing time reached. Check the end time.",
      );
  }
  function choose(r) {
    s.key = r.key;
    update();
    if (narrow.matches) root.querySelector(".app").classList.add("show");
  }
  function openOriginal() {
    original = true;
    unmount();
    schedule();
  }
  function changeDay(i) {
    const day = data.days[i];
    if (!day || i === data.index || waiting != null) return;
    waiting = i;
    host.setAttribute("aria-busy", "true");
    sample(undefined, true);
    day.click();
    schedule();
  }
  function book(people) {
    if (waiting != null || pending || !s.start || $("review").disabled) return;
    if (!navigator.onLine) {
      $("error").textContent = t(
        "离线，请联网后刷新。",
        "Offline. Reconnect and refresh.",
      );
      return;
    }
    let fresh;
    try {
      fresh = site.read();
    } catch {
      openOriginal();
      return;
    }
    const r = fresh?.resources.find(
      (item) => item.key === s.key && !item.group,
    );
    if (
      !r ||
      data.date !== fresh.date ||
      hit(r) ||
      s.start < fresh.open ||
      s.end > fresh.close
    ) {
      schedule();
      $("error").textContent = t(
        "排期已变化，请重新核对。",
        "Availability changed. Review the selection.",
      );
      return;
    }
    pending = {
      date: fresh.date,
      start: s.start,
      end: s.end,
      name: r.name,
      people,
      topic: s.topic,
      until: Date.now() + 12000,
    };
    // FullCalendar hit-tests the actual lane under the pointer. Expose the
    // unchanged site for the duration of this gesture only.
    let started = false;
    lock(false);
    host.hidden = true;
    try {
      started = site.handoff(r, s.start, s.end);
    } catch {
      started = false;
    } finally {
      host.hidden = false;
      if (preload.route() === "board") lock(true);
    }
    if (!started) {
      pending = null;
      $("error").textContent = t(
        "原站无法一次选中这段时间。请缩短时段，或切回原版填写。",
        "The site could not select this range. Shorten it or use the original form.",
      );
      return;
    }
    $("review").disabled = true;
    if ($("frequent")) $("frequent").disabled = true;
    setTimeout(() => {
      if (signal.aborted || mode !== "board" || !pending) return;
      pending = null;
      openOriginal();
    }, 1800);
    schedule();
  }
  root.addEventListener("input", (event) => {
    const el = event.target;
    if (el.id === "topic") {
      s.topic = el.value;
      return;
    }
    if (el.id === "start")
      return selectTime(
        +el.value,
        Math.min(data.close, +el.value + span()),
        +el.value + span() > data.close,
      );
    if (el.id === "end") return selectTime(s.start, +el.value);
    if (["query", "capacity", "device", "free"].includes(el.id)) {
      s[el.id] =
        el.id === "free"
          ? el.checked
          : el.id === "capacity"
            ? +el.value
            : el.value;
      update();
      if (!event.isComposing) expandForFilter();
    }
  });
  root.addEventListener("compositionend", expandForFilter);
  root.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    const d = button.dataset;
    if (
      (button.id === "refresh" ||
        (d.url !== undefined && Number(d.url) !== current)) &&
      s.topic.trim() &&
      !window.confirm(
        t(
          "离开会清除尚未带入表单的标题。继续吗？",
          "Leave and discard the draft title?",
        ),
      )
    )
      return;
    if (d.url !== undefined && Number(d.url) !== current)
      location.assign(urls[d.url]);
    if (d.day !== undefined) changeDay(+d.day);
    if (d.id !== undefined) choose(resourceAt(d.id));
    if (d.length) selectTime(s.start, s.start + Number(d.length));
    if (d.at) selectTime(+d.at, +d.at + s.end - s.start);
    if (d.group !== undefined) resourceAt(d.group).group.click();
    if (d.star !== undefined) {
      const item = resourceAt(d.star);
      if (stars.has(item.key)) stars.delete(item.key);
      else stars.add(item.key);
      try {
        localStorage.setItem(saved, JSON.stringify([...stars]));
      } catch {}
      update();
    }
    switch (button.id) {
      case "original":
        openOriginal();
        break;
      case "return":
        original = false;
        unmount();
        schedule();
        break;
      case "refresh":
        location.reload();
        break;

      case "prev":
        changeDay(Math.max(0, data.index - 7));
        break;
      case "next":
        changeDay(Math.min(data.days.length - 1, data.index + 7));
        break;
      case "stars":
        s.stars = !s.stars;
        button.setAttribute("aria-pressed", String(s.stars));
        update();
        expandForFilter();
        break;
      case "expand":
        document.querySelector(".fc-datagrid-header button")?.click();
        break;
      case "reveal":
      case "clear":
        Object.assign(s, {
          query: "",
          capacity: 0,
          device: "",
          stars: false,
          free: false,
        });
        renderBoard();
        if (button.id === "reveal")
          root.querySelector(".active")?.scrollIntoView({ block: "center" });
        break;
      case "float":
        root.querySelector(".app").classList.add("show");
        $("dismiss").focus();
        break;
      case "dismiss":
        root.querySelector(".app").classList.remove("show");
        $("float").focus();
        break;
      case "review":
      case "frequent":
        book(button.id === "frequent");
        break;
    }
    if (!button.isConnected && !event.detail) {
      const field = Object.keys(d)[0];
      if (["id", "star", "at", "length"].includes(field))
        root
          .querySelector(`[data-${field}="${d[field]}"]`)
          ?.focus({ preventScroll: true });
    }
  });

  function clearPointer() {
    drag = null;
    root.querySelector(".preview")?.remove();
    if ($("bubble")) $("bubble").hidden = true;
  }
  function at(track, x) {
    const r = track.getBoundingClientRect();
    return Math.max(
      data.open,
      Math.min(data.close, 8 + Math.round(((x - r.left) / r.width) * 56) / 4),
    );
  }
  function edge(track, x) {
    const box = track.querySelector(".selected")?.getBoundingClientRect();
    if (!box) return;
    const tolerance = Math.min(box.width / 2, 10);
    if (Math.abs(x - box.left) < tolerance) return "left";
    if (Math.abs(x - box.right) < tolerance) return "right";
  }
  function interval(track, x) {
    const pos = at(track, x);
    if (drag?.edge === "left") return [Math.min(pos, s.end - 0.25), s.end];
    if (drag?.edge === "right") return [s.start, Math.max(pos, s.start + 0.25)];
    if (drag && drag.from !== pos)
      return [Math.min(pos, drag.from), Math.max(pos, drag.from)];
    if (!drag && edge(track, x)) return [s.start, s.end];
    const a = Math.min(pos, data.close - 0.25);
    return [a, Math.min(a + span(), data.close)];
  }
  root.addEventListener("pointerdown", (e) => {
    const track = e.target.closest(".track");
    if (!track || e.button || !e.isPrimary) return;
    drag = { track, from: at(track, e.clientX), edge: edge(track, e.clientX) };
    track.setPointerCapture(e.pointerId);
  });
  root.addEventListener("pointermove", (e) => {
    const track = drag?.track || e.target.closest(".track");
    if (!track || narrow.matches || !e.isPrimary) return;
    track.style.cursor = edge(track, e.clientX) ? "ew-resize" : "crosshair";
    const [a, b] = interval(track, e.clientX),
      r = resourceAt(track.dataset.track);
    const conflict = hit(r, a, b);
    const preview =
      track.querySelector(".preview") || document.createElement("span");
    preview.className = "preview" + (conflict ? " invalid" : "");
    preview.style.cssText = geometry(a, b);
    if (!preview.isConnected) track.append(preview);
    const bubble = $("bubble");
    bubble.hidden = false;
    bubble.textContent =
      range(a, b) +
      " · " +
      (conflict
        ? range(conflict[0], conflict[1]) + " " + labels()[conflict[2]]
        : duration(b - a));
    bubble.style.left =
      Math.max(
        8,
        Math.min(
          e.clientX - bubble.offsetWidth / 2,
          innerWidth - bubble.offsetWidth - 8,
        ),
      ) + "px";
    bubble.style.top = track.getBoundingClientRect().top - 26 + "px";
  });
  root.addEventListener("pointerout", (e) => {
    if (
      !drag &&
      e.target.closest(".track") !== e.relatedTarget?.closest?.(".track")
    )
      clearPointer();
  });
  root.addEventListener("pointercancel", clearPointer);
  root.addEventListener("pointerup", (e) => {
    if (!drag || !e.isPrimary) return;
    const { track, from, edge } = drag,
      [a, b] = interval(track, e.clientX);
    s.key = resourceAt(track.dataset.track).key;
    const clipped = !edge && from === at(track, e.clientX) && b - a < span();
    clearPointer();
    selectTime(a, b, clipped);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && root.querySelector(".app.show"))
      $("dismiss").click();
  });
  // Keep the site's people picker, including its frequent list, search, groups,
  // selected checkboxes and confirm/cancel semantics. Never cache contacts.
  function openPeople() {
    const trigger = document.querySelector(
      ".meeting-bookings-page .search-users-desktop button.ant-btn",
    );
    if (!trigger) return;
    trigger.click();
    const until = Date.now() + 3000;
    function expand() {
      if (signal.aborted || mode !== "form" || Date.now() > until) return;
      const titles = document.querySelectorAll(
        ".side-main-area .ant-menu-submenu-title",
      );
      const common = Array.from(titles).find((el) =>
        /常用|frequent|common/i.test(el.textContent),
      );
      if (common) {
        if (!common.parentElement.classList.contains("ant-menu-submenu-open"))
          common.click();
      } else setTimeout(expand, 80);
    }
    expand();
  }
  function summaryCard(form, name, date, start, endDate, end) {
    const column = form
      .closest(".meeting-bookings-page")
      ?.querySelector(".col-4");
    if (!column) return;
    const help = column.querySelector(".ant-card-body");
    if (help)
      help
        .closest(".ant-card")
        ?.toggleAttribute(
          "data-bp-empty",
          !help.textContent.trim() &&
            !help.querySelector("img,video,iframe,a,table"),
        );
    const personCount = form.querySelectorAll(
      ".search-users-desktop .chip",
    ).length;
    const id = JSON.stringify([
      name,
      date,
      start,
      endDate,
      end,
      personCount,
      options.en,
    ]);
    if (aside?.isConnected && aside.dataset.id === id) return;
    if (!aside?.isConnected) {
      aside = document.createElement("section");
      aside.className = "bp-summary";
      column.prepend(aside);
    }
    aside.dataset.id = id;
    const toHours = (value) =>
      Number(value.slice(0, 2)) + Number(value.slice(3, 5)) / 60;
    const a = toHours(start),
      b = toHours(end);
    const r = data?.resources.find((r) => r.name === name);
    const sameDay = date === endDate;
    const timeline =
      r && date === data.date && sameDay && a >= 8 && b <= 22 && b > a;
    const issue = timeline && hit(r, a, b);
    const warning =
      personCount > r?.size && r?.size
        ? t("人数超过容量", "Capacity exceeded")
        : issue
          ? t(
              "与之前的排期冲突，请重新核对",
              "Check for a conflict with the earlier schedule",
            )
          : "";
    aside.innerHTML = `<div class="bp-room"><b>${esc(name)}</b><small>${esc(r ? meta(r) : "")}</small></div>
 <div class="bp-info"><strong>${esc(date)} · ${esc(start)}–${sameDay ? "" : esc(endDate) + " "}${esc(end)}</strong>
 ${sameDay && b > a ? esc(duration(b - a)) : ""} · ${t("已选", "Participants")} ${personCount}${r?.size ? " / " + r.size : ""}
 ${timeline ? `<div class="bp-strip">${r.events.map(([x, y]) => `<i style="${geometry(x, y)}"></i>`).join("")}<b style="${geometry(a, b)}"></b></div><div class="bp-hours">08<span>10</span><span>12</span><span>14</span><span>16</span><span>18</span><span>20</span>22</div><small>${t("选房时的排期，实时状态以原站为准", "Schedule at selection time. Verify with the site.")}</small>` : ""}
 ${warning ? `<strong class="bp-warn">${warning}</strong>` : ""}</div>`;
  }
  function syncForm() {
    const form = document.querySelector(
      lab ? "main .arco-form" : ".meeting-bookings-page form",
    );
    if (!form) return;
    if (!lab && !quickButton?.isConnected) {
      const trigger = form.querySelector(
        ".search-users-desktop button.ant-btn",
      );
      if (trigger) {
        quickButton = document.createElement("button");
        quickButton.type = "button";
        quickButton.className = "bp-common";
        quickButton.textContent = t("常用参会人", "Frequent participants");
        quickButton.addEventListener("click", openPeople, { signal });
        trigger.before(quickButton);
      }
    }
    const inputs = Array.from(
      form.querySelectorAll(
        lab
          ? "input.arco-picker-start-time"
          : ".ant-calendar-picker-input,.ant-time-picker-input",
      ),
    );
    const [date, start, endDate, end] = inputs.map((input) => input.value);
    const name = form
      .querySelector(
        lab
          ? ".arco-tree-select-view-value"
          : ".ant-select-selection-selected-value",
      )
      ?.textContent.trim()
      .replace(/\s+/g, " ");
    if (!name || !date || !end || !start || !endDate) {
      $("summaryText").textContent = "";
      aside?.remove();
      return;
    }
    const summary = `${name} · ${date} ${start} – ${date === endDate ? "" : endDate + " "}${end}`;
    if ($("summaryText").textContent !== summary)
      $("summaryText").textContent = summary;
    if (!lab) summaryCard(form, name, date, start, endDate, end);
    if (!pending) return;
    if (Date.now() > pending.until) {
      pending = null;
      return;
    }
    const topic = form.querySelector(
      lab ? "input.arco-input" : ".ant-form-item-children > input.ant-input",
    );
    if (
      date !== pending.date ||
      date !== endDate ||
      start !== clock(pending.start) ||
      end !== clock(pending.end) ||
      name !== pending.name
    ) {
      $("verify").textContent = t(
        "请核对原站带入的房间与时间",
        "Check the room and times on the original form",
      );
      return;
    }
    $("verify").textContent = "";
    if (!topic) return;
    const draft = pending;
    pending = null;
    if (draft.topic && !topic.value) {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(topic, draft.topic);
      topic.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (draft.people) openPeople();
  }
  function unmount() {
    clearPointer();
    aside?.remove();
    aside = null;
    document
      .querySelectorAll("[data-bp-empty]")
      .forEach((el) => el.removeAttribute("data-bp-empty"));
    quickButton?.remove();
    quickButton = null;
    host.remove();
    root.replaceChildren();
    host.removeAttribute("aria-busy");
    lock(false);
    appearance(false);
    mode = "";
    signature = "";
    waiting = null;
  }
  function show(modeName) {
    mode = modeName;
    host.dataset.view = mode;
    if (mode === "original") {
      root.innerHTML = `<button id="return" class="primary">${icon("calendar")} Booking Plus</button>`;
    } else if (mode === "form") {
      root.innerHTML = `<div class="form-bar"><b>${icon("calendar")} Booking Plus</b><span id="summaryText"></span><strong id="verify"></strong><button class="outline" id="original">${t("原版", "Original")}</button></div>`;
    }
    if (!host.isConnected) document.body.append(host);
    appearance(mode !== "original");
    lock(mode === "board");
  }
  let lastRoute = "",
    failSince = 0;
  function sync() {
    if (signal.aborted || !document.body) return;
    const route = preload.route();
    preload.wait(original);
    if (lastRoute !== route) {
      const was = lastRoute;
      lastRoute = route;
      if (mode) unmount();
      if (was === "form" && route === "board" && !lab) {
        document
          .querySelector(".side-main-area:has(.selected-users) .app-bar button")
          ?.click();
      }
      if (!route || was === "form") {
        s.topic = "";
        pending = null;
      }
      if (was === "board" && route === "form" && data) {
        // Keep only the public timetable summary, release detached page nodes.
        data = {
          date: data.date,
          open: data.open,
          close: data.close,
          resources: data.resources.map(({ name, size, devices, events }) => ({
            name,
            size,
            devices,
            events,
          })),
        };
      }
      if (!route) {
        original = false;
        data = null;
        s.key = "";
      }
      failSince = 0;
    }
    if (!route) return;
    // Some transitions replace the app without changing the route or slots.
    if (mode && !host.isConnected) document.body.append(host);
    if (mode === "board") lock(true);
    if (original) {
      if (mode !== "original") show("original");
      return;
    }
    if (route === "form") {
      if (
        !document.querySelector(
          lab ? "main .arco-form" : ".meeting-bookings-page form",
        )
      ) {
        preload.wait(original, true);
        if (mode === "form") unmount();
        return;
      }
      if (mode !== "form") show("form");
      syncForm();
      preload.mounted();
      return;
    }
    const next = site.read();
    if (!next || (waiting != null && next.index !== waiting)) {
      failSince ||= Date.now();
      if (Date.now() - failSince < 2200) {
        if (mode === "board") {
          host.setAttribute("aria-busy", "true");
          sample(undefined, true);
        }
        timer = setTimeout(schedule, 160);
      } else if (mode === "board") openOriginal();
      return;
    }
    failSince = 0;
    const refreshing = host.hasAttribute("aria-busy");
    host.removeAttribute("aria-busy");
    waiting = null;
    preload.mounted();
    const changedDay = data?.date !== next.date;
    data = next;
    const sig = JSON.stringify([
      data.date,
      data.index,
      data.days.length,
      data.open,
      data.close,
      data.resources.map((r) => [
        r.key,
        r.name,
        r.size,
        r.devices,
        r.approve,
        r.group?.className,
        r.parent,
        r.events,
      ]),
    ]);
    if (mode === "board" && signature === sig) {
      if (refreshing) sample(sig);
      return;
    }
    signature = sig;
    const entries = data.resources.filter((r) => !r.group);
    if (changedDay || !s.start || s.start < data.open || s.end > data.close)
      defaultSlot(entries);
    if (s.start && !lookup()) {
      const free = entries.filter(isFree);
      s.key =
        (
          free.find((r) => stars.has(r.key)) ||
          free.find((r) => !r.approve) ||
          free[0] ||
          entries[0]
        )?.key || "";
    }
    const scroll = root.querySelector(".scroll")?.scrollTop || 0;
    const focus = root.activeElement;
    const firstRender = mode !== "board";
    clearPointer();
    if (mode !== "board") show("board");
    renderBoard();
    root.querySelector(".scroll").scrollTop = scroll;
    if (focus?.id === "query" || focus?.id === "topic") {
      $(focus.id).focus({ preventScroll: true });
      $(focus.id).setSelectionRange(focus.selectionStart, focus.selectionEnd);
    }
    if (firstRender) expandForFilter();
  }
  function schedule() {
    if (signal.aborted) return;
    clearTimeout(timer);
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      try {
        sync();
      } catch {
        preload.finish();
        unmount();
        original = true;
      }
    });
  }
  const observer = new MutationObserver((changes) => {
    if (changes.some(({ target }) => target !== host && !host.contains(target)))
      schedule();
  });
  observer.observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["class", "style", "data-date"],
  });
  document.adoptedStyleSheets.push(pageSheet);
  system.addEventListener("change", theme, { signal });
  window.addEventListener("resize", schedule, { signal });
  function navigate() {
    preload.wait(original);
    schedule();
  }
  window.addEventListener("popstate", navigate, { signal });
  window.navigation?.addEventListener("currententrychange", navigate, {
    signal,
  });
  document.addEventListener("change", schedule, { signal });
  function todayIndex() {
    return (
      data.index + (Date.parse(now().date) - Date.parse(data.date)) / 86400000
    );
  }
  function refreshClock() {
    if (document.hidden) return;
    showSample();
    if (
      mode === "board" &&
      !drag &&
      (data.date <= now().date ||
        Number($("today").dataset.day) !== todayIndex())
    )
      update();
  }
  document.addEventListener(
    "visibilitychange",
    () => {
      refreshClock();
      schedule();
    },
    { signal },
  );
  const tick = setInterval(refreshClock, 60000);
  window[key] = {
    update(next) {
      if (options.free !== next.free) s.free = next.free;
      if (options.minutes !== next.minutes) s.start = 0;
      const language = next.en !== options.en;
      options = next;
      theme();
      signature = "";
      if (language && mode === "form") {
        $("original").textContent = t("原版", "Original");
        if (quickButton)
          quickButton.textContent = t("常用参会人", "Frequent participants");
      }
      schedule();
    },
    stop() {
      controller.abort();
      observer.disconnect();
      clearTimeout(timer);
      clearInterval(tick);
      cancelAnimationFrame(frame);
      unmount();
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (sheet) => sheet !== pageSheet,
      );
      delete window[key];
    },
  };
  theme();
  schedule();
}
