(() => {
  if (
    location.origin !== "https://jaccount.sjtu.edu.cn" ||
    location.pathname !== "/jaccount/jalogin" ||
    document.getElementById("gesus-methods")
  )
    return;
  const card = document.querySelector("#login-form");
  if (!card?.querySelector(".login-qr") || !card.querySelector(".form-login"))
    return;
  const style = document.createElement("style");
  style.textContent = `
    html, body, #page, #content, #page .container, .login-layout, #login-form {
      position: static !important; width: 100% !important; min-width: 0 !important;
      margin: 0 !important; padding: 0 !important; height: auto !important;
      min-height: 0 !important; float: none !important; background: white !important;
      box-shadow: none !important; border: 0 !important; transform: none !important;
    }
    #header, #footer, .login-bg, #login-form .login-header { display: none !important }
    #gesus-methods {
      display: flex; background: #eff3fa; border-radius: 12px; padding: 4px;
      margin: 12px auto 18px; width: min(320px, 90%);
    }
    #gesus-methods button {
      flex: 1; cursor: pointer; height: 36px; background: none; border: 0;
      border-radius: 9px; color: #475b79; font: 500 14px system-ui;
    }
    #gesus-methods button[aria-pressed=true] { color: #2558bc; background: white; box-shadow: 0 1px 4px #19386523; }
    #login-form .form-login, #login-form .login-qr {
      display: block !important; margin: auto !important; float: none !important;
      padding: 0 !important; border: 0 !important;
    }
    #login-form .form-login { width: min(320px, 90%) !important; }
    #login-form .login-qr { width: 185px !important; }
    #login-form[data-method=password] .login-qr,
    #login-form[data-method=qr] .form-login { display: none !important; }
  `;
  const group = document.createElement("div");
  group.id = "gesus-methods";
  group.setAttribute("role", "group");
  const select = (mode) => {
    card.dataset.method = mode;
    for (const button of group.children)
      button.setAttribute("aria-pressed", String(button.value === mode));
  };
  const en = navigator.language.startsWith("en");
  for (const [mode, label] of [
    ["password", en ? "Password" : "账号密码"],
    ["qr", en ? "QR code" : "扫码登录"],
  ]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.value = mode;
    button.onclick = () => select(mode);
    group.append(button);
  }
  select("password");
  document.head.append(style);
  card.prepend(group);
})();
