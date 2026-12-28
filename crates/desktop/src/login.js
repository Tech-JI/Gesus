function layoutLogin({ en, theme, accent, style: shape }, css, colors) {
  if (
    window !== top ||
    location.origin !== "https://jaccount.sjtu.edu.cn" ||
    location.pathname !== "/jaccount/jalogin"
  )
    return;
  const card = document.querySelector("#login-form");
  const password = card?.querySelector("#passwordForm #input-login-pass");
  const qr = card?.querySelector(".login-qr");
  if (
    !card?.querySelector(".form-login #input-login-user") ||
    !password ||
    !qr?.querySelector("#qr-img")
  )
    return;
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const key = Symbol.for("gesus.login.theme");
  window[key]?.abort();
  const { signal } = (window[key] = new AbortController());
  const palette = () => {
    const root = document.documentElement;
    root.dataset.gesusTheme =
      theme === "system" ? (dark.matches ? "dark" : "light") : theme;
    root.style.colorScheme = root.dataset.gesusTheme;
    if (!colors) return;
    const c = colors(accent, root.dataset.gesusTheme === "dark", shape);
    for (const name of [
      "bg",
      "card",
      "ink",
      "muted",
      "accent",
      "on",
      "radius",
      "action-radius",
    ])
      root.style.setProperty("--gc-" + name, c[name]);
    root.style.setProperty("--gc-tint", c.soft);
    root.style.setProperty(
      "--gc-line",
      "color-mix(in srgb, var(--gc-muted) 69%, var(--gc-card))",
    );
  };
  palette();
  if (theme === "system") dark.addEventListener("change", palette, { signal });
  if (card.querySelector("#gesus-methods")) return;
  const style = document.createElement("style");
  style.textContent = css;
  const label = (zh, english) => (en ? english : zh);
  const glyph = (path) =>
    `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  const tool = (name, title, path) => {
    const button = document.createElement("button");
    button.className = "gesus-tool " + name;
    button.type = "button";
    button.title = title;
    button.setAttribute("aria-label", title);
    button.innerHTML = glyph(path);
    return button;
  };
  const show = label("显示密码", "Show password");
  const hide = label("隐藏密码", "Hide password");
  const eye = tool(
    "gesus-eye",
    show,
    "M2 12Q12 -4 22 12Q12 28 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  );
  const reveal = (visible) => {
    password.type = visible ? "text" : "password";
    eye.title = visible ? hide : show;
    eye.setAttribute("aria-label", eye.title);
    eye.setAttribute("aria-pressed", String(visible));
  };
  eye.onclick = () => reveal(password.type === "password");
  password.after(eye);
  window.addEventListener("pagehide", () => reveal(false));
  const captcha = card.querySelector("#captcha-img");
  if (captcha) {
    const refresh = tool(
      "gesus-refresh",
      label("刷新验证码", "Refresh verification code"),
      "M20 5v6h-6 M20 11A8 8 0 1 0 19 16",
    );
    refresh.onclick = () => captcha.click();
    captcha.after(refresh);
  }
  const group = document.createElement("div");
  group.id = "gesus-methods";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label("登录方式", "Sign-in method"));
  const guide = document.createElement("div");
  guide.className = "gesus-qr-guide";
  const steps = [
    label("打开「交我办」App", "Open the SJTU app"),
    label("扫描左侧二维码", "Scan the QR code"),
    label("在手机上确认登录", "Confirm on your phone"),
  ];
  guide.innerHTML = `<h3>${label("手机扫码登录", "Sign in with your phone")}</h3>
    <ol>${steps.map((text, i) => `<li><span>${i + 1}</span>${text}</li>`).join("")}</ol>`;
  qr.after(guide);
  const select = (mode) => {
    card.dataset.gesusMode = mode;
    reveal(false);
    for (const button of group.children)
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  };
  for (const [mode, name] of [
    ["password", label("账号密码", "Password")],
    ["qr", label("扫码登录", "QR code")],
  ]) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.mode = mode;
    button.innerHTML = glyph("m5 12 4 4L19 6") + name;
    button.onclick = () => select(mode);
    group.append(button);
  }
  select("password");
  document.head.append(style);
  card.prepend(group);
}
