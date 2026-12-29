function courseDashboard({
  el,
  cover,
  plan,
  courseId,
  design,
  watch,
  say,
  icon,
  esc,
  signal,
  en,
}) {
  const $ = (s) => el?.querySelector(s) || plan.el.querySelector(s);
  const user = String(window.ENV.current_user_id);
  const storageKey = "gesus:dashboard:" + user;
  const current = () =>
    !signal.aborted && String(window.ENV?.current_user_id) === user;
  const usableId = (id) => /^\d+$/.test(String(id));
  let pins = [],
    notes = [],
    hide = false,
    original = false,
    temporary = false;
  // Old dashboard notes had neither a course nor a stable key. They stay
  // global. Never reuse untrusted URLs or arbitrary fields from site storage.
  function read() {
    if (temporary) return;
    let data;
    try {
      data = JSON.parse(localStorage.getItem(storageKey) || "{}") || {};
    } catch {
      temporary = true;
      return;
    }
    pins = Array.isArray(data.pins)
      ? data.pins.filter(usableId).map(String)
      : [];
    const keys = new Set();
    notes = (Array.isArray(data.notes) ? data.notes.slice(0, 200) : []).flatMap(
      (n, i) => {
        if (
          typeof n?.title !== "string" ||
          !/^\d{4}-\d\d-\d\d$/.test(n.day) ||
          !Number.isFinite(Date.parse(n.day)) ||
          (n.courseId && !usableId(n.courseId))
        )
          return [];
        let key =
          typeof n.key === "string" && /^[\w-]{1,48}$/.test(n.key)
            ? n.key
            : "legacy-" + i;
        while (keys.has(key)) key += "-";
        keys.add(key);
        return [
          {
            key,
            title: n.title.slice(0, 100),
            day: n.day,
            done: !!n.done,
            courseId: n.courseId ? String(n.courseId) : null,
          },
        ];
      },
    );
    hide = !!data.hide;
    original = !!data.original;
  }
  read();
  function update(change, after) {
    // Serialize read-modify-write across tabs. A stale click cannot affect a
    // different note after another tab has removed or inserted an item.
    const commit = () => {
      if (!current()) return;
      read();
      if (change() === false) return;
      if (!temporary) {
        try {
          localStorage.setItem(
            storageKey,
            JSON.stringify({ pins, notes, hide, original }),
          );
        } catch {
          temporary = true;
        }
      }
      if (temporary)
        $(".storage").textContent = say(
          "站点存储不可用，更改仅在当前页有效。",
          "Site storage unavailable. Changes only last on this page.",
        );
      after?.();
    };
    if (navigator.locks) void navigator.locks.request(storageKey, commit);
    else commit();
  }
  const day = 86400000;
  const date = (ms) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
  const start = Date.parse(date(Date.now()) + "T00:00:00+08:00");
  const anchor = () =>
    design.week_start === "rolling"
      ? start
      : start -
        ((new Date(start + 8 * 3600000).getUTCDay() +
          (design.week_start === "sunday" ? 0 : 6)) %
          7) *
          day;
  let firstDay = anchor();
  const fmt = (ms, time = false) =>
    new Date(ms).toLocaleString(en ? "en-US" : "zh-CN", {
      month: "short",
      day: "numeric",
      timeZone: "Asia/Shanghai",
      ...(time ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
    });
  let week = firstDay,
    courses = [],
    tasks = [],
    broader = [],
    month = "",
    outerPending = false,
    outerFailed = false,
    feedback = [],
    pending = false,
    ready = !!courseId,
    failed = false,
    revision = 0,
    request,
    overview;
  const courseRead = {},
    weekRead = {},
    feedbackRead = {};
  const gradesHidden = () => hide || design.grades === "hidden";
  const base = (id) => "/courses/" + id;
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
  if (el)
    el.innerHTML = `<div class="board">
    <header><h2>${icon("book")}${bars}</h2>
    <div class="search">${icon("search")}<input type="search" placeholder="${say("查找课程", "Search courses")}" aria-label="${say("查找课程", "Search courses")}"><span class="matches" role="status"></span>${button("close", say("清除搜索", "Clear search"), 'class="clear-search" hidden')}</div>
    <button class="privacy"></button>${button("refresh", say("刷新", "Refresh"), 'class="refresh"')}<button class="original"></button></header>
    <div class="notice" role="status"></div>
    <small class="course-read" role="status"></small>
    <div class="placeholders" aria-hidden="true" hidden><i></i><i></i><i></i></div>
    <div class="layout"><div class="grid"></div></div>
    </div>`;
  const scopeLabel = courseId
    ? say("本课待办", "Course tasks")
    : say("全部待办", "All tasks");
  const canChoose = !courseId;
  const planner = `<aside aria-label="${scopeLabel}">
    <div class="week">${courseId ? button("refresh", say("刷新", "Refresh"), 'class="refresh"') : `<h3>${scopeLabel}</h3>`}
    ${button("left", say("上周", "Previous week"), 'class="prev"')}<button class="today">${say("本周", "Today")}</button>${button("right", say("下周", "Next week"), 'class="next"')}</div>
    ${courseId ? '<div class="notice" role="status"></div>' : ""}
    <div class="summary" aria-live="polite"></div>
    <div class="scope"></div>
    <small class="week-read" role="status"></small>
    <div class="filters" role="group" aria-label="${say("筛选待办", "Filter tasks")}"></div>
    <div class="tasks"></div>
    <form hidden><input name="title" aria-label="${say("待办名称", "Task name")}" maxlength="100" required placeholder="${say("添加本机待办", "New local task")}">
    ${canChoose ? `<select name="course" aria-label="${say("所属课程", "Course")}"></select>` : ""}
    <input type="date" min="1900-01-08" max="9999-12-24" name="day" aria-label="${say("日期", "Date")}" required><button type="submit">${say("添加", "Add")}</button><small>${say("只保存在本机 Canvas 站点数据中。", "Stored in local Canvas site data only.")}</small></form>
    <div class="storage" role="status"></div>
    <button class="add" aria-expanded="false">${icon("plus")}${say("添加待办", "Add task")}</button>
    <div class="feedback"></div><small class="feedback-read" role="status"></small></aside>`;
  plan.host.toggleAttribute("data-course", !!courseId);
  plan.el.innerHTML = courseId
    ? `<details class="course-plan"><summary>${icon("tasks")}${scopeLabel}<span class="upcoming"></span><span class="count"></span>${icon("down")}</summary>${planner}</details>`
    : planner;
  const nativeFeedback =
    "#right-side :is(#recent_feedback,.recent_feedback,.recent_feedback_list,.recent-feedback,#recent_feedback_list,[data-testid=recent-feedback])";
  const privacySheet = new CSSStyleSheet();
  document.adoptedStyleSheets.push(privacySheet);
  const duplicates = new Set();
  let sidebar;
  const observer = new MutationObserver(reconcile);
  signal.addEventListener("abort", () => observer.disconnect());
  function reconcile() {
    deduplicate();
    recentFeedback();
    status();
  }
  // Canvas can replace the entire sidebar after the dashboard mounts.
  function watchSidebar() {
    const next = document.querySelector("#right-side-wrapper,#right-side");
    if (next === sidebar) return;
    observer.disconnect();
    sidebar = next;
    if (sidebar)
      observer.observe(sidebar, {
        childList: true,
        subtree: true,
        characterData: true,
        attributeFilter: ["href"],
      });
    reconcile();
  }
  // Suppress exact, link-only repeats. Keep Canvas rows with extra dates,
  // status, text or actions, and restore all rows when switching views.
  function deduplicate() {
    if (!el) return;
    const links = new Map(
      Array.from(plan.el.querySelectorAll(".task a"), (a) => [
        a.href,
        a.querySelector("b").textContent.trim(),
      ]),
    );
    const matches = new Set();
    if (!plan.host.hidden && links.size)
      for (const row of document.querySelectorAll(
        "#right-side :is(.todo-list,#todo-list,.event-list,[data-testid=todo-list]) li",
      )) {
        const a = row.querySelector(":scope > a:only-child");
        if (
          a &&
          links.get(a.href) === row.textContent.trim() &&
          !row.querySelector("button,input,img,svg,[role=button],time")
        )
          matches.add(row);
      }
    for (const row of duplicates)
      if (!matches.has(row)) {
        row.removeAttribute("data-gesus-duplicate");
        duplicates.delete(row);
      }
    for (const row of matches) {
      row.setAttribute("data-gesus-duplicate", "");
      duplicates.add(row);
    }
  }
  signal.addEventListener(
    "abort",
    () => {
      request?.abort();
      overview?.abort();
      for (const row of duplicates) row.removeAttribute("data-gesus-duplicate");
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (s) => s !== privacySheet,
      );
    },
    { once: true },
  );
  function mode() {
    if (!el) return;
    plan.host.hidden = original || !ready;
    $(".placeholders").hidden = original || ready || !courseRead.loading;
    privacySheet.replaceSync(
      "#right-side li[data-gesus-duplicate]{display:none!important}" +
        (!original && gradesHidden()
          ? nativeFeedback + "{display:none!important}"
          : ""),
    );
    $(".layout").hidden = original || !ready;
    $(".search").hidden = original || !ready || !design.search;
    $(".privacy").hidden = original || !ready;
    $(".privacy").disabled = design.grades === "hidden";
    $(".privacy").setAttribute("aria-pressed", String(gradesHidden()));
    $(".course-read").hidden = original;
    $(".refresh").hidden = original;
    $(".original").textContent = original
      ? say("打开课程总览", "Show courses")
      : say("原版 Canvas", "Original Canvas");
    $(".privacy").textContent =
      design.grades === "hidden"
        ? say("已在设置中隐藏成绩", "Grades hidden in settings")
        : hide
          ? say("显示成绩", "Show grades")
          : say("隐藏成绩", "Hide grades");
    if (original || ready || !courseRead.loading) cover(ready && !original);
    if (original || !ready) deduplicate();
    if (original) $(".notice").textContent = "";
  }
  async function list(path, abort, recent = false, pages = 4) {
    let rows = [];
    for (let n = 0; path && n < pages; n++) {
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
        signal: abort,
      });
      if (!r.ok) throw new Error(String(r.status));
      const page = JSON.parse((await r.text()).replace(/^while\(1\);/, ""));
      if (!Array.isArray(page)) throw Error();
      rows = rows.concat(page);
      if (recent) return rows;
      path = r.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    }
    if (path) throw Error();
    return rows;
  }
  function status() {
    const display = (selector, read, label, note = "") => {
      const node = $(selector);
      if (!node) return;
      const age = read.at
        ? Math.max(0, Math.floor((Date.now() - read.at) / 60000))
        : 0;
      const stale = age >= 5;
      const state =
        read.error ||
        (!navigator.onLine
          ? say("离线，请联网后刷新", "Offline. Reconnect and refresh.")
          : read.loading
            ? say("读取中…", "Loading…")
            : stale
              ? say(
                  "数据可能已过期，请刷新",
                  "May be outdated. Refresh to check.",
                )
              : "");
      const stamp =
        read.at &&
        say(
          `上次成功 ${fmt(read.at, true)}`,
          `Last read ${fmt(read.at, true)}`,
        ) +
          " UTC+8 · " +
          (!age
            ? say("刚刚", "Just now")
            : say(`${age} 分钟前`, `${age}m ago`));
      const message =
        label && (read.at || state)
          ? [label, state, stamp, note].filter(Boolean).join(" · ")
          : "";
      node.classList.toggle(
        "warning",
        !!read.error || !navigator.onLine || stale,
      );
      if (node.textContent !== message) node.textContent = message;
    };
    display(
      ".course-read",
      courseRead,
      say("Canvas 课程", "Canvas courses"),
      ready && !gradesHidden() && el?.querySelector(".result")
        ? say(
            "当前成绩可能不含未评分项目",
            "Current grades may exclude ungraded work",
          )
        : "",
    );
    display(".week-read", weekRead, say("Canvas 计划", "Canvas planner"));
    display(
      ".feedback-read",
      feedbackRead,
      el && !gradesHidden() && !document.querySelector(nativeFeedback)
        ? say("Canvas 反馈", "Canvas feedback")
        : "",
    );
  }
  const clock = setInterval(status, 60000);
  signal.addEventListener("abort", () => clearInterval(clock));
  for (const event of ["online", "offline", "visibilitychange"])
    window.addEventListener(event, status, { signal });

  const requestTimeout = 10000;
  async function fetchList(read, path, scope, recent) {
    try {
      const rows = await list(
        path,
        AbortSignal.any([scope, AbortSignal.timeout(requestTimeout)]),
        recent,
      );
      if (!scope.aborted) {
        read.at = Date.now();
        read.error = "";
      }
      return rows;
    } catch (error) {
      if (!scope.aborted)
        read.error =
          error.name === "TimeoutError"
            ? say("请求超时，请刷新", "Request timed out. Refresh to retry.")
            : ["401", "403"].includes(error.message)
              ? say(
                  "请检查登录状态与访问权限",
                  "Check sign-in and permissions.",
                )
              : !navigator.onLine
                ? say("离线，请联网后刷新", "Offline. Reconnect and refresh.")
                : say(
                    "读取失败，请刷新或切回原站",
                    "Read failed. Refresh or use Canvas.",
                  );
      return null;
    } finally {
      if (!scope.aborted) read.loading = false;
    }
  }
  const name = (id) =>
    courses.find((c) => String(c.id) === String(id))?.course_code || "Canvas";
  const item = (t) => {
    const row = t.plannable,
      sub = t.submissions || {};
    if (
      !row ||
      (courseId && String(t.course_id ?? row.course_id) !== courseId) ||
      !["assignment", "discussion_topic", "quiz", "planner_note"].includes(
        t.plannable_type,
      )
    )
      return [];
    const when = Date.parse(t.plannable_date || row.due_at || row.todo_date);
    if (!Number.isFinite(when)) return [];
    return [
      {
        title: row.title || row.name || name(t.course_id ?? row.course_id),
        id: t.course_id ?? row.course_id,
        when,
        url: link(t.html_url, t.course_id ?? row.course_id),
        unknown:
          t.plannable_type !== "planner_note" &&
          t.submitted == null &&
          !t.submissions &&
          !t.planner_override,
        done: !!(
          t.submitted ||
          sub.submitted ||
          sub.graded ||
          sub.excused ||
          sub.needs_grading ||
          t.planner_override?.marked_complete
        ),
      },
    ];
  };
  // Keep Canvas course images on the original, authenticated origin.
  function image(raw) {
    if (!raw) return "";
    try {
      const url = new URL(raw, location.origin);
      if (
        url.origin === location.origin &&
        !url.username &&
        !url.password &&
        /^\/(?:courses\/\d+\/)?files\/\d+(?:\/|$)/.test(url.pathname)
      )
        return `<img loading="lazy" decoding="async" alt="" src="${esc(url.href)}">`;
    } catch {}
    return "";
  }
  el?.addEventListener(
    "error",
    (e) => {
      if (e.target.matches?.(".cover-open img")) e.target.remove();
    },
    { capture: true, signal },
  );
  function cards() {
    if (!el) return;
    const search = design.search
      ? $(".search input").value.trim().toLowerCase()
      : "";
    el.dataset.cover = design.cover;
    el.dataset.grades = design.grades;
    el.dataset.cardTasks = String(design.card_tasks);
    const filtered = courses.filter((c) =>
      (c.name + " " + c.course_code).toLowerCase().includes(search),
    );
    $(".matches").textContent = search
      ? `${filtered.length} / ${courses.length}`
      : "";
    $(".clear-search").hidden = !$(".search input").value;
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
        <div class="cover"><a class="cover-open" href="${url}" aria-label="${title}">${design.cover === "course" ? image(c.image_download_url) : ""}</a>
        ${!gradesHidden() && result && !c.hide_final_grades ? `<a class="result" href="${url}/grades" title="${say("Canvas 当前成绩，可能不含未评分项目。最终成绩以正式发布为准。", "Current Canvas grade. Ungraded work may be excluded. Check the official final grade.")}"><b>${esc(result)}</b></a>` : ""}
        ${button("pin", pinned(c) ? say("取消置顶", "Unpin") : say("置顶课程", "Pin course"), `data-pin="${id}" aria-pressed="${pinned(c)}"`)}</div>
        <a class="name" href="${url}"><small>${esc(c.course_code || id)}</small><strong title="${title}">${title}</strong></a>
        <nav aria-label="${title}">${actions.map(([ico, to, label]) => `<a href="${url}/${to}" title="${label}" aria-label="${label}">${icon(ico)}</a>`).join("")}</nav>
        ${due ? `<a class="due" href="${due.url}" title="${esc(due.title)}"><time>${fmt(due.when)}</time><span>${esc(due.title)}</span></a>` : `<span class="due">${pending ? "…" : failed ? say("计划暂不可用", "Plan unavailable") : week === firstDay ? say("本周暂无待交作业", "No work due this week") : say("该周暂无待交作业", "No work due that week")}</span>`}
        </article>`;
        })
        .join("") ||
      `<p class="empty">${say("没有匹配的课程", "No courses found")}</p>`;
  }
  let filter = "all";
  const outerEnabled = () =>
    design.progress === "ring" &&
    ["month", "all"].includes(design.outer_progress);
  // With both dates omitted Canvas defaults to only two weeks on each
  // side of today. Match the planner's own ten-year open-end bounds.
  const thisYear = Number(date(start).slice(0, 4));
  const firstYear = thisYear - 10,
    lastYear = thisYear + 10;
  function outerSummary() {
    const summary = $(".summary");
    summary.classList.toggle("double", outerEnabled());
    if (!outerEnabled()) return;
    const monthly = design.outer_progress === "month";
    const rows = [
      ...broader,
      ...notes.filter((n) => !courseId || n.courseId === courseId),
    ].filter((t) => !monthly || (t.day || date(t.when)).startsWith(month));
    const unknown = rows.filter((t) => t.unknown).length;
    const done = rows.filter((t) => t.done).length;
    const status = outerPending
      ? say("读取中…", "Loading…")
      : outerFailed
        ? say("不可用", "Unavailable")
        : unknown
          ? say(`${unknown} 项待确认`, `${unknown} unconfirmed`)
          : rows.length
            ? done + " / " + rows.length
            : say("无任务", "No tasks");
    const label = document.createElement("small");
    label.className = "outer-label";
    label.textContent =
      (monthly ? month : say("全部计划", "All planner tasks")) + " · " + status;
    if (!monthly)
      label.title =
        firstYear +
        " – " +
        lastYear +
        say(
          " · Canvas 可读取的任务与本机计划",
          " · available Canvas and local tasks",
        );
    summary.lastElementChild.append(label);
    summary.style.setProperty(
      "--outer",
      (outerPending || outerFailed || unknown || !rows.length
        ? 0
        : (done * 100) / rows.length) + "%",
    );
  }
  function schedule() {
    const plan = [
      ...tasks,
      ...notes.flatMap((n) => {
        if (courseId && n.courseId !== courseId) return [];
        const when = Date.parse(n.day + "T00:00:00+08:00");
        return when >= week && when < week + 7 * day
          ? [{ ...n, when, id: n.courseId }]
          : [];
      }),
    ].sort((a, b) => Number(a.done) - Number(b.done) || a.when - b.when);
    if (design.group_dates) plan.sort((a, b) => a.when - b.when);
    const done = plan.filter((t) => t.done).length;
    if (courseId) {
      const next = plan.find((t) => !t.done);
      $(".upcoming").textContent =
        next && !pending ? `${fmt(next.when)} · ${next.title}` : "";
      $(".upcoming").title = $(".upcoming").textContent;
      const count = pending
        ? say("读取中…", "Loading…")
        : failed
          ? say("仅本机", "Local only")
          : next
            ? say(
                `${week === firstDay ? "本周 " : ""}${plan.length - done} 项`,
                `${plan.length - done} open`,
              )
            : done
              ? say("全部完成", "All done")
              : say(week === firstDay ? "本周暂无" : "暂无", "No tasks");
      $(".count").textContent =
        week === firstDay ? count : fmt(week) + " · " + count;
      $(".filters").hidden = !plan.length;
      $(".tasks").hidden = !plan.length;
      $(".summary").classList.toggle("empty-week", !plan.length);
    }
    const progress =
      !pending && plan.length ? Math.round((done * 100) / plan.length) : 0;
    $(".summary").dataset.progress = design.progress;
    $(".summary").innerHTML =
      `<div class="ring" style="--value:${progress}%">${!pending && plan.length ? progress + "%" : "—"}</div><div><b>${fmt(week)} – ${fmt(week + 6 * day)}</b><small>${pending ? say("读取中…", "Loading…") : failed ? say("仅显示本机任务", "Local tasks only") : say(`已完成 ${done} / ${plan.length}`, `${done} / ${plan.length} completed`)}</small></div>`;
    const local = plan.length - tasks.length;
    $(".scope").textContent = [
      say(
        "整周统计，筛选仅影响列表",
        "Full week. Filters only change the list.",
      ),
      !pending && !failed && "Canvas " + tasks.length,
      say("本机 ", "Local ") + local,
    ]
      .filter(Boolean)
      .join(" · ");
    $(".scope").title = say(
      "Canvas 已提交、已评分、免交、待评分或已标记完成均计入完成。本机勾选仅更新本机待办。",
      "Canvas submissions, graded or excused work, work awaiting grading and items marked complete count as done. Local checkboxes only change local tasks.",
    );
    outerSummary();
    $(".filters").innerHTML = [
      ["all", say("全部", "All"), plan.length],
      ["open", say("待办", "Open"), plan.length - done],
      ["done", say("完成", "Done"), done],
    ]
      .map(
        ([key, title, n]) =>
          `<button type="button" data-filter="${key}" aria-pressed="${filter === key}">${title} ${n}</button>`,
      )
      .join("");
    let lastDate = "";
    $(".tasks").innerHTML =
      plan
        .filter((t) => filter === "all" || t.done === (filter === "done"))
        .map((t) => {
          const source = t.url ? "Canvas" : say("本机", "Local");
          const body = `<span><b>${esc(t.title)}</b><small>${source} · ${!courseId && t.id && name(t.id) !== "Canvas" ? esc(name(t.id)) + " · " : ""}${fmt(t.when, !!t.url)}</small></span>`;
          const header =
            design.group_dates && lastDate !== date(t.when)
              ? `<h4 class="day-header">${fmt(t.when)}</h4>`
              : "";
          lastDate = date(t.when);
          return `${header}<div class="task ${t.done ? "done" : ""}">${t.url ? `<a href="${t.url}"><i>${t.done ? "✓" : ""}</i>${body}</a>` : `<label><input type="checkbox" data-note="${t.key}" ${t.done ? "checked" : ""}>${body}</label>${button("edit", say("编辑", "Edit"), `data-edit="${t.key}"`)}${button("close", say("删除", "Delete"), `data-delete="${t.key}"`)}`}</div>`;
        })
        .join("") ||
      `<p class="empty">${pending ? "…" : failed ? say("无法读取计划，请刷新。", "Plan unavailable. Try again.") : plan.length ? say("没有匹配的待办", "No matching tasks") : say("这周还没有任务", "No tasks this week")}</p>`;
    reconcile();
  }
  function recentFeedback() {
    $(".feedback").innerHTML =
      !gradesHidden() &&
      feedback?.length &&
      !document.querySelector(nativeFeedback)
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
    pending = true;
    if (weekRead.week !== week) weekRead.at = null;
    Object.assign(weekRead, { loading: true, error: "", week });
    if (full && !courseId) {
      // A slow request must not bring back native cards behind our skeleton.
      if (!ready && !original) cover(true, requestTimeout + 1000);
      Object.assign(courseRead, { loading: true, error: "" });
      Object.assign(feedbackRead, {
        loading: !document.querySelector(nativeFeedback),
        error: "",
      });
      feedback = [];
    }
    tasks = [];
    broader = [];
    outerPending = outerEnabled();
    outerFailed = false;
    // The current week follows today. Other weeks follow their middle day.
    month = date(week === firstDay ? start : week + 3 * day).slice(0, 7);
    if (outerPending) {
      const next = new Date(month + "-01T00:00:00Z");
      next.setUTCMonth(next.getUTCMonth() + 1);
      const interval =
        design.outer_progress === "month"
          ? "&start_date=" + month + "-01&end_date=" + date(+next)
          : "&start_date=" +
            firstYear +
            "-01-01&end_date=" +
            lastYear +
            "-12-31";
      void list(
        "/api/v1/planner/items?per_page=100" +
          interval +
          (courseId ? "&context_codes[]=course_" + courseId : ""),
        AbortSignal.any([request.signal, AbortSignal.timeout(requestTimeout)]),
        false,
        100,
      )
        .catch(() => null)
        .then((rows) => {
          if (stamp !== revision || !current() || request.signal.aborted)
            return;
          outerPending = false;
          outerFailed = !rows;
          broader = (rows || []).flatMap(item);
          if (ready) schedule();
        });
    }
    failed = false;
    const render = () => {
      $(".refresh").disabled = pending || !!courseRead.loading;
      $(".notice").textContent = failed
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
    if (full && !courseId) {
      overview?.abort();
      overview = new AbortController();
      const { signal: scope } = overview;
      if (feedbackRead.loading)
        void fetchList(
          feedbackRead,
          "/api/v1/users/self/graded_submissions?per_page=20&include[]=assignment",
          scope,
          true,
        ).then((rows) => {
          if (!current() || scope.aborted) return;
          feedback = rows || [];
          recentFeedback();
          status();
        });
      void fetchList(
        courseRead,
        "/api/v1/courses?enrollment_state=active&include[]=total_scores&include[]=course_image&per_page=100",
        scope,
      ).then((data) => {
        if (!current() || scope.aborted) return;
        courses = data?.filter((c) => usableId(c?.id)) || [];
        ready = courses.length > 0;
        if (ready) render();
        else {
          request.abort();
          pending = false;
          weekRead.loading = false;
          $(".refresh").disabled = false;
          $(".notice").textContent = !data
            ? say(
                "无法读取课程，请检查登录状态或刷新。",
                "Courses unavailable. Check your sign-in or refresh.",
              )
            : say("未找到进行中的课程。", "No active courses.");
          mode();
          status();
        }
      });
    }
    void fetchList(
      weekRead,
      `/api/v1/planner/items?per_page=100&start_date=${date(week)}&end_date=${date(week + 7 * day)}${courseId ? "&context_codes[]=course_" + courseId : ""}`,
      request.signal,
    ).then((plan) => {
      if (stamp !== revision || !current() || request.signal.aborted) return;
      pending = false;
      failed = !plan;
      tasks = (plan || [])
        .flatMap(item)
        .filter((t) => t.when >= week && t.when < week + 7 * day)
        .sort((a, b) => a.when - b.when);
      if (ready) render();
    });
  }
  const refresh = () => {
    mode();
    if (el && !original && !ready) load(true);
    else if (!original && weekRead.week !== week) load(false);
    else {
      cards();
      schedule();
    }
  };
  const form = $("form");
  if (el) {
    $(".original").onclick = () =>
      update(() => {
        original = !original;
      }, refresh);
    $(".privacy").onclick = () =>
      update(() => {
        hide = !hide;
      }, refresh);
    $(".search input").oninput = cards;
    $(".clear-search").onclick = () => {
      $(".search input").value = "";
      cards();
      $(".search input").focus();
    };
    window.addEventListener(
      "keydown",
      (e) => {
        if (
          !design.search ||
          !ready ||
          original ||
          e.defaultPrevented ||
          e.isComposing ||
          !(e.metaKey || e.ctrlKey) ||
          e.altKey ||
          e.shiftKey ||
          e.key.toLowerCase() !== "k" ||
          e.target.closest?.("textarea,input,select,[contenteditable]")
        )
          return;
        e.preventDefault();
        $(".search input").focus();
        $(".search input").select();
      },
      { signal },
    );
    $(".grid").onclick = (e) => {
      const id = e.target.closest("[data-pin]")?.dataset.pin;
      if (id)
        update(
          () => {
            pins = pins.includes(id)
              ? pins.filter((p) => p !== id)
              : [...pins, id];
          },
          () => {
            cards();
            $(`[data-pin="${id}"]`)?.focus({ preventScroll: true });
          },
        );
    };
  }
  window.addEventListener(
    "storage",
    (event) => {
      if ((event.key !== storageKey && event.key !== null) || !current())
        return;
      read();
      refresh();
    },
    { signal },
  );
  $(".refresh").onclick = () => load(true);
  for (const [selector, delta] of [
    [".prev", -1],
    [".today", 0],
    [".next", 1],
  ])
    $(selector).onclick = () => {
      week = delta ? week + delta * 7 * day : firstDay;
      load(false);
    };
  $(".filters").onclick = (e) => {
    const value = e.target.closest("[data-filter]")?.dataset.filter;
    if (value) {
      filter = value;
      schedule();
      $(`[data-filter="${filter}"]`).focus({ preventScroll: true });
    }
  };
  let editing = null;
  function editor(open, n) {
    editing = n?.key ?? null;
    form.hidden = !open;
    $(".add").setAttribute("aria-expanded", String(open));
    $(".add").innerHTML = open
      ? icon("close") + say("取消", "Cancel")
      : icon("plus") + say("添加待办", "Add task");
    if (!open) {
      form.reset();
      return;
    }
    form.elements.title.value = n?.title ?? "";
    form.elements.day.value = n?.day || date(week === firstDay ? start : week);
    if (canChoose) {
      const choices = new Map(
        courses.map((c) => [
          String(c.id),
          c.course_code || c.name || String(c.id),
        ]),
      );
      if (n?.courseId && !choices.has(n.courseId))
        choices.set(n.courseId, say("课程 ", "Course ") + n.courseId);
      form.elements.course.innerHTML =
        `<option value="">${say("个人待办", "Personal")}</option>` +
        [...choices]
          .map(([id, title]) => `<option value="${id}">${esc(title)}</option>`)
          .join("");
      form.elements.course.value = n?.courseId || "";
    }
    form.querySelector("button").textContent = editing
      ? say("保存", "Save")
      : say("添加", "Add");
    form.elements.title.focus();
  }
  $(".add").onclick = () => editor(form.hidden);
  form.onkeydown = (e) => {
    if (e.key === "Escape") {
      editor(false);
      $(".add").focus();
    }
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim(),
      when = form.elements.day.value,
      scope = courseId || form.elements.course.value || null;
    if (!title || !when || (scope && !usableId(scope))) return;
    const key = editing;
    update(
      () => {
        const item = { title, day: when, courseId: scope };
        if (key) {
          const note = notes.find(
            (n) => n.key === key && (!courseId || n.courseId === courseId),
          );
          if (!note) {
            $(".storage").textContent = say(
              "待办已在其他标签页删除。",
              "Task deleted in another tab.",
            );
            return false;
          }
          Object.assign(note, item);
        } else {
          if (notes.length >= 200) {
            $(".storage").textContent = say(
              "已达 200 项，请删除旧待办。",
              "Remove old tasks to add more (200 maximum).",
            );
            return false;
          }
          notes.push({ ...item, key: crypto.randomUUID(), done: false });
        }
        if (!temporary) $(".storage").textContent = "";
      },
      () => {
        editor(false);
        filter = "all";
        const target = Date.parse(when + "T00:00:00+08:00");
        if (target < week || target >= week + 7 * day) {
          week =
            firstDay + Math.floor((target - firstDay) / (7 * day)) * 7 * day;
          load(false);
        } else schedule();
      },
    );
  };
  $(".tasks").onchange = (e) => {
    const key = e.target.dataset.note;
    const done = e.target.checked;
    if (key)
      update(
        () => {
          const n = notes.find(
            (n) => n.key === key && (!courseId || n.courseId === courseId),
          );
          if (n) n.done = done;
        },
        () => {
          schedule();
          $(`[data-note="${key}"]`)?.focus({ preventScroll: true });
        },
      );
  };
  $(".tasks").onclick = (e) => {
    const action = e.target.closest("button")?.dataset;
    if (action?.edit)
      editor(
        true,
        notes.find((n) => n.key === action.edit),
      );
    if (action?.delete)
      update(
        () => {
          notes = notes.filter(
            (n) =>
              n.key !== action.delete || (courseId && n.courseId !== courseId),
          );
        },
        () => {
          if (editing === action.delete) editor(false);
          schedule();
        },
      );
  };
  watch((previous) => {
    if (!current()) return;
    if (
      design.outer_progress !== previous.outer_progress ||
      (design.outer_progress !== "off" && design.progress !== previous.progress)
    ) {
      firstDay = anchor();
      if (design.week_start !== previous.week_start) week = firstDay;
      load(false);
    } else if (design.week_start !== previous.week_start) {
      firstDay = anchor();
      week = firstDay;
      if (!original || !el) load(false);
    } else {
      mode();
      cards();
      schedule();
    }
  });
  if (el && original) mode();
  else load(true);
  if (el) return watchSidebar;
}
