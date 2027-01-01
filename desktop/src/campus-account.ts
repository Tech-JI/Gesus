import { api, mobile } from "./native";
import { t, tr } from "./i18n";
import { icon } from "./icons";
import type { BrowserState } from "./types";

// A login may belong to another window. Existing cookies can outlive a
// failed sign-in, and changing accounts need not change the cookie count.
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

export function campusScope() {
  if (mobile) return mobile.scope();
  const services = [
    [
      "jaccount.sjtu.edu.cn · *.sjtu.edu.cn",
      tr(
        "校园登录 Cookie，登录或会话变更时检查，定期约 20 秒一次。同步副本留在本机。",
        "Campus cookies checked on session changes and roughly every 20 seconds. A sync copy stays on device.",
      ),
    ],
    [
      "oc.sjtu.edu.cn",
      tr(
        "Canvas 日历、作业、公告与反馈。自动同步通常间隔 5 分钟，离线副本可跨重启保留。",
        "Canvas calendar, tasks, announcements and feedback. Auto-sync normally checks every 5 minutes. Offline data persists across restarts.",
      ),
    ],
    [
      "i.sjtu.edu.cn · degree.gc.sjtu.edu.cn",
      tr(
        "课表、成绩与培养计划。组件可见时按上海日期每日读取，保存在会话内存。",
        "Timetable, grades and degree requirements. Daily when visible, by Shanghai date. Session memory only.",
      ),
    ],
    [
      "weixin.sjtu.edu.cn · mail.sjtu.edu.cn",
      tr(
        "启用对应组件和自动同步后，每 15 分钟读取校园卡余额及近期支出，每 5 分钟读取邮件未读数。仅保存在会话内存。",
        "With the widget and auto-sync enabled, card balances and recent spending refresh every 15 minutes and unread mail counts every 5 minutes. Session memory only.",
      ),
    ],
    [
      "gc.sjtu.edu.cn · jwc.sjtu.edu.cn · www.sjtu.edu.cn",
      tr(
        "通知组件可见时约每 15 分钟读取公开通知。院历每天核对，调课通知每周核对，校历副本保存在本机。",
        "Public notices refresh every 15 minutes when visible. Calendar checks run daily and timetable notice checks weekly. A calendar copy stays on this device.",
      ),
    ],
    [
      "coursesel.gc.sjtu.edu.cn",
      tr(
        "选课轮次、班次和录取结果，打开规划器可复用 5 分钟内的查询。记录按需读取，账号匹配时本地计划单独保存。",
        "Rounds, sections and confirmed results. The planner reuses reads for up to 5 minutes. History loads on demand. Local plans persist separately for verified accounts.",
      ),
    ],
    [
      "activity.sjtu.edu.cn · events.gc.sjtu.edu.cn · dektcjd.sjtu.edu.cn",
      tr(
        "组件可见时约每 15 分钟读取校级和 GC 公开活动，每日读取二课成绩单。仅本次会话。",
        "When visible, SJTU and public GC events refresh every 15 minutes and the transcript daily. Session memory only.",
      ),
    ],
    [
      "campuslife.sjtu.edu.cn · atlas.gcers.org",
      tr(
        "公开食堂读数约每 2–10 分钟刷新，点击 Atlas 才查询课程号。两者均不使用校园登录副本，停用校园服务后仍可用。",
        "Public dining readings refresh every 2–10 minutes. Atlas looks up course codes on click. Neither uses the sync cookies. Both remain available when sync is off.",
      ),
    ],
  ];
  return `<details class="campus-scope"><summary>${tr("各服务的访问范围、频率与保留期", "Sites, data, frequency and retention")}</summary>
    ${services.map(([domain, text]) => `<p><b>${domain}</b><br>${text}</p>`).join("")}
    <p>${tr("在 GC 首页设置里关闭 Canvas 自动同步或移除组件可停止相应的定时读取。登录验证仍可能读取 Canvas 日历和作业。校园同步采用统一授权，停用校园服务可整体撤销。网页增强另由内置扩展设置控制。", "Turn off Canvas auto-sync in GC Home or remove a widget to stop scheduled reads. Sign-in checks can still read Canvas calendars and assignments. Disable campus services to revoke sync as a whole. Web enhancements use separate built-in extension settings.")}</p>
    </details>`;
}

export function askCampusConsent(
  enabled: boolean | null | undefined,
  onChoice: (allow: boolean) => Promise<void>,
) {
  if (document.getElementById("campus-consent")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "campus-consent";
  dialog.setAttribute("aria-labelledby", "consent-heading");
  dialog.setAttribute("aria-describedby", "consent-state consent-summary");
  const status = enabled
    ? tr("当前已授权", "Currently enabled")
    : enabled === false
      ? tr("当前已停用", "Currently disabled")
      : tr("尚未授权", "Consent not yet given");
  dialog.innerHTML = `
    <header>${icon("shield")}<h2 id="consent-heading">${t("校园服务与隐私")}</h2><strong id="consent-state">${status}</strong></header>
    <p id="consent-summary">${t("允许后，在 Gesus 登录交大网站即可同步课表、学分和 Canvas 待办。")}</p>
    <section>
      <b>${t("密码只交给学校")}</b>
      <p>${t("账号密码和扫码验证由交大统一认证页面处理。Gesus 不保存密码。")}</p>
      <b>${t("校园数据保存在本机")}</b>
      <p>${t("Gesus 仅使用本浏览器中的校园登录 Cookie 请求学校接口。会话和同步结果缓存在本机，不上传到 Gesus 服务器。")}</p>
    </section>
    ${campusScope()}
    <p>${t("可随时在设置的“隐私与安全”中更改。停用后仍可浏览网页，已有网站登录和本机缓存会保留。")}</p>
    ${enabled == null ? "" : `<label><input type="checkbox" id="clear-sync">${tr("停用并删除本机 Cookie 同步副本和 Canvas 缓存。网站登录、本机待办和计划保留。此操作不可撤销。", "Disable and erase local cookie copies and Canvas cache. Website sessions, tasks and local plans stay. Erasing cannot be undone.")}</label>`}
    ${enabled ? "" : `<label><input type="checkbox" id="consent-check">${t("我已知情并同意启用校园服务")}</label>`}
    <p role="alert" hidden></p>
    <div class="surface-actions">
      <button class="textbutton" value="cancel" autofocus>${t("取消")}</button>
      <button class="outlined" value="decline">${t(enabled ? "停用校园服务" : "仅浏览网页")}</button>
      ${enabled ? "" : `<button class="filled" value="allow" disabled>${t("同意并继续")}</button>`}
    </div>`;
  const check = dialog.querySelector<HTMLInputElement>("#consent-check");
  const clear = dialog.querySelector<HTMLInputElement>("#clear-sync");
  const accept = dialog.querySelector<HTMLButtonElement>('[value="allow"]');
  const decline = dialog.querySelector<HTMLButtonElement>('[value="decline"]')!;
  let saving = false;
  function controls() {
    if (check) check.disabled = saving || !!clear?.checked;
    if (accept) accept.disabled = saving || !check?.checked || !!clear?.checked;
    if (clear) clear.disabled = saving;
    decline.hidden = enabled === false && !clear?.checked;
    decline.disabled = saving || decline.hidden;
    decline.textContent = clear?.checked
      ? tr("停用并清除", "Disable and erase")
      : t(enabled ? "停用校园服务" : "仅浏览网页");
  }
  controls();
  dialog.onchange = controls;
  dialog.oncancel = (e) => {
    if (saving) e.preventDefault();
  };
  dialog.onclose = () => {
    dialog.remove();
    void api("overlay", { visible: false }).catch(() => {});
  };
  for (const button of dialog.querySelectorAll("button")) {
    button.onclick = async () => {
      if (saving) return;
      if (button.value === "cancel") return dialog.close();
      const allow = button.value === "allow";
      if (allow && !check?.checked) return;
      saving = true;
      controls();
      try {
        const result = await api("auth.consent", {
          allow,
          clear_cache: !allow && !!clear?.checked,
        });
        if (result.cleared === false) {
          enabled = false;
          dialog.querySelector("header strong")!.textContent = tr(
            "当前已停用",
            "Currently disabled",
          );
          await onChoice(false);
          throw Error(
            tr(
              "已停用，但部分副本无法清除，请检查文件权限后重试。",
              "Disabled. Some copies could not be erased. Check file permissions and retry.",
            ),
          );
        }
        dialog.close();
        await onChoice(allow);
      } catch (error) {
        const alert = dialog.querySelector<HTMLElement>('[role="alert"]')!;
        alert.hidden = false;
        alert.textContent = t(String(error));
        saving = false;
        controls();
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
