import { escapeHTML as esc, icon } from "./icons";
import { courseCatalog, type courseFacts } from "./gc-data";
import { addDays as day } from "./calendar";
import {
  type Section,
  type Scheduled,
  type Preview,
  type Round,
  visibleRounds,
  isPreview,
  collisions,
  withSection,
  monday,
  dayIndex,
  sectionNumber,
  timetableBlocks,
  minutes,
  sectionLoad,
} from "./planner";

const short = (date: string) => date.slice(5).replace("-", "/");
const hm = (time: string) => time.slice(0, 5);
type Translator = (zh: string, en: string) => string;
type Status =
  | "idle"
  | "loading"
  | "login"
  | "closed"
  | "unavailable"
  | "busy"
  | "ready";
interface PlannerSource {
  sourceLabel(): string;
  rounds(): Promise<Round[]>;
  preview(round: string): Promise<Preview | null>;
  section(id: string, term: string): Promise<Scheduled["meetings"]>;
  readPlan(data: Preview, round: string): string[];
  savePlan(round: string, ids: string[]): boolean;
  login(): void;
  atlas(code: string): void;
  facts(code: string): Promise<ReturnType<typeof courseFacts>>;
  open(url: string): void;
}
function button(action: string, label: string, extra = "") {
  return `<button type="button" data-plan="${action}" ${extra}>${label}</button>`;
}
export function failureStatus(reason: unknown): Status {
  if (reason instanceof Error) {
    if (reason.message === "needs_login") return "login";
    if (reason.message === "gc_busy") return "busy";
  }
  return "unavailable";
}
export function entryText(status: Status, t: Translator) {
  switch (status) {
    case "closed":
      return t("当前非选课期，选课社区未开放", "Course registration is closed");
    case "login":
      return t("登录校园账号查看本轮课程", "Sign in to see this round");
    case "busy":
      return t(
        "GC 选课服务暂时出错，请稍后重试",
        "GC service error. Please try again later.",
      );
    case "unavailable":
      return t(
        "未能读取选课数据，请检查网络后重试",
        "Could not load GC data. Check the connection and retry.",
      );
    case "loading":
      return t("正在读取本轮课程…", "Checking registration rounds…");
    default:
      return t("浏览本轮课程，在本机试排", "Browse sections and plan locally");
  }
}

export class PlannerView {
  private source: PlannerSource;
  private panel: HTMLElement;
  private t: Translator;
  private status: (status: Status) => void;
  private rounds: Round[] = [];
  private round?: Round;
  private data?: Preview;
  private plan: Scheduled[] = [];
  private calendars = new Map<string, Scheduled>();
  private pending = new Map<string, Promise<void>>();
  private failed = new Set<string>();
  private active = "";
  private query = "";
  private code = "";
  private date = "";
  private generation = 0;
  private tab = "catalog";
  private warning = "";
  private stale = false;
  private readonly facts = new Map<
    string,
    ReturnType<typeof courseFacts> | null
  >();
  private comparing = false;
  private compareId = 0;
  private cancelComparison() {
    this.comparing = false;
    this.compareId++;
  }
  private showingWeek = false;
  constructor(
    panel: HTMLElement,
    source: PlannerSource,
    t: Translator,
    status: (s: Status) => void,
  ) {
    this.panel = panel;
    this.source = source;
    this.t = t;
    this.status = status;
    panel.addEventListener("click", (e) => {
      const target = (e.target as HTMLElement).closest<HTMLButtonElement>(
        "button[data-plan]",
      );
      if (target && !target.disabled)
        this.act(target.dataset.plan!, target.dataset.id || "");
    });
    panel.addEventListener("change", (e) => {
      const target = e.target as HTMLSelectElement;
      if (target.matches("[data-round]")) void this.load(target.value);
    });
    panel.addEventListener("input", (e) => {
      const target = e.target as HTMLInputElement;
      if (!target.matches("[data-search]")) return;
      this.cancelComparison();
      this.query = target.value;
      if (
        this.active &&
        !this.groups()
          .get(this.code)
          ?.some((s) => s.id === this.active)
      ) {
        this.active = "";
        this.clampDate();
        this.paint();
        this.panel.querySelector(".cp-list")!.scrollTop = 0;
      } else this.renderList(true);
    });
  }
  private toolbar(showWindow = true) {
    const t = this.t,
      round = this.round;
    const title = round
      ? `<select data-round aria-label="${t("选课轮次", "Round")}">${this.rounds.map((r) => `<option value="${esc(r.id)}" ${r.id === round.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select>
    <span>${!showWindow ? "" : isPreview(round) ? t("预览期", "Preview") : t("开放中", "Open")}${showWindow ? " · " : ""}${esc(round.start.slice(0, 16))} – ${esc(round.end.slice(0, 16))}</span>`
      : "";
    return `<div class="cp-toolbar">${title}${button("retry", t("刷新", "Refresh"))}</div>${showWindow ? `<div class="cp-boundary"><span>GC · <span data-planner-status>${esc(this.source.sourceLabel())}</span> · UTC+8</span><span>${t("预览和本机方案不会提交选课。录取、资格和候补以原站为准。", "Previews and local plans never register you. Check eligibility, waitlists and results on GC.")} <button data-open="https://coursesel.gc.sjtu.edu.cn/">${t("GC 选课", "GC registration")} ↗</button></span></div>` : ""}`;
  }
  private state(kind: Status) {
    const t = this.t;
    this.status(kind);
    if (kind === "ready") return;
    this.panel.innerHTML = `${this.round ? this.toolbar(false) : ""}<div class="cp-note" role="status"><strong>${entryText(kind, t)}</strong>${
      kind === "login"
        ? button("login", t("登录校园账号", "Sign in"))
        : kind !== "loading" && !this.round
          ? button("retry", t("重新查询", "Try again"))
          : ""
    }</div>`;
  }
  destroy() {
    this.generation++;
    this.cancelComparison();
  }
  async load(id?: string, preferred?: string) {
    const previous = this.round;
    const gen = ++this.generation;
    const refresh =
      !id &&
      this.data &&
      this.panel.querySelector<HTMLButtonElement>('[data-plan="retry"]');
    this.cancelComparison();
    this.pending.clear();
    if (refresh) {
      this.status("loading");
      refresh.textContent = this.t("刷新中…", "Refreshing…");
      this.panel.inert = true;
    } else {
      this.round = undefined;
      this.data = undefined;
      this.state("loading");
    }
    try {
      const rounds = id
        ? this.rounds
        : visibleRounds(await this.source.rounds());
      if (gen !== this.generation) return;
      const round =
        rounds.find((r) => r.id === (id || preferred || previous?.id)) ??
        rounds[0];
      if (!round) {
        this.data = undefined;
        this.round = undefined;
        this.state("closed");
        return;
      }
      if (!refresh) {
        this.round = round;
        this.rounds = rounds;
      }
      const data = await this.source.preview(round.id);
      if (gen !== this.generation) return;
      this.rounds = rounds;
      this.round = round;
      this.data = data ?? undefined;
      if (!data?.classes.length) {
        this.state("closed");
        return;
      }
      this.plan = [];
      this.stale = false;
      this.query = this.code = this.active = this.warning = this.date = "";
      this.tab = "catalog";
      this.showingWeek = false;
      this.calendars.clear();
      this.facts.clear();
      this.failed.clear();
      if (refresh) this.state("loading");
      const saved = this.source.readPlan(data, round.id);
      if (gen !== this.generation) return;
      for (const key of saved) {
        if (gen !== this.generation) return;
        const section = data.classes.find((s) => s.id === key);
        if (!section || this.already(section)) continue;
        await this.lookup(section, gen);
        const ready = this.calendars.get(section.id);
        if (gen !== this.generation) return;
        // A temporary calendar failure must not drop a saved class on the next edit.
        this.plan = withSection(
          this.plan,
          ready ?? { ...section, meetings: [] },
        );
      }
      if (gen !== this.generation) return;
      if (this.plan.length !== saved.length)
        this.warning = this.t(
          "部分历史班次已变化或日历不可用，请核对方案。",
          "Some saved sections have changed or could not be loaded.",
        );
      this.date = this.span()[0] || "";
      this.state("ready");
      const t = this.t;
      this.panel.innerHTML = `${this.toolbar()}<div class="cp-main"><section class="cp-week"></section><section class="cp-browser">
      <div class="cp-tabs">${button("catalog", t("本轮课程", "Courses"))}${button("plan", "")}</div>
      <div class="cp-search"><input type="search" data-search maxlength="100" autocomplete="off" placeholder="${t("搜索课号、课名、教师或班次", "Code, course, teacher or section")}" aria-label="${t("搜索课程", "Search courses")}">${button("clear", t("清除", "Clear"))}</div>
      <div class="cp-list"></div></section></div>
      <div class="cp-mobile"></div><div class="cp-footer" aria-live="polite"></div>`;
      this.paint();
    } catch (error) {
      if (gen !== this.generation) return;
      const failure = failureStatus(error);
      if (
        refresh &&
        refresh.isConnected &&
        failure !== "login" &&
        previous &&
        visibleRounds([previous]).length
      ) {
        this.status(failure);
        refresh.textContent = this.t("刷新", "Refresh");
        this.stale = true;
        this.paint();
      } else {
        this.data = undefined;
        this.state(failure);
      }
    } finally {
      this.panel.inert = false;
    }
  }
  private already(s: Section) {
    return this.data!.existing.some((x) => x.id === s.id);
  }
  private hasUnknownTimes() {
    return this.plan.some((s) => !s.meetings.length);
  }
  private lookup(section: Section, gen: number) {
    if (this.calendars.has(section.id)) return Promise.resolve();
    const loading = this.pending.get(section.id);
    if (loading) return loading;
    this.failed.delete(section.id);
    const request = this.fetchCalendar(section, gen);
    this.pending.set(section.id, request);
    return request;
  }
  private async fetchCalendar(section: Section, gen: number) {
    try {
      const meetings = await this.source.section(section.id, this.data!.termId);
      if (gen !== this.generation) return;
      if (!meetings.length) throw Error("missing");
      const resolved = { ...section, meetings };
      this.calendars.set(section.id, resolved);
      this.plan = this.plan.map((item) =>
        item.id === section.id ? resolved : item,
      );
    } catch (error) {
      if (gen === this.generation) {
        this.failed.add(section.id);
        if (error instanceof Error && error.message === "needs_login") {
          this.destroy();
          this.state("login");
        }
      }
    } finally {
      if (gen === this.generation) this.pending.delete(section.id);
    }
  }
  private title(s: Section) {
    const data = this.data!;
    const number = sectionNumber(s, data.term);
    if (number) return number;
    if (
      s.label &&
      !s.label.includes(data.term) &&
      s.label.length <= 12 &&
      s.label !== s.code
    )
      return s.label;
    const count = data.classes.filter((x) => x.course === s.course).length;
    return count === 1 ? this.t("单班", "Single section") : s.teacher;
  }
  private caption(s: Section) {
    return [s.code, this.title(s)].filter(Boolean).join(" · ");
  }
  private selection() {
    const active = this.calendars.get(this.active);
    const base = this.data!.existing;
    return [
      ...base,
      ...(active && !this.already(active)
        ? withSection(this.plan, active)
        : this.plan),
    ];
  }
  private span() {
    const dates = this.selection()
      .flatMap((c) => c.meetings.map((m) => m.date))
      .sort();
    return dates.length ? [monday(dates[0]!), monday(dates.at(-1)!)] : [];
  }
  private clampDate() {
    const [from, to] = this.span();
    if (!from || !to) this.date = "";
    else if (!this.date || this.date < from || this.date > to) this.date = from;
  }
  private paint() {
    if (!this.data || !this.panel.querySelector(".cp-list")) return;
    const focus = this.panel.contains(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : null;
    this.panel.classList.toggle("cp-show-week", this.showingWeek);
    this.panel.querySelector<HTMLElement>(".cp-mobile")!.innerHTML = button(
      "toggle",
      this.showingWeek
        ? this.t("← 返回选班", "← Sections")
        : this.t("查看周课表 →", "Week view →"),
    );
    this.renderList();
    this.renderWeek();
    this.renderFooter();
    if (focus?.dataset.plan && !focus.isConnected) {
      const target = Array.from(
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-plan]"),
      ).find(
        (b) =>
          b.dataset.plan === focus.dataset.plan &&
          b.dataset.id === focus.dataset.id,
      );
      target?.focus({ preventScroll: true });
    }
  }
  private groups() {
    const data = this.data!;
    const filtered = data.classes.filter((s) =>
      [s.code, s.title, s.teacher, s.label, this.title(s)]
        .join(" ")
        .toLowerCase()
        .includes(this.query.trim().toLowerCase()),
    );
    const groups = new Map<string, Section[]>();
    for (const s of filtered) {
      if (!groups.has(s.course)) groups.set(s.course, []);
      groups.get(s.course)!.push(s);
    }
    return groups;
  }
  private renderList(reset = false) {
    const data = this.data!,
      t = this.t;
    const list = this.panel.querySelector<HTMLElement>(".cp-list")!;
    const old = reset ? 0 : list.scrollTop;
    const showPlan = this.tab === "plan";
    const groups = showPlan ? null : this.groups();
    this.panel.querySelector<HTMLElement>(".cp-search")!.hidden = showPlan;
    this.panel.querySelector<HTMLButtonElement>('[data-plan="clear"]')!.hidden =
      !this.query;
    for (const b of this.panel.querySelectorAll<HTMLButtonElement>(
      ".cp-tabs button",
    )) {
      b.setAttribute("aria-pressed", String(b.dataset.plan === this.tab));
      if (b.dataset.plan === "catalog")
        b.textContent =
          t("本轮课程", "Courses") +
          " · " +
          (groups && this.query.trim() ? groups.size + "/" : "") +
          new Set(data.classes.map((x) => x.course)).size;
      if (b.dataset.plan === "plan")
        b.textContent = t("本机方案", "My plan") + " · " + this.plan.length;
    }
    if (showPlan) {
      const entries = (items: Scheduled[], editable: boolean) =>
        items
          .map(
            (s) => `<div class="cp-saved">
        <div><b>${esc(s.title)}</b><small>${esc(this.caption(s))} · ${this.summary(s)}</small></div>
        ${button("atlas", "Atlas ↗", `data-id="${esc(s.code)}"`)}
        ${editable ? button("remove", t("移除", "Remove"), `data-id="${esc(s.id)}"`) : ""}</div>`,
          )
          .join("");
      const enrolled = data.existing.filter((s) =>
        data.confirmed?.includes(s.id),
      );
      const other = data.existing.filter(
        (s) => !data.confirmed?.includes(s.id),
      );
      list.innerHTML = `<h3>${t("本机添加", "In this plan")}</h3>${entries(this.plan, true) || `<p>${t("在本轮课程中挑选一个班次", "Pick a section from Courses")}</p>`}
        <h3>${t("本轮已录取", "Confirmed this round")}</h3>${entries(enrolled, false) || `<p>${data.confirmed ? t("本轮暂无确认录取的班次", "No confirmed sections yet") : t("录取结果暂时无法核对", "Results unavailable")}</p>`}
        ${other.length ? `<h3>${t("其他已有安排（含待定）", "Other GC classes, including pending")}</h3>${entries(other, false)}` : ""}`;
    } else {
      list.innerHTML =
        [...groups!]
          .map(([key, sections]) => {
            const s = sections[0]!,
              open = key === this.code;
            const credits =
              s.credits == null ? "" : " · " + s.credits + t(" 学分", " cr");
            const header = `<span class="cp-chevron">${icon(open ? "down" : "chevron")}</span>
              <span class="cp-title"><b>${esc(s.title)}</b><small>${esc(s.code)}${credits} · ${sections.length}${t(" 个班", " sections")}</small></span>`;
            return `<article class="cp-group ${open ? "cp-expanded" : ""}"><div class="cp-head">
          ${button("expand", header, `data-id="${esc(s.course)}" aria-expanded="${open}"`)}
          ${button("atlas", "Atlas " + icon("external"), `data-id="${esc(s.code)}" title="${t("Atlas 课程评价", "Atlas reviews")}" aria-label="${esc(s.code)} · ${t("Atlas 课程评价", "Atlas reviews")}"`)}
          </div>${open ? `<div class="cp-sections"><small class="cp-hint">${t("人数 / 上限为读取时的记录，不代表选课资格或候补状态。", "Counts show the recorded headcount and limit. They cannot confirm eligibility or waitlist status.")}</small><div class="cp-research">${this.compareButton(sections)}${this.references(s.code)}</div>${sections.map((row) => this.sectionRow(row)).join("")}</div>` : ""}</article>`;
          })
          .join("") || `<p>${t("没有匹配的课程", "No matching courses")}</p>`;
    }
    list.scrollTop = old;
  }
  private references(code: string) {
    const t = this.t;
    const facts = this.facts.get(code);
    if (!facts)
      return button(
        "facts",
        facts === null
          ? t("查询中…", "Loading…")
          : t("查询课程资料", "Course info"),
        `data-id="${esc(code)}" title="${t("向 Atlas 查询课程代码并读取 GC 官方目录", "Look up this code on Atlas and read the GC directory")}" ${facts === null ? "disabled" : ""}`,
      );
    const reviews =
      facts.reviews === null
        ? t("评价数未知", "Reviews unavailable")
        : t(`${facts.reviews} 条评价`, `${facts.reviews} reviews`);
    return `<div class="cp-facts">${button("directory", (facts.directory === courseCatalog ? t("GC 课程目录", "GC directory") : t("GC 课程说明", "GC course")) + " " + icon("external"), `data-id="${esc(code)}"`)}<small>Atlas · ${reviews}${facts.offered ? " · " + t("最近开课 ", "Last offered ") + esc(facts.offered) : ""}</small></div>`;
  }
  private async loadFacts(code: string) {
    if (this.facts.has(code)) return;
    const generation = this.generation;
    this.facts.set(code, null);
    this.renderList();
    const facts = await this.source.facts(code);
    if (generation !== this.generation) return;
    this.facts.set(code, facts);
    this.renderList();
  }
  private compareButton(sections: Section[]) {
    const missing = sections.filter(
      (s) => !this.calendars.has(s.id) && !this.already(s),
    );
    if (sections.length < 2 || (!missing.length && !this.comparing)) return "";
    return button(
      "compare",
      this.comparing
        ? this.t("停止查询", "Stop")
        : this.t("对比各班", "Compare sections"),
      'class="cp-compare"',
    );
  }
  // Only the explicitly expanded course. Stop on navigation, close, or first failed read.
  private async compare() {
    if (this.comparing) {
      this.cancelComparison();
      this.renderList();
      return;
    }
    const sections = this.groups().get(this.code) || [];
    this.comparing = true;
    const batch = ++this.compareId;
    for (const s of sections) {
      if (this.already(s) || this.calendars.has(s.id) || this.pending.has(s.id))
        continue;
      const pending = this.lookup(s, this.generation);
      this.renderList();
      await pending;
      if (batch !== this.compareId) return;
      if (this.failed.has(s.id)) break;
    }
    this.comparing = false;
    this.renderList();
  }
  private summary(s: Scheduled) {
    const t = this.t;
    if (!s.meetings.length)
      return t("时间待核对，刷新重试", "Time unavailable. Refresh to retry.");
    const blocks = timetableBlocks([s], this.data!.periods);
    const group = new Map<string, Set<number>>();
    for (const row of blocks) {
      const time = hm(row.start) + "–" + hm(row.end);
      if (!group.has(time)) group.set(time, new Set());
      group.get(time)!.add(dayIndex(row.date));
    }
    return [...group]
      .map(
        ([time, days]) =>
          [...days]
            .sort()
            .map((d) =>
              t(
                "周" + "一二三四五六日"[d],
                ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d]!,
              ),
            )
            .join(" / ") +
          " " +
          time,
      )
      .join(" · ");
  }
  private sectionRow(s: Section) {
    const t = this.t;
    const row =
      this.calendars.get(s.id) ||
      this.data!.existing.find((x) => x.id === s.id);
    const occupied = this.already(s);
    const inPlan = this.plan.some((x) => x.id === s.id);
    const status = occupied
      ? this.data!.confirmed?.includes(s.id)
        ? t("已录取", "Enrolled")
        : t("已有安排", "On calendar")
      : inPlan
        ? t("已在方案", "In plan")
        : this.failed.has(s.id)
          ? t("重试", "Retry")
          : this.pending.has(s.id)
            ? t("查询中…", "Loading…")
            : t("预览", "Preview");
    const capacity =
      s.limit && s.used != null
        ? `<span class="cp-capacity ${s.used > s.limit ? "cp-warning" : ""}">${t("人数 ", "Count ")}${s.used}/${s.limit}${s.used > s.limit ? t(" · 超容量", " · Over capacity") : ""}</span>`
        : "";
    const conflicts = row
      ? collisions(row, [
          ...this.data!.existing,
          ...this.plan.filter((x) => x.course !== s.course),
        ])
      : [];
    const overlap = conflicts.length;
    const schedule = row?.meetings.length ? sectionLoad(row.meetings) : null;
    const rivals = [
      ...new Set(
        conflicts.flatMap((c) => c.hits.map((hit) => hit.code || hit.title)),
      ),
    ].join(", ");
    const detail = schedule
      ? t(
          `共 ${schedule.days} 天 · ${schedule.hours} 小时`,
          `${schedule.days} days · ${schedule.hours} h total`,
        )
      : "";
    const check = overlap
      ? `<small class="cp-warning">${t("重叠 ", "Overlap ")}${overlap}${t(" 节", "")}</small>`
      : row && !occupied
        ? this.data!.complete && !this.hasUnknownTimes()
          ? `<small class="cp-clear">${t("无重叠", "Clear")}</small>`
          : `<small>${t("待核对", "Check")}</small>`
        : "";
    const subtitle = row
      ? this.summary(row)
      : this.failed.has(s.id)
        ? t("未取得完整教学日历", "Calendar unavailable")
        : t("点击查看上课时间", "Preview scheduled times");
    const title = this.title(s);
    const teacher = s.teacher !== title ? s.teacher : "";
    const label = title || t("查看班次", "Section");
    return button(
      "section",
      `<span class="cp-section-info"><span class="cp-section-meta"><b>${esc(label)}</b>${esc(teacher)}${capacity}</span><small>${esc(subtitle)}</small>${detail ? `<small>${detail}${rivals ? ` · <span class="cp-warning">${t("冲突", "Conflict")} ${esc(rivals)}</span>` : ""}</small>` : ""}</span>
      <span class="cp-section-action">${s.id === this.active && !occupied && !inPlan && row ? t("预览中", "Previewing") : status}${check}</span>`,
      `class="cp-section" aria-pressed="${s.id === this.active}" data-id="${esc(s.id)}"`,
    );
  }
  private renderWeek() {
    const t = this.t,
      data = this.data!,
      date = this.date;
    const week = this.panel.querySelector<HTMLElement>(".cp-week")!;
    const [from, to] = this.span();
    const items = this.selection();
    const days = items.some((s) => s.meetings.some((m) => dayIndex(m.date) > 4))
      ? 7
      : 5;
    const periods = data.periods;
    if (!date || !periods.length) {
      week.innerHTML = `<div class="cp-note">${t("选择班次，预览上课时间", "Choose a section to preview its schedule")}</div>`;
      return;
    }
    const blocks = timetableBlocks(items, periods).filter(
      (b) => monday(b.date) === date,
    );
    const first = minutes(periods[0]!.start),
      last = minutes(periods.at(-1)!.end);
    const pos = (time: string) =>
      (100 * (minutes(time) - first)) / (last - first);
    const head = Array.from(
      { length: days },
      (_, i) =>
        `<span>${t("周" + "一二三四五六日"[i], ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]!)}<small>${short(day(date, i))}</small></span>`,
    ).join("");
    // Keep concurrent course codes legible without shrinking adjacent days.
    const widths = Array<number>(days).fill(96);
    const body = Array.from({ length: days }, (_, i) => {
      const meetings = blocks.filter((b) => dayIndex(b.date) === i);
      return `<div class="cp-column">${meetings
        .map((b) => {
          const overlaps = meetings.filter(
            (other) => other.start < b.end && other.end > b.start,
          );
          widths[i] = Math.max(widths[i]!, overlaps.length * 86);
          const type = this.already(b.section)
            ? "existing"
            : this.plan.some((x) => x.id === b.section.id)
              ? "planned"
              : "preview";
          const caption = this.caption(b.section);
          const multi =
            overlaps.length === 1 && minutes(b.end) - minutes(b.start) > 60;
          const courseTitle = multi
            ? esc(b.section.title)
            : esc(b.section.code);
          const desc = esc(
            [
              type === "existing"
                ? t("GC 已有安排", "GC calendar")
                : type === "planned"
                  ? t("本机方案", "Local plan")
                  : t("预览", "Preview"),
              b.date,
              b.section.title,
              caption,
              hm(b.start) + "–" + hm(b.end),
              b.room,
              b.conflict ? t("冲突", "Conflict") : "",
            ]
              .filter(Boolean)
              .join(" · "),
          );
          return `<div role="group" tabindex="0" class="cp-block ${type} ${multi ? "long" : ""} ${b.conflict ? "overlap" : ""}" data-id="${esc(b.section.id)}" title="${desc}" aria-label="${desc}" style="top:${pos(b.start)}%;height:${pos(b.end) - pos(b.start)}%;left:${(100 * overlaps.indexOf(b)) / overlaps.length}%;width:${100 / overlaps.length}%">
        <b>${b.conflict ? "! " : ""}${courseTitle}</b><small>${multi ? esc(caption) : esc(this.title(b.section))}</small>${multi && b.room ? `<small>${esc(b.room)}</small>` : ""}</div>`;
        })
        .join("")}</div>`;
    }).join("");
    const minWidth = widths.reduce((sum, width) => sum + width, 48);
    const scrollY = week.querySelector(".cp-scroll")?.scrollTop || 0;
    week.innerHTML = `<div class="cp-weekhead"><strong>${esc(data.term)} · ${short(date)} – ${short(day(date, days - 1))}</strong>
      <div>${button("prev", "‹", `aria-label="${t("上一周", "Previous week")}" ${date === from ? "disabled" : ""}`)}${button("next", "›", `aria-label="${t("下一周", "Next week")}" ${date === to ? "disabled" : ""}`)}</div></div>
      <div class="cp-legend"><span>${t("已有安排", "GC calendar")}</span><span>${t("本机方案", "My plan")}</span><span>${t("预览", "Preview")}</span><span>${t("冲突", "Overlap")}</span></div>
      <div class="cp-scroll"><div class="cp-grid" style="min-width:${minWidth}px;--days:${widths.map((w) => `minmax(${w}px, 1fr)`).join(" ")};--periods:${periods.length}">
       <div class="cp-dates"><span></span>${head}</div>
       <div class="cp-times"><div>${periods.map((p) => `<time style="top:${pos(p.start)}%">${hm(p.start)}</time>`).join("")}</div>${body}</div>
      </div></div>`;
    week.querySelector(".cp-scroll")!.scrollTop = scrollY;
  }
  private renderFooter() {
    const t = this.t,
      data = this.data!,
      item = data.classes.find((s) => s.id === this.active);
    const candidate = this.calendars.get(this.active);
    const n = this.plan.length;
    const credits = this.plan.every((s) => s.credits != null)
      ? this.plan.reduce((count, s) => count + s.credits!, 0)
      : null;
    let caption =
      t("本机方案", "My plan") +
      " · " +
      n +
      t(" 门", " courses") +
      (credits != null && n ? " / " + credits + t(" 学分", " cr") : "");
    let detail = t(
      "仅在本机排课，不会提交到学校。",
      "Local planning only. No registration requests.",
    );
    let controls = "";
    if (item) {
      caption = esc(this.caption(item));
      if (candidate) {
        const inPlan = this.plan.some((x) => x.id === item.id);
        const hasOther = this.plan.some((x) => x.course === item.course);
        const kind = this.already(item)
          ? t("GC 已有安排", "GC calendar")
          : inPlan
            ? t("本机方案", "Local plan")
            : t("预览", "Preview");
        caption = kind + " · " + caption;
        const hits = collisions(candidate, this.selection());
        const first = hits[0];
        if (first) {
          detail = `<span class="cp-warning">${t("重叠 ", "Overlaps ")}${hits.length}/${candidate.meetings.length}${t(" 节", " periods")} · ${short(first.row.date)} ${hm(first.row.start)} · ${esc(first.hits.map((x) => x.title).join(" / "))}</span>`;
          controls += button("jump", t("定位冲突", "Show overlap"));
        } else
          detail =
            data.complete && !this.hasUnknownTimes()
              ? t(
                  "按实际日期核对，未发现重叠",
                  "No overlaps on scheduled dates",
                )
              : t(
                  "已有安排不完整，冲突待核对",
                  "Incomplete calendar, check for overlaps",
                );
        const dates = [
          ...new Set(candidate.meetings.map((meeting) => meeting.date)),
        ].sort();
        const range =
          dates.length > 1 ? dates[0] + " – " + dates.at(-1) : dates[0];
        detail +=
          " · " +
          t(
            `核对 GC 日历与本机方案，共 ${dates.length} 个上课日`,
            `Checked GC and local plan across ${dates.length} class days`,
          ) +
          " (" +
          esc(range) +
          ")";
        if (
          !this.already(item) &&
          data.existing.some((x) => x.course === item.course)
        )
          detail +=
            " · " +
            t("已有同课班次", "Another section is already on the calendar");
        if (!this.already(item))
          controls += button(
            inPlan ? "remove" : "add",
            inPlan
              ? t("从方案移除", "Remove")
              : hasOther
                ? t("替换方案中的班次", "Replace in plan")
                : t("加入本机方案", "Add to local plan"),
            `class="cp-primary" data-id="${esc(item.id)}"`,
          );
      } else
        detail = this.failed.has(item.id)
          ? t("教学时间待核对，请重试", "Calendar unavailable. Try again.")
          : t("读取教学日历…", "Loading calendar…");
    }
    if (!data.complete && !item)
      detail = t(
        "个人日历不完整，冲突待核对",
        "Incomplete calendar, check for overlaps",
      );
    const warnings = [this.warning];
    if (this.stale)
      warnings.push(
        t(
          "刷新失败，仍显示上次读取的课程。",
          "Refresh failed. Showing the last successful read.",
        ),
      );
    if (this.hasUnknownTimes())
      warnings.push(
        t(
          "方案中有班次时间待核对，暂未画入课表。",
          "Some saved classes have no verified times and are hidden from the timetable.",
        ),
      );
    this.panel.querySelector<HTMLElement>(".cp-footer")!.innerHTML =
      `<div><b>${caption}</b><small>${detail}</small>${warnings
        .filter(Boolean)
        .map((w) => `<small class="cp-warning">${esc(w)}</small>`)
        .join("")}</div><div>${controls}</div>`;
  }
  private async choose(item: Section) {
    const gen = this.generation;
    this.active = item.id;
    const existing = this.data!.existing.find((x) => x.id === item.id);
    if (existing) this.calendars.set(item.id, existing);
    const reading = this.lookup(item, gen);
    this.paint();
    await reading;
    if (gen !== this.generation) return;
    const candidate = this.calendars.get(item.id);
    if (
      this.active === item.id &&
      candidate?.meetings.length &&
      !candidate.meetings.some((x) => monday(x.date) === this.date)
    )
      this.date = monday(candidate.meetings[0]!.date);
    this.paint();
    if (this.active === item.id) this.focusBlock(item.id);
  }
  private focusBlock(id: string, conflict = false) {
    const block = Array.from(
      this.panel.querySelectorAll<HTMLElement>(
        conflict ? ".cp-block.overlap" : ".cp-block",
      ),
    ).find((b) => b.dataset.id === id);
    block?.scrollIntoView({ block: "center", inline: "nearest" });
  }
  private act(action: string, id: string) {
    if (action === "retry") return void this.load();
    if (action === "login") return this.source.login();
    if (action === "atlas") return this.source.atlas(id);
    const data = this.data;
    if (!data || !this.round) return;
    const prev = this.tab;
    const candidate = this.calendars.get(this.active);
    if (action === "facts") return void this.loadFacts(id);
    if (action === "directory")
      return this.source.open(this.facts.get(id)?.directory ?? courseCatalog);
    if (action === "compare") return void this.compare();
    if (["plan", "catalog", "expand", "section"].includes(action))
      this.cancelComparison();
    switch (action) {
      case "clear": {
        const input =
          this.panel.querySelector<HTMLInputElement>("[data-search]")!;
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
        return;
      }
      case "toggle":
        this.showingWeek = !this.showingWeek;
        break;
      case "catalog":
      case "plan":
        this.tab = action;
        this.active = "";
        break;
      case "expand":
        this.code = this.code === id ? "" : id;
        this.active = "";
        break;
      case "section": {
        const section = data.classes.find((x) => x.id === id);
        if (section) void this.choose(section);
        return;
      }
      case "add":
      case "remove": {
        if (
          action === "add" &&
          (!candidate || candidate.id !== id || this.already(candidate))
        )
          return;
        this.plan =
          action === "add"
            ? withSection(this.plan, candidate!)
            : this.plan.filter((x) => x.id !== id);
        const ok = this.source.savePlan(
          this.round.id,
          this.plan.map((row) => row.id),
        );
        this.warning = ok
          ? ""
          : this.t(
              "仅本次有效，无法保存到本机。",
              "Changes could not be saved.",
            );
        if (action === "remove") this.active = "";
        break;
      }
      case "prev":
      case "next":
        this.date = day(this.date, action === "prev" ? -7 : 7);
        break;
      case "jump": {
        const hit = candidate && collisions(candidate, this.selection())[0];
        if (hit) {
          this.date = monday(hit.row.date);
          this.showingWeek = true;
        }
        break;
      }
    }
    this.clampDate();
    this.paint();
    if ((action === "jump" || action === "toggle") && this.showingWeek)
      this.focusBlock(this.active, action === "jump");
    if (prev !== this.tab) this.panel.querySelector(".cp-list")!.scrollTop = 0;
  }
}
