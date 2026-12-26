import { api } from "./native";
import { t } from "./i18n";
import { icon } from "./icons";
import { positionPanel } from "./popup-layout";
import type { BrowserState, Edge } from "./types";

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
  check.onchange = () => {
    accept.disabled = !check.checked;
  };
  dialog.oncancel = (event) => {
    if (enabled) return;
    event.preventDefault();
    dialog.querySelector<HTMLButtonElement>('[value="decline"]')!.click();
  };
  dialog.onclose = () => {
    dialog.remove();
    void api("overlay", { visible: false });
  };
  for (const button of dialog.querySelectorAll("button")) {
    button.onclick = async () => {
      const allow = button.value === "allow";
      if (allow && !check.checked) return;
      for (const item of dialog.querySelectorAll("button"))
        item.disabled = true;
      try {
        await api("auth.consent", { allow });
        dialog.close();
        await onChoice(allow);
      } catch (error) {
        const alert = dialog.querySelector<HTMLElement>('[role="alert"]')!;
        alert.hidden = false;
        alert.textContent = String(error);
        button.disabled = false;
      }
    };
  }
  document.body.append(dialog);
  dialog.showModal();
  void api("overlay", { visible: true });
}

export function displayLogin(auth: BrowserState["auth"], edge: Edge) {
  const existing = document.getElementById("campus-login");
  if (!auth?.login_open) {
    existing?.remove();
    return;
  }
  const page = auth.login_page || "waiting";
  if (existing?.dataset.page === page && existing.dataset.edge === edge) return;
  const panel = existing || document.createElement("aside");
  panel.id = "campus-login";
  panel.dataset.page = page;
  panel.dataset.edge = edge;
  panel.setAttribute("aria-label", t("校园账号登录"));
  const body =
    page === "failed"
      ? `<div class="login-message" role="alert">${icon("info")}<h3>${t("Canvas 登录未完成")}</h3>
          <button class="filled" data-action="restart-login">${t("重新登录")}</button>
          <button class="textbutton" data-action="open-canvas">${t("在标签页中打开 Canvas")}${icon("external")}</button></div>`
      : page === "checking"
        ? `<div class="login-message" role="status">${icon("reload")}${t("正在确认 Canvas 登录状态…")}</div>`
        : `<div id="login-viewport" aria-label="${t("学校登录页面")}"></div>`;
  panel.innerHTML = `
    <header>${icon("user")}<h2>jAccount</h2>
    ${page === "waiting" ? `<button class="iconbutton" data-action="restart-login" title="${t("刷新登录页")}" aria-label="${t("刷新登录页")}">${icon("reload")}</button>` : ""}
    <button class="iconbutton" data-action="close-login" aria-label="${t("关闭")}">${icon("close")}</button></header>
    ${body}
    <small>${icon("shield")}${t("由学校验证，Gesus 不保存密码。")}</small>`;
  if (!existing) document.querySelector("#app")!.append(panel);
  publishLoginBounds();
}

export function publishLoginBounds() {
  const panel = document.getElementById("campus-login");
  if (!panel) return;
  const anchor = document.getElementById("account-button");
  const bounds = positionPanel(
    { width: 400, height: panel.dataset.page === "waiting" ? 500 : 316 },
    { width: innerWidth, height: innerHeight },
    anchor?.offsetWidth ? anchor.getBoundingClientRect() : undefined,
    panel.dataset.edge as Edge,
  );
  Object.assign(panel.style, {
    left: bounds.x + "px",
    top: bounds.y + "px",
    width: bounds.width + "px",
    height: bounds.height + "px",
  });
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
