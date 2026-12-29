import { syncLabel } from "./sync-status";
import { canReadCampus } from "./campus-account";
import { api } from "./native";
import { tr } from "./i18n";
import { icon, escapeHTML as esc } from "./icons";
import type { BrowserState, Preferences } from "./types";
import { entryText, failureStatus, PlannerView } from "./planner-view";
import {
  parseCalendar,
  parsePreview,
  parseRounds,
  atlasTarget,
  courseFacts,
} from "./gc-data";
import {
  visibleRounds,
  sectionNumber,
  type Meeting,
  type Round,
  type Preview,
} from "./planner";
import "./planner.css";

const cacheLifetime = 300_000;

type Options = {
  state: () => BrowserState;
  prefs: () => Preferences;
  save: () => void;
  open: (url: string) => void;
  show: (name: string, html: string) => void;
  login: () => void;
};
type Lookup =
  | { kind: "rounds" }
  | { kind: "preview"; round: string }
  | { kind: "calendar"; section: string };
async function read(params: Lookup) {
  const response = await api("campus.query", { service: "planner", ...params });
  if (response.status) throw Error(response.status);
  return response.result;
}

interface Snapshot {
  rounds: Round[];
  round: string;
  data: Preview;
  at: number;
}
async function getPreview(round: string) {
  const raw = await read({ kind: "preview", round });
  if (raw === null) return null;
  const data = parsePreview(raw.preview, round, raw.axis, raw.occupied);
  if (data) {
    data.scope = /^[a-f0-9]{64}$/.test(raw.scope) ? raw.scope : "";
    if (
      data.complete &&
      Array.isArray(raw.confirmed) &&
      raw.confirmed.every((id: unknown) =>
        data.existing.some((s) => s.id === id),
      )
    ) {
      data.confirmed = raw.confirmed;
    }
  }
  return data;
}
export function courseEntry(o: Options) {
  let latest: Snapshot | undefined;
  let pending: Promise<Snapshot | null> | undefined;
  let modal: PlannerView | undefined;
  let status: Parameters<typeof entryText>[0] = "idle";
  let serial = 0;
  const atlasCache = new Map<string, string>();
  // Calendar records live only as long as the exact preview they were read for.
  const meetings = new WeakMap<Preview, Map<string, Promise<Meeting[]>>>();
  const temporaryPlans = new Map<string, string[]>();
  function connected() {
    return canReadCampus(o.state()) && o.prefs().campus_consent === true;
  }
  function update(value: typeof status) {
    status = value;
    if (status === "closed" || status === "login" || status === "idle")
      latest = undefined;
    document
      .querySelectorAll<HTMLElement>("[data-planner-entry]")
      .forEach((el) => {
        el.innerHTML = contents();
      });
  }
  function sourceLabel() {
    if (!latest) return "";
    return syncLabel({
      updatedAt: latest.at,
      expiresAt: latest.at + cacheLifetime,
      failed: status === "busy" || status === "unavailable",
      busy: status === "loading",
      partial: !latest.data.confirmed,
    });
  }
  function contents() {
    if (!latest) {
      return `<span class="cp-empty">${icon("calendar")}<span>GC · ${entryText(status, tr)}</span>${icon("forward")}</span>`;
    }
    const { data } = latest;
    const enrolled = data.existing.filter((row) =>
      data.confirmed?.includes(row.id),
    );
    const count = data.confirmed
      ? tr(`本轮已录取 ${enrolled.length} 个班`, `${enrolled.length} confirmed`)
      : tr("录取结果待核对", "Results unavailable");
    const rows = enrolled
      .map((row) => {
        const section = sectionNumber(row, data.term);
        return `<span class="cp-receipt">${icon("check")}<b title="${esc(row.title)}" data-user-content>${esc(row.title)}</b><small>${esc(row.code)}${section ? " · " + esc(section) : ""}</small></span>`;
      })
      .join("");
    const message = !data.confirmed
      ? tr(
          "未取得完整录取记录，点击查看本轮课程",
          "Results incomplete. Browse sections",
        )
      : tr("暂无确认录取的班次，点击试排", "Plan a section while you wait");
    return `<span class="cp-count"><strong>GC · ${esc(count)}</strong><small>${esc(data.term)}</small></span>
       <small class="cp-source"><span data-planner-status>${esc(sourceLabel())}</span> · ${tr("不含本机方案", "Excludes local plans")}</small>
       <span class="cp-receipts">${rows || `<span class="cp-empty-list">${tr(`本轮 ${data.classes.length} 个教学班`, `${data.classes.length} sections`)} · ${message}</span>`}</span>`;
  }
  function widget() {
    return `<button type="button" class="cp-entry" data-planner-entry aria-haspopup="dialog">${contents()}</button>`;
  }
  function reset() {
    serial++;
    modal?.destroy();
    modal = undefined;
    temporaryPlans.clear();
    pending = undefined;
    document
      .querySelector<HTMLDialogElement>("dialog[open]:has(.cp-panel)")
      ?.close();
    update("idle");
  }
  async function atlas(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!code) return;
    const cached = atlasCache.get(code);
    if (cached) {
      o.open(cached);
      return;
    }
    let target = atlasTarget(code);
    try {
      target = atlasTarget(code, (await api("ui.atlas", { code })).result);
      if (target.includes("/course/")) atlasCache.set(code, target);
    } catch {
      /* The code search URL also works when the lookup fails. */
    }
    o.open(target);
  }
  // The home card and dialog share one lookup, even if the user opens it mid-load.
  async function discover(ticket: number): Promise<Snapshot | null> {
    const rounds = visibleRounds(parseRounds(await read({ kind: "rounds" })));
    if (!rounds.length || ticket !== serial) return null;
    const round = rounds[0]!.id;
    const data = await getPreview(round);
    return data ? { rounds, round, data, at: Date.now() } : null;
  }
  async function check() {
    if (latest) {
      const label = sourceLabel();
      for (const el of document.querySelectorAll("[data-planner-status]")) {
        if (el.textContent !== label) el.textContent = label;
      }
    }
    if (
      document.hidden ||
      status !== "idle" ||
      !document.querySelector("[data-planner-entry]")
    )
      return;
    if (!connected()) {
      update("login");
      return;
    }
    const ticket = serial;
    update("loading");
    const job = discover(ticket);
    pending = job;
    try {
      const snapshot = await job;
      if (ticket === serial) {
        latest = snapshot ?? undefined;
        update(latest ? "ready" : "closed");
      }
    } catch (e) {
      if (ticket === serial) update(failureStatus(e));
    } finally {
      if (pending === job) pending = undefined;
    }
  }
  function start() {
    if (!connected()) {
      o.login();
      return;
    }
    const ticket = serial;
    let rounds: Round[] = [];
    let initial =
      pending ??
      (latest &&
      status === "ready" &&
      Date.now() - latest.at < cacheLifetime &&
      visibleRounds(latest.rounds).some((r) => r.id === latest!.round)
        ? Promise.resolve(latest)
        : undefined);
    let cached: Snapshot | null = null;
    let current: Preview | null = null;
    let scope = "";
    let directory: Promise<unknown> | undefined;
    o.show(tr("模拟选课", "Course planner"), '<div class="cp-panel"></div>');
    const panel = document.querySelector<HTMLElement>(
      "dialog[open] .cp-panel",
    )!;
    modal?.destroy();
    const view = new PlannerView(
      panel,
      {
        sourceLabel,
        async rounds() {
          if (initial) {
            const first = initial;
            initial = undefined;
            cached = await first;
            rounds = cached?.rounds ?? [];
          } else {
            rounds = parseRounds(await read({ kind: "rounds" }));
          }
          return rounds;
        },
        async preview(round) {
          const saved = cached;
          cached = null;
          if (saved?.round === round) return saved.data;
          return getPreview(round);
        },
        async section(section, term) {
          const data = current;
          if (
            !data ||
            data.termId !== term ||
            !data.classes.some((x) => x.id === section)
          )
            throw Error("invalid_section");
          let cache = meetings.get(data);
          if (!cache) {
            cache = new Map();
            meetings.set(data, cache);
          }
          let job = cache.get(section);
          if (!job) {
            job = read({ kind: "calendar", section }).then((raw) => {
              const list = parseCalendar(raw, term, section);
              if (
                list.some(
                  (m) =>
                    !data.periods.some(
                      (p) => m.start >= p.start && m.end <= p.end,
                    ),
                )
              )
                throw Error("periods_changed");
              return list;
            });
            cache.set(section, job);
            job.catch(() => cache.delete(section));
          }
          return job;
        },
        readPlan(data, round) {
          if (ticket !== serial || modal !== view) return [];
          current = data;
          if (latest?.data !== data)
            latest = { rounds, round, data, at: Date.now() };
          scope = data.scope || "";
          if (!scope) return temporaryPlans.get(round) || [];
          const slots = o.prefs().course_plans?.[scope] || [];
          return slots.map(
            (token) => data.classes.find((x) => x.token === token)?.id || "",
          );
        },
        savePlan(round, ids) {
          if (!current || ticket !== serial || modal !== view || !connected())
            return false;
          if (!scope) {
            temporaryPlans.set(round, ids);
            return false;
          }
          if (ids.length > 60) return false;
          const tokens = ids.map(
            (id) => current!.classes.find((x) => x.id === id)?.token || "",
          );
          if (tokens.some((token) => !/^[a-f0-9]{64}$/.test(token)))
            return false;
          const plans = (o.prefs().course_plans ??= {});
          if (!(scope in plans) && Object.keys(plans).length >= 128)
            return false;
          if (tokens.length) plans[scope] = tokens;
          else delete plans[scope];
          o.save();
          return true;
        },
        async facts(code) {
          directory ??= api("ui.atlas", { directory: true })
            .then((r) => r.result)
            .catch(() => null);
          const [catalog, result] = await Promise.all([
            directory,
            api("ui.atlas", { code })
              .then((r) => r.result)
              .catch(() => null),
          ]);
          if (!catalog) directory = undefined;
          const target = atlasTarget(code, result);
          if (target.includes("/course/"))
            atlasCache.set(code.trim().toUpperCase(), target);
          return courseFacts(code, result, catalog);
        },
        open: o.open,
        login: o.login,
        atlas,
      },
      tr,
      (s) => {
        if (ticket === serial && modal === view) update(s);
      },
    );
    modal = view;
    panel.closest("dialog")!.addEventListener(
      "close",
      () => {
        view.destroy();
        if (modal === view) {
          modal = undefined;
          if (status === "loading" && !pending)
            update(latest ? "ready" : "idle");
        }
      },
      { once: true },
    );
    void view.load(undefined, latest?.round);
  }
  return { widget, check, reset, start };
}
