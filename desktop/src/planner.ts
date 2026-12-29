// Dates and times are the campus' local values, independent of the device time zone.
export interface Round {
  id: string;
  name: string;
  start: string;
  end: string;
}
export interface Meeting {
  date: string;
  start: string;
  end: string;
  room: string;
}
export interface Section {
  token?: string;
  id: string;
  course: string;
  code: string;
  title: string;
  label: string;
  teacher: string;
  credits: number | null;
  used: number | null;
  limit: number | null;
}
export interface Scheduled extends Section {
  meetings: Meeting[];
}
export interface Preview {
  scope?: string;
  term: string;
  termId: string;
  classes: Section[];
  periods: { start: string; end: string }[];
  existing: Scheduled[];
  confirmed?: string[];
  complete: boolean;
}

function stamp(value: string) {
  const parts = value.match(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)(:\d\d)?$/);
  if (!parts) return NaN;
  return Date.parse(parts[1] + "T" + parts[2] + (parts[3] || "") + "+08:00");
}
export function visibleRounds(rounds: Round[], now = Date.now()) {
  return rounds
    .filter((r) => stamp(r.start) < stamp(r.end) && now < stamp(r.end))
    .sort((a, b) => stamp(a.start) - stamp(b.start));
}
export function isPreview(round: Round, now = Date.now()) {
  return stamp(round.start) > now;
}
export function monday(date: string) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function dayIndex(date: string) {
  return (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7;
}
// The GC calendar can contain one row for each period of a single meeting.
// Count each affected period once, even if several other sections share it.
export function collisions(candidate: Scheduled, others: Scheduled[]) {
  const conflicts = [];
  for (const row of candidate.meetings) {
    const hits = others.filter(
      (other) =>
        other.id !== candidate.id &&
        other.meetings.some(
          (x) => x.date === row.date && x.start < row.end && row.start < x.end,
        ),
    );
    if (hits.length) conflicts.push({ row, hits });
  }
  return conflicts;
}
export function timetableBlocks(
  list: Scheduled[],
  periods: Preview["periods"],
) {
  const blocks = [];
  for (const section of list) {
    const hits = new Set(collisions(section, list).map((x) => x.row));
    let prev: (Meeting & { conflict: boolean; section: Scheduled }) | undefined;
    for (const row of section.meetings) {
      const conflict = hits.has(row);
      const index = periods.findIndex((p) => p.start === row.start);
      if (
        prev &&
        prev.date === row.date &&
        prev.conflict === conflict &&
        prev.room === row.room &&
        index > 0 &&
        periods[index - 1]?.end === prev.end &&
        minutes(row.start) - minutes(prev.end) <= 20
      ) {
        prev.end = row.end;
      } else {
        prev = { ...row, conflict, section };
        blocks.push(prev);
      }
    }
  }
  return blocks;
}
export function minutes(time: string) {
  return (
    Number(time.slice(0, 2)) * 60 +
    Number(time.slice(3, 5)) +
    Number(time.slice(6, 8)) / 60
  );
}
export function withSection(plan: Scheduled[], next: Scheduled) {
  return [...plan.filter((c) => c.course !== next.course), next];
}
export function sectionNumber(section: Section, term: string) {
  const label = section.label.toUpperCase();
  const suffix = label.slice(label.indexOf(term) + term.length);
  const raw =
    (label.includes(term) && suffix.match(/^[-_ ]+S?(\d{1,3})\b/)?.[1]) ||
    label.match(/(?:^|[^A-Z0-9])S(\d{1,3})\b/)?.[1] ||
    label.match(/^(\d{1,3})$/)?.[1];
  return raw && Number(raw) ? "S" + Number(raw) : "";
}

// GC lists individual teaching periods. Breaks between them are not class time.
export function sectionLoad(meetings: Meeting[]) {
  return {
    days: new Set(meetings.map((m) => m.date)).size,
    hours:
      Math.round(
        meetings.reduce(
          (sum, m) => sum + minutes(m.end) - minutes(m.start),
          0,
        ) / 6,
      ) / 10,
  };
}
