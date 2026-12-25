import { setTimeout as delay } from "node:timers/promises";

// The debugging endpoint can accept connections before the shell has
// navigated. A page event alone misses targets that start at about:blank.
export async function waitForShell(browser, { acceptCampus = true } = {}) {
  const deadline = Date.now() + 15000;
  while (browser.isConnected() && Date.now() < deadline) {
    for (const context of browser.contexts()) {
      const shell = context.pages().find((page) => {
        const url = new URL(page.url() || "about:blank");
        return (
          url.hostname === "gesus.localhost" &&
          url.pathname.startsWith("/session/") &&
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
