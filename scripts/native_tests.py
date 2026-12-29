#!/usr/bin/env python3
"""Run native regressions on isolated X displays and disposable browser profiles."""

import argparse
import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
SCREENS = {
    "tools-native": "1600x1100",
    "tabs-native": "1600x1100",
    # Run the two long suites together on CQ's two workers.
    "browser-native": "1600x1000",
    "addons-native": "1600x1200",
    "session-native": "1600x1000",
    "window": "1600x1000",
    "canvas-native": "1600x2200",
    "native": "1600x1000",
    "private": "1600x1000",
}


def run(test: str) -> None:
    start = time.monotonic()
    # Use different starting display numbers to avoid racing xvfb-run -a.
    display = 100 + list(SCREENS).index(test) * 10
    env = os.environ.copy()
    for key in ("GESUS_PROFILE", "GC_BROWSER_PROFILE", "GESUS_READ_ONLY_PROFILE", "GC_DEBUG_PORT"):
        env.pop(key, None)
    command = [
        "xvfb-run",
        "-a",
        "-n",
        str(display),
        "-s",
        f"-screen 0 {SCREENS[test]}x24 -dpi 96",
        "node",
        f"tests/{test}.mjs",
    ]
    # The private suite nests Chromium's Unix socket below the test profile.
    # A long inherited TMPDIR can exceed the socket path limit on Linux.
    with TemporaryDirectory(prefix="gesus-", dir="/tmp") as scratch:
        env["TMPDIR"] = scratch
        subprocess.run(command, cwd=ROOT / "desktop", env=env, check=True, timeout=240)
    print(f"{test} passed in {time.monotonic() - start:.1f}s", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jobs", type=int, default=1, choices=range(1, len(SCREENS) + 1))
    parser.add_argument(
        "--addons", action="store_true", help="Include media and booking tests (requires FFmpeg)"
    )
    args = parser.parse_args()
    suites = [name for name in SCREENS if args.addons or name != "addons-native"]
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        list(pool.map(run, suites))
