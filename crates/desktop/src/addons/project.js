function projectPlus(options, palette, css, siteCSS) {
  if (
    window !== top ||
    location.origin !== "https://make.sjtu.edu.cn" ||
    document.contentType !== "text/html"
  )
    return;
  const key = Symbol.for("gesus.project"),
    store = "gesus:workshop:v1";
  const original = window[key]?.original;
  window[key]?.stop?.();
  const controller = new AbortController(),
    { signal } = controller;
  const host = document.createElement("div");
  host.id = "gesus-workshop";
  const root = host.attachShadow({ mode: "open" });
  const board = document.createElement("section"),
    sheet = new CSSStyleSheet(),
    site = new CSSStyleSheet();
  sheet.replaceSync(css);

  root.adoptedStyleSheets = [sheet];
  root.append(board);
  const media = matchMedia("(prefers-color-scheme: dark)");
  const tr = (zh, en) => (options.en ? en : zh);
  const print = "/thdprint/upload",
    laser = "/laser/upload",
    lab = "https://labbooking.gc.sjtu.edu.cn/",
    loan = "https://dev.si.sjtu.edu.cn/";
  const tasks = [
    [
      tr("3D 打印", "3D printing"),
      print,
      tr("学创 C101 / 龙宾楼 B115", "SIC C101 / Longbin B115"),
      [
        tr("核对模型单位和尺寸", "Check units and dimensions"),
        tr("确认材料、填充率和数量", "Check material, infill and count"),
        tr(
          "核对报价、取件点和排队情况",
          "Check quote, pickup location and queue",
        ),
        tr("在原站提交订单", "Place order on the site"),
        tr("取件并检查配合尺寸", "Collect and check part fit"),
      ],
    ],
    [
      tr("激光切割", "Laser cutting"),
      laser,
      tr("学创 C112", "SIC C112"),
      [
        tr("检查 DXF 轮廓闭合和重复线", "Check DXF contours and duplicates"),
        tr("核对板材厚度和切缝余量", "Check thickness and kerf allowance"),
        tr("确认报价与预约时段", "Check quote and time slot"),
        tr("在原站提交订单", "Place order on the site"),
        tr("取件并核对零件数量", "Collect and count parts"),
      ],
    ],
    [
      tr("设备借还", "Equipment loan"),
      loan,
      tr("设备图书馆", "Equipment library"),
      [
        tr("核对借用资格和培训要求", "Check training and eligibility"),
        tr("确认型号、配件与可借期限", "Confirm model, accessories and dates"),
        tr("提交借用申请", "Request loan"),
        tr("领取并清点配件", "Collect and check accessories"),
        tr("归还并确认登记", "Return and confirm check-in"),
      ],
    ],
    [
      tr("实验室工位", "Lab booking"),
      lab,
      tr("学院实验室", "GC lab"),
      [
        tr(
          "查看准入要求和风险评估材料",
          "Review access and risk assessment requirements",
        ),
        tr("确认设备和成员", "Confirm tools and team"),
        tr("在学院平台预约工位", "Book on the college site"),
        tr("确认预约并按时签到", "Confirm reservation and check in"),
        tr("整理工位并签退", "Clear the station and sign out"),
      ],
    ],
  ];
  const icons = [
    '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M8 4l9 5"/>',
    '<path d="M8 3h8v5l-2 3h-4L8 8zm4 8v5M3 21h18M6 15l2 2m10-2-2 2M4 12h2m12 0h2"/>',
    '<path d="M9 7V4h6v3M3 7h18v13H3zm0 6h18m-9-2v4"/>',
    '<path d="M8 3h8m-6 0v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M7 14h10"/>',
  ];
  const icon = (i) =>
    `<svg aria-hidden="true" viewBox="0 0 24 24">${icons[i]}</svg>`;
  const arrow =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>';
  // Exploded assembly, drawn in the same projection for both plates.
  const art = `<svg class="drawing" aria-hidden="true" viewBox="0 0 400 225">
 <defs><g id="plate"><path class="underside" d="M0 0v11l146 72 107-53V19L146 68Z"/><path class="face" d="M0 0l107-53 146 72-107 53z"/>
 <path d="M146 72v11M0 5l146 72 107-53"/>
 ${[
   [28, 0],
   [107, -39],
   [225, 19],
   [146, 58],
 ]
   .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="8.5" ry="4.5"/>`)
   .join("")}
 <ellipse cx="126" cy="9" rx="40" ry="20"/><ellipse cx="126" cy="9" rx="27" ry="13.5"/>
 <path d="M69-3l99 49m-75-5 81-41" stroke-dasharray="6 3 1 3"/></g></defs>
 <g transform="translate(67 124)"><use href="#plate"/>
 <path stroke-dasharray="4 3" d="M28 0v-76m79 37v-68m39 165v-77m79 38v-83M126 9V-84"/>
 <g transform="translate(0 -62)"><use href="#plate"/></g>
 <path d="M-22 12l146 72m13 4-22 12M-5 6l-27 13m293 6 26 13m-6-7V-31m-20-6 25 12"/>
 <g class="bolts">${[
   [28, 0],
   [225, 19],
   [146, 58],
 ]
   .map(
     ([x, y]) =>
       `<g transform="translate(${x} ${y - 87})"><path d="M-5 0v15a5 2.5 0 0 0 10 0V0M-9 0v-6l18 0v6a9 4 0 1 1-18 0"/><ellipse cy="-6" rx="9" ry="4"/><path d="M-4-6h8"/></g>`,
   )
   .join("")}</g>
 </g></svg>`;
  let list = [],
    active = 0,
    canSave = true,
    compact = false,
    restored = !!original,
    page = "",
    mounted,
    open = false;
  try {
    const saved = JSON.parse(localStorage.getItem(store) || "null");
    if (saved && Array.isArray(saved.list)) {
      list = saved.list
        .slice(0, 40)
        .filter(
          (item) =>
            item &&
            typeof item.name === "string" &&
            item.name.length <= 52 &&
            Number.isInteger(item.kind) &&
            tasks[item.kind] &&
            Array.isArray(item.done) &&
            item.done.length === 5 &&
            item.done.every((b) => typeof b === "boolean") &&
            typeof item.due === "string" &&
            /^(?:\d{4}-\d\d-\d\d)?$/.test(item.due),
        );
      if (Number.isInteger(saved.active) && list[saved.active])
        active = saved.active;
    }
  } catch {
    canSave = false;
  }
  const blank = (kind) => ({
    name: "",
    kind,
    due: "",
    done: [false, false, false, false, false],
  });
  if (!list.length)
    list.push(blank(location.pathname.startsWith("/laser") ? 1 : 0));
  const save = () => {
    try {
      localStorage.setItem(store, JSON.stringify({ list, active }));
      canSave = true;
    } catch {
      canSave = false;
    }
  };
  const today = () =>
    new Date(Date.now() + 28800000).toISOString().slice(0, 10);
  const find = (id) => root.getElementById(id);
  function dateLabel(item) {
    if (item.done.every(Boolean)) return tr("已完成", "Complete");
    if (!item.due) return "";
    const days = Math.round(
      (Date.parse(item.due) - Date.parse(today())) / 86400000,
    );
    return days < 0
      ? tr("逾期 " + -days + " 天", -days + " days overdue")
      : days === 0
        ? tr("今天到期", "Due today")
        : tr("还有 " + days + " 天", days + " days left");
  }
  function exportReminder(item) {
    const label =
      item.kind === 2
        ? tr("归还设备", "Return equipment")
        : item.kind === 3
          ? tr("实验室预约", "Lab reservation")
          : tr("取件", "Collect parts");
    const name = (item.name.trim() || tasks[item.kind][0])
      .replace(/[\r\n]+/g, " ")
      .replace(/[\\,;]/g, "\\$&");
    const event = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Gesus//Project Plus//EN",
      "BEGIN:VEVENT",
      "UID:" + crypto.randomUUID() + "@gesus.localhost",
      "DTSTAMP:" +
        new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) +
        "Z",
      "DTSTART;VALUE=DATE:" + item.due.replaceAll("-", ""),
      "SUMMARY:" + label + " · " + name,
      "BEGIN:VALARM",
      "TRIGGER:-PT6H",
      "ACTION:DISPLAY",
      "DESCRIPTION:" + label,
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ];
    const encoder = new TextEncoder();
    // Fold by octets without splitting a UTF-8 character.
    const lines = event.map((line) => {
      let bytes = 0,
        result = "";
      for (const ch of line) {
        const size = encoder.encode(ch).length;
        if (bytes + size > 75) {
          result += "\r\n ";
          bytes = 1;
        }
        result += ch;
        bytes += size;
      }
      return result;
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }),
    );
    link.download = "Project-" + item.due + ".ics";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  function editor() {
    const item = list[active],
      [label, url, room, steps] = tasks[item.kind],
      count = item.done.filter(Boolean).length;
    const area = find("editor");
    if (!area) return;
    area.innerHTML = `<header><h2>${tr("项目清单", "Project checklist")}</h2><span class="meter">${count} / ${steps.length}</span></header>
   <progress aria-label="${tr("项目进度", "Project progress")}" value="${count}" max="${steps.length}"></progress>
   <div class="picker"><select id="projects" aria-label="${tr("当前项目", "Current project")}"></select>
   <button id="new" ${list.length >= 40 ? "disabled" : ""}>＋ ${tr("新建", "New")}</button></div>
   <label>${tr("项目名称", "Project name")}<input id="name" maxlength="52" placeholder="${tr("例如 机械臂底座", "e.g. Arm base")}"></label>
   <div class="fields"><label>${tr("任务", "Process")}<select id="process">${tasks.map(([title], i) => `<option value="${i}" ${item.kind === i ? "selected" : ""}>${title}</option>`).join("")}</select></label>
   <label>${item.kind === 2 ? tr("归还日期", "Return date") : item.kind === 3 ? tr("预约日期", "Visit date") : tr("预计取件", "Pickup date")}<input type="date" id="due" min="2000-01-01" max="2100-12-31"></label></div>
   <div class="due-row"><span id="deadline" role="status"></span><button id="remind" hidden>${tr("导出日历提醒", "Export reminder")}</button></div>
   <div class="steps">${steps.map((s, i) => `<label><input type="checkbox" data-step="${i}" ${item.done[i] ? "checked" : ""}><span>${s}</span></label>`).join("")}</div>
   <div class="tools"><a class="go" href="${url}">${label} ${arrow}</a><button id="remove">${tr("删除", "Delete")}</button></div>
   <small>${!canSave ? tr("本次更改无法保存", "Storage unavailable") : tr("手动记录，仅存此网站的本机数据。", "Manually tracked in this site’s local storage.")}</small>`;
    const title = (i) =>
      list[i].name.trim() || tasks[list[i].kind][0] + " · " + (i + 1);
    list.forEach((_, i) =>
      find("projects").add(
        new Option(title(i), String(i), false, i === active),
      ),
    );
    find("projects").onchange = (e) => {
      active = +e.target.value;
      save();
      editor();
    };
    find("new").onclick = () => {
      if (list.length >= 40) return;
      active = list.push(blank(0)) - 1;
      save();
      editor();
      find("name").focus();
    };
    find("name").value = item.name;
    find("name").oninput = (e) => {
      item.name = e.target.value;
      find("projects").options[active].text = title(active);
      save();
    };
    find("due").value = item.due;
    const update = () => {
      find("remind").hidden = !item.due || item.done.every(Boolean);
      const when = dateLabel(item);
      find("deadline").textContent = when ? room + "  ·  " + when : room;
      find("deadline").className =
        item.due && item.due <= today() && !item.done.every(Boolean)
          ? "urgent"
          : "";
    };
    update();
    find("remind").onclick = () => exportReminder(item);
    find("due").onchange = (e) => {
      if (e.target.validity.valid) {
        item.due = e.target.value;
        save();
        update();
      }
    };
    find("process").onchange = (e) => {
      if (
        item.done.some(Boolean) &&
        !confirm(
          tr(
            "切换任务将清空当前勾选，继续吗？",
            "Change process and reset the checked steps?",
          ),
        )
      ) {
        e.target.value = String(item.kind);
        return;
      }
      item.kind = +e.target.value;
      item.done = blank(0).done;
      save();
      editor();
    };
    for (const el of area.querySelectorAll("[data-step]"))
      el.onchange = () => {
        item.done[Number(el.dataset.step)] = el.checked;
        const n = item.done.filter(Boolean).length;
        area.querySelector("progress").value = n;
        area.querySelector(".meter").textContent = n + " / " + steps.length;
        save();
        update();
      };
    find("remove").onclick = () => {
      if (
        !confirm(
          tr(
            "删除此项目及其本地清单？",
            "Delete this project and its local checklist?",
          ),
        )
      )
        return;
      list.splice(active, 1);
      active = 0;
      if (!list.length) list.push(blank(0));
      save();
      editor();
    };
  }
  function theme() {
    const dark =
      options.theme === "dark" || (options.theme !== "light" && media.matches);
    const colors = palette(options.accent, dark, options.style);
    for (const [k, v] of Object.entries(colors))
      host.style.setProperty("--" + k, v);
    const vars = Object.entries(colors)
      .map(([k, v]) => "--work-" + k + ":" + v)
      .join(";");
    site.replaceSync("html[data-gc-work]{" + vars + "}" + siteCSS);
    host.style.colorScheme = dark ? "dark" : "light";
    document.documentElement.toggleAttribute(
      "data-gc-work-dark",
      dark && !restored && !!mounted,
    );
  }
  function draw() {
    board.className = compact || restored ? "compact" : "home";
    const desk = `<aside id="editor"></aside>`;
    if (compact || restored) {
      board.innerHTML = `<div class="line"><strong>Project Plus</strong><button id="toggle">${restored ? tr("恢复项目助手", "Show Project Plus") : open ? tr("收起清单", "Collapse") : tr("项目清单", "Project checklist")}</button></div>${open && !restored ? desk : ""}`;
      find("toggle").onclick = () => {
        if (restored) {
          restored = false;
          refresh(true);
        } else {
          open = !open;
          draw();
        }
      };
      if (open && !restored) editor();
      return;
    }
    board.innerHTML = `<div class="intro"><div><span class="eyebrow">PROJECT PLUS &nbsp; / &nbsp; MINHANG</span>
     <h1>${tr("工导项目助手", "Project workshop")}</h1>
     <div class="intro-links"><a href="/cad/">${tr("在线 CAD", "Online CAD")} ↗</a>
     <a href="/format-factory">${tr("模型格式转换", "Model converter")} ↗</a></div></div>${art}</div>
     <div class="work"><div class="services"><header><h2>${tr("加工与预约", "Fabrication & bookings")}</h2></header>
     ${tasks.map(([label, url, detail], i) => `<a class="service" href="${url}">${icon(i)}<span><b>${label}</b><small>${detail}</small></span>${arrow}</a>`).join("")}
     <div class="resources"><a href="https://gc.sjtu.edu.cn/cn/lab-files-download/">${tr("风险评估与实验室表格", "Lab forms and risk assessment")} ↗</a><a href="https://si.sjtu.edu.cn/home">${tr("学创中心", "Innovation Center")} ↗</a></div>
     <button id="original">${tr("查看平台原版与完整公告", "Original page and notices")}</button>
     </div>${desk}</div>`;
    find("original").onclick = () => {
      restored = true;
      refresh(true);
    };
    editor();
  }
  // Only strip decoration in the platform's banner and empty-state labels.
  // Keep links, controls, user files and their original event listeners intact.
  const replaced = new Map();
  function tidy() {
    const targets = document.querySelectorAll(
      "main>header button,main main :is(p,span,td,div):not(:has(*))",
    );
    for (const el of targets) {
      for (const text of el.childNodes) {
        if (text.nodeType !== Node.TEXT_NODE) continue;
        const before = text.nodeValue;
        if (!/^\s*(?:📢(?=\s*【通知】)|🤔(?=\s*还没有文件))/.test(before))
          continue;
        const after = before.replace(/^\s*(?:📢|🤔)\s*/, "");
        if (el.matches("main > header button"))
          el.setAttribute("data-gc-notice", "");
        replaced.set(text, { before, after });
        text.nodeValue = after;
      }
    }
  }
  function clear() {
    for (const [text, { before, after }] of replaced)
      if (text.nodeValue === after) text.nodeValue = before;
    replaced.clear();
    host.remove();
    for (const el of document.querySelectorAll("[data-gc-notice]"))
      el.removeAttribute("data-gc-notice");
    const html = document.documentElement;
    html.removeAttribute("data-gc-work");
    html.removeAttribute("data-gc-work-dark");
    mounted = null;
  }
  function refresh(force = false) {
    const path = location.pathname;
    const container = document.querySelector("main main");
    const home =
      path === "/" &&
      container?.querySelector('a[href="/thdprint/upload"]') &&
      container.querySelector('a[href="/laser/upload"],a[href="/laser"]');
    const supported = /^\/(?:thdprint|laser|format-factory)(?:\/|$)/.test(path);
    if (!container || (!home && !supported)) {
      if (mounted) clear();
      return;
    }
    if (!force && container === mounted && host.isConnected && page === path) {
      if (!restored) tidy();
      return;
    }
    clear();
    page = path;
    compact = !!supported;
    mounted = container;

    if (!restored)
      document.documentElement.dataset.gcWork = compact ? "task" : "start";
    container.prepend(host);
    if (!restored) tidy();
    host.toggleAttribute("data-original", restored);
    theme();
    draw();
    window[Symbol.for("gesus.first-view")]?.();
    host.style.paddingTop = "";
    const masthead = document.querySelector("main > header");
    if (masthead && getComputedStyle(masthead).position === "fixed") {
      const overlap =
        masthead.getBoundingClientRect().bottom -
        host.getBoundingClientRect().top -
        window.scrollY;
      if (overlap > 0) host.style.paddingTop = Math.ceil(overlap + 8) + "px";
    }
  }
  function schedule() {
    // MutationObserver runs before paint, including on client-side navigation.
    if (signal.aborted) return;
    try {
      refresh();
    } catch {
      window[key].stop();
    }
  }
  const observer = new MutationObserver(schedule);
  observer.observe(document, { childList: true, subtree: true });
  // Recompute deadlines when returning to the page after midnight.
  let day = today();
  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden && day !== today()) {
        day = today();
        editor();
      }
    },
    { signal },
  );
  media.addEventListener("change", theme, { signal });
  window.navigation?.addEventListener("navigatesuccess", schedule, { signal });
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, site];
  window[key] = {
    get original() {
      return restored;
    },
    stop() {
      window[Symbol.for("gesus.first-view")]?.();
      controller.abort();
      observer.disconnect();
      clear();
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (s) => s !== site,
      );
    },
  };
  schedule();
}
