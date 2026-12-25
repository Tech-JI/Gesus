export type Interests = {
  include: string;
  exclude: string;
  strict: boolean;
  open: boolean;
  days: number;
};
export const initialInterests: Interests = {
  include: "",
  exclude: "",
  strict: false,
  open: false,
  days: 30,
};
export type Activity = {
  id: number;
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
export function recommend(items: Activity[], prefs: Interests, now: number) {
  const wanted = keywords(prefs.include),
    blocked = keywords(prefs.exclude),
    day = 86400000;
  const seen = new Set<number>();
  return items
    .flatMap((a) => {
      if (!Number.isSafeInteger(a.id) || !a.name || seen.has(a.id)) return [];
      seen.add(a.id);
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
        from > now
          ? "soon"
          : !(from <= now && to >= now)
            ? "info"
            : remaining === 0
              ? "full"
              : "open";
      if (prefs.open && state !== "open") return [];
      const rank =
        matches.length * 12 +
        { open: 8, soon: 5, info: 2, full: 0 }[state] +
        (to > now && to - now < day ? 1 : 0);
      return [{ ...a, matches, remaining, state, rank, start }];
    })
    .sort((a, b) => b.rank - a.rank || a.start - b.start || b.id - a.id);
}
