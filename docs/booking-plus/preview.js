// Offline study. Base icons come from desktop/src/icons.ts.
const glyphs = {
  monitor:
    '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z"/>',
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18 2 2 0 0 0 1.8-3c-1-2 .1-3.5 2.2-3.5h1A4 4 0 0 0 21 10c-.7-4-4.5-7-9-7Z"/><path d="M7.1 12h.1M9 8h.1M13 7h.1M17 10h.1" stroke-width="2.6"/>',
  calendar:
    '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 2v6m8-6v6M4 11h16m-11 4h2m2 0h2m-6 3h2"/>',
  moon: '<path d="M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
  forward: '<path d="m10 6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v1"/>',
};

Object.assign(glyphs, {
  door: '<path d="M4 21h16M6 21V4l10-2v19M16 5h3v16M12 12h.1" />',
  flask:
    '<path d="M9 3h6M10 3v6L4 19q-.8 2 1.5 2h13q2.3 0 1.5-2L14 9V3M8 13h8M10 17h.1M14 15h.1"/>',
  users:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M16 5a3.5 3.5 0 0 1 0 6.5M18 14q4 1 4 6"/>',
  right: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  book: '<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>',
  pointer: '<path d="M5 3l15 10-7 1-4 6z"/>',
  code: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM15 14h3v3h3M14 18v3h3M21 21h.1"/>',
  expand: '<path d="M6 8l6-5 6 5M6 16l6 5 6-5"/>',
});
const $ = (id) => document.getElementById(id);
const icon = (name) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${glyphs[name]}</svg>`;
for (const el of document.querySelectorAll("[data-icon]"))
  el.outerHTML = icon(el.dataset.icon);
const safe = (text) =>
  String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const labels = {
  busy: "已预订",
  own: "我发起的",
  invited: "我参与的",
  pending: "待审批",
  closed: "不开放",
  unknown: "待确认",
  free: "空闲",
  selected: "已选",
};
const assets = [
  {
    id: "326A",
    name: "Discussion Room",
    size: 6,
    equipment: "飞书 · 无线投影",
    events: [
      [9, 10.5],
      [16.5, 18.5, "own"],
    ],
  },
  {
    id: "326B",
    name: "Discussion Room",
    size: 6,
    equipment: "飞书 · 无线投影",
    events: [
      [10.5, 12],
      [14, 16.5],
      [19, 20],
    ],
  },
  {
    id: "326C",
    name: "Discussion Room",
    size: 6,
    equipment: "飞书 · 无线投影",
    events: [
      [8.5, 10],
      [15.5, 17.5],
      [19.5, 21.5],
    ],
  },
  {
    id: "326D",
    name: "Discussion Room",
    size: 6,
    equipment: "飞书 · 无线投影",
    events: [
      [9.5, 11.5],
      [12, 13.5, "pending"],
      [17, 18.5],
    ],
  },
  {
    id: "203",
    name: "Meeting Room",
    size: 12,
    equipment: "无线投影",
    events: [[8, 22, "unknown"]],
  },
  {
    id: "300",
    name: "Meeting Room",
    size: 120,
    equipment: "有线投影 · 无线投影",
    approve: true,
    events: [
      [9, 12],
      [16, 19],
    ],
  },
  {
    id: "101",
    name: "Alumni Club",
    approve: true,
    events: [
      [11, 14.5],
      [18, 19.5],
    ],
  },
  { id: "320", name: "密院心语", size: 1, events: [[15.5, 17.5]] },
  {
    id: "325",
    name: "Computer Room",
    size: 40,
    equipment: "有线投影",
    events: [[8, 22, "closed"]],
  },
];
const labs = [
  {
    id: "228",
    name: "Optics Lab",
    events: [
      [9, 11.5],
      [16, 18],
    ],
  },
  {
    id: "310",
    name: "Lobby",
    events: [
      [10, 12],
      [13.5, 16],
    ],
  },
  { id: "310A", name: "Circuits Lab", group: true },
  {
    id: "A01",
    name: "电路工位 01",
    parent: "310A",
    events: [
      [9.5, 11],
      [16.5, 18, "invited"],
    ],
  },
  {
    id: "A02",
    name: "电路工位 02",
    parent: "310A",
    events: [
      [10.5, 12.5],
      [14, 16, "pending"],
      [18, 19.5],
    ],
  },
  {
    id: "A03",
    name: "电路工位 03",
    parent: "310A",
    events: [
      [9, 10.5, "own"],
      [17, 20],
    ],
  },
  { id: "310B", name: "General Engineering Lab (A)", group: true },
  { id: "B01", name: "工程工位 01", parent: "310B", events: [[9, 14]] },
  {
    id: "B02",
    name: "工程工位 02",
    parent: "310B",
    events: [
      [11, 12],
      [16, 17.5],
    ],
  },
  { id: "310C", name: "Mechatronics Lab", group: true },
  {
    id: "C01",
    name: "机电工位 01",
    parent: "310C",
    events: [
      [12.5, 14.5],
      [17, 20],
    ],
  },
  {
    id: "C02",
    name: "机电工位 02",
    parent: "310C",
    events: [
      [9, 11],
      [16, 17.5],
    ],
  },
  {
    id: "310F",
    name: "Mechanical Engineering Lab",
    events: [
      [11, 12],
      [13.5, 15],
      [17.5, 19.5],
    ],
  },
  { id: "310H", name: "Public Platform", events: [[9, 18, "closed"]] },
];
const people = [
  ["陈雪", "chenxue", "001"],
  ["沈航", "shenhang", "002"],
  ["陆知远", "luzhiyuan", "003"],
  ["林夏", "linxia", "004"],
  ["林夏", "linxia2", "005"],
  ["王和", "wanghe", "006"],
];
const chosen = new Set(),
  stars = new Set(["326A", "326C", "A01"]),
  expanded = new Set(["310A"]);
const state = () => ({ day: 0, start: 12.75, end: 15.25 });
const drafts = {
  room: { ...state(), id: "326A" },
  lab: { ...state(), id: "A01" },
};
let lab = location.hash === "#lab",
  s = lab ? drafts.lab : drafts.room;
const all = () => (lab ? labs : assets);
const resource = (id) => all().find((item) => item.id === id);
const selected = () => resource(s.id);
const number = (n) => String(n).padStart(2, "0");
const clock = (h) => `${number(Math.floor(h))}:${number((h % 1) * 60)}`;
const range = (a, b) => clock(a) + "–" + clock(b);
const duration = (d) =>
  `${d >= 1 ? Math.floor(d) + " 小时" : ""}${d % 1 ? ` ${(d % 1) * 60} 分钟` : ""}`.trim();
const day = (n) => new Date(2026, 11, 27 + n, 12);
const weekday = (d) => "周" + "日一二三四五六"[d.getDay()];
const date = () =>
  `${day(s.day).getMonth() + 1} 月 ${day(s.day).getDate()} 日 ${weekday(day(s.day))}`;
const title = (r) =>
  r.parent ? r.parent + " · " + r.name : r.id + " " + r.name;
const meta = (r) =>
  [r.size ? r.size + " 人" : r.approve ? "容量未标明" : "", r.equipment]
    .filter(Boolean)
    .join(" · ");
const open = () => (lab ? 8.5 : 8),
  close = () => (lab ? 21.5 : 22);
// Vary the sample day without shifting all-day closures or unknown states.
function agenda(r) {
  const offset = [0, 0.5, -0.5, 0.25][s.day % 4];
  const list = r.events.map(([a, b, type = "busy"]) =>
    type === "unknown" || type === "closed"
      ? [a, b, type]
      : [Math.max(open(), a + offset), Math.min(close(), b + offset), type],
  );
  if (lab) (list.unshift([8, 8.5, "closed"]), list.push([21.5, 22, "closed"]));
  return list;
}
function overlap(r, a = s.start, b = s.end) {
  return agenda(r).find(([start, end]) => a < end && b > start);
}
function nextFree(r) {
  const length = s.end - s.start;
  for (let t = s.start + 0.25; t + length <= close(); t += 0.25)
    if (!overlap(r, t, t + length)) return t;
}
function paintDates() {
  const d = day(s.day);
  $("month").textContent = `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
  $("prev").disabled = s.day < 7;
  $("days").innerHTML = Array.from({ length: 7 }, (_, i) => {
    const n = s.day - (s.day % 7) + i,
      dt = day(n);
    return `<button data-day="${n}" aria-pressed="${n === s.day}" aria-label="${dt.getMonth() + 1}月${dt.getDate()}日 ${weekday(dt)}"><span>${weekday(dt)}</span><b>${dt.getDate() === 1 ? dt.getMonth() + 1 + "/1" : number(dt.getDate())}</b></button>`;
  }).join("");
}
function filterList() {
  const q = $("query").value.toLowerCase().trim();
  const starred = $("stars").getAttribute("aria-pressed") === "true";
  const entries = all().filter(
    (r) =>
      !r.group &&
      (!starred || stars.has(r.id)) &&
      (lab ||
        ((r.size || 0) >= +$("capacity").value &&
          (r.equipment || "").includes($("device").value))) &&
      [title(r), r.id, r.parent ? resource(r.parent).name : meta(r)]
        .join(" ")
        .toLowerCase()
        .includes(q),
  );
  $("count").textContent = entries.filter((r) => !overlap(r)).length;
  const rows = entries.filter((r) => !$("free").checked || !overlap(r));
  return all().filter((r) =>
    r.group
      ? rows.some((item) => item.parent === r.id)
      : rows.includes(r) && (!r.parent || expanded.has(r.parent)),
  );
}

const geometry = (a, b) =>
  `left:${((a - 8) * 100) / 14}%;width:${((b - a) * 100) / 14}%`;
function block(a, b, type) {
  const text = type === "selected" ? range(a, b) : labels[type];
  return `<span class="block ${type}" style="${geometry(a, b)}" title="${labels[type]} ${range(a, b)}"><span>${text}</span></span>`;
}
function entry(r, list) {
  if (r.group) {
    const children = labs.filter((child) => child.parent === r.id);
    const shown = list.some((child) => child.parent === r.id);
    return `<button class="group row" data-group="${r.id}" aria-expanded="${shown}"><span>${icon(shown ? "down" : "forward")}<b>${r.id}</b> ${r.name}</span><small>${children.filter((c) => !overlap(c)).length} / ${children.length} 个工位空闲</small></button>`;
  }
  const active = s.id === r.id;
  const hit = overlap(r);
  const status = hit ? hit[2] : active ? "selected" : "free";
  const description = hit && status === "busy" ? "占用" : labels[status];
  const starred = stars.has(r.id);
  const info = lab
    ? r.parent
      ? `${r.parent} · ${resource(r.parent).name}`
      : r.name
    : meta(r);
  const pieces = agenda(r)
    .map((event) => block(...event))
    .join("");
  return `<div class="row resource ${active ? "active" : ""} ${r.parent ? "child" : ""}">
    <div class="identity">
      <button class="star square" aria-label="收藏 ${r.id}" aria-pressed="${starred}" data-star="${r.id}">${icon("star")}</button>
      <button class="name" data-id="${r.id}" aria-label="选择 ${title(r)}，${description}${r.approve ? "，需审批" : ""}" aria-pressed="${active}">
        <span><strong>${lab ? (r.parent ? r.name : r.id) : r.id + " " + r.name}</strong>${r.approve ? "<em>需审批</em>" : ""}</span>
        <small title="${info}">${info}</small>
      </button>
    </div>
    <div class="track" data-track="${r.id}" aria-label="${title(r)} ${range(s.start, s.end)} ${description}">
      <div class="window ${hit ? "occupied" : ""}" style="${geometry(s.start, s.end)}">${!active && !hit ? icon("check") + "<span>空闲</span>" : ""}</div>
      ${pieces}${active && !hit ? block(s.start, s.end, "selected") : ""}
    </div>
    <button class="mobile ${status}" data-id="${r.id}">${description}${icon("forward")}</button>
  </div>`;
}
function paintRows() {
  const list = filterList();
  $("hiddenSelection").hidden = list.includes(selected());
  const hours = Array.from(
    { length: 15 },
    (_, n) => `<b style="left:${(100 * n) / 14}%">${number(n + 8)}</b>`,
  ).join("");
  $("axis").innerHTML =
    `<div class="identity">${lab ? "实验室 / 工位" : "会议室"} <span>${range(s.start, s.end)}</span></div><div class="hours">${hours}<div style="${geometry(s.start, s.end)}"></div></div>`;
  $("rows").innerHTML = list.length
    ? list.map((r) => entry(r, list)).join("")
    : `<div class="empty">没有符合条件的${lab ? "实验室或工位" : "会议室"}<button class="link" id="clear">清空筛选</button></div>`;
  $("expand").innerHTML =
    icon("expand") +
    (expanded.size === labs.filter((r) => r.group).length
      ? "收起全部"
      : "展开全部");
  $("key").innerHTML = [
    "selected",
    "busy",
    "own",
    ...(lab ? ["invited"] : []),
    "pending",
    "closed",
  ]
    .map((type) => `<span><i class="${type}"></i>${labels[type]}</span>`)
    .join("");
}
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
function updateInfo() {
  const r = selected();
  $("summary").innerHTML =
    `<div><span>${lab ? "实验室预约" : "会议室预约"}</span><h2>${r.parent || r.id}${r.approve ? "<em>需审批</em>" : ""}</h2><strong>${r.name}</strong>${lab ? "" : `<small>${meta(r)}</small>`}</div>${art()}`;
  $("selectedTime").textContent = range(s.start, s.end);
  $("date").innerHTML =
    `${icon("calendar")}<b>${date()}</b><span>${duration(s.end - s.start)}</span>`;
  const times = (begin, finish) =>
    Array.from(
      { length: Math.round((finish - begin) * 4) + 1 },
      (_, n) => begin + n / 4,
    )
      .map((time) => `<option value="${time}">${clock(time)}</option>`)
      .join("");
  $("start").innerHTML = times(open(), close() - 0.25);
  $("end").innerHTML = times(s.start + 0.25, close());
  $("start").value = s.start;
  $("end").value = s.end;
  $("quick").innerHTML = [0.5, 1, 1.5, 2]
    .map(
      (t) =>
        `<button data-length="${t}" ${s.start + t > close() ? "disabled" : ""} aria-pressed="${s.start + t === s.end}">${t < 1 ? "30 分钟" : t + " 小时"}</button>`,
    )
    .join("");
  $("roomFields").hidden = lab;
  $("labFields").hidden = !lab;
  $("labFields").innerHTML =
    `<h3>核对实验资源</h3><dl><dt>实验室</dt><dd>${r.parent ? title(resource(r.parent)) : title(r)}</dd><dt>预约对象</dt><dd>${r.parent ? r.name : "实验室"}</dd><dt>开放时间</dt><dd>08:30–21:30</dd></dl>`;
  $("notice").innerHTML = lab
    ? `${icon("info")}工位为示例。培训资格和预约要求请在学院原站核对。`
    : `${icon("code")}入室请使用交我办「思源码」`;
  $("float").innerHTML =
    `${r.parent || r.id}　${range(s.start, s.end)}<span>预约详情 ${icon("right")}</span>`;
  paintPeople();
}

function paintPeople() {
  const r = selected(),
    n = chosen.size + 1,
    over = !lab && r.size && n > r.size;
  $("occupancy").textContent = r.size ? `${n} / ${r.size} 人` : `${n} 人`;
  $("chips").innerHTML =
    `<span>${icon("users")}我</span>` +
    [...chosen]
      .map(
        (i) =>
          `<button data-person="${i}" aria-label="移除 ${people[i][0]}">${personName(i)} ${icon("close")}</button>`,
      )
      .join("");
  if (!$("picker").hidden) paintMatches();
  const hit = overlap(r);
  const next = hit && nextFree(r);
  const issue = hit
    ? `${range(hit[0], hit[1])} ${labels[hit[2]]}。${next ? `<button class="link" data-slot="${next}">改到 ${range(next, next + s.end - s.start)}</button>` : "请换房或调整时间。"}`
    : over
      ? `已选 ${n} 人，超过容量 ${r.size} 人。请换房或移除参与人。`
      : "";
  $("conflict").hidden = !issue;
  $("conflict").innerHTML = issue;
  $("review").disabled = !!issue;
  $("review").innerHTML =
    `${lab ? "核对时段" : r.approve ? "核对审批申请" : "核对预约"} ${icon("right")}`;
}
function personName(i) {
  const [name, account] = people[i];
  return people.filter((p) => p[0] === name).length > 1
    ? `${name} · ${account}`
    : name;
}
function paintMatches() {
  const q = $("person").value.toLowerCase().trim();
  const matches = people
    .map(([name, account, no], i) =>
      [name, account, no].some((v) => v.includes(q))
        ? `<button data-person="${i}" aria-pressed="${chosen.has(i)}">${name}<small>${account}</small>${icon(chosen.has(i) ? "check" : "plus")}</button>`
        : "",
    )
    .join("");
  $("matches").innerHTML =
    matches || "<small>未找到示例参与人，请换个关键词。</small>";
}
function togglePeople(show) {
  $("picker").hidden = !show;
  $("add").setAttribute("aria-expanded", String(show));
  $("add").innerHTML = show ? "完成" : icon("plus") + "添加";
  $("person").value = "";
  if (show) {
    paintMatches();
    $("person").focus();
  } else $("add").focus();
}
function render() {
  paintDates();
  paintRows();
  updateInfo();
}
function resetFilters() {
  $("query").value = "";
  $("capacity").value = 0;
  $("device").value = "";
  $("free").checked = false;
  $("stars").setAttribute("aria-pressed", "false");
}
function switchType(isLab) {
  lab = isLab;
  document.documentElement.toggleAttribute("data-lab", lab);
  s = lab ? drafts.lab : drafts.room;
  document
    .querySelectorAll("[data-site]")
    .forEach((el) =>
      el.setAttribute(
        "aria-pressed",
        String(el.dataset.site === (lab ? "lab" : "room")),
      ),
    );
  $("query").placeholder = lab ? "搜索实验室或工位" : "搜索房号或名称";
  $("size").hidden = $("gear").hidden = lab;
  $("expand").hidden = !lab;
  resetFilters();
  render();
}
function changeTime(begin, finish, clipped = false) {
  s.start = begin;
  s.end = finish;
  if (overlap(selected())) $("free").checked = false;
  paintRows();
  updateInfo();
  if (clipped && !overlap(selected())) {
    $("conflict").hidden = false;
    $("conflict").textContent =
      "已到开放时间上限，时长调整为 " +
      duration(finish - begin) +
      "。请核对结束时间。";
  }
}
function choose(id) {
  s.id = id;
  paintRows();
  updateInfo();
  if (narrow.matches) openDetail();
}
function dialog(title, html, action = "返回调整") {
  $("heading").textContent = title;
  $("body").innerHTML = html;
  $("done").textContent = action;
  document.querySelector("dialog").showModal();
}
$("about").onclick = () =>
  dialog(
    "预约助手 · 设计说明",
    `
  <p>这是离线原型，今天固定为 2026 年 12 月 27 日。所有排期和人员都是示例，刷新后重置。</p>
  <h3>先找整段空闲，再换房间</h3><p>试着找一间 12:45–15:15 能用的讨论室。浅色竖带显示所有房间在这段时间的状态。点房名换房，单击时间轴换开始时间，横拖可自定时长。窄屏点房间后在详情调时间。</p>
  <h3>边看时间表，边补全预约</h3><p>在表单里搜索和增删参与人。试试同名的「林夏」。遇到冲突时可换到下一段连续空闲，需审批和待审批分别提示。</p>
  <h3>保留各自的预约规则</h3><p>切换到实验室，展开 310A 选择工位。正式拓展建议保留原站菜单和返回原版入口，最终由你在学院系统核对并提交。</p>`,
    "继续体验",
  );
$("review").onclick = () => {
  const r = selected();
  if (!lab && !$("topic").value.trim()) {
    $("topic").setCustomValidity("请填写会议主题");
    $("topic").reportValidity();
    return;
  }
  const fields = [
    ["预约资源", title(r)],
    ["预约日期", `${day(s.day).getFullYear()} 年 ${date()}`],
    ["时段", `${range(s.start, s.end)} · ${duration(s.end - s.start)}`],
    ...(lab
      ? [["所属实验室", r.parent ? title(resource(r.parent)) : title(r)]]
      : [
          ["会议主题", $("topic").value.trim()],
          ["参与人员", ["我", ...[...chosen].map(personName)].join("、")],
          ["重复类型", $("repeat").textContent],
          ["备注", document.querySelector("textarea").value.trim()],
        ]),
  ];
  dialog(
    "核对预约",
    `<dl>${fields
      .filter(([, v]) => v)
      .map(([k, v]) => `<dt>${k}</dt><dd>${safe(v)}</dd>`)
      .join("")}</dl>
    <p>${lab ? "培训要求与实验室权限请在学院系统核实。" : (r.approve ? "该会议室需要审批。" : "") + ($("weekly").checked ? "仅预览本次时段，后续日期需逐次核实。" : "") + "入室请使用交我办「思源码」。"}</p>
    <p class="message">演示到此结束。没有向学院系统发送任何信息，也没有占用房间。</p>`,
  );
};
$("topic").oninput = () => $("topic").setCustomValidity("");
$("done").onclick = $("close").onclick = () =>
  document.querySelector("dialog").close();
const narrow = matchMedia("(max-width: 880px)");
function openDetail() {
  document.body.classList.add("show");
  document.querySelector("header").inert =
    document.querySelector(".week").inert =
    document.querySelector(".workspace > section").inert =
    $("float").inert =
      true;
  $("dismiss").focus();
}
function hideDetail() {
  document.body.classList.remove("show");
  document.querySelector("header").inert =
    document.querySelector(".week").inert =
    document.querySelector(".workspace > section").inert =
    $("float").inert =
      false;
  if (narrow.matches && document.activeElement === $("dismiss"))
    $("float").focus();
}
narrow.onchange = () => {
  if (document.body.classList.contains("show")) hideDetail();
};
$("float").onclick = openDetail;
$("dismiss").onclick = hideDetail;
document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog").open) return;
  if (e.key === "Escape") {
    if (!lab && !$("picker").hidden) togglePeople(false);
    else if (narrow.matches && document.body.classList.contains("show"))
      hideDetail();
  }
  if (e.key === "Enter" && e.target === $("person") && !e.isComposing) {
    e.preventDefault();
    $("matches").querySelector("button")?.click();
    $("person").focus();
  }
});
document.addEventListener("click", (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  const d = button.dataset;
  if (d.site) switchType(d.site === "lab");
  if (d.day) {
    s.day = +d.day;
    render();
  }
  if (d.id) choose(d.id);
  if (d.length) changeTime(s.start, s.start + Number(d.length));
  if (d.slot) changeTime(+d.slot, +d.slot + s.end - s.start);
  if (d.star) {
    if (stars.has(d.star)) stars.delete(d.star);
    else stars.add(d.star);
    paintRows();
  }
  if (d.group) {
    const now = button.getAttribute("aria-expanded") === "true";
    if (now) expanded.delete(d.group);
    else expanded.add(d.group);
    paintRows();
  }
  if (d.person) {
    const i = +d.person;
    if (chosen.has(i)) chosen.delete(i);
    else chosen.add(i);
    paintPeople();
    if (!$("picker").hidden && e.detail) $("person").focus();
  }
  if (button.id === "clear" || button.id === "reveal") {
    resetFilters();
    if (selected().parent) expanded.add(selected().parent);
    paintRows();
    if (button.id === "reveal") {
      if (narrow.matches) hideDetail();
      document
        .querySelector(".resource.active")
        .scrollIntoView({ block: "center" });
    }
  }
  if (
    !button.isConnected &&
    !e.detail &&
    !document.body.classList.contains("show")
  ) {
    const key = Object.keys(d)[0];
    if (key)
      document
        .querySelector(`[data-${key}="${d[key]}"]`)
        ?.focus({ preventScroll: true });
  }
});
$("today").onclick = () => {
  s.day = 0;
  render();
};
$("prev").onclick = () => {
  s.day -= 7;
  render();
};
$("next").onclick = () => {
  s.day += 7;
  render();
};
$("stars").onclick = () => {
  $("stars").setAttribute(
    "aria-pressed",
    String($("stars").getAttribute("aria-pressed") !== "true"),
  );
  filterChanged();
};
$("expand").onclick = () => {
  const groups = labs.filter((r) => r.group);
  if (expanded.size === groups.length) expanded.clear();
  else groups.forEach((r) => expanded.add(r.id));
  paintRows();
};
function filterChanged() {
  if (
    lab &&
    ($("query").value ||
      $("free").checked ||
      $("stars").getAttribute("aria-pressed") === "true")
  )
    labs.filter((r) => r.group).forEach((r) => expanded.add(r.id));
  paintRows();
}
for (const key of ["capacity", "device", "free", "query"])
  $(key).oninput = filterChanged;
$("start").onchange = () => {
  const start = +$("start").value;
  changeTime(
    start,
    Math.min(close(), start + s.end - s.start),
    start + s.end - s.start > close(),
  );
};
$("end").onchange = () => changeTime(s.start, +$("end").value);
$("weekly").onchange = () =>
  ($("repeat").textContent = $("weekly").checked ? "每周固定会议" : "单次会议");
$("add").onclick = () => togglePeople($("picker").hidden);
$("person").oninput = paintMatches;
$("color").onclick = () => {
  const blue = document.documentElement.toggleAttribute("data-blue");
  $("color").title = blue ? "切换到湖水" : "切换到学院蓝";
};
$("theme").onclick = () => {
  const dark = document.documentElement.toggleAttribute("data-dark");
  $("theme").innerHTML = icon(dark ? "sun" : "moon");
  $("theme").title = dark ? "切换到浅色" : "切换到深色";
};

let drag;
function pointerTime(x, rect) {
  return Math.max(
    open(),
    Math.min(close(), 8 + Math.round(((x - rect.left) / rect.width) * 56) / 4),
  );
}
function pointerRange(e, track) {
  const rect = track.getBoundingClientRect();
  const pos = pointerTime(e.clientX, rect);
  if (drag?.edge === "left") return [Math.min(pos, s.end - 0.25), s.end];
  if (drag?.edge === "right") return [s.start, Math.max(pos, s.start + 0.25)];
  if (drag && pos !== drag.start)
    return [Math.min(pos, drag.start), Math.max(pos, drag.start)];
  const length = s.end - s.start;
  const a = Math.min(pos, close() - 0.25);
  return [a, Math.min(close(), a + length)];
}
function handleAt(track, x) {
  const rect = track.querySelector(".selected")?.getBoundingClientRect();
  if (!rect) return;
  const tolerance = Math.min(10, rect.width / 2);
  if (Math.abs(x - rect.left) < tolerance) return "left";
  if (Math.abs(x - rect.right) < tolerance) return "right";
}
function hover(e) {
  const track = drag?.track || e.target.closest(".track");
  const bubble = $("bubble");
  if (!track || narrow.matches) {
    bubble.hidden = true;
    return;
  }
  const edge = drag?.edge || handleAt(track, e.clientX);
  track.style.cursor = edge ? "ew-resize" : "crosshair";
  const [a, b] = edge && !drag ? [s.start, s.end] : pointerRange(e, track);
  const hit = overlap(resource(track.dataset.track), a, b);
  const preview =
    track.querySelector(".preview") || document.createElement("span");
  preview.className = "preview" + (hit ? " invalid" : "");
  preview.style.cssText = geometry(a, b);
  if (!preview.isConnected) track.append(preview);
  bubble.hidden = false;
  bubble.textContent = `${range(a, b)} · ${hit ? `${range(hit[0], hit[1])} ${labels[hit[2]]}` : duration(b - a)}`;
  bubble.style.left = `${Math.max(8, Math.min(e.clientX - bubble.offsetWidth / 2, innerWidth - bubble.offsetWidth - 8))}px`;
  bubble.style.top = `${track.getBoundingClientRect().top - 26}px`;
}
function clearPointer() {
  drag = null;
  $("bubble").hidden = true;
  document.querySelectorAll(".preview").forEach((el) => el.remove());
}
$("rows").onpointerdown = (e) => {
  const track = e.target.closest(".track");
  if (!track || e.button !== 0 || !e.isPrimary) return;
  drag = {
    track,
    edge: handleAt(track, e.clientX),
    start: pointerTime(e.clientX, track.getBoundingClientRect()),
  };
  track.setPointerCapture(e.pointerId);
  hover(e);
};
$("rows").onpointermove = hover;
$("rows").onpointerout = (e) => {
  if (
    !drag &&
    e.target.closest(".track") !== e.relatedTarget?.closest?.(".track")
  )
    clearPointer();
};
$("rows").onpointercancel = clearPointer;
$("rows").onpointerup = (e) => {
  if (!drag) return;
  const [a, b] = pointerRange(e, drag.track);
  s.id = drag.track.dataset.track;
  const clipped =
    !drag.edge &&
    pointerTime(e.clientX, drag.track.getBoundingClientRect()) === drag.start &&
    b - a < s.end - s.start;
  clearPointer();
  changeTime(a, b, clipped);
};
switchType(lab);
