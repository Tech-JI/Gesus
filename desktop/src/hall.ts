import { longbin } from "./longbin";
import { nameplate } from "./nameplate";
const letters = nameplate.map((path) => new Path2D(path));
const geometry = longbin();
let manual: boolean | undefined;
export function mountHall(canvas: HTMLCanvasElement, content: HTMLElement) {
  const events = new AbortController();
  const { signal } = events;

  const buffer = document.createElement("canvas");
  const c = buffer.getContext("2d")!,
    screen = canvas.getContext("2d")!;
  const button = content.querySelector<HTMLButtonElement>("#motion")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const { strokes, leaves, dust } = geometry;
  let paused = manual ?? reduced.matches,
    visible = false,
    frame = 0,
    tick = 0,
    last = 0;
  let yaw = 0.49,
    pitch = 0.265,
    hover = 0,
    tilt = 0,
    offset = 0,
    dirty = true;
  let width = 1,
    height = 1,
    ratio = 1,
    ink = "",
    base = "";
  const en = document.documentElement.lang.startsWith("en");
  function label() {
    button.textContent = paused ? "▶" : "Ⅱ";
    button.setAttribute(
      "aria-label",
      paused
        ? en
          ? "Play particles"
          : "播放粒子动效"
        : en
          ? "Pause particles"
          : "暂停粒子动效",
    );
  }
  label();
  function request() {
    if (visible && !frame) frame = requestAnimationFrame(draw);
  }
  function resize() {
    ratio = Math.min(devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    buffer.width = canvas.width = width * ratio;
    buffer.height = canvas.height = height * ratio;
    dirty = true;
    request();
  }
  function draw(time: number) {
    frame = 0;
    if (!visible || !buffer.width || !buffer.height) return;
    const mobile = width < 450;
    const dt = Math.min(64, time - last);
    const dy = 0.49 + hover * 0.29 - offset * 0.28 - yaw;
    const dp = 0.265 + tilt * 0.13 + offset * 0.29 - pitch;
    const moving = !paused && Math.abs(dy) + Math.abs(dp) > 0.0008;
    if (!dirty && !moving && !paused && dt < (mobile ? 48 : 32)) {
      request();
      return;
    }
    last = time;
    if (!paused) tick += dt * 0.001;
    if (moving) {
      yaw += dy * 0.14;
      pitch += dp * 0.14;
      dirty = true;
    }
    const ca = Math.cos(yaw),
      sa = Math.sin(yaw),
      ce = Math.cos(pitch),
      se = Math.sin(pitch);
    const scale = Math.min(
      width / 117,
      height / (42 * ce + (80 * sa + 42 * ca) * se + 5),
    );
    const X = (x: number, z: number) =>
      width * 0.49 + scale * (x * ca + (z - 21) * sa);
    const Y = (x: number, z: number, h: number) =>
      height * 0.486 + scale * ((x * sa - (z - 21) * ca) * se - (h - 14) * ce);
    if (dirty) {
      const style = getComputedStyle(canvas);
      ink = style.getPropertyValue("--accent").trim();
      base = style.getPropertyValue("--bg").trim();
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, width, height);
      c.strokeStyle = ink;
      for (const { points, tint, alpha, width: w } of strokes) {
        c.beginPath();
        for (const [x, z, h] of points) c.lineTo(X(x, z), Y(x, z, h));
        if (tint !== undefined) {
          c.closePath();
          c.globalAlpha = 1;
          c.fillStyle = base;
          c.fill();
          c.globalAlpha = tint;
          c.fillStyle = ink;
          c.fill();
        }
        c.globalAlpha = alpha;
        c.lineWidth = w * (mobile ? 0.78 : 1);
        c.stroke();
      }
      c.fillStyle = ink;
      c.globalAlpha = 1;
      letters.forEach((glyph, i) => {
        c.save();
        c.transform(
          scale * ca * 1.75,
          scale * sa * se * 1.75,
          0,
          -scale * ce * 1.75,
          X(-35.8, 0),
          Y(-35.8, 0, 19.6 - i * 2.2),
        );
        c.fill(glyph);
        c.restore();
      });
      leaves.forEach(([x, z, h], i) => {
        const s = ((i % 3) * 0.44 + 0.62) * (mobile ? 0.68 : 1);
        c.globalAlpha = 0.35 + (i % 6) / 10;
        c.fillRect(X(x, z), Y(x, z, h), s, s);
      });
      dirty = false;
    }
    screen.setTransform(1, 0, 0, 1, 0, 0);
    screen.clearRect(0, 0, canvas.width, canvas.height);
    screen.globalAlpha = 1;
    screen.drawImage(buffer, 0, 0);
    screen.setTransform(ratio, 0, 0, ratio, 0, 0);
    screen.fillStyle = ink;
    for (let i = 0; i < dust.length; i += mobile ? 3 : 1) {
      const [x, z, h] = dust[i]!;
      const phase = (tick * 0.24 + i * 0.618) % 1,
        lift = phase ** 3;
      const wave = Math.max(0, Math.sin(tick * 1.1 - x * 0.07 - z * 0.08)) ** 4;
      const s = (0.64 + (i % 5) * 0.27 + wave * 0.5) * (mobile ? 0.7 : 1);
      screen.globalAlpha = (1 - lift) * (0.22 + wave * 0.75);
      screen.fillRect(
        X(x + lift * (8 + wave * 13), z),
        Y(x, z, h + lift * (5 + wave * 22)),
        s,
        s,
      );
    }
    if (!paused) request();
  }
  function scroll() {
    offset = Math.min(1, Math.max(0, content.scrollTop / 360));
    request();
  }
  content.addEventListener("scroll", scroll, { passive: true, signal });
  scroll();
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || paused) return;
    hover = (e.offsetX / width) * 2 - 1;
    tilt = (e.offsetY / height) * 2 - 1;
    request();
  });
  canvas.addEventListener("pointerleave", () => {
    hover = tilt = 0;
    request();
  });
  function pause(value: boolean) {
    paused = value;
    label();
    dirty = true;
    request();
  }

  button.onclick = () => pause((manual = !paused));
  reduced.addEventListener(
    "change",
    () => {
      manual = undefined;
      pause(reduced.matches);
    },
    { signal },
  );
  const theme = new MutationObserver(() => {
    dirty = true;
    request();
  });
  theme.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  const size = new ResizeObserver(resize);
  size.observe(canvas);
  const visibility = new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    request();
  });
  visibility.observe(canvas);
  return () => {
    events.abort();
    size.disconnect();
    visibility.disconnect();
    theme.disconnect();
    cancelAnimationFrame(frame);
  };
}
