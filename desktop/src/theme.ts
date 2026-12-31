import palette from "./palette.js";
import { api, mobile, pageSignal } from "./native";
import type { Preferences } from "./types";

type Appearance = Pick<
  Preferences,
  "theme" | "accent_color" | "appearance_style" | "background" | "font_size"
>;
export function appearance(p: Appearance): Appearance {
  const { theme, accent_color, appearance_style, background, font_size } = p;
  return { theme, accent_color, appearance_style, background, font_size };
}

const system = matchMedia("(prefers-color-scheme: dark)");
let signature = "";
let sheet: CSSStyleSheet | undefined;
let requested = "";
export function applyTheme(p: Appearance, privateWindow = false) {
  const html = document.documentElement;
  const dark =
    p.theme === "system"
      ? (mobile?.systemDark() ?? system.matches)
      : p.theme === "dark";
  const key = [
    dark,
    p.accent_color,
    p.appearance_style,
    p.background,
    p.font_size,
    privateWindow,
  ].join();
  if (signature === key) return false;
  signature = key;
  html.style.fontSize = p.font_size + "px";
  html.dataset.theme = dark ? "dark" : "light";
  if (privateWindow) return true;
  const colors = palette(
    p.accent_color,
    dark,
    p.appearance_style,
    p.background,
  );
  if (!sheet) {
    sheet = new CSSStyleSheet();
    document.adoptedStyleSheets.push(sheet);
  }
  const rules = Object.entries(colors)
    .map(([name, color]) => `--${name}:${color}`)
    .join(";");
  sheet.replaceSync(
    `@media screen { :root:not([data-private]) {color-scheme:${dark ? "dark" : "light"};${rules}} }`,
  );
  html.dataset.appearance = p.appearance_style;
  html.dataset.accent = colors.accent;
  html.dataset.background = p.background;
  return true;
}

// Read only on change. No image, local path or browser data passes through
// the popup channels or the state polling loop.
export function applyPhoto(id = "") {
  if (requested === id) return;
  requested = id;
  const style = document.documentElement.style;
  style.removeProperty("--gesus-photo");
  if (!id) return;
  void api("appearance.photo")
    .then(({ photo_id, data }) => {
      if (
        requested === id &&
        photo_id === id &&
        typeof data === "string" &&
        /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(data)
      ) {
        style.setProperty("--gesus-photo", `url("${data}")`);
      }
    })
    .catch(() => {
      if (requested === id) requested = "";
    });
}

export function followTheme(p: Appearance, privateWindow = false) {
  applyTheme(p, privateWindow);
  const channel = new BroadcastChannel("gesus-appearance");
  channel.onmessage = ({ data }) => {
    p = data;
    applyTheme(p, privateWindow);
  };
  system.addEventListener("change", () => applyTheme(p, privateWindow), {
    signal: pageSignal,
  });
  pageSignal.addEventListener("abort", () => channel.close(), { once: true });
}
