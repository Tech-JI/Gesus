// https://sais.sjtu.edu.cn/bksrcpy/523.html lists 13 only as part of 11–13.
export const lessonSource = "https://sais.sjtu.edu.cn/bksrcpy/523.html";
export function periodBounds(period: string) {
  if (!/^\d+(-\d+)?$/.test(period)) return;
  const [a, b = a] = String(period).split("-").map(Number);
  if (a < 1 || a > b || b > 16) return;
  return { start: a, end: b };
}
export function lessonTime(period: string) {
  const bounds = periodBounds(period);
  if (!bounds) return;
  const { start: a, end: b } = bounds;
  if (b > 13 || (b === 13 && a !== 11)) return;
  const first = (n: number) =>
    480 + Math.floor((n - 1) / 2) * 120 + (n % 2 ? 0 : 55);
  return { from: first(a), to: b === 13 ? 1220 : first(b) + 45 };
}
export function clockTime(n: number) {
  return (
    String(Math.floor(n / 60)).padStart(2, "0") +
    ":" +
    String(n % 60).padStart(2, "0")
  );
}
export function lessonLabel(period: string) {
  const times = lessonTime(period);
  return times ? clockTime(times.from) + "–" + clockTime(times.to) : "";
}
