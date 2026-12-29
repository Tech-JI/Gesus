import { api } from "./native";
import { t } from "./i18n";
import { icon } from "./icons";
import type { BrowserState } from "./types";

// Cookies can outlive a failed sign-in and the login window can belong to
// another shell. A credential change need not change the cookie count.
export function canReadCampus(s: BrowserState) {
  return (
    s.native &&
    !s.private &&
    s.prefs.campus_consent === true &&
    !!s.auth?.cookie_count &&
    !s.auth.login_open &&
    !["signed_out", "needs_login", "signing_in"].includes(s.auth.status)
  );
}

export function campusSession(s: BrowserState) {
  return canReadCampus(s)
    ? JSON.stringify([s.auth?.revision, s.campus?.canvas?.data?.user_id])
    : "";
}

export function askCampusConsent(
  enabled: boolean,
  onChoice: (allow: boolean) => Promise<void>,
) {
  if (document.getElementById("campus-consent")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "campus-consent";
  dialog.setAttribute("aria-labelledby", "consent-heading");
  dialog.innerHTML = `
    <header>${icon("shield")}<h2 id="consent-heading">${t("校园服务与隐私")}</h2></header>
    <p>${t("允许后，在 Gesus 登录交大网站即可同步课表、学分和 Canvas 待办。")}</p>
    <section>
      <b>${t("密码只交给学校")}</b>
      <p>${t("账号密码和扫码验证由交大统一认证页面处理。Gesus 不保存密码。")}</p>
      <b>${t("校园数据保存在本机")}</b>
      <p>${t("Gesus 仅使用本浏览器中的校园登录 Cookie 请求学校接口。会话和同步结果缓存在本机，不上传到 Gesus 服务器。")}</p>
    </section>
    <p>${t("可随时在设置的“隐私与安全”中更改。停用后仍可浏览网页，已有网站登录和本机缓存会保留。")}</p>
    <label><input type="checkbox" id="consent-check">${t("我已知情并同意启用校园服务")}</label>
    <p role="alert" hidden></p>
    <div class="surface-actions">
      <button class="textbutton" value="decline">${t(enabled ? "停用校园服务" : "仅浏览网页")}</button>
      <button class="filled" value="allow" disabled>${t("同意并继续")}</button>
    </div>`;
  const check = dialog.querySelector("input")!;
  const accept = dialog.querySelector<HTMLButtonElement>('[value="allow"]')!;
  const decline = dialog.querySelector<HTMLButtonElement>('[value="decline"]')!;
  check.onchange = () => {
    accept.disabled = !check.checked;
  };
  dialog.oncancel = (event) => {
    if (enabled && !check.disabled) return;
    event.preventDefault();
    if (!check.disabled) decline.click();
  };
  dialog.onclose = () => {
    dialog.remove();
    void api("overlay", { visible: false }).catch(() => {});
  };
  for (const button of dialog.querySelectorAll("button")) {
    button.onclick = async () => {
      const allow = button.value === "allow";
      if (check.disabled || (allow && !check.checked)) return;
      check.disabled = accept.disabled = decline.disabled = true;
      try {
        await api("auth.consent", { allow });
        dialog.close();
        await onChoice(allow);
      } catch (error) {
        const alert = dialog.querySelector<HTMLElement>('[role="alert"]')!;
        alert.hidden = false;
        alert.textContent = String(error);
        check.disabled = decline.disabled = false;
        accept.disabled = !check.checked;
      }
    };
  }
  document.body.append(dialog);
  dialog.showModal();
  void api("overlay", { visible: true }).catch(() => {});
}

export function displayLogin(auth: BrowserState["auth"]) {
  const existing = document.querySelector<HTMLDialogElement>("#campus-login");
  if (!auth?.login_open) {
    existing?.close();
    existing?.remove();
    return;
  }
  const page = auth.login_page || "waiting";
  if (existing?.dataset.page === page) return;
  const panel = existing || document.createElement("dialog");
  panel.id = "campus-login";
  panel.dataset.page = page;
  panel.setAttribute("aria-labelledby", "campus-login-title");
  panel.oncancel = (event) => {
    event.preventDefault();
    void api("auth.close");
  };
  const body =
    page === "failed"
      ? `<div class="login-message" role="alert">${icon("info")}<h3>${t("Canvas 登录未完成")}</h3>
          <button class="filled" data-action="restart-login">${t("重新登录")}</button>
          <button class="textbutton" data-action="open-canvas">${t("在标签页中打开 Canvas")}${icon("external")}</button></div>`
      : page === "checking"
        ? `<div class="login-message" role="status">${icon("reload")}${t("正在确认 Canvas 登录状态…")}</div>`
        : `<div id="login-viewport" aria-label="${t("学校登录页面")}"></div>`;
  panel.innerHTML = `
    <header>${icon("user")}<h2 id="campus-login-title">${t("连接 jAccount")}</h2>
    ${page === "waiting" ? `<button class="iconbutton" data-action="restart-login" title="${t("刷新登录页")}" aria-label="${t("刷新登录页")}">${icon("reload")}</button>` : ""}
    <button class="iconbutton" data-action="close-login" aria-label="${t("关闭")}">${icon("close")}</button></header>
    ${body}
    <small>${icon("shield")}${t("由学校验证，Gesus 不保存密码。")}</small>`;
  if (!existing) {
    document.querySelector("#app")!.append(panel);
    panel.showModal();
  }
  publishLoginBounds();
}

export function publishLoginBounds() {
  const viewport = document.getElementById("login-viewport");
  if (!viewport) return;
  const { x, y, width, height } = viewport.getBoundingClientRect();
  void api("auth.viewport", {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  }).catch(() => {});
}
