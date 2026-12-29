// Library availability depends on its own time selectors. Keep its live map,
// floor plan, dialogs, frequent seats and all account actions in the site.
function bookingLibrary({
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
}) {
  const all = (sel, node = document) => Array.from(node.querySelectorAll(sel));
  const text = (el) => el?.textContent?.replace(/\s+/g, " ").trim() || "";
  const get = (id) => root.getElementById(id);
  const side = document.createElement("aside");
  side.id = "gesus-library-seats";
  const panel = side.attachShadow({ mode: "open" });
  panel.adoptedStyleSheets = root.adoptedStyleSheets;
  const find = (id) => panel.getElementById(id);
  let page = "",
    original = false,
    frame,
    wrap,
    view,
    signature = "",
    seatSignature = "",
    shownPeriod = "",
    previousQuery = "",
    previousSeats = [],
    waitingForMap = false,
    areas = [],
    branches = [],
    notices = [],
    seats = [],
    highlight;
  let branch = 0,
    filter = "",
    floor = "",
    sort = false,
    seatFilter = "",
    status = "free",
    selection = "";
  const locationName = (el) =>
    text(
      el?.querySelector(":scope > .el-submenu__title > span, :scope > span")
        ?.firstChild,
    );
  const counts = (el) => {
    const numbers = text(
      el.querySelector(
        ":scope > .el-submenu__title .corner, :scope > span .corner",
      ),
    ).match(/\((\d+)\s*\/\s*(\d+)\)/);
    return numbers && +numbers[1] <= +numbers[2]
      ? { free: +numbers[1], total: +numbers[2] }
      : {};
  };
  function readAreas(nav) {
    branches = all(".el-submenu.pleft20", nav).map((el) => ({
      el,
      name: locationName(el),
      ...counts(el),
    }));
    areas = all(".el-menu-item.pleft60", nav)
      .map((el, id) => ({
        el,
        id,
        name: locationName(el),
        floor: locationName(el.closest(".el-submenu.pleft40")),
        branch: branches.findIndex((b) => b.el.contains(el)),
        ...counts(el),
      }))
      .filter((r) => r.name && r.branch >= 0);
    const title = text(view.querySelector(".ql-editor .title h3"));
    const matches = areas.filter((r) => r.name === title);
    const active =
      matches.length === 1
        ? matches[0]
        : areas.find((r) => r.el.classList.contains("is-active"));
    if (active && page === "map") branch = active.branch;
    if (!branches[branch]) branch = 0;
    return active;
  }
  function shortcuts(nav) {
    const labels = [
      ["常用座位", "Frequent seats", "star"],
      ["使用帮助", "Help", "info"],
      ["个人中心", "My account", "users"],
    ];
    const sources = sourceButtons(nav);
    return labels
      .map(([zh, en, key], i) =>
        sources[i]
          ? `<button class="lib-action" data-shortcut="${i}" ${page === "common" && !i ? 'aria-pressed="true"' : ""}>${icon(key)}${t(zh, en)}</button>`
          : "",
      )
      .join("");
  }
  function search(id, label, value) {
    return `<label class="lib-search">${icon("search")}<input id="${id}" type="search" autocomplete="off" value="${esc(value)}" placeholder="${label}" aria-label="${label}"></label>`;
  }
  const sketch = `<svg class="books" viewBox="0 0 146 82" aria-hidden="true">
 <path d="M6 60 73 26l66 33M18 67l66-34m-50 41 66-34M50 79l63-32M8 44l68 34M26 36l68 34M43 28l66 34M62 20l66 34" opacity=".24"/>
 <path d="M19 43v12l48 23 55-28V38l-49-22z" class="paper"/><path d="m19 43 48 23 55-28M67 66v12m5-10 44-22M72 72l44-22"/>
 <path class="paper" d="M28 26v13l46 23 52-27V22L80 1z"/><path d="m28 26 46 23 52-27M74 49v13m6-12 41-21m-41 25 41-21"/>
 <path d="m43 25 37-18 31 15-37 19z" class="tint"/><path d="m59 25 21-11m-14 14 15-8m18 16V22l11-5v14l-6 1z" class="paper"/>
 </svg>`;
  const short = (name) =>
    t(
      name.replace(/\s*\([A-Za-z .-]+\)$/, ""),
      name.match(/\(([A-Za-z .-]+)\)$/)?.[1] || name,
    );
  function renderHome() {
    const b = branches[branch];
    const choices = branches
      .map(
        (r, i) =>
          `<button data-branch="${i}" aria-pressed="${branch === i}" title="${esc(r.name)}"><span>${esc(short(r.name))}</span><b>${r.free ?? "–"}<small> / ${r.total ?? "–"}</small></b></button>`,
      )
      .join("");
    const floors = [
      ...new Set(
        areas
          .filter((r) => r.branch === branch)
          .map((r) => r.floor)
          .filter(Boolean),
      ),
    ];
    if (!floors.includes(floor)) floor = "";
    get("library-home").innerHTML = `
   <aside class="lib-rail"><section class="lib-card lib-branches">
     <div class="lib-intro"><strong>${t("图书馆座位", "Library seats")}</strong><small>${t("分馆", "Libraries")} ${branches.length}　${t("区域", "Areas")} ${areas.length}</small>${sketch}</div>
     <div class="lib-branches-list"><div class="rail-title">${t("选择分馆", "Library")}<small>${t("当前空闲 / 总数", "Free / Total")}</small></div>${choices}</div></section>
     ${
       notices.length
         ? `<section class="lib-card lib-news"><strong>${t("最新通知", "Notices")}</strong>${notices
             .slice(0, 3)
             .map(
               (el, i) =>
                 `<button title="${esc(text(el))}" data-notice="${i}">${esc(text(el).replace(/^\d+\.\s*/, ""))}</button>`,
             )
             .join("")}</section>`
         : ""
     }
   </aside>
   <section class="lib-card lib-zones">
     <div class="lib-zone-head"><h2>${esc(short(b.name))}</h2><h2 class="results" role="status" id="area-count"></h2><span>${t("当前空闲", "Free now")} <b>${b.free ?? "–"}</b></span>
     <button class="outline" id="sort" aria-pressed="${sort}">${icon("down")}${t("余座优先", "Most free")}</button></div>
     <div class="floor-row">${["", ...floors].map((name, i) => `<button data-floor="${i}" aria-pressed="${floor === name}">${esc(name || t("全部楼层", "All floors"))}</button>`).join("")}</div>
     <div id="area-list"></div>
     <p class="lib-tip">${icon("info")}${t("余座为图书馆当前统计。选择区域后，可按具体时段查看座位图。", "These are current counts. Choose an area to check a specific time.")}</p>
   </section>`;
    get("library-home")
      .querySelectorAll("[data-floor]")
      .forEach((el, i) => (el.value = floors[i - 1] || ""));
    updateAreas();
  }
  function updateAreas() {
    const q = filter.trim().toLowerCase();
    const list = areas.filter((r) =>
      q
        ? [r.name, r.floor, branches[r.branch].name]
            .join(" ")
            .toLowerCase()
            .includes(q)
        : r.branch === branch && (!floor || r.floor === floor),
    );
    if (sort) list.sort((a, b) => (b.free ?? -1) - (a.free ?? -1));
    get("library-home").classList.toggle("searching", !!q);
    get("area-count").textContent = list.length + t(" 个区域", " areas");
    get("area-list").innerHTML =
      list
        .map((r) => {
          const known = r.total > 0 && r.free !== undefined;
          return `<button class="zone" data-area="${r.id}" ${r.el.classList.contains("is-disabled") ? "disabled" : ""}>
       <strong>${esc(r.name)}${icon("forward")}</strong>
       <small>${esc(q ? short(branches[r.branch].name) + " · " + r.floor : r.floor)}</small>
       <span class="barline"><i style="width:${known ? (r.free * 100) / r.total : 0}%"></i></span>
       <span class="remaining"><b>${r.free ?? "–"}</b>${t("空闲", "free")}<small>${t("共 ", "of ")}${r.total ?? "–"}</small></span></button>`;
        })
        .join("") ||
      `<div class="lib-empty">${t("没有匹配的区域", "No matching areas")} <button class="link" id="clear-area">${t("清除搜索", "Clear search")}</button></div>`;
  }

  // Element UI moves the dropdown to body when opened. Keep its association
  // with this selector so a duration can never target the application form.
  const menus = new WeakMap();
  const minutes = (value) => {
    if (value === "24:00") return 1440;
    if (!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
    const [h, m] = value.split(":").map(Number);
    return h * 60 + m;
  };
  function openingHours(date) {
    // Read the area's own notice, never infer opening hours from the time
    // dropdown (it may list options past closing) or from another branch.
    const info = text(view.querySelector(".day_info"));
    const blocks = [
      info,
      text(view.querySelector(".seatOperation")),
      text(view.querySelector(".content .ql-editor")),
    ].map((s) => s.replaceAll("：", ":"));
    if (
      (!date || date === now().date) &&
      blocks.some((s) =>
        /(?:今天|今日)\s*(?:闭馆|不开放)|closed today/i.test(s),
      )
    )
      return [];
    // A reservation window or check-in deadline can follow the hours in
    // the same pane. Consume consecutive intervals only, up to the next label.
    const field =
      /(?<!预约|预订|不)(?:(?:开放|开馆|营业)(?:时间|时段)?|(?:opening|open) hours)\s*:?\s*/i;
    const range =
      /^(\d{1,2}:\d\d)\s*(?:[-–—~～至到]+|to)\s*(\d{1,2}:\d\d)(?!\d)/i;
    for (const block of blocks) {
      const match = field.exec(block);
      if (!match && block !== blocks[0]) continue;
      let value = match ? block.slice(match.index + match[0].length) : block;
      if (/^(?:闭馆|不开放|closed)/i.test(value)) return [];
      const ranges = [];
      for (let part; (part = range.exec(value)); ) {
        const [, a, b] = part;
        if (!(minutes(a) < minutes(b))) return;
        ranges.push([a, b]);
        value = value.slice(part[0].length).replace(/^[\s,，、;；|/]+/, "");
      }
      if (ranges.length) return ranges;
    }
  }
  function period() {
    const fields = all(".seatOperation .time-container .el-select", view);
    const [start, end] = fields.map((el) => el.querySelector("input")?.value);
    const picker = fields[1];
    const menu = picker?.querySelector(".el-select-dropdown");
    if (menu) menus.set(picker, menu);
    const rawDate = view
      .querySelector(".seatOperation .el-date-editor input")
      ?.value?.trim();
    const match = rawDate?.match(
      /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?!\d)/,
    );
    const date = match
      ? match
          .slice(1)
          .map((v) => v.padStart(2, "0"))
          .join("-")
      : rawDate;
    return {
      date,
      start,
      end,
      hours: openingHours(date),
      menu: menus.get(picker),
    };
  }
  function problem({ date, start, end, hours }) {
    const a = minutes(start),
      b = minutes(end);
    if (!(a < b))
      return t(
        "请在同一天内选择有效的起止时间。",
        "Choose a valid start and end on the same day.",
      );
    if (hours && !hours.some(([x, y]) => minutes(x) <= a && b <= minutes(y)))
      return hours.length
        ? t(
            "所选时段超出开放时间，请调整。",
            "Outside opening hours. Adjust the time.",
          )
        : t(
            "该区域暂未开放，请选择其他区域或日期。",
            "This area is closed. Choose another area or date.",
          );
    const current = now();
    if (
      /^\d{4}-\d\d-\d\d$/.test(date) &&
      (date < current.date ||
        (date === current.date && a < Math.floor(current.time * 60)))
    )
      return t(
        "所选开始时间已过，请调整。",
        "Start time has passed. Choose a later time.",
      );
  }
  function durations(interval) {
    const { start, end, menu } = interval;
    if (
      !menu?.isConnected ||
      !/^\d\d:\d\d$/.test(start) ||
      text(menu.querySelector(".selected")) !== end
    )
      return [];
    const [h, m] = start.split(":").map(Number);
    const items = new Map(
      all("li.el-select-dropdown__item:not(.is-disabled)", menu).map((el) => [
        text(el),
        el,
      ]),
    );
    return [1, 2, 3, 4].map((hours) => {
      const time = [h + hours, m]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
      return {
        hours,
        time,
        el: problem({ ...interval, end: time }) ? undefined : items.get(time),
      };
    });
  }
  function state(el) {
    const classes = el.classList;
    if (classes.contains("gray")) return "closed";
    if (classes.contains("noopenlook")) return "viewOnly";
    if (classes.contains("green")) return "free";
    if (classes.contains("yellowGreen")) return "partial";
    if (classes.contains("yellow")) return "busy";
    return "other";
  }
  const label = (key) =>
    ({
      free: t("全程空闲", "Free"),
      partial: t("半空闲", "Partial"),
      busy: t("使用中", "Busy"),
      closed: t("不开放", "Closed"),
      viewOnly: t("仅可查看", "View only"),
      other: t("其他", "Other"),
      all: t("全部", "All"),
    })[key];
  function mark(el) {
    highlight?.removeAttribute("data-gesus-located");
    highlight = el;
    highlight?.setAttribute("data-gesus-located", "");
  }
  function resetSeats() {
    mark();
    seats = [];
    selection = "";
    seatSignature = "";
    shownPeriod = "";
    previousQuery = "";
    previousSeats = [];
    waitingForMap = false;
    side.remove();
  }
  const periodKey = ({ date, start, end, hours }) =>
    JSON.stringify([date, start, end, hours]);
  function readSeats() {
    const map = view.querySelector(".seat-area .grid");
    const interval = period();
    const { date, start, end, hours, menu } = interval;
    const loading = all(".el-loading-mask", view).some(
      (e) => e.getClientRects().length,
    );
    const dots =
      !map || loading
        ? []
        : all(".draggable[title]", map)
            .map((el, i) => ({
              el,
              i,
              name: el.title.trim(),
              state: state(el),
            }))
            .filter((s) => s.name);
    // A changed picker is not proof the library has replaced its old map.
    // Re-enable the list after a loading cycle or a visible map change.
    const query = JSON.stringify([date, start, end]);
    if (previousQuery && previousQuery !== query) {
      selection = "";
      mark();
      waitingForMap = true;
    }
    if (
      loading ||
      dots.length !== previousSeats.length ||
      dots.some(
        ({ el, name, state }, i) =>
          el !== previousSeats[i].el ||
          name !== previousSeats[i].name ||
          state !== previousSeats[i].state,
      )
    )
      waitingForMap = false;
    previousSeats = dots;
    previousQuery = query;
    const issue =
      problem(interval) ||
      (waitingForMap &&
        t(
          "尚未确认原图已更新，请等待或切回原站核对。",
          "Map update not confirmed. Wait or check the original site.",
        ));
    const notice = get("hours");
    notice.classList.toggle("warning", !!issue || !hours);
    const message = [
      hours?.length
        ? t("开放时间 ", "Hours ") + hours.map((r) => r.join("–")).join(", ")
        : !hours
          ? t(
              "未识别开放时间，请在原站核对。",
              "Hours unknown. Verify on the original site.",
            )
          : "",
      issue ||
        t(
          "座位状态仅为所选时段的查询结果，预约以原站确认为准。",
          "These are query results for this period. Only the library can confirm a booking.",
        ),
    ]
      .filter(Boolean)
      .join(" · ");
    if (notice.textContent !== message) notice.textContent = message;
    get("plan-colors").hidden = !map?.querySelector(":scope > img");
    if (!map?.getClientRects().length) {
      resetSeats();
      sample(undefined, true);
      return;
    }
    seats = issue ? [] : dots;
    shownPeriod = periodKey(interval);
    const dataKey = JSON.stringify([
      location.hash,
      shownPeriod,
      seats.map((s) => [s.name, s.state]),
    ]);
    sample(seats.length ? dataKey : undefined, loading);
    const key = JSON.stringify([
      dataKey,
      issue,
      !!menu?.isConnected,
      menu?.getElementsByTagName("li").length,
      text(menu?.querySelector(".selected")),
      loading,
    ]);
    if (side.parentElement !== wrap) wrap.append(side);
    if (key === seatSignature) {
      if (selection && !find("show-seat") && !highlight?.isConnected)
        mark(seats.find((s) => s.name === selection)?.el);
      return;
    }
    seatSignature = key;
    if (!find("seat-query")) {
      panel.innerHTML = `<section class="lib-card lib-finder">
       <div id="interval"></div>
       ${search("seat-query", t("搜索座号，如 056", "Search seat, e.g. 056"), seatFilter)}
       <div id="states" role="group" aria-label="${t("筛选座位状态", "Filter seats by status")}"></div>
       <small id="seat-count" role="status"></small>
       <div id="seat-choice" aria-live="polite"></div>
       <div id="seat-list" role="group" aria-label="${t("座位列表，方向键移动，回车定位", "Seats. Use arrow keys to move and Enter to locate.")}"></div>
     </section>`;
    }
    const choices = durations(interval);
    find("interval").innerHTML =
      `<strong>${t("按时段找座", "Find a seat")}</strong><b>${esc(date)} ${esc(start)} – ${esc(end)}</b>
    ${choices.some((r) => r.el) ? `<div class="lengths">${choices.map((r) => `<button data-length="${r.hours}" ${r.el ? "" : "disabled"} aria-pressed="${end === r.time}">${r.hours} ${t("小时", "h")}</button>`).join("")}</div>` : ""}`;
    find("seat-query").disabled = !seats.length;
    if (!seats.length) {
      selection = "";
      mark();
      find("states").innerHTML = find("seat-choice").innerHTML = "";
      find("seat-count").textContent = issue || "";
      find("seat-list").innerHTML =
        `<div class="lib-empty">${issue || (loading ? t("正在更新座位图…", "Updating…") : t("未读取到座位，请刷新或切回原站。", "Could not read seats. Refresh or use the original site."))}</div>`;
      return;
    }
    updateSeats();
  }
  function updateSeats() {
    const previousFocus = panel.activeElement?.getAttribute("data-seat");
    const q = seatFilter.trim().toLowerCase();
    const list = seats.filter(
      (s) =>
        (status === "all" || s.state === status) &&
        s.name.toLowerCase().includes(q),
    );
    find("states").innerHTML = ["free", "partial", "all"]
      .map(
        (k) =>
          `<button data-status="${k}" aria-pressed="${status === k}">${label(k)} <b>${k === "all" ? seats.length : seats.filter((s) => s.state === k).length}</b></button>`,
      )
      .join("");
    const selected = list.find((s) => s.name === selection);
    const count = list.length + t(" 个座位", " seats");
    if (find("seat-count").textContent !== count)
      find("seat-count").textContent = count;
    if (!seats.some((s) => s.name === selection)) selection = "";
    mark(selected?.el);
    find("seat-choice").innerHTML = selected
      ? `<div><strong>${esc(selected.name)}</strong><small>${label(selected.state)}</small></div>${["free", "partial"].includes(selected.state) ? `<button class="primary" id="view-seat">${t("查看详情", "Details")}${icon("forward")}</button>` : ""}`
      : selection
        ? `<small>${esc(selection)} · ${t("已被筛选隐藏", "Hidden by filters")}</small><button class="link" id="show-seat">${t("定位", "Show")}</button>`
        : `<small>${t("点击座号在图上定位，再查看详情。", "Select a number to locate it on the map.")}</small>`;
    const suffix = (s) => s.name.match(/\d+$/)?.[0];
    const compact =
      seats.every((s) => suffix(s)) &&
      new Set(seats.map(suffix)).size === seats.length;
    find("seat-list").classList.toggle("full", !compact);
    const tabStop =
      list.find((s) => String(s.i) === previousFocus) || selected || list[0];
    find("seat-list").innerHTML =
      list
        .map(
          (s) =>
            `<button data-seat="${s.i}" data-kind="${s.state}" data-label="${label(s.state)}" tabindex="${s === tabStop ? 0 : -1}" title="${esc(s.name)} · ${label(s.state)}" aria-label="${esc(s.name)} ${label(s.state)}" aria-pressed="${s === selected}">${esc(compact ? suffix(s) : s.name)}</button>`,
        )
        .join("") ||
      `<div class="lib-empty">${t("当前条件下无匹配座位", "No matching seats")}</div>`;
    if (previousFocus != null)
      (
        panel.querySelector('[data-seat][tabindex="0"]') || find("seat-query")
      ).focus({ preventScroll: true });
  }
  // Make the whole map one Tab stop, even in a room with hundreds of seats.
  panel.addEventListener(
    "focusin",
    (e) => {
      if (!e.target.matches("[data-seat]")) return;
      const old = panel.querySelector('[data-seat][tabindex="0"]');
      if (old && old !== e.target) old.tabIndex = -1;
      e.target.tabIndex = 0;
    },
    { signal },
  );
  panel.addEventListener(
    "keydown",
    (e) => {
      if (e.target.id === "seat-query" && e.key === "Enter" && !e.isComposing)
        panel.querySelector("[data-seat]")?.click();
      if (
        !e.target.matches("[data-seat]") ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey
      )
        return;
      if (
        ![
          "ArrowLeft",
          "ArrowRight",
          "ArrowUp",
          "ArrowDown",
          "Home",
          "End",
        ].includes(e.key)
      )
        return;
      const buttons = all("[data-seat]", panel);
      const index = buttons.indexOf(e.target);
      const columns = getComputedStyle(
        find("seat-list"),
      ).gridTemplateColumns.split(" ").length;
      const position = {
        ArrowLeft: index - 1,
        ArrowRight: index + 1,
        ArrowUp: index - columns,
        ArrowDown: index + columns,
        Home: 0,
        End: buttons.length - 1,
      }[e.key];
      e.preventDefault();
      buttons[position]?.focus();
    },
    { signal },
  );
  panel.addEventListener(
    "input",
    (e) => {
      if (e.target.id === "seat-query") {
        seatFilter = e.target.value;
        if (seats.length) {
          updateSeats();
          find("seat-list").scrollTop = 0;
        }
      }
    },
    { signal },
  );
  panel.addEventListener(
    "click",
    (e) => {
      const btn = e.target.closest("button");
      if (
        !btn ||
        page !== "map" ||
        previous !== location.hash ||
        !view?.isConnected
      )
        return;
      const d = btn.dataset;
      if (d.length) {
        durations(period())
          .find((r) => r.hours === Number(d.length))
          ?.el?.click();
        schedule();
      } else if (d.status) {
        status = d.status;
        updateSeats();
        find("seat-list").scrollTop = 0;
        panel
          .querySelector(`[data-status="${status}"]`)
          ?.focus({ preventScroll: true });
      } else if (btn.id === "show-seat") {
        status = "all";
        seatFilter = find("seat-query").value = "";
        updateSeats();
        panel.querySelector("[data-seat][aria-pressed=true]")?.focus();
        highlight?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (d.seat !== undefined) {
        const seat = seats.find((s) => s.i === Number(d.seat));
        if (!seat) return;
        selection = seat.name;
        updateSeats();
        panel
          .querySelector(`[data-seat="${seat.i}"]`)
          ?.focus({ preventScroll: true });
        highlight?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (btn.id === "view-seat") {
        // Only forward a deliberate details click to a still matching map dot.
        const el = highlight;
        const current = period();
        if (
          problem(current) ||
          periodKey(current) !== shownPeriod ||
          !navigator.onLine
        ) {
          schedule();
          return;
        }
        if (
          el &&
          view.contains(el) &&
          el.matches(".seat-area .grid .draggable") &&
          ["free", "partial"].includes(state(el)) &&
          el.title.trim() === selection &&
          el.getClientRects().length &&
          !all(".el-loading-mask,.el-dialog__wrapper").some(
            (node) => node.getClientRects().length,
          )
        )
          el.click();
      }
    },
    { signal },
  );

  function goArea(id) {
    const area = areas.find((r) => r.id === Number(id));
    if (area?.el.isConnected && !area.el.classList.contains("is-disabled"))
      area.el.click();
  }
  function sourceButtons(nav) {
    return [
      nav.querySelector(".el-menu-item.pleft20"),
      ...all(".home-header .menuul>li:not(.login-box)").slice(1, 3),
    ];
  }
  function areaPicker(active) {
    return `<select id="area-picker" aria-label="${t("切换区域", "Switch area")}">
   ${active ? "" : `<option value="" selected disabled>${t("切换区域", "Switch area")}</option>`}
   ${branches
     .map(
       (b, i) =>
         `<optgroup label="${esc(short(b.name))}">${areas
           .filter((r) => r.branch === i)
           .map(
             (r) =>
               `<option value="${r.id}" ${active === r ? "selected" : ""} ${r.el.classList.contains("is-disabled") ? "disabled" : ""}>${esc(r.name)} · ${esc(r.floor)}</option>`,
           )
           .join("")}</optgroup>`,
     )
     .join("")}
   </select>
   <button class="outline" id="zoom" aria-pressed="${host.hasAttribute("data-zoom")}">${icon("search")}${t("放大地图", "Zoom map")} 150%</button>
   <button class="outline" id="plan-colors" aria-pressed="${host.hasAttribute("data-original-plan")}">
     <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/></svg>
     ${t("原色底图", "Original plan")}
   </button>`;
  }
  root.addEventListener(
    "input",
    (e) => {
      if (e.target.id === "area-query") {
        filter = e.target.value;
        updateAreas();
      }
    },
    { signal },
  );
  root.addEventListener(
    "change",
    (e) => {
      if (e.target.id === "area-picker") goArea(e.target.value);
    },
    { signal },
  );
  root.addEventListener(
    "click",
    (e) => {
      const button = e.target.closest("button");
      if (!button) return;
      const d = button.dataset;
      if (d.url !== undefined) location.assign(urls[Number(d.url)]);
      else if (button.id === "refresh") location.reload();
      else if (button.id === "zoom") {
        button.setAttribute(
          "aria-pressed",
          String(host.toggleAttribute("data-zoom")),
        );
        highlight?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (button.id === "plan-colors") {
        button.setAttribute(
          "aria-pressed",
          String(host.toggleAttribute("data-original-plan")),
        );
      } else if (["return", "original"].includes(button.id)) {
        original = button.id === "original";
        refresh();
      } else if (d.shortcut !== undefined)
        sourceButtons(wrap.querySelector(".navigation"))[
          Number(d.shortcut)
        ]?.click();
      else if (d.notice !== undefined) notices[Number(d.notice)]?.click();
      else if (d.area !== undefined) goArea(d.area);
      else if (page === "home") {
        if (button.id === "sort") {
          sort = !sort;
          button.setAttribute("aria-pressed", String(sort));
          updateAreas();
          return;
        }
        filter = get("area-query").value = "";
        if (d.branch !== undefined) {
          branch = Number(d.branch);
          floor = "";
        }
        if (d.floor !== undefined) floor = button.value;
        renderHome();
        const key = d.floor !== undefined ? "floor" : "branch";
        if (d[key])
          root
            .querySelector(`[data-${key}="${d[key]}"]`)
            ?.focus({ preventScroll: true });
        else get("area-query").focus();
      }
    },
    { signal },
  );
  function clear() {
    appearance(false);
    resetSeats();
    view = wrap = undefined;
    branches = areas = notices = [];
    signature = "";
    host.remove();
  }
  let previous = "";
  function sync() {
    frame = 0;
    page = preload.route();
    preload.wait(original);
    if (!page) {
      original = false;
      clear();
      return;
    }
    const nav = document.querySelector("#app>.container>.wrap>.navigation");
    wrap = nav?.parentElement;
    view = wrap?.querySelector(
      ":scope > " + { map: ".seat", common: ".warp", home: ".innerWrap" }[page],
    );
    if (!view) {
      preload.wait(original, true);
      clear();
      return;
    }
    if (previous !== location.hash) {
      previous = location.hash;
      seatFilter = selection = "";
      status = "free";
      panel.replaceChildren();
      resetSeats();
    }
    if (original) {
      if (!host.isConnected) document.body.prepend(host);
      appearance(false);
      if (signature !== "original") {
        resetSeats();
        signature = host.dataset.view = "original";
        root.innerHTML = `<button class="primary" id="return">${icon("calendar")}${t("返回预约助手", "Booking Plus")}</button>`;
      }
      return;
    }
    const active = readAreas(nav);
    if (!areas.length || !branches.length || branches.some((b) => !b.name)) {
      preload.wait(original, true);
      clear();
      return;
    }
    notices =
      page === "home" ? all(".message .scrollItem .itemTitle", view) : [];
    const key = JSON.stringify([
      location.hash,
      active?.id,
      branches.map((b) => [b.name, b.free, b.total]),
      areas.map((r) => [
        r.name,
        r.floor,
        r.branch,
        r.free,
        r.total,
        r.el.classList.contains("is-disabled"),
      ]),
      notices.map(text),
      shortcuts(nav),
    ]);
    if (key !== signature) {
      const focused = root.activeElement?.id === "area-query";
      const tools =
        page === "home"
          ? search(
              "area-query",
              t("搜索分馆、楼层或区域", "Search libraries, floors or areas"),
              filter,
            )
          : `<button class="outline" data-url="2">${icon("back")}${t("全部区域", "All areas")}</button>${page === "map" ? areaPicker(active) : ""}`;
      host.dataset.view = page;
      root.innerHTML = `<div class="app">${header()}<div class="wrap lib-tools">${tools}<div class="lib-links">${shortcuts(nav)}</div></div>${page === "home" ? '<main class="wrap" id="library-home"></main>' : page === "map" ? '<div class="wrap" id="hours" role="status"></div>' : ""}</div>`;
      if (page === "home") renderHome();
      if (focused) get("area-query")?.focus({ preventScroll: true });
      signature = key;
    }
    if (!host.isConnected) document.body.prepend(host);
    appearance(true);
    preload.mounted();
    if (page === "map") readSeats();
    else {
      sample(key);
      resetSeats();
    }
  }
  function schedule() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        try {
          sync();
        } catch {
          preload.finish();
          original = true;
          clear();
        }
      });
  }
  function refresh() {
    signature = seatSignature = "";
    panel.replaceChildren();
    schedule();
  }
  const observer = new MutationObserver((changes) => {
    if (
      changes.some(({ target, attributeName }) =>
        attributeName === "style"
          ? target.matches(
              ".el-loading-mask,.seat-area,.seat > div:not([class])",
            )
          : !target.closest?.(".swiper"),
      )
    )
      schedule();
  });
  observer.observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["class", "title", "style"],
  });
  function navigate() {
    preload.wait(original);
    schedule();
  }
  window.navigation?.addEventListener("currententrychange", navigate, {
    signal,
  });
  for (const event of ["hashchange", "popstate"])
    window.addEventListener(event, navigate, { signal });
  for (const event of ["change", "input", "visibilitychange"])
    window.addEventListener(event, schedule, { signal });
  const tick = setInterval(() => {
    if (page === "map" && !document.hidden && !original) schedule();
  }, 60000);
  schedule();
  return {
    refresh,
    stop() {
      observer.disconnect();
      clearInterval(tick);
      cancelAnimationFrame(frame);
      clear();
    },
  };
}
