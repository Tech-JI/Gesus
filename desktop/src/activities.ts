import { lessonTime } from "./lesson-time.ts";
export type Interests = {
  include: string;
  exclude: string;
  conflict: "off" | "warn" | "hide";
  strict: boolean;
  open: boolean;
  days: number;
};
export const initialInterests: Interests = {
  include: "",
  exclude: "",
  conflict: "warn",
  strict: false,
  open: false,
  days: 30,
};
export type Activity = {
  id: number | string;
  source?: "sjtu" | "gc";
  registration?: "open" | "closed" | "full" | "info";
  name: string;
  sponsor: string;
  place: string;
  time: (string | null)[];
  window: (string | null)[];
  capacity: number | null;
  taken: number | null;
};
const keywords = (s: string) => [
  ...new Set(
    s
      .split(/[,，;；、\n]/)
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  ),
];
const date = (raw?: string | null) =>
  typeof raw === "string" && raw.trim()
    ? Date.parse(
        raw
          .trim()
          .replace(" ", "T")
          .replace(/(?<!Z)(?<![+-]\d\d:\d\d)$/, "+08:00"),
      )
    : NaN;
type Schedule = (day: string) => { period: string }[] | undefined;
// Shanghai timetable https://sais.sjtu.edu.cn/bksrcpy/523.html
function checkTime(start: number, end: number, schedule?: Schedule) {
  if (!schedule || !Number.isFinite(start)) return "unknown";
  const day = new Date(start + 8 * 3600000).toISOString().slice(0, 10);
  const rows = schedule(day);
  if (!rows) return "unknown";
  const midnight = date(day + " 00:00");
  let unknown = !(end > start && end <= midnight + 86400000),
    close = false;
  for (const { period } of rows) {
    const time = lessonTime(period);
    if (!time) {
      unknown = true;
      continue;
    }
    const from = midnight + time.from * 60000,
      to = midnight + time.to * 60000;
    if (start < to && (start >= from || end > from)) return "conflict";
    if (
      (start >= to && start - to < 900000) ||
      (end <= from && from - end < 900000)
    )
      close = true;
  }
  return close ? "close" : unknown ? "unknown" : "free";
}
export function recommend(
  items: Activity[],
  prefs: Interests,
  now: number,
  schedule?: Schedule,
) {
  const wanted = keywords(prefs.include),
    blocked = keywords(prefs.exclude),
    day = 86400000;
  const seen = new Set<string>();
  return items
    .flatMap((a) => {
      const source = a.source ?? "sjtu",
        key = source + ":" + a.id;
      if (
        (source !== "sjtu" && source !== "gc") ||
        !(typeof a.id === "string" || Number.isSafeInteger(a.id)) ||
        !/^[1-9]\d{0,29}$/.test(String(a.id)) ||
        !a.name ||
        seen.has(key)
      )
        return [];
      seen.add(key);
      const url =
        source === "gc"
          ? "https://events.gc.sjtu.edu.cn/activities/" + a.id
          : "https://activity.sjtu.edu.cn/activity/detail/" + a.id;
      const text = [a.name, a.sponsor, a.place].join(" ").toLowerCase();
      const matches = wanted.filter((x) => text.includes(x));
      if (
        blocked.some((x) => text.includes(x)) ||
        (prefs.strict && wanted.length && !matches.length)
      )
        return [];
      const start = date(a.time?.[0]),
        end = date(a.time?.[1]),
        from = date(a.window?.[0]),
        to = date(a.window?.[1]);
      if (
        (Number.isFinite(end) ? end : start) < now ||
        start > now + prefs.days * day ||
        to < now
      )
        return [];
      const remaining =
        Number(a.capacity) > 0 && a.taken != null
          ? Math.max(0, Number(a.capacity) - Number(a.taken))
          : null;
      const state =
        a.registration === "closed"
          ? "closed"
          : a.registration === "full" ||
              (a.registration === "open" && remaining === 0)
            ? "full"
            : a.registration === "open"
              ? "open"
              : from > now
                ? "soon"
                : !(from <= now && to >= now)
                  ? "info"
                  : remaining === 0
                    ? "full"
                    : "open";
      if (state === "closed" && !(start >= now)) return [];
      if (prefs.open && state !== "open") return [];
      const timing =
        prefs.conflict === "off" ? undefined : checkTime(start, end, schedule);
      if (prefs.conflict === "hide" && timing === "conflict") return [];
      const rank =
        matches.length * 12 +
        { open: 8, soon: 5, info: 2, full: 0, closed: -1 }[state] +
        (to > now && to - now < day ? 1 : 0);
      return [{ ...a, url, timing, matches, remaining, state, rank, start }];
    })
    .sort(
      (a, b) =>
        b.rank - a.rank ||
        a.start - b.start ||
        String(b.id).localeCompare(String(a.id), "en", { numeric: true }),
    );
}
