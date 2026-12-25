export const TAB_MIME = "application/x-gesus-tab+json";
export interface TabDrag {
  tab: number;
  window: number;
  session: string;
}
export function parseTabDrag(value: string, session: string): TabDrag | null {
  try {
    const d = JSON.parse(
      value.startsWith("GesusTab\n") ? value.slice(9) : value,
    );
    if (
      typeof session !== "string" ||
      !session ||
      d.session !== session ||
      !Number.isSafeInteger(d.tab) ||
      d.tab < 1 ||
      !Number.isSafeInteger(d.window) ||
      d.window < 1
    )
      return null;
    return { tab: d.tab, window: d.window, session: d.session };
  } catch {
    return null;
  }
}
export const legacyTabMarker = (value: string) =>
  /^tab:\d+$/.test(value.trim());
