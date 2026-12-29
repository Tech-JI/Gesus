// A real CEF window with synthetic settings, no saved credentials or remote widgets.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { testBrowserArgs, waitForShell } from "../fixtures/shell.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));

export function historyFixture(entries) {
  return Array.from({ length: entries }, (_, i) => ({
    title: "Synthetic course title " + i,
    url: "https://example.invalid/courses/" + i,
    time: 1700000000 + i,
  }));
}

// Submit all closes together. The caller waits for the state or DevTools
// targets it needs before measuring recovery.
export async function burstTabs(api, urlFor) {
  const ids = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      api("browser.tabs", {
        action: "create",
        url: urlFor(i),
        background: i % 2 === 0,
      }).then((t) => t.tab_id),
    ),
  );
  const state = await api("state");
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(state.tabs.length, ids.length + 1);
  await Promise.all(
    ids.map((tab_id) => api("browser.tabs", { action: "close", tab_id })),
  );
}

export async function until(check, label, timeout = 15000) {
  // The check itself can be an unanswered CDP call on a crashed target.
  let alarm,
    stopped = false;
  const poll = async () => {
    while (!stopped) {
      const value = await check();
      if (value) return value;
      await delay(25);
    }
  };
  try {
    const deadline = new Promise((_, reject) => {
      alarm = setTimeout(
        () => reject(Error("Timed out waiting for " + label)),
        timeout,
      );
    });
    return await Promise.race([poll(), deadline]);
  } finally {
    stopped = true;
    clearTimeout(alarm);
  }
}

export async function withProfile(settings, run) {
  const profile = await mkdtemp(join(tmpdir(), "gesus-offline-"));
  try {
    const downloads = join(profile, "downloads");
    await mkdir(downloads);
    await writeFile(
      join(profile, "preferences.json"),
      JSON.stringify({
        language: "en-US",
        browser_ui_version: 1,
        dashboard_version: 2,
        campus_consent: false,
        auto_update_check: false,
        download_directory: downloads,
        widgets: [
          "links",
          "calendar",
          "upcoming",
          "assignments",
          "schedule",
          "notes",
        ].map((id) => ({ id, width: id === "links" ? 3 : 2, enabled: true })),
        ...settings,
      }),
    );
    return await run(profile);
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function withDesktop(
  profile,
  run,
  { binary = process.env.GC_BROWSER_BINARY, inspect = true } = {},
) {
  const bin = resolve(binary || join(root, "target/debug/gesus"));
  let port;
  if (inspect) {
    const server = createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    port = server.address().port;
    await new Promise((done) => server.close(done));
  }
  const started = performance.now();
  const proc = spawn(
    bin,
    [
      ...testBrowserArgs(port),
      "--disable-gpu",
      "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE gesus.localhost, EXCLUDE 127.0.0.1",
      "--force-device-scale-factor=1",
      ...(process.platform === "linux" ? ["--ozone-platform=x11"] : []),
    ],
    {
      cwd: dirname(bin),
      env: {
        ...process.env,
        GESUS_PROFILE: profile,
        LD_LIBRARY_PATH: dirname(bin),
      },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  let browser,
    failure,
    stopped = false;
  const errors = [];
  proc.once("error", (err) => {
    failure = err;
  });
  proc.once("exit", () => {
    stopped = true;
  });
  proc.stderr.on("data", (data) => {
    if (
      /FATAL|panicked|assertion failed|Observers can only be added once/i.test(
        data.toString(),
      )
    ) {
      errors.push(data.toString().slice(0, 512));
    }
  });
  try {
    const control = await until(async () => {
      if (failure) throw failure;
      if (stopped)
        throw Error("CEF exited during startup: " + errors.join("\n"));
      try {
        const value = JSON.parse(
          await readFile(join(profile, "control.json"), "utf8"),
        );
        if (value.pid === proc.pid) return value;
      } catch {
        /* The control file may still be incomplete. */
      }
    }, "new control endpoint");
    const request = async (method, params = {}) => {
      const response = await fetch(control.url + "/api", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + control.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ method, params }),
        signal: AbortSignal.timeout(22000),
      });
      assert.equal(response.status, 200, method);
      return response.json();
    };
    const api = async (method, params) => {
      const value = await request(method, params);
      assert(!value.error, method + ": " + value.error);
      return value;
    };
    const app = { api, request, started, pid: proc.pid };
    if (inspect) {
      const endpoint = "http://127.0.0.1:" + port;
      const ws = await until(async () => {
        if (stopped)
          throw Error("CEF stopped before CDP: " + errors.join("\n"));
        try {
          const r = await fetch(endpoint + "/json/version", {
            signal: AbortSignal.timeout(500),
          });
          return r.ok && (await r.json()).webSocketDebuggerUrl;
        } catch {
          return false;
        }
      }, "debug frontend");
      browser = await chromium.connectOverCDP(ws, { timeout: 15000 });
      const shell = await waitForShell(browser, { acceptCampus: false });
      const pages = () => browser.contexts().flatMap((c) => c.pages());
      shell.on("pageerror", (err) => errors.push(err.message));
      Object.assign(app, { browser, shell, pages });
    } else {
      await until(async () => (await api("state")).tabs.length, "initial tab");
    }
    const result = await run(app);
    await api("window.close", { window_id: 1 });
    await until(() => stopped, "normal shutdown");
    assert.equal(proc.exitCode, 0);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    if (proc.pid && !stopped) {
      proc.kill();
      await until(() => stopped, "test process exit", 5000).catch(async () => {
        proc.kill("SIGKILL");
        await until(() => stopped, "test process killed", 5000);
      });
    }
    await browser?.close().catch(() => {});
  }
}
