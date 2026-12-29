import { shanghaiDay } from "./calendar.ts";
import { lessonTime } from "./lesson-time.ts";

export const transferMinutes = 15;
export function studyWindows(
  day: string,
  rows: { period: string }[] | undefined,
  duration: number,
  now = new Date(),
) {
  const today = shanghaiDay(now);
  if (!rows || day < today || !Number.isInteger(duration) || duration <= 0)
    return;
  const occupied = [];
  for (const row of rows) {
    const interval = lessonTime(row.period);
    if (!interval) return;
    occupied.push(interval);
  }
  const start = Date.parse(day + "T00:00:00+08:00");
  if (!Number.isFinite(start) || shanghaiDay(new Date(start)) !== day) return;
  // Only suggest time in this planning window. Venue hours are checked on site.
  let cursor = Math.max(480, Math.ceil((now.getTime() - start) / 300000) * 5);
  const result: { from: number; to: number }[] = [];
  function gap(to: number) {
    if (to - cursor >= duration) result.push({ from: cursor, to });
  }
  for (const { from, to } of occupied.sort((a, b) => a.from - b.from)) {
    gap(from - transferMinutes);
    cursor = Math.max(cursor, to + transferMinutes);
  }
  gap(22 * 60);
  return result;
}
