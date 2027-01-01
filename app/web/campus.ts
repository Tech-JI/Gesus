import type { BrowserState } from "../../desktop/src/types";
import { tr } from "../../desktop/src/i18n";
import { shanghaiDay, addDays } from "../../desktop/src/calendar";
import { localApi } from "../../desktop/src/native";
import { send, request, script, notify } from "./bridge";
import { query, academic, card } from "./services";
import mail from "../../crates/desktop/src/student_sync/mail-sync.js?raw";

export function campusScope() {
  return `<details class="campus-scope"><summary>${tr("手机端访问范围", "Mobile data access")}</summary><p>${tr("授权后按需读取交大 Canvas、教务、选课、二课、MyDegree 和公开校历、通知。请先在对应官网完成登录。Canvas 自动同步约每 5 分钟一次，解析后的任务和日历保存在本机。", "With permission, Gesus reads Canvas, academics, registration, activities, MyDegree, public calendars and notices. Sign in on each site. Canvas syncs about every five minutes and stores processed data locally.")}</p><p>${tr("校园卡和邮箱分别开启。仅在邮箱标签已打开时读取未读数。食堂和 Atlas 查询不带账号信息。停用后保留网站登录。", "Enable card and mail separately. Unread counts require an open mailbox tab. Dining and Atlas are anonymous. Disabling sync keeps website logins.")}</p></details>`;
}

const origin = "https://oc.sjtu.edu.cn";
const cacheKey = "gesus-canvas-data";
const profile = "/api/v1/users/self/profile";
async function collect(params: any) {
  const get = async (path: string) => {
    const url = new URL(path.replace(/^webcal:/, "https:"), origin);
    if (url.origin !== origin || url.username || url.password)
      throw Error("Invalid Canvas origin");
    return request("read", { url: url.href });
  };
  const decode = (value: string) =>
    JSON.parse(value.replace(/^\s*while\(1\);/, ""));
  const user = decode((await get(profile)).text);
  if (!user.id) throw Error("needs_login");
  const warnings: string[] = [];
  async function list(path: string, limit = 5) {
    const rows: any[] = [];
    while (path && limit-- > 0) {
      const { text, link } = await get(path);
      const page = decode(text);
      if (!Array.isArray(page)) throw Error();
      rows.push(...page);
      path = link?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    }
    if (path) warnings.push("partial");
    return rows;
  }
  const optional = async <T>(name: string, job: Promise<T>, fallback: T) => {
    try {
      return await job;
    } catch {
      warnings.push(name);
      return fallback;
    }
  };
  const today = shanghaiDay(),
    start = params.start_date || addDays(today, -35),
    end = params.end_date || addDays(today, 65);
  const feed = async () => {
    const path =
      user.calendar?.ics ||
      (await get("/calendar")).text.match(
        /\/feeds\/calendars\/[\w-]+\.ics/,
      )?.[0];
    if (!path) throw Error();
    const { text } = await get(path);
    if (!text.includes("BEGIN:VCALENDAR")) throw Error();
    return text;
  };
  const [planner, courses, todo, feedback, ics] = await Promise.all([
    optional(
      "planner",
      list(
        "/api/v1/planner/items?" +
          new URLSearchParams({
            per_page: "100",
            start_date: start,
            end_date: end,
          }),
        10,
      ),
      null,
    ),
    optional(
      "courses",
      list("/api/v1/courses?enrollment_state=active&per_page=100"),
      [],
    ),
    optional("todo", list("/api/v1/users/self/todo?per_page=100"), []),
    optional(
      "feedback",
      list(
        "/api/v1/users/self/graded_submissions?per_page=20&include[]=assignment",
        1,
      ),
      [],
    ),
    optional("ICS", feed(), ""),
  ]);
  const ids = courses
    .map((x) => x.id)
    .filter(Number.isSafeInteger)
    .slice(0, 30);
  const announcements = ids.length
    ? await optional(
        "announcements",
        list(
          "/api/v1/announcements?active_only=true&per_page=50&" +
            ids.map((id) => "context_codes[]=course_" + id).join("&"),
        ),
        [],
      )
    : [];
  // Drop a mixed snapshot if login changed during pagination.
  if (decode((await get(profile)).text).id !== user.id)
    throw Error("needs_login");
  return {
    origin,
    user_id: String(user.id),
    name: String(user.short_name || user.name || ""),
    planner,
    courses,
    todo,
    feedback,
    ics,
    announcements,
    announcement_status: warnings.includes("announcements")
      ? "failed"
      : "ready",
    announcements_updated_at: Date.now(),
    range: { start, end },
    warnings,
    api_updated_at: planner ? Date.now() : undefined,
    ics_updated_at: ics ? Date.now() : undefined,
  };
}

export class Campus {
  login = false;
  private generation = 0;
  private revision = 0;
  private source?: Awaited<ReturnType<typeof collect>>;
  private next = 0;
  private busy = false;
  constructor(
    private state: BrowserState,
    private refresh: () => Promise<void>,
  ) {}
  start() {
    const s = this.state;
    s.campus_revision = 0;
    send("consent", { allow: !!s.prefs.campus_consent });
    if (s.prefs.campus_consent) {
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
        if (cached?.data?.user_id) {
          s.campus = { canvas: cached };
          s.canvas = {
            status: "cached",
            revision: 0,
            message: "",
            subscribed: !!cached.data.ics_updated_at,
            api_updated_at: cached.data.api_updated_at,
            ics_updated_at: cached.data.ics_updated_at,
          };
        }
      } catch {
        /* A new sync will replace an incomplete cache. */
      }
    }
    this.tick();
    setInterval(() => this.tick(), 60000);
  }
  private tick() {
    const s = this.state;
    if (document.hidden || !s.prefs.campus_consent) return;
    if (s.prefs.canvas_auto_sync && Date.now() >= this.next) void this.sync({});
    for (const service of ["mail", "card"] as const) {
      if (
        (s.services?.[service]?.updated || 0) * 1000 +
          (service === "mail" ? 300000 : 900000) <
        Date.now()
      )
        void this.summary(service);
    }
  }
  visited() {
    if (
      this.login ||
      (this.state.prefs.canvas_auto_sync &&
        (this.state.auth?.status !== "connected" || Date.now() > this.next))
    ) {
      if (this.busy) {
        this.login = true;
        return;
      }
      this.login = false;
      void this.sync({});
    }
  }
  async summary(service: "mail" | "card") {
    const s = this.state,
      stamp = this.generation;
    const enabled = () =>
      s.prefs.campus_consent &&
      (service === "mail" ? s.prefs.mail_unread : s.prefs.card_spending);
    s.services ??= {};
    if (!enabled()) {
      delete s.services[service];
      return;
    }
    const updated = Date.now() / 1000;
    if (service === "mail") {
      const tab = s.tabs.find((t) =>
        t.url.startsWith("https://mail.sjtu.edu.cn/"),
      );
      const data = tab
        ? await script(tab, "(" + mail + ")()").catch(() => null)
        : null;
      if (stamp === this.generation && enabled())
        s.services.mail =
          data?.status === "ready" && Number.isSafeInteger(data.unread)
            ? { status: "ready", unread: data.unread, updated }
            : { status: tab ? "needs_action" : "needs_login", updated };
    } else {
      const result = await card();
      if (stamp === this.generation && enabled())
        s.services.card = { ...result, updated };
    }
    void this.refresh();
  }
  private clear(erase: boolean) {
    this.generation++;
    this.source = undefined;
    this.busy = false;
    this.state.services = {};
    delete this.state.auth;
    delete this.state.canvas;
    delete this.state.campus;
    this.state.campus_revision!++;
    if (erase) localStorage.removeItem(cacheKey);
  }
  private async sync(params: any) {
    if (!this.state.prefs.campus_consent) return { login_required: true };
    if (this.busy) return { syncing: true };
    this.login = false;
    this.busy = true;
    const stamp = this.generation;
    this.next = Date.now() + 300000;
    const s = this.state;
    try {
      const data = await collect(params);
      if (stamp !== this.generation) return {};
      if (s.campus?.canvas && s.campus.canvas.data.user_id !== data.user_id)
        this.clear(true);
      this.source = data;
      s.auth = {
        status: "connected",
        name: data.name,
        login_open: false,
        cookie_count: 1,
        saved_at: Date.now() / 1000,
        revision: this.generation,
      };
      s.canvas = {
        status: "ready",
        message: "",
        revision: ++this.revision,
        subscribed: !!data.ics,
        range: data.range,
        warnings: data.warnings,
        api_updated_at: data.api_updated_at,
        ics_updated_at: data.ics_updated_at,
      };
      return { syncing: true };
    } catch (error) {
      if (stamp !== this.generation) return {};
      const login = error instanceof Error && error.message === "needs_login";
      if (login) this.clear(true);
      s.auth = {
        status: login ? "needs_login" : "offline",
        name: "",
        login_open: false,
        cookie_count: 0,
        saved_at: null,
      };
      if (params.interactive && !login)
        notify(tr("Canvas 暂时不可用", "Canvas unavailable"));
      return { login_required: login };
    } finally {
      if (stamp === this.generation) this.busy = false;
      if (
        this.login &&
        !this.busy &&
        s.prefs.campus_consent &&
        s.auth?.status !== "connected"
      ) {
        this.login = false;
        void this.sync({});
      }
      void this.refresh();
    }
  }
  async api(method: string, p: any) {
    const s = this.state;
    if (method === "auth.consent") {
      this.login = false;
      this.next = 0;
      this.clear(p.clear_cache);
      send("consent", { allow: p.allow });
      await localApi("preferences.patch", { campus_consent: p.allow });
      if (p.allow) this.tick();
      return { cleared: true };
    }
    if (method === "dining.query" || method === "ui.atlas")
      return query(method, p);
    if (method === "academicCalendar.cache")
      return {
        cache: JSON.parse(localStorage.getItem("academic-calendar") || "null"),
      };
    if (!s.prefs.campus_consent) throw Error("needs_login");
    if (method === "academicCalendar.save") {
      localStorage.setItem("academic-calendar", JSON.stringify(p.cache));
      return {};
    }
    if (method.startsWith("academicCalendar.")) return academic(method);
    if (method === "campus.query") return query(method, p);
    if (method === "campus.refresh") return this.sync(p);
    if (method === "ui.services.refresh") return this.summary(p.service);
    if (method === "canvas.source")
      return { source: this.source, revision: this.revision };
    if (method === "canvas.store") {
      if (
        !this.source ||
        p.revision !== this.revision ||
        p.data.user_id !== this.source.user_id
      )
        return { stale: true };
      const canvas = { data: p.data, updated_at: Date.now() };
      s.campus = { canvas };
      s.campus_revision!++;
      this.source = undefined;
      try {
        localStorage.setItem(cacheKey, JSON.stringify(canvas));
      } catch {
        notify(
          tr("空间不足，未缓存 Canvas", "Not enough space to cache Canvas"),
        );
      }
      void this.refresh();
      return { stale: false };
    }
    throw Error("unavailable");
  }
}
