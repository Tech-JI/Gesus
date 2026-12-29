import { setTimeout as delay } from "node:timers/promises";

// Chromium's macOS keychain is shared across profiles.
export function testBrowserArgs(port) {
  return [
    ...(port === undefined ? [] : ["--remote-debugging-port=" + port]),
    ...(process.platform === "darwin"
      ? ["--use-mock-keychain", "--gesus-background-test"]
      : []),
  ];
}

// The shell can still be at about:blank when CDP connects.
export async function waitForShell(
  browser,
  { acceptCampus = true, windowId } = {},
) {
  const deadline = Date.now() + 15000;
  while (browser.isConnected() && Date.now() < deadline) {
    for (const context of browser.contexts()) {
      const shell = context.pages().find((page) => {
        const url = new URL(page.url() || "about:blank");
        return (
          url.hostname === "gesus.localhost" &&
          url.pathname.startsWith("/session/") &&
          (windowId === undefined ||
            Number(url.searchParams.get("window")) === windowId) &&
          !url.searchParams.has("surface")
        );
      });
      if (shell) {
        await shell.locator("#account-button").waitFor();
        const consent = shell.locator("#campus-consent");
        if (acceptCampus && (await consent.isVisible())) {
          await consent.locator("input").check();
          await consent.locator('[value="allow"]').click();
          await consent.waitFor({ state: "detached" });
        }
        return shell;
      }
    }
    await delay(50);
  }
  throw Error("Gesus shell did not appear on the debugging connection");
}
