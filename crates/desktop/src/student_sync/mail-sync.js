function mailSync() {
  const unavailable = { status: "unavailable" };
  if (window !== top || location.protocol !== "https:" || location.port)
    return unavailable;
  const { username, password } = new URL(location.href);
  if (username || password) return unavailable;
  const login = location.hostname === "jaccount.sjtu.edu.cn";
  if (!login && location.hostname !== "mail.sjtu.edu.cn") return unavailable;

  const visible = (el) =>
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    el.getClientRects().length > 0 &&
    !el.closest('[aria-hidden="true"]');
  const shown = (selector) =>
    Array.from(document.querySelectorAll(selector)).some(visible);
  if (
    shown(
      'input[autocomplete="one-time-code"],input[name*="captcha" i],iframe[src*="captcha" i],#captcha,[role=dialog][aria-modal=true]',
    )
  )
    return { status: "needs_action" };
  if (login || shown('input[type="password"],form#loginForm'))
    return { status: "needs_login" };
  if (!/^\/(?:zimbra\/(?:mail\/?)?)?$/.test(location.pathname))
    return unavailable;
  const count = (value) =>
    (typeof value === "number" || typeof value === "string") &&
    /^(?:0|[1-9]\d{0,8})$/.test(String(value))
      ? { status: "ready", unread: Number(value) }
      : unavailable;
  // Classic Zimbra uses ZmOrganizer.numUnread to paint folder labels.
  // The active folder tree is already loaded. Do not request message lists.
  try {
    const app = window.appCtxt;
    const id = window.ZmFolder?.ID_INBOX;
    if (app && !app.isChildWindow && id === 2) {
      const folder = app.getFolderTree?.()?.getById?.(id);
      if (
        folder?.isZmFolder === true &&
        (folder.id === id || folder.id === "2") &&
        !folder.link
      )
        return count(folder.numUnread);
    }
  } catch {
    // A page still building its folder tree can have an incomplete context.
  }
  // Read only explicit inbox labels, including the classic client's text cell.
  // No badge or a truncated badge ("99+") cannot establish an exact count.
  const labels = document.querySelectorAll(
    '#zti__main_Mail__2_textCell,nav a[href="#inbox" i],[role=navigation] a[href="#inbox" i],[data-folder="inbox" i],a#inbox,[role=treeitem][aria-label^="Inbox" i],[role=treeitem][aria-label^="收件箱"]',
  );
  let result = unavailable;
  for (const el of labels) {
    if (
      !visible(el) ||
      el.closest(
        "article,main,[role=main],[role=grid],[role=listbox],[contenteditable=true]",
      ) ||
      el.querySelector(
        "article,table,[role=grid],input,textarea,iframe,[role=treeitem],[contenteditable=true]",
      )
    )
      continue;
    const text = el.getAttribute("aria-label") || el.innerText;
    const match =
      /^(?:收件箱|Inbox)\s*(?:未读|Unread)?\s*[（(\[]?\s*(\d{1,9})\s*(?:封未读|未读|Unread)?\s*[）)\]]?$/i.exec(
        text.trim(),
      );
    if (!match) continue;
    const next = count(match[1]);
    if (
      next.status !== "ready" ||
      (result.status === "ready" && next.unread !== result.unread)
    )
      return unavailable;
    result = next;
  }
  return result;
}
