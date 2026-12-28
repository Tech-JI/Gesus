// Per-session resources. A failed refresh leaves the last good value intact.
// Only the owner decides when it is visible enough to request fresh data.
export const minute = 60_000;
export type Interval = number | "daily";
export function nextRead(now: number, interval: Interval) {
  if (interval !== "daily") return now + interval;
  const shanghai = 8 * 60 * minute;
  const day = 24 * 60 * minute;
  return (Math.floor((now + shanghai) / day) + 1) * day - shanghai;
}

export class WidgetData<T> {
  value?: T;
  busy = false;
  failed = false;
  private next = 0;

  load(read: () => Promise<T>, interval: Interval, force = false) {
    if (this.busy || (!force && Date.now() < this.next)) return;
    this.busy = true;
    return (async () => {
      try {
        const value = await read();
        if (value == null) throw Error("Missing data");
        this.value = value;
        this.failed = false;
        this.next = nextRead(Date.now(), interval);
      } catch {
        this.failed = true;
        this.next = Date.now() + 5 * minute;
      } finally {
        this.busy = false;
      }
    })();
  }
}
