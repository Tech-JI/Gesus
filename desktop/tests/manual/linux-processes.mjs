import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

export const ticks = Number(execFileSync("getconf", ["CLK_TCK"]));
const pageBytes = Number(execFileSync("getconf", ["PAGESIZE"]));

export function memoryCounters(pid) {
  const { cpu, rss, browserRss, anonymous } = sample(pid, true);
  return {
    processes: cpu.size,
    rssMiB: Math.round(rss / 2 ** 20),
    anonymousMiB: Math.round(anonymous / 2 ** 20),
    browserRssMiB: Math.round(browserRss / 2 ** 20),
    browserFds: readdirSync(`/proc/${pid}/fd`).length,
  };
}

export function sample(pid, includeAnonymous = false) {
  // Include zygote children. Keep start ticks in the key in case a PID is reused.
  const processes = new Set([pid]),
    cpu = new Map();
  let rss = 0,
    anonymous = 0,
    browserRss = 0;
  for (const id of processes) {
    try {
      const stat = readFileSync("/proc/" + id + "/stat", "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      cpu.set(id + "-" + fields[19], Number(fields[11]) + Number(fields[12]));
      const bytes = Number(fields[21]) * pageBytes;
      rss += bytes;
      if (id === pid) browserRss = bytes;
      if (includeAnonymous) {
        const status = readFileSync("/proc/" + id + "/status", "utf8");
        anonymous += Number(/^RssAnon:\s+(\d+)/m.exec(status)?.[1] ?? 0) * 1024;
      }
      // Chromium can fork children from non-main threads.
      const tasks = "/proc/" + id + "/task";
      for (const tid of readdirSync(tasks)) {
        try {
          const children = readFileSync(
            tasks + "/" + tid + "/children",
            "utf8",
          );
          for (const child of children.trim().split(/\s+/))
            if (child) processes.add(Number(child));
        } catch (e) {
          if (e.code !== "ENOENT" && e.code !== "ESRCH") throw e;
        }
      }
    } catch (e) {
      if (e.code !== "ENOENT" && e.code !== "ESRCH") throw e;
    }
  }
  assert(cpu.size > 1, "Expected a running CEF process tree");
  return { cpu, rss, anonymous, browserRss, time: performance.now() };
}
