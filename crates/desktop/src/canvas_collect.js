// Legacy reference only. Production session reads use campus_http.rs.
// Runs only inside the user's own Canvas tab. It reads same-origin endpoints and
// never sends session cookies, API tokens or subscription URLs to another service.
(async (options) => {
  const origin = options.origin;
  if (location.origin !== origin)
    return { status: "needs_login", message: "请先完成 Canvas 登录。" };
  const warnings = [];
  const safe = (input, feed = false) => {
    const u = new URL(String(input).replace(/^webcal:/, "https:"), origin);
    if (
      u.origin !== origin ||
      u.username ||
      u.password ||
      !(feed
        ? /^\/feeds\/calendars\/[^/]+\.ics$/.test(u.pathname)
        : u.pathname.startsWith("/api/v1/"))
    )
      throw Error("不支持的 Canvas 数据地址");
    return u;
  };
  const request = async (input, feed = false) => {
    const u = safe(input, feed);
    const r = await fetch(u.href, {
      credentials: "include",
      redirect: "error",
      signal: AbortSignal.timeout(9000),
      headers: { Accept: feed ? "text/calendar" : "application/json" },
    });
    if (!r.ok)
      throw Error(
        r.status === 401 || r.status === 403
          ? "登录已失效"
          : "Canvas 查询失败 (" + r.status + ")",
      );
    return r;
  };
  const list = async (path, limit = 10) => {
    let next = path,
      data = [];
    for (let page = 0; next && page < limit; page++) {
      const r = await request(next);
      const items = await r.json();
      if (!Array.isArray(items)) throw Error("Canvas 列表格式不符");
      data.push(...items);
      const links = r.headers.get("link") || "";
      next = links
        .split(",")
        .map((x) => x.match(/<([^>]+)>;\s*rel="next"/))
        .find(Boolean)?.[1];
      if (next && page === limit - 1)
        warnings.push("列表较长，仅同步前 " + limit + " 页");
    }
    return data;
  };
  let profile;
  try {
    const r = await request("/api/v1/users/self/profile");
    profile = await r.json();
    if (!profile.id) throw Error();
  } catch {
    return {
      status: "needs_login",
      message: "请在 Canvas 页面完成登录，随后会自动同步。",
    };
  }
  const optional = async (label, work, fallback) => {
    try {
      return await work();
    } catch {
      warnings.push(label + "暂时不可用");
      return fallback;
    }
  };
  let feedUrl = profile.calendar?.ics;
  // Canvas versions may expose the feed only on the calendar page.
  if (!feedUrl) {
    feedUrl = await optional(
      "ICS 订阅",
      async () => {
        const r = await fetch(origin + "/calendar", {
          credentials: "include",
          redirect: "error",
          signal: AbortSignal.timeout(9000),
        });
        if (!r.ok) return null;
        const html = await r.text();
        const doc = new DOMParser().parseFromString(html, "text/html");
        const element = doc.querySelector('a[href*="/feeds/calendars/"]');
        if (element) return element.getAttribute("href");
        const match = html.match(
          /(?:https?:[^"'<>\s]+)?\/feeds\/calendars\/[^"'<>\s]+\.ics/,
        );
        return match?.[0]?.replace(/&amp;/g, "&") || null;
      },
      null,
    );
  }
  const calendar = await optional(
    "ICS 订阅",
    async () => {
      if (!feedUrl) throw Error();
      const url = safe(feedUrl, true).href;
      const r = await request(url, true);
      const reader = r.body.getReader();
      let total = 0,
        text = "";
      const decoder = new TextDecoder();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.length;
          if (total > 2097152) throw Error("ICS 文件过大");
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } finally {
        await reader.cancel().catch(() => {});
      }
      if (!text.includes("BEGIN:VCALENDAR")) throw Error("ICS 格式不符");
      return { feed_url: url, ics: text };
    },
    { feed_url: null, ics: "" },
  );
  const today = new Date();
  const start =
    options.start_date ||
    new Date(today.getTime() - 35 * 86400000).toISOString().slice(0, 10);
  const end =
    options.end_date ||
    new Date(today.getTime() + 65 * 86400000).toISOString().slice(0, 10);
  const [planner, courses, feedback, todo] = await Promise.all([
    optional(
      "任务状态",
      () =>
        list(
          "/api/v1/planner/items?per_page=100&start_date=" +
            encodeURIComponent(start) +
            "&end_date=" +
            encodeURIComponent(end),
        ),
      null,
    ),
    optional(
      "课程名称",
      () => list("/api/v1/courses?enrollment_state=active&per_page=100", 3),
      [],
    ),
    optional(
      "最近反馈",
      () =>
        list(
          "/api/v1/users/self/graded_submissions?per_page=20&include[]=assignment",
          1,
        ),
      [],
    ),
    optional(
      "待办列表",
      () => list("/api/v1/users/self/todo?per_page=100", 3),
      [],
    ),
  ]);
  const courseIds = courses
    .slice(0, 30)
    .map((c) => c.id)
    .filter((x) => Number.isInteger(x));
  const announcements = courseIds.length
    ? await optional(
        "课程通知",
        () =>
          list(
            "/api/v1/announcements?active_only=true&per_page=50&" +
              courseIds
                .map(
                  (id) =>
                    "context_codes[]=" + encodeURIComponent("course_" + id),
                )
                .join("&"),
            2,
          ),
        [],
      )
    : [];
  // The private feed URL is stored by the native host and omitted from UI/MCP state.
  return {
    status: "ready",
    origin,
    user_id: String(profile.id),
    name: String(profile.short_name || profile.name || ""),
    ...calendar,
    planner,
    courses,
    feedback,
    todo,
    announcements,
    warnings,
    range: { start, end },
    api_updated_at: planner === null ? null : Date.now(),
    ics_updated_at: calendar.ics ? Date.now() : null,
  };
})(__GC_CANVAS_OPTIONS__);
