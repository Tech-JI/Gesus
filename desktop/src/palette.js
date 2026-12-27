export default function palette(
  color,
  dark,
  style = "classic",
  background = "plain",
) {
  // This single, dependency-free function also runs in the injected Canvas and
  // jAccount views. Only validated colours and built-in CSS leave the shell.
  const preset = { sage: "#50734d", apricot: "#a5552c", iris: "#7153ac" }[
    color
  ];
  if (typeof preset === "string") {
    color = preset;
    if (style !== "compact") style = "soft";
  }
  const seed = /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : "#275ec5";
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (a, b, f) => {
    const to = rgb(b);
    return (
      "#" +
      rgb(a)
        .map((v, i) =>
          Math.round(v + (to[i] - v) * f)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    );
  };
  const luminance = (hex) =>
    rgb(hex).reduce((sum, value, i) => {
      const v = value / 255;
      return (
        sum +
        [0.2126, 0.7152, 0.0722][i] *
          (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      );
    }, 0);
  const shade = dark ? "#ffffff" : "#000000";
  const tint = mix(seed, shade, dark ? 0.06 : 0.12);
  const soft = style === "soft";
  const standard = seed === "#275ec5" && !soft;
  const colors = dark
    ? standard
      ? {
          bg: "#111c2b",
          card: "#19273a",
          surface: "#22334b",
          chrome: "#191e28",
          ink: "#e3ecff",
          muted: "#adc1dc",
          accent: "#9abfff",
          soft: "#293f60",
          edge: "#30445f",
        }
      : {
          bg: mix("#101113", tint, soft ? 0.13 : 0.09),
          card: mix("#1c1d20", tint, soft ? 0.16 : 0.105),
          surface: mix("#27282b", tint, soft ? 0.21 : 0.16),
          chrome: mix("#121315", tint, 0.11),
          ink: mix("#f7f7fb", tint, 0.065),
          muted: mix("#c4c5c9", tint, 0.1),
          accent: mix(seed, "#ffffff", 0.5),
          soft: mix("#26282c", tint, soft ? 0.36 : 0.3),
          edge: mix("#3e4045", tint, 0.19),
        }
    : standard
      ? {
          bg: "#f2f6fc",
          card: "#ffffff",
          surface: "#eff4fb",
          chrome: "#e7edf8",
          ink: "#173157",
          muted: "#576d89",
          accent: seed,
          soft: "#e4edff",
          edge: "#d7e2f1",
        }
      : {
          bg: mix("#fafafa", tint, soft ? 0.115 : 0.04),
          card: mix("#ffffff", tint, soft ? 0.075 : 0.008),
          surface: mix("#f8f8f8", tint, soft ? 0.145 : 0.075),
          chrome: mix("#f4f5f7", tint, soft ? 0.2 : 0.12),
          ink: mix("#1a1b1d", tint, 0.18),
          muted: mix("#5e6065", tint, 0.15),
          accent: seed,
          soft: mix("#fcfcfc", tint, soft ? 0.21 : 0.14),
          edge: mix("#e6e7e9", tint, soft ? 0.24 : 0.135),
        };
  // Keep links and fine print legible even for white, neon or near-black seeds.
  const surfaces = ["card", "bg", "surface", "chrome", "soft"].map((k) =>
    luminance(colors[k]),
  );
  const floor = dark ? Math.max(...surfaces) : Math.min(...surfaces);
  const contrast = (candidate, ratio) => {
    for (let i = 0; i <= 100; i += 2) {
      const value = mix(candidate, shade, i / 100);
      const lightness = luminance(value);
      if (
        (dark
          ? (lightness + 0.05) / (floor + 0.05)
          : (floor + 0.05) / (lightness + 0.05)) >= ratio
      )
        return value;
    }
    return shade;
  };
  colors.accent = contrast(colors.accent, 4.55);
  colors.muted = contrast(colors.muted, 4.5);
  colors.ink = contrast(colors.ink, 7);
  colors.on = dark ? "#0c1015" : "#ffffff";
  colors.green = contrast(dark ? "#70d4bd" : "#22745d", 4.5);
  colors.danger = contrast(dark ? "#ffaba0" : "#b13930", 4.5);
  colors["ring-track"] = colors.edge;
  colors["ring-color"] = colors.accent;
  colors["radius"] = style === "compact" ? "7px" : soft ? "21px" : "14px";
  colors["action-radius"] = style === "compact" ? "5px" : soft ? "18px" : "9px";
  colors.rail = dark
    ? mix(colors.chrome, "#000000", 0.24)
    : mix(colors.accent, "#09101c", 0.55);
  colors["rail-ink"] = mix("#ffffff", colors.rail, 0.09);
  const ink = colors.accent;
  const wave = `repeating-radial-gradient(ellipse 92% 78% at 112% 130%, transparent 0 17px, ${ink}21 18px, transparent 19px 23px)`;
  colors.scene =
    background === "grid"
      ? `linear-gradient(${ink}12 1px,transparent 1px) 50% 50%/26px 26px, linear-gradient(90deg,${ink}12 1px,transparent 1px) 50% 50%/26px 26px`
      : background === "glow"
        ? `radial-gradient(ellipse 74% 72% at 102% 1%, ${ink}36, transparent 96%), radial-gradient(ellipse 60% 80% at 8% 115%, ${colors.green}2c, transparent 95%)`
        : background === "waves"
          ? `${wave}, linear-gradient(130deg,transparent 18%,${ink}16)`
          : background === "photo"
            ? `linear-gradient(${colors.bg}bb,${colors.bg}de), var(--gesus-photo,none) center/cover no-repeat`
            : "none";
  return colors;
}
