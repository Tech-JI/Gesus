function projectPlus(options, palette, css, siteCSS) {
  if (
    window !== top ||
    location.origin !== "https://make.sjtu.edu.cn" ||
    document.contentType !== "text/html"
  )
    return;
  const key = Symbol.for("gesus.project");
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
  const processes = [
    {
      href: "/thdprint/upload",
      name: tr("3D 打印", "3D printing"),
      use: tr("立体零件、外壳与支架", "Parts, enclosures and brackets"),
      formats: "STL · STEP · STP · 3MF",
      room: tr("学创 C101 / 龙宾楼 B115", "SIC C101 / Longbin B115"),
    },
    {
      href: "/laser/upload",
      name: tr("激光切割", "Laser cutting"),
      use: tr("平面轮廓、开孔与板件", "Profiles, holes and flat panels"),
      formats: "DXF",
      room: tr("学创 C112", "SIC C112"),
    },
  ];
  const tools = [
    [
      "/cad/",
      tr("在线 CAD", "Online CAD"),
      "M4 20h16M12 3v4M5 18l6-12h2l6 12M5 11q7 6 14 0",
    ],
    [
      "/format-factory",
      tr("模型格式转换", "Model converter"),
      "M3 7h17l-4-4m5 14H4l4 4M4 10v4m16-4v4",
    ],
    [
      "https://dev.si.sjtu.edu.cn/",
      tr("设备借还", "Equipment loans"),
      "M9 7V4h6v3M3 7h18v13H3zm0 6h18m-9-2v4",
    ],
    [
      "https://labbooking.gc.sjtu.edu.cn/",
      tr("实验室工位", "Lab booking"),
      "M8 3h8m-6 0v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M7 14h10",
    ],
  ];
  const icon = (d) =>
    `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  const arrow = icon("M4 12h16m-6-6 6 6-6 6");
  // Project the same mounting plate into print layers and a sheet cutting path.
  const plate =
    "M-64-44H64Q76-44 76-32V32Q76 44 64 44H-64Q-76 44-76 32V-32Q-76-44-64-44Z";
  const holes = [-55, 55]
    .flatMap((x) => [-24, 24].map((y) => `<circle cx="${x}" cy="${y}" r="7"/>`))
    .join("");
  function drawing(print) {
    const layers = print ? 6 : 2;
    return `<svg class="drawing" aria-hidden="true" viewBox="0 0 300 210">
      <path class="guide" d="M12 70l254 127M288 70 34 197M17 148l94 47m-87-56-14 18m109 29-14 18"/>
      ${Array.from({ length: layers }, (_, i) => `<g transform="matrix(1 .5 -1 .5 150 ${132 - i * 3})"><path class="solid" d="${print ? plate : "M-86-52H86V52H-86Z"}"/></g>`).join("")}
      <g transform="matrix(1 .5 -1 .5 150 ${135 - layers * 3})">${holes}
      ${print ? "" : `<path d="${plate}" stroke-dasharray="5 3"/><circle r="26"/><path class="cut" d="M-76-27V32Q-76 44-64 44H64Q76 44 76 32V-11"/>`}</g>
      ${
        print
          ? `<path class="solid" d="M113 117V77h74v40a37 18.5 0 0 1-74 0Z"/>
        ${Array.from({ length: 9 }, (_, i) => `<path d="M113 ${81 + i * 4}a37 18.5 0 0 0 74 0"/>`).join("")}
        <ellipse class="solid" cx="150" cy="77" rx="37" ry="18.5"/><ellipse cx="150" cy="77" rx="22" ry="11"/>
        <path class="cut" d="M181 77a31 15.5 0 1 1-15-13"/>
        <g transform="translate(181 77)"><path class="tool" d="M-11-18 0-1l11-17"/>
        <path class="solid" d="M-22-45 0-56l22 11v22L0-12l-22-11Z"/><path d="m-22-45 22 11 22-11M0-34v22"/></g>`
          : `<g transform="translate(101 77.5)"><path class="solid" d="M-17-54v20l10 15H7l10-15v-20"/><ellipse class="solid" cy="-54" rx="17" ry="8.5"/>
        <path d="M-17-42a17 8.5 0 0 0 34 0m-34 7a17 8.5 0 0 0 34 0"/>
        <path class="cut" d="M0-18V0m-8-6-10-8m25 9 7-6M-7 3l-13 4M7 3l10 4"/><circle class="tool" r="3"/></g>`
      }
    </svg>`;
  }
  let restored = !!original,
    page = "",
    mounted;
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
    host.style.colorScheme = materials.style.colorScheme = dark
      ? "dark"
      : "light";
    document.documentElement.toggleAttribute(
      "data-gc-work-dark",
      dark && !restored && !!mounted,
    );
  }
  function draw() {
    const home = page === "/";
    board.className = home && !restored ? "home" : "compact";
    const toggle = `<button id="original" type="button">${restored ? tr("恢复 Project Plus", "Show Project Plus") : home ? tr("平台原版与完整公告", "Original page and notices") : tr("平台原版", "Original view")}</button>`;
    if (restored) board.innerHTML = toggle;
    else if (!home) {
      board.innerHTML = `<a href="/">${icon("M20 12H4l6-6m-6 6 6 6")}${tr("切换工艺", "All processes")}</a>${toggle}`;
    } else {
      board.innerHTML = `<header><div><span class="brand">PROJECT PLUS</span>
        <h1>${tr("选择加工工艺", "Choose a process")}</h1></div>${toggle}</header>
      <div class="processes">${processes
        .map(
          ({ href, name, use, formats, room }, i) => `
        <a class="process" href="${href}">
          <div class="diagram">${drawing(i === 0)}</div>
          <div class="info"><h2>${name}</h2><p>${use}</p><span class="format">${formats}</span></div>
          <div class="action"><span>${icon("M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z")}${room}</span>
          <strong>${i === 0 ? tr("上传模型", "Upload model") : tr("上传图纸", "Upload drawing")}${arrow}</strong></div>
        </a>`,
        )
        .join("")}</div>
      <nav aria-label="${tr("工具与预约", "Tools and bookings")}">${tools.map(([href, label, d]) => `<a href="${href}" ${href === "/cad/" ? "data-sveltekit-reload" : ""}>${icon(d)}${label}${href.startsWith("https:") ? " ↗" : ""}</a>`).join("")}</nav>
      <footer><a href="/help-center">${tr("帮助中心", "Help center")}</a><a href="/campus-map">${tr("取件地图", "Pickup map")}</a>
        <a href="https://gc.sjtu.edu.cn/cn/lab-files-download/">${tr("风险评估与实验室表格", "Risk assessment and lab forms")} ↗</a>
        <a href="https://si.sjtu.edu.cn/home">${tr("学创中心", "Innovation Center")} ↗</a></footer>`;
    }
    root.getElementById("original").onclick = () => {
      restored = !restored;
      refresh(true);
    };
  }
  // Both responsive layouts share the platform's selection state. Keep its
  // controls mounted so the site can validate a change and recalculate costs.
  const materials = document.createElement("div");
  materials.id = "gesus-materials";
  const fields = materials.attachShadow({ mode: "open" });
  fields.adoptedStyleSheets = [sheet];
  fields.innerHTML =
    '<div class="choices"><label><span></span><select></select></label><label><span></span><select></select></label><p hidden></p></div>';
  const selects = [...fields.querySelectorAll("select")];
  const help = fields.querySelector("p");
  function syncMaterials() {
    const controls = mounted.querySelector(
      "section:has(> #file_upload) + section > div:has(input[name=location])",
    );
    const laser = page.startsWith("/laser");
    if (!controls) {
      materials.remove();
      return;
    }
    const group = (key) => [
      ...controls.querySelectorAll(
        `[role=radiogroup][aria-label="${key}"] button[type=button][role=radio]`,
      ),
    ];
    const first = laser
      ? group("material")
      : [
          ...controls.querySelectorAll(
            "table tbody button[type=button][aria-pressed]",
          ),
        ];
    const active = (el) =>
      el.matches('[aria-checked="true"],[aria-pressed="true"],option:checked');
    const color = first.find(active)?.closest("tr")?.querySelector("select");
    const second = laser ? group("thickness") : [...(color?.options || [])];
    // Fall back to the native UI while a location or material is loading.
    if (!first.some(active) || !second.some(active)) {
      materials.remove();
      return;
    }
    const notes = [];
    function bind(select, label, items) {
      const caption = select.previousElementSibling;
      if (caption.textContent !== label) caption.textContent = label;
      const options = items.map((item) => {
        const text = item.textContent.trim();
        const note = text.match(/^(自带(?:耗材|材料))（(.+)）$/s);
        if (active(item) && note) notes.push(note[2]);
        const instruction = items.length === 1 && text.startsWith("请详细说明");
        if (instruction) notes.push(text);
        const title = instruction
          ? tr("见下方说明", "See note below")
          : note?.[1] || text;
        return {
          title,
          disabled:
            item.disabled || item.getAttribute("aria-disabled") === "true",
        };
      });
      if (
        select.length !== options.length ||
        options.some(
          ({ title, disabled }, i) =>
            select.options[i].text !== title ||
            select.options[i].disabled !== disabled,
        )
      ) {
        select.replaceChildren(
          ...options.map(({ title, disabled }) => {
            const option = new Option(title);
            option.disabled = disabled;
            return option;
          }),
        );
      }
      const index = items.findIndex(active);
      if (select.selectedIndex !== index) select.selectedIndex = index;
      select.disabled =
        items.length === 1 ||
        items[0].closest("select")?.disabled ||
        options.every((item) => item.disabled);
      select.onchange = () => {
        const target = items[select.selectedIndex];
        if (
          target?.isConnected &&
          !select.disabled &&
          !options[select.selectedIndex].disabled
        ) {
          if (target instanceof HTMLOptionElement) {
            color.selectedIndex = target.index;
            color.dispatchEvent(new Event("input", { bubbles: true }));
            color.dispatchEvent(new Event("change", { bubbles: true }));
          } else target.click();
        }
        // Read back the actual choice, including any site-side correction.
        queueMicrotask(schedule);
      };
    }
    bind(
      selects[0],
      laser ? tr("耗材", "Sheet material") : tr("材料", "Material"),
      first,
    );
    bind(
      selects[1],
      laser ? tr("厚度", "Thickness") : tr("颜色", "Color"),
      second,
    );
    const description = notes.join("。");
    if (help.textContent !== description) help.textContent = description;
    help.hidden = !description;
    if (controls.nextElementSibling !== materials) controls.after(materials);
  }
  // Adjust only known platform labels, never file names, amounts or user text.
  const replaced = new Map();
  const drawingLabels = new Map([
    ["拖拽模型到此或点击上传", "拖入 DXF 图纸或点击上传"],
    ["上传模型(.dxf)", "上传图纸 (.dxf)"],
    ["上传模型", "上传图纸"],
    ["请先上传模型", "请先上传图纸"],
  ]);
  function tidy() {
    if (page.startsWith("/laser") || page.startsWith("/thdprint"))
      syncMaterials();
    const targets = document.querySelectorAll(
      "main>header button, main main #tooltipEle > td[colspan], main main table:has(tfoot) th p > span:first-child, " +
        'main main label[for="file_upload"] :is(span,p), main main label[for="file_upload"], main main div:has(> .mobile-next-btn) > div:first-child span',
    );
    for (const el of targets) {
      for (const text of el.childNodes) {
        if (text.nodeType !== Node.TEXT_NODE) continue;
        const before = text.nodeValue;
        const label = before.trim();
        let after = before.replace(
          /^\s*(?:📢(?=\s*【通知】)|🤔(?=\s*(?:还没有文件|No Files)))\s*/,
          "",
        );
        if (el.closest("th")) {
          if (label === "表单:") after = "预估费用";
          if (label === "Form:") after = "Estimated cost";
        }
        if (
          page.startsWith("/laser/") &&
          drawingLabels.has(label) &&
          !el.closest("header")
        )
          after = drawingLabels.get(label);
        if (before === after) continue;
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
    materials.remove();
    for (const select of selects) select.onchange = null;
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
    mounted = container;

    if (!restored)
      document.documentElement.dataset.gcWork = home
        ? "start"
        : path.split("/")[1];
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
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributeFilter: ["aria-pressed", "aria-checked", "disabled", "selected"],
  });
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
