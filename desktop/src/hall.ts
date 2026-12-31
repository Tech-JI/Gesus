import { longbin, depth, frontage, elevationScale } from "./longbin";
import { nameplate } from "./nameplate";
const letters = nameplate.map((path) => new Path2D(path));
const geometry = longbin();
// Phone tabs share the same fixed viewpoint. Keep at most two colour variants.
const phoneFrames = new Map<string, HTMLCanvasElement>();
let manual: boolean | undefined;
export function mountHall(canvas: HTMLCanvasElement, content: HTMLElement) {
  const events = new AbortController();
  const { signal } = events;

  const phone = document.documentElement.hasAttribute("data-phone");
  let buffer = document.createElement("canvas");
  const screen = canvas.getContext("2d")!;
  const button = content.querySelector<HTMLButtonElement>("#motion")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const { strokes, leaves, dust } = geometry;
  let paused = manual ?? reduced.matches,
    // Paint a paused canvas on first resize. Start animation only once in view.
    visible = paused,
    frame = 0,
    tick = 0,
    last = 0;
  const azimuth = 0.412,
    elevation = 0.21;
  let yaw = azimuth,
    pitch = elevation,
    hover = 0,
    tilt = 0,
    offset = 0,
    dirty = true;
  let width = 0,
    height = 0,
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
    if (!signal.aborted && visible && !frame && (dirty || !paused))
      frame = requestAnimationFrame(draw);
  }
  function resize() {
    const nextRatio = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (w === width && h === height && nextRatio === ratio) return;
    ratio = nextRatio;
    width = w;
    height = h;
    dirty = true;
    // Assigning a canvas size erases its pixels. Resize and paint together
    // before the compositor can display a blank frame, even when paused.
    if (visible) {
      cancelAnimationFrame(frame);
      draw(performance.now());
    }
  }
  function draw(time: number) {
    frame = 0;
    if (signal.aborted || !visible || !width || !height) return;
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      dirty = true;
    }
    const mobile = width < 450;
    const dt = Math.max(0, Math.min(64, time - last));
    const dy = Math.max(0.1, azimuth + hover * 0.245 - offset * 0.21) - yaw;
    const dp = elevation + tilt * 0.095 + offset * 0.25 - pitch;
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
      width / 137,
      height / (42 * ce + (frontage * sa + depth * ca) * se + 5),
    );
    const X = (x: number, z: number) =>
      width * 0.49 + scale * (x * ca + (z - depth / 2) * sa);
    const Y = (x: number, z: number, h: number) =>
      height * 0.486 +
      scale *
        ((x * sa - (z - depth / 2) * ca) * se - (h - 14) * ce * elevationScale);
    if (dirty) {
      const style = getComputedStyle(canvas);
      ink = style.getPropertyValue("--accent").trim();
      base = style.getPropertyValue("--bg").trim();
      if (phone) {
        const key = [w, h, ratio, ink, base].join("/");
        const cached = phoneFrames.get(key);
        if (cached) {
          buffer = cached;
          dirty = false;
        } else {
          if (phoneFrames.size === 2)
            phoneFrames.delete(phoneFrames.keys().next().value!);
          buffer = document.createElement("canvas");
          phoneFrames.set(key, buffer);
        }
      }
    }
    if (dirty) {
      if (buffer.width !== w) buffer.width = w;
      if (buffer.height !== h) buffer.height = h;
      const c = buffer.getContext("2d", { willReadFrequently: phone })!;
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
          -scale * ce * 1.75 * elevationScale,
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
  if (!phone) {
    content.addEventListener("scroll", scroll, { passive: true, signal });
    scroll();
  }
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (phone || e.pointerType !== "mouse" || paused) return;
      hover = (e.offsetX / width) * 2 - 1;
      tilt = (e.offsetY / height) * 2 - 1;
      request();
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerleave",
    () => {
      hover = tilt = 0;
      request();
    },
    { signal },
  );
  function pause(value: boolean) {
    paused = value;
    label();
    dirty = true;
    request();
  }

  button.addEventListener("click", () => pause((manual = !paused)), { signal });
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
    attributeFilter: ["data-theme", "data-accent", "data-appearance"],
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
    if (phone) canvas.width = 0;
  };
}
