function courseDashboard({ el, host, say, icon, esc, signal, en }) {
  const $ = (s) => el.querySelector(s);
  const user = String(window.ENV.current_user_id);
  const storageKey = "gesus:dashboard:" + user;
  let local = {};
  try {
    local = JSON.parse(localStorage.getItem(storageKey) || "{}") || {};
  } catch {}
  let pins = Array.isArray(local.pins)
      ? local.pins.filter((id) => typeof id === "string")
      : [],
    notes = Array.isArray(local.notes)
      ? local.notes
          .filter(
            (n) =>
              typeof n?.title === "string" && /^\d{4}-\d\d-\d\d$/.test(n.day),
          )
          .slice(0, 200)
      : [],
    hide = !!local.hide,
    original = !!local.original;
  const save = () => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ pins, notes, hide, original }),
      );
    } catch {
      $(".notice").textContent = say(
        "站点存储不可用，更改仅在当前页有效。",
        "Site storage unavailable. Changes only last on this page.",
      );
    }
  };
  const day = 86400000;
  const date = (ms) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
  const start = Date.parse(date(Date.now()) + "T00:00:00+08:00");
  const monday =
    start - ((new Date(start + 8 * 3600000).getUTCDay() + 6) % 7) * day;
  const fmt = (ms, time = false) =>
    new Date(ms).toLocaleString(en ? "en-US" : "zh-CN", {
      month: "short",
      day: "numeric",
      timeZone: "Asia/Shanghai",
      ...(time ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
    });
  let week = monday,
    courses = [],
    tasks = [],
    feedback = [],
    pending = false,
    ready = false,
    failed = false,
    revision = 0,
    request,
    overview;
  const base = (id) => "/courses/" + id;
  const usableId = (id) => /^\d+$/.test(String(id));
  function link(raw, id) {
    try {
      const url = new URL(raw, location.origin);
      if (
        url.origin === location.origin &&
        !url.username &&
        !url.password &&
        /^\/courses\/\d+\//.test(url.pathname)
      )
        return esc(url.href);
    } catch {}
    return usableId(id) ? base(id) : "/calendar";
  }
  const button = (name, label, attr = "") =>
    `<button type="button" title="${label}" aria-label="${label}" ${attr}>${icon(name)}</button>`;
  const bars = say("课程总览", "Courses");
  el.innerHTML = `<div class="board">
    <header><h2>${icon("book")}${bars}</h2>
    <label class="search">${icon("search")}<input type="search" placeholder="${say("查找课程", "Search courses")}" aria-label="${say("查找课程", "Search courses")}"></label>
    <button class="privacy"></button>${button("refresh", say("刷新", "Refresh"), 'class="refresh"')}<button class="original"></button></header>
    <div class="notice" role="status"></div>
    <div class="layout"><div class="grid"></div>
    <aside><div class="week"><h3>${say("每周计划", "Weekly plan")}</h3>${button("left", say("上周", "Previous week"), 'class="prev"')}<button class="today">${say("本周", "Today")}</button>${button("right", say("下周", "Next week"), 'class="next"')}</div>
    <div class="summary"></div><div class="tasks"></div>
    <form hidden><input name="title" aria-label="${say("待办名称", "Task name")}" maxlength="100" required placeholder="${say("添加本机待办", "New local task")}"><input type="date" name="day" aria-label="${say("日期", "Date")}" required><button type="submit">${say("添加", "Add")}</button><small>${say("只保存在本机 Canvas 站点数据中。", "Stored in local Canvas site data only.")}</small></form>
    <button class="add">${icon("plus")}${say("添加待办", "Add task")}</button>
    <div class="feedback"></div></aside></div>
    </div>`;
  // Canvas owns the original dashboard nodes and their inline styles.
  const regions = new Map();
  function restore() {
    for (const [node, style] of regions)
      node.style.setProperty("display", ...style);
    regions.clear();
  }
  signal.addEventListener(
    "abort",
    () => {
      request?.abort();
      overview?.abort();
      restore();
    },
    { once: true },
  );
  function mode() {
    $(".layout").hidden = original || !ready;
    $(".search").hidden = $(".privacy").hidden = original || !ready;
    $(".refresh").hidden = original;
    $(".original").textContent = original
      ? say("打开课程总览", "Show courses")
      : say("原版 Canvas", "Original Canvas");
    $(".privacy").textContent = hide
      ? say("显示成绩", "Show grades")
      : say("隐藏成绩", "Hide grades");
    if (original || !ready) {
      restore();
      if (original) $(".notice").textContent = "";
    } else {
      for (const node of document.querySelectorAll(
        "#dashboard,#dashboard_page,#DashboardCard_Container,#dashboard_header_container,.ic-Dashboard",
      )) {
        if (!node.contains(host) && !regions.has(node)) {
          regions.set(node, [
            node.style.getPropertyValue("display"),
            node.style.getPropertyPriority("display"),
          ]);
          node.style.setProperty("display", "none", "important");
        }
      }
    }
  }
  async function list(path, abort, recent = false) {
    let rows = [];
    for (let n = 0; path && n < 4; n++) {
      const url = new URL(path, location.origin);
      if (
        url.origin !== location.origin ||
        url.username ||
        url.password ||
        !url.pathname.startsWith("/api/v1/")
      )
        throw Error();
      const r = await fetch(url, {
        credentials: "same-origin",
        redirect: "error",
        headers: { Accept: "application/json" },
        signal: AbortSignal.any([abort, AbortSignal.timeout(10000)]),
      });
      if (!r.ok) throw Error();
      const page = JSON.parse((await r.text()).replace(/^while\(1\);/, ""));
      if (!Array.isArray(page)) throw Error();
      rows = rows.concat(page);
      if (recent) return rows;
      path = r.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    }
    if (path) throw Error();
    return rows;
  }
  const name = (id) =>
    courses.find((c) => String(c.id) === String(id))?.course_code || "Canvas";
  const item = (t) => {
    const row = t.plannable,
      sub = t.submissions || {};
    if (
      !row ||
      !["assignment", "discussion_topic", "quiz", "planner_note"].includes(
        t.plannable_type,
      )
    )
      return [];
    const when = Date.parse(t.plannable_date || row.due_at || row.todo_date);
    if (!(when >= week && when < week + 7 * day)) return [];
    return [
      {
        title: row.title || row.name || name(t.course_id),
        id: t.course_id,
        when,
        url: link(t.html_url, t.course_id),
        done: !!(
          sub.submitted ||
          sub.graded ||
          sub.excused ||
          sub.needs_grading ||
          t.planner_override?.marked_complete
        ),
      },
    ];
  };
  function cards() {
    const search = $(".search input").value.trim().toLowerCase();
    const filtered = courses.filter((c) =>
      (c.name + " " + c.course_code).toLowerCase().includes(search),
    );
    const pinned = (c) => pins.includes(String(c.id));
    $(".grid").innerHTML =
      filtered
        .sort((a, b) => Number(pinned(b)) - Number(pinned(a)))
        .map((c) => {
          const id = String(c.id),
            url = base(id),
            enrollment = c.enrollments?.find?.((row) =>
              ["student", "StudentEnrollment"].includes(row?.type),
            );
          const score =
            enrollment?.computed_current_score ??
            enrollment?.grades?.current_score;
          const grade =
            enrollment?.computed_current_grade ??
            enrollment?.grades?.current_grade;
          const result = [
            score != null && score !== "" && Number.isFinite(+score)
              ? Number((+score).toFixed(2)) + "%"
              : "",
            grade,
          ]
            .filter(Boolean)
            .join(" · ");
          const due = tasks.find((t) => !t.done && String(t.id) === id);
          const title = esc(c.name || c.course_code || id);
          const actions = [
            ["news", "announcements", say("公告", "Announcements")],
            ["tasks", "assignments", say("作业", "Assignments")],
            ["grade", "grades", say("成绩与等级线", "Grades & scale")],
            ["files", "files", say("文件", "Files")],
          ];
          return `<article data-tint="${courses.indexOf(c) % 6}">
        <div class="cover"><a class="cover-open" href="${url}" aria-label="${title}"></a>
        ${!hide && result && !c.hide_final_grades ? `<a class="result" href="${url}/grades" title="${say("成绩与等级线", "Grades & scale")}"><b>${esc(result)}</b></a>` : ""}
        ${button("pin", pinned(c) ? say("取消置顶", "Unpin") : say("置顶课程", "Pin course"), `data-pin="${id}" aria-pressed="${pinned(c)}"`)}</div>
        <a class="name" href="${url}"><small>${esc(c.course_code || id)}</small><strong title="${title}">${title}</strong></a>
        <nav aria-label="${title}">${actions.map(([ico, to, label]) => `<a href="${url}/${to}" title="${label}" aria-label="${label}">${icon(ico)}</a>`).join("")}</nav>
        ${due ? `<a class="due" href="${due.url}" title="${esc(due.title)}"><time>${fmt(due.when)}</time><span>${esc(due.title)}</span></a>` : `<span class="due">${pending ? "…" : failed ? say("计划暂不可用", "Plan unavailable") : week === monday ? say("本周暂无待交作业", "No work due this week") : say("该周暂无待交作业", "No work due that week")}</span>`}
        </article>`;
        })
        .join("") ||
      `<p class="empty">${say("没有匹配的课程", "No courses found")}</p>`;
  }
  function schedule() {
    const plan = [
      ...tasks,
      ...notes.flatMap((n, index) => {
        const when = Date.parse(n.day + "T00:00:00+08:00");
        return when >= week && when < week + 7 * day
          ? [{ ...n, index, when }]
          : [];
      }),
    ].sort((a, b) => a.when - b.when);
    const done = plan.filter((t) => t.done).length;
    const progress = plan.length ? Math.round((done * 100) / plan.length) : 0;
    $(".summary").innerHTML =
      `<div class="ring" style="--value:${progress}%">${plan.length ? progress + "%" : "—"}</div><div><b>${fmt(week)} – ${fmt(week + 6 * day)}</b><small>${pending ? say("读取中…", "Loading…") : failed ? say("仅显示本机任务", "Local tasks only") : say(`已完成 ${done} / ${plan.length}`, `${done} / ${plan.length} completed`)}</small></div>`;
    $(".tasks").innerHTML =
      plan
        .map((t) => {
          const body = `<span><b>${esc(t.title)}</b><small>${t.url ? esc(name(t.id)) + " · " : ""}${fmt(t.when, !!t.url)}</small></span>`;
          return `<div class="task ${t.done ? "done" : ""}">${t.url ? `<a href="${t.url}"><i>${t.done ? "✓" : ""}</i>${body}</a>` : `<label><input type="checkbox" data-note="${t.index}" ${t.done ? "checked" : ""}>${body}</label>${button("close", say("删除", "Delete"), `data-delete="${t.index}"`)}`}</div>`;
        })
        .join("") ||
      `<p class="empty">${pending ? "…" : failed ? say("无法读取计划，请刷新。", "Plan unavailable. Try again.") : say("这周还没有任务", "No tasks this week")}</p>`;
    recentFeedback();
  }
  function recentFeedback() {
    $(".feedback").innerHTML =
      !hide && feedback?.length
        ? `<h3>${say("最近反馈", "Recent feedback")}</h3>` +
          feedback
            .slice(0, 4)
            .map(
              (f) =>
                `<a href="${link(f.html_url || f.assignment?.html_url, f.course_id)}"><span>${esc(f.assignment?.name || name(f.course_id))}</span><b>${esc(f.grade ?? f.score ?? "—")}</b></a>`,
            )
            .join("")
        : "";
  }
  function load(full) {
    request?.abort();
    request = new AbortController();
    const stamp = ++revision;
    const current = () =>
      !signal.aborted && String(window.ENV?.current_user_id) === user;
    pending = true;
    tasks = [];
    failed = false;
    const render = () => {
      $(".refresh").disabled = pending;
      $(".notice").textContent = !ready
        ? say("正在读取 Canvas…", "Loading Canvas…")
        : failed
          ? say(
              "每周计划不可用，请稍后刷新。",
              "Weekly plan unavailable. Retry later.",
            )
          : "";
      mode();
      cards();
      schedule();
    };
    render();
    if (full) {
      overview?.abort();
      overview = new AbortController();
      const { signal: scope } = overview;
      void list(
        "/api/v1/users/self/graded_submissions?per_page=20&include[]=assignment",
        scope,
        true,
      )
        .catch(() => [])
        .then((rows) => {
          if (!current() || scope.aborted) return;
          feedback = rows;
          recentFeedback();
        });
      void list(
        "/api/v1/courses?enrollment_state=active&include[]=total_scores&per_page=100",
        scope,
      )
        .catch(() => null)
        .then((data) => {
          if (!current() || scope.aborted) return;
          courses = data?.filter((c) => usableId(c?.id)) || [];
          ready = courses.length > 0;
          if (ready) render();
          else {
            request.abort();
            pending = false;
            $(".refresh").disabled = false;
            $(".notice").textContent = !data
              ? say(
                  "无法读取课程，请检查登录状态或刷新。",
                  "Courses unavailable. Check your sign-in or refresh.",
                )
              : say("未找到进行中的课程。", "No active courses.");
            mode();
          }
        });
    }
    void list(
      `/api/v1/planner/items?per_page=100&start_date=${date(week)}&end_date=${date(week + 7 * day)}`,
      request.signal,
    )
      .catch(() => null)
      .then((plan) => {
        if (stamp !== revision || !current() || request.signal.aborted) return;
        pending = false;
        failed = !plan;
        tasks = (plan || []).flatMap(item).sort((a, b) => a.when - b.when);
        if (ready) render();
      });
  }
  $(".original").onclick = () => {
    original = !original;
    save();
    mode();
    if (!original && !ready) load(true);
  };
  $(".privacy").onclick = () => {
    hide = !hide;
    save();
    mode();
    cards();
    schedule();
  };
  $(".refresh").onclick = () => load(true);
  $(".search input").oninput = cards;
  $(".grid").onclick = (e) => {
    const id = e.target.closest("[data-pin]")?.dataset.pin;
    if (id) {
      pins = pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id];
      save();
      cards();
      $(`[data-pin="${id}"]`)?.focus({ preventScroll: true });
    }
  };
  for (const [selector, delta] of [
    [".prev", -1],
    [".today", 0],
    [".next", 1],
  ])
    $(selector).onclick = () => {
      week = delta ? week + delta * 7 * day : monday;
      $("form").hidden = true;
      load(false);
    };
  $(".add").onclick = () => {
    const form = $("form");
    form.hidden = !form.hidden;
    form.elements.day.value = date(week === monday ? start : week);
    form.elements.title.focus();
  };
  $("form").onsubmit = (e) => {
    e.preventDefault();
    const form = e.target,
      title = form.elements.title.value.trim(),
      when = form.elements.day.value;
    if (!title || !when) return;
    if (notes.length >= 200) {
      $(".notice").textContent = say(
        "已达 200 项，请删除旧待办。",
        "Remove old tasks to add more (200 maximum).",
      );
      return;
    }
    notes.push({ title, day: when, done: false });
    save();
    form.hidden = true;
    form.reset();
    const target = Date.parse(when + "T00:00:00+08:00");
    if (target < week || target >= week + 7 * day) {
      week = monday + Math.floor((target - monday) / (7 * day)) * 7 * day;
      load(false);
    } else schedule();
  };
  $(".tasks").onchange = (e) => {
    const index = e.target.dataset.note;
    if (index != null) {
      notes[index].done = e.target.checked;
      save();
      schedule();
      $(`[data-note="${index}"]`)?.focus({ preventScroll: true });
    }
  };
  $(".tasks").onclick = (e) => {
    const index = e.target.closest("[data-delete]")?.dataset.delete;
    if (index != null) {
      notes.splice(+index, 1);
      save();
      schedule();
    }
  };
  if (original) mode();
  else load(true);
}
