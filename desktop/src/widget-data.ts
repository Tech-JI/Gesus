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

export function objectRows(value: unknown) {
  return (
    Array.isArray(value) &&
    value.every(
      (row) => row !== null && typeof row === "object" && !Array.isArray(row),
    )
  );
}

export function failureReason(error: unknown) {
  const status = error instanceof Error ? error.message : "";
  if (/timeout|timed out|超时/i.test(status)) return "timeout";
  if (/needs_login|请先登录/i.test(status)) return "needs_login";
  if (/offline|failed to fetch|网络连接失败/i.test(status)) return "offline";
  return "unavailable";
}

export class WidgetData<T> {
  value?: T;
  busy = false;
  failed = false;
  reason = "";
  updatedAt = 0;
  expiresAt = 0;
  private next = 0;

  load(
    read: () => Promise<{ result: T; checked?: number }>,
    interval: Interval,
    force = false,
  ) {
    const started = Date.now();
    if (this.busy || (!force && started < this.next)) return;
    this.busy = true;
    return (async () => {
      try {
        const { result, checked } = await read();
        if (result == null) throw Error("Missing data");
        this.value = result;
        this.failed = false;
        this.reason = "";
        this.updatedAt =
          checked || (interval === "daily" ? started : Date.now());
        this.expiresAt = this.next = nextRead(this.updatedAt, interval);
      } catch (error) {
        this.failed = true;
        this.reason = failureReason(error);
        this.next = Date.now() + 5 * minute;
      } finally {
        this.busy = false;
      }
    })();
  }
}
