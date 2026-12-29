import { parseStatement } from "./card-csv";
import { tr, locale } from "./i18n";
import type { Preferences } from "./types";
import { icon, escapeHTML as esc } from "./icons";
import "./service-summary.css";

type Sync = { updated?: number; busy?: boolean };
type Bill = {
  status: string;
  totalCents?: number;
  count?: number;
  skipped?: number;
  days?: { day: string; cents: number }[];
  merchants?: { name: string; cents: number }[];
};
export type ServiceSummary = {
  card?: Sync & {
    balance?: { status: string; balanceCents?: number };
    bill?: Bill;
  };
  mail?: Sync & { status?: string; unread?: number };
};

function status(code?: string, busy?: boolean) {
  if (busy) return tr("同步中…", "Syncing…");
  switch (code) {
    case "needs_login":
      return tr("需登录", "Sign in");
    case "needs_action":
      return tr("需在官网确认", "Check site");
    case "empty":
      return tr("暂无记录", "No records");
    case "disabled":
      return tr("已关闭", "Off");
    default:
      return tr("暂不可用", "Unavailable");
  }
}
const money = (cents: number) => "¥" + (cents / 100).toFixed(2);
function stamp(sync: Sync) {
  if (sync.busy) return tr("同步中…", "Syncing…");
  if (!sync.updated) return "";
  const date = new Date(sync.updated * 1000);
  return Number.isFinite(date.getTime())
    ? esc(
        date.toLocaleString(locale(), {
          month: "numeric",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Shanghai",
        }),
      )
    : "";
}
function list(title: string, rows: [string, number][], total: number) {
  if (!rows.length) return "";
  return `<section><h4>${title}</h4>${rows
    .map(([name, n]) => {
      const ratio =
        total > 0 && Number.isSafeInteger(n)
          ? Math.max(0, Math.min(100, (100 * n) / total))
          : 0;
      return `<div class="ss-entry"><span data-user-content>${esc(name)}</span><strong>${money(n)}</strong><i aria-hidden="true" style="--share:${ratio}%"></i></div>`;
    })
    .join("")}</section>`;
}
export type Service = "card" | "mail";
export const servicePref = (id: Service) =>
  id === "card" ? "card_spending" : "mail_unread";
const serviceTitle = (id: Service) =>
  id === "card" ? tr("校园卡", "Campus card") : tr("交大邮箱", "SJTU Mail");
const description = (id: Service) =>
  id === "card"
    ? tr(
        "每 15 分钟更新余额和近期支出",
        "Update balance and recent spending every 15 min",
      )
    : tr(
        "每 5 分钟更新未读数和账号角标",
        "Update unread count and account badge every 5 min",
      );
const url = (id: Service) => `https://${id}.sjtu.edu.cn/`;

function syncToggle(id: Service, p: Preferences) {
  const key = servicePref(id);
  return `<input type="checkbox" role="switch" data-pref="${key}" aria-label="${serviceTitle(id)} · ${tr("自动同步", "Auto-sync")}" ${p[key] ? "checked" : ""}>`;
}

export function serviceOptions(id: Service, p: Preferences) {
  return `<section class="ss-options" data-options="${id}">
   <label class="ss-toggle"><span><b>${tr("自动同步", "Auto-sync")}</b><small>${description(id)}</small></span>${syncToggle(id, p)}</label>
   <p>${id === "card" ? tr("只统计最新一页流水中的消费，不含充值。", "Spending covers purchases on the latest statement page and excludes top-ups.") : tr("仅读取收件箱未读数，不读取邮件正文。", "Only the unread count is read. Messages stay in your inbox.")}${tr("关闭后清除本机摘要。", " Turning off sync clears the local summary.")}</p>
   ${id === "card" ? `<label class="ss-import">${tr("导入本机流水", "Import a statement")}<input id="card-csv" type="file" accept=".csv,text/csv"></label><div id="card-import" data-user-content aria-live="polite"></div>` : ""}
   <div class="ss-actions"><button class="ss-link" data-open="${url(id)}">${serviceTitle(id)}${icon("external")}</button><button class="tonal" data-action="dialog-close">${tr("完成", "Done")}</button></div></section>`;
}
function metric(label: string, value: string, valid: boolean) {
  return `<div class="ss-metric${valid ? "" : " ss-missing"}" title="${label} · ${value}"><span>${label}</span><strong>${value}</strong></div>`;
}
type Card = NonNullable<ServiceSummary["card"]>;
type Mail = NonNullable<ServiceSummary["mail"]>;
function cardValues(card: Card) {
  function amount(label: string, code?: string, cents?: number) {
    const valid =
      code === "ready" && cents != null && Number.isSafeInteger(cents);
    return metric(label, valid ? money(cents) : status(code, card.busy), valid);
  }
  return (
    amount(
      tr("余额", "Balance"),
      card.balance?.status,
      card.balance?.balanceCents,
    ) +
    amount(
      tr("近期支出", "Recent spending"),
      card.bill?.status,
      card.bill?.totalCents,
    )
  );
}
function mailValue(mail: Mail) {
  const n = mail.unread;
  const valid =
    mail.status === "ready" && n != null && Number.isSafeInteger(n) && n >= 0;
  return metric(
    tr("未读邮件", "Unread mail"),
    valid ? String(n) : status(mail.status, mail.busy),
    valid,
  );
}

function refreshButton(id: Service, sync: Sync) {
  const label = sync.busy ? tr("同步中…", "Syncing…") : tr("刷新", "Refresh");
  return `<button class="ss-refresh" data-action="services-refresh" data-service="${id}" title="${label}" aria-label="${label} · ${serviceTitle(id)}" ${sync.busy ? "disabled" : ""}>${icon("reload")}<span>${stamp(sync) || label}</span></button>`;
}
function openSite(id: Service) {
  return `<button class="ss-link" data-open="${url(id)}">${id === "card" ? tr("校园卡官网", "Card portal") : tr("打开收件箱", "Open inbox")}${icon("external")}</button>`;
}

function empty(id: Service, message: string, action: string) {
  return `<div class="ss-empty"><span>${icon(id)}${message}</span>${action}</div>`;
}
function gate(id: Service, p: Preferences, summary?: ServiceSummary) {
  if (!p[servicePref(id)])
    return empty(
      id,
      tr("同步已关闭", "Sync is off"),
      `<button class="tonal" data-action="service-enable" data-service="${id}">${tr("开启同步", "Enable sync")}</button>`,
    );
  const info = summary?.[id];
  const codes =
    id === "card"
      ? [summary?.card?.balance?.status, summary?.card?.bill?.status]
      : [summary?.mail?.status];
  if (
    !p.campus_consent ||
    (!codes.includes("ready") && codes.includes("needs_login"))
  )
    return empty(
      id,
      tr("需要校园账号", "Sign-in required"),
      `<button class="tonal" data-action="service-login">${tr("登录", "Sign in")}</button>`,
    );
  if (!info || (!codes.some(Boolean) && info.busy))
    return empty(id, tr("正在同步…", "Syncing…"), openSite(id));
  if (!codes.includes("ready") && codes.includes("needs_action"))
    return empty(id, tr("请在官网确认", "Check the site"), openSite(id));
  return "";
}

export function serviceWidget(
  id: Service,
  p: Preferences,
  summary?: ServiceSummary,
) {
  const inactive = gate(id, p, summary);
  if (inactive) return inactive;
  if (id === "mail") {
    const mail = summary!.mail!;
    return `<section class="ss-widget ss-mail" data-user-content>
      <div class="ss-values">${mailValue(mail)}<svg class="ss-letter" viewBox="0 0 90 56" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
       <path d="M8 23h15M3 31h16M14 39h6" opacity=".5" stroke-linecap="round"/>
       <rect x="27" y="11" width="54" height="36" rx="5" fill="var(--soft)"/>
       <path d="m29 45 19-16m31 16L60 29M28 14l23 17q3 2 6 0l23-17" />
       ${mail.status === "ready" && mail.unread ? '<circle cx="78" cy="12" r="7" stroke="var(--surface)" stroke-width="3" fill="currentColor"/>' : ""}
      </svg></div>
      <div class="ss-actions">${refreshButton("mail", mail)}${openSite("mail")}</div></section>`;
  }
  const card = summary!.card!,
    bill = card.bill;
  const detail = bill?.status === "ready" && !!bill.count;
  const days = detail ? (bill.days || []).slice(0, 4) : [];
  return `<section class="ss-widget ss-card" data-user-content>
    <div class="ss-values">${cardValues(card)}</div>
    ${days.length ? `<div class="ss-days">${days.map((day) => `<div><span>${esc(day.day)}</span><b>${money(day.cents)}</b></div>`).join("")}</div>` : ""}
    <div class="ss-actions">${refreshButton("card", card)}${detail ? `<button class="ss-link" data-action="card-details" aria-haspopup="dialog">${tr("支出明细", "Details")}${icon("chevron")}</button>` : openSite("card")}</div>
  </section>`;
}

export function cardReport(p: Preferences, summary?: ServiceSummary) {
  const inactive = gate("card", p, summary);
  if (inactive) return inactive;
  const card = summary!.card!;
  const bill = card.bill;
  const valid =
    bill?.status === "ready" &&
    Number.isSafeInteger(bill.totalCents) &&
    !!bill.count;
  const days = valid
    ? list(
        tr("按日期", "By date"),
        (bill.days || []).map((x) => [x.day, x.cents]),
        bill.totalCents!,
      )
    : "";
  const shops = valid
    ? list(
        tr("按消费地点", "By location"),
        (bill.merchants || []).map((x) => [x.name, x.cents]),
        bill.totalCents!,
      )
    : "";
  const skipped =
    valid && bill.skipped
      ? tr(` · 跳过 ${bill.skipped} 条`, ` · ${bill.skipped} skipped`)
      : "";
  const count = valid ? Number(bill.count) : 0;
  return `<div class="ss-values">${cardValues(card)}</div>
    ${valid ? `<div class="ss-lists">${days}${shops}</div><small>${tr(`${count} 笔消费，仅统计最近一页流水，不含充值。`, `${count} purchases on the latest statement page. Top-ups excluded.`)}${skipped}</small>` : ""}
    <div class="ss-actions">${refreshButton("card", card)}${openSite("card")}</div>`;
}

export async function importStatement(input: HTMLInputElement) {
  const file = input.files?.[0];
  const output = input
    .closest(".ss-options")
    ?.querySelector<HTMLElement>("#card-import");
  if (!file || !output) return;
  const result = document.createElement("section");
  output.replaceChildren(result);
  input.value = "";
  try {
    if (file.size > 2 * 1024 * 1024) throw Error();
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    if (!result.isConnected) return;
    const bill = parseStatement(raw.trim());
    if (!bill) {
      result.textContent = tr(
        "请检查交易日期、商户和金额列。",
        "Check the date, merchant and amount columns.",
      );
      return;
    }
    const { total, count, skipped, days, shops } = bill;
    const totalLabel = tr(
      `${count} 笔消费，跳过 ${skipped} 条记录`,
      `${count} purchases · ${skipped} skipped`,
    );
    result.innerHTML = `<div class="ss-actions"><b>${tr("文件合计", "File total")} ${money(total)}</b><span>${totalLabel}</span></div>
      <div class="ss-lists">${list(tr("按日期", "By date"), days, total)}${list(tr("按消费地点", "By location"), shops, total)}</div>`;
  } catch {
    result.textContent = tr(
      "请选择不超过 2 MB、2 万行的 UTF-8 CSV。",
      "Use a UTF-8 CSV up to 2 MB and 20,000 rows.",
    );
  }
}
