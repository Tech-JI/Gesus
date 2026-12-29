import { api } from "./native";
import type { BrowserState } from "./types";
import type { OfficialNotice } from "./calendar-rules";
import {
  mergeNotices,
  addDays,
  installYear,
  shanghaiDay,
  type AcademicYear,
} from "./calendar";

type Cache = {
  checked: string;
  years: AcademicYear[];
  listed: boolean;
  notices?: OfficialNotice[];
  noticesChecked?: string;
};
let cache: Cache = { checked: "", years: [], listed: false };
let initialized = false,
  attempt = "",
  enabled = false;
export const calendarStatus = {
  busy: false,
  failed: false,
  noticeFailed: false,
  enabled: false,
  cache,
};
export function syncCalendar(
  state: BrowserState,
  day: string,
  changed: () => void,
  force = false,
) {
  if (!state.native || state.private) return;
  enabled = calendarStatus.enabled = !!state.prefs.campus_consent;
  if (
    calendarStatus.busy ||
    (!force && initialized && (!enabled || day === attempt))
  )
    return;
  calendarStatus.busy = true;
  void (async () => {
    if (!initialized) {
      initialized = true;
      const value = (await api("academicCalendar.cache")).cache as Cache | null;
      if (value) {
        for (const data of value.years) installYear(data);
        if (value.notices) mergeNotices(value.notices);
        cache = calendarStatus.cache = value;
        changed();
      }
    }
    if (!enabled) return;
    attempt = day;
    const refreshYear = force || day !== cache.checked;
    const refreshNotices =
      force || !cache.noticesChecked || addDays(cache.noticesChecked, 7) <= day;
    if (!refreshYear && !refreshNotices) return;
    const next = { ...cache };
    changed();
    const [annual, notices] = await Promise.allSettled([
      (async () => {
        if (!refreshYear) return;
        const { year, pdf, source, listed } = await api(
          "academicCalendar.refresh",
        );
        const { readCalendar } = await import("./calendar-reader");
        const data = await readCalendar(pdf, year, source);
        if (year < (cache.years[0]?.year ?? 2026))
          throw Error("Older calendar");
        installYear(data);
        next.checked = shanghaiDay();
        next.years = [
          data,
          ...cache.years.filter((y) => y.year !== year),
        ].slice(0, 4);
        next.listed = listed;
      })(),
      (async () => {
        if (!refreshNotices) return;
        const response = await api("academicCalendar.notices");
        next.notices = mergeNotices(response.notices);
        next.noticesChecked = day;
      })(),
    ]);
    calendarStatus.failed = annual.status === "rejected";
    calendarStatus.noticeFailed = notices.status === "rejected";
    if (
      next.checked === cache.checked &&
      next.noticesChecked === cache.noticesChecked &&
      annual.status === "rejected" &&
      notices.status === "rejected"
    )
      return;
    await api("academicCalendar.save", { cache: next });
    cache = calendarStatus.cache = next;
  })()
    .catch(() => {
      calendarStatus.failed = true;
    })
    .finally(() => {
      calendarStatus.busy = false;
      changed();
    });
}
