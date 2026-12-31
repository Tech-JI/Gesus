#!/usr/bin/env python3
"""Small, testable CI policies shared by CQ and tag releases."""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import time
import urllib.request
from pathlib import Path

from versioning import ROOT, ReleaseVersion, github_output

CHECKS = ("frontend", "ui", "native", "addons", "android", "scripts", "docs")

# Shared helpers and suites whose entry point cannot be inferred from the suffix.
TEST_SUITES = {
    "appearance-ui.mjs": ("ui", "native"),
    "project-ui.mjs": ("ui", "addons"),
    "student-services-ui.mjs": ("addons",),
    "addons-native.mjs": ("addons",),
    "atlas-login-native.mjs": ("addons",),
    "booking-native.mjs": ("addons",),
    "canvas-archive-native.mjs": ("addons",),
    "media-native.mjs": ("addons",),
    "fixtures/browser-checks.mjs": ("native",),
    "fixtures/canvas.mjs": ("native",),
    "fixtures/extension-permissions.mjs": ("native",),
    "fixtures/mac-editing.mjs": ("native",),
    "fixtures/mac-windows.mjs": ("native",),
    "fixtures/navigation.mjs": ("native",),
    "fixtures/shell.mjs": ("native",),
    "fixtures/ui-server.mjs": ("ui",),
    "fixtures/sjtu-canvas-mark.png": ("ui",),
}


def classify(paths: list[str], force: bool = False) -> dict[str, bool]:
    """Select jobs and their expensive optional steps from the complete diff."""
    selected: set[str] = set()
    for name in paths:
        if name == ".github/workflows/android.yml":
            selected.update(("android", "scripts"))
            continue
        if name.startswith((".github/workflows/", ".github/actions/", ".cargo/")) or name in {
            "rust-toolchain.toml",
            ".node-version",
            ".gitattributes",
            ".editorconfig",
        }:
            force = True
            break
        if (
            name.startswith(("docs/", ".github/", "app/screenshots/"))
            or name.endswith(".md")
            or name == "LICENSE"
        ):
            selected.add("docs")
        elif name.startswith("app/"):
            selected.add("android")
        elif name.startswith("desktop/tests/"):
            selected.add("frontend")  # Formatting and Node tests require no browser.
            test = name.removeprefix("desktop/tests/")
            if test.startswith("manual/") or test.endswith(".test.mjs"):
                continue
            if test in TEST_SUITES:
                selected.update(TEST_SUITES[test])
            elif test == "ui.mjs" or test.endswith("-ui.mjs"):
                selected.add("ui")
            elif test.startswith("fixtures/") and not test.endswith("-native.mjs"):
                # Unknown fixtures can be shared by both browser suites.
                selected.update(("ui", "native"))
            else:
                selected.add("native")
        elif name.startswith("desktop/"):
            selected.update(("ui", "native"))
        elif name.startswith("crates/") or name in {"Cargo.toml", "Cargo.lock"}:
            selected.add("native")
            # Playwright and Node also exercise page scripts embedded by Rust.
            if name.endswith((".js", ".css")):
                selected.add("ui")
        elif name.startswith("scripts/") or name in {"pyproject.toml", "requirements-dev.txt"}:
            selected.add("scripts")
            if name in {"scripts/native_tests.py", "scripts/prepare_cef.py", "scripts/run.py"}:
                selected.add("native")
        else:
            force = True
            break

        # The mobile Vite build imports the desktop shell and bundled page scripts.
        if name.startswith(
            (
                "desktop/src/",
                "desktop/public/",
                "desktop/tools/",
                "crates/desktop/src/addons/",
                "crates/desktop/src/student_sync/",
            )
        ) or name in {
            "desktop/package.json",
            "desktop/package-lock.json",
            "desktop/tsconfig.json",
            "desktop/vite.config.ts",
        }:
            selected.add("android")
        if name.startswith(
            ("crates/desktop/src/addons/", "desktop/src/booking", "desktop/src/media")
        ) or name in {
            "desktop/src/addons.ts",
            "desktop/tools/build-media.mjs",
            "desktop/package-lock.json",
            "scripts/native_tests.py",
            "scripts/prepare_cef.py",
        }:
            selected.add("addons")
    if "addons" in selected:
        selected.add("native")
    if "ui" in selected:
        selected.add("frontend")
    return {name: force or name in selected for name in CHECKS}


def changed_paths() -> list[str]:
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    if "pull_request" in event:
        base = event["pull_request"]["base"]["sha"]
        revisions = [base + "...HEAD"]
    else:
        base = event.get("before", "")
        if not base or set(base) == {"0"}:
            return [".github/workflows/"]
        revisions = [base, "HEAD"]
    # Include both sides of moves so a renamed source still selects its old suite.
    changed = subprocess.check_output(
        ["git", "diff", "--no-renames", "--name-only", "-z", *revisions], cwd=ROOT
    )
    return changed.decode().split("\0")[:-1]


def github_get(route: str) -> dict:
    request = urllib.request.Request(
        f"https://api.github.com/repos/{os.environ['GITHUB_REPOSITORY']}/{route}",
        headers={
            "Authorization": f"Bearer {os.environ['GH_TOKEN']}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def reusable_cq(sha: str) -> bool:
    # Reuse only this repository's trusted push checks on the exact tag commit.
    for _ in range(90):
        runs = github_get(f"actions/workflows/cq.yml/runs?head_sha={sha}&event=push&per_page=100")[
            "workflow_runs"
        ]
        if any(run["conclusion"] == "success" for run in runs):
            return True
        if not any(run["status"] != "completed" for run in runs):
            return False
        time.sleep(10)
    return False


# Never include matched text in diagnostics. CI logs may be public.
PRIVATE_MARKERS = {
    "local home path": r"(?<![\w/])(?:/(?:home|Users)/[^/\s]+/|[A-Za-z]:\\+Users\\+[^\\\s]+\\+)",
    "local browser session": r"/session/[0-9a-fA-F]{32}(?:/|\b)",
    "calendar subscription": r"/feeds/calendars/user_[\w-]{20,}\.ics",
    "private key": r"-----BEGIN (?:RSA |OPENSSH |EC |DSA |ENCRYPTED )?PRIVATE KEY-----",
    "access token": r"\b(?:github_pat_|gh[pousr]_|sk-)[\w-]{24,}",
    "campus email": r"(?i)\b[\w.+-]+@(?:[\w-]+\.)*sjtu\.edu\.cn\b",
    "student identifier": r"(?i)\b(?:student_?id|student_?no|xuehao|xh|学号)[\s'\"=:：]+\d{8,15}\b",
    "personal phone number": r"(?<![\w.])(?:\+86[- ]?)?1[3-9]\d{9}(?![\w.])",
    "session cookie": r"(?i)\b(?:JSESSIONID|_normandy_session|jaccount_session)=[\w.%+-]{16,}",
}


def check_content(path: Path, name: str) -> None:
    data = path.read_bytes()
    if b"\x00" in data:
        return
    text = data.decode("utf-8", errors="replace")
    for kind, pattern in PRIVATE_MARKERS.items():
        match = re.search(pattern, text)
        if match:
            line = text.count("\n", 0, match.start()) + 1
            raise SystemExit(f"Possible {kind} in {name} at line {line}. Remove private data before sharing.")


def check_repository(root: Path, paths: list[str]) -> None:
    forbidden = (
        "target/",
        "artifacts/",
        "desktop/dist/",
        "desktop/node_modules/",
        "app/build/",
        "app/.gradle/",
        "app/.kotlin/",
        "docs/archive/",
        "profiles/",
        "profile/",
        "user-data/",
        ".venv/",
        ".local/",
    )
    private = {
        "control.json",
        "token.json",
        "secrets.json",
        "cookies.json",
        ".env",
        "preferences.json",
        "canvas-cache.json",
        "campus-credentials.json",
        "downloads.json",
        "Cookies",
        "Cookies-journal",
        "Login Data",
        "Local State",
        "History",
        "Web Data",
        "Preferences",
        "Secure Preferences",
        "browser.lock",
        "History-journal",
        "Login Data-journal",
        "Web Data-journal",
        "DevToolsActivePort",
        "SingletonCookie",
        "SingletonLock",
        "SingletonSocket",
    }
    for name in paths:
        path = root / name
        if (
            name.startswith(forbidden)
            or name == "app/local.properties"
            or path.suffix.lower()
            in {
                ".har",
                ".dmp",
                ".crash",
                ".key",
                ".pem",
                ".p12",
                ".pfx",
                ".ics",
                ".log",
                ".apk",
                ".aab",
                ".jks",
                ".keystore",
            }
            or path.name.lower().endswith((".json.tmp", ".json.new", ".json.bak"))
            or name == "core"
            or re.fullmatch(r"core\.[0-9]+", path.name)
            or any(
                part
                in {
                    "Default",
                    "Shell",
                    "Network",
                    "Local Storage",
                    "Session Storage",
                    "IndexedDB",
                    "Service Worker",
                    "Cache",
                    "Code Cache",
                    "GPUCache",
                    "Crashpad",
                    "Crash Reports",
                    "node_modules",
                    "playwright-report",
                    "test-results",
                    "__pycache__",
                    ".venv",
                }
                or part.startswith("gesus-private-")
                or re.fullmatch(r"Profile [0-9]+", part)
                for part in Path(name).parts[:-1]
            )
            or path.name in private
            or path.name.startswith("preferences.before-ui-migration-")
            or (path.name.startswith(".env.") and path.name != ".env.example")
        ):
            raise SystemExit(f"Runtime/generated file must not be tracked: {name}")
        if path.is_symlink() and not path.resolve().is_relative_to(root.resolve()):
            raise SystemExit(f"Link outside the repository: {name}")
        if path.is_file() and path.stat().st_size > 10 * 1024 * 1024:
            raise SystemExit(f"Use release assets for large binaries: {name}")
        if path.is_file():
            check_content(path, name)
        if path.suffix == ".md" and path.is_file():
            for target in re.findall(r"\]\(([^)\s]+)\)", path.read_text(encoding="utf-8")):
                dest = target.split("#", 1)[0]
                if not dest or "://" in dest or dest.startswith("mailto:"):
                    continue
                resolved = (path.parent / dest).resolve()
                if not resolved.is_relative_to(root.resolve()) or not resolved.exists():
                    raise SystemExit(f"Broken local link in {name}: {target}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("changes", "release", "policy"))
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    if args.action == "changes":
        github_output(classify([] if args.force else changed_paths(), args.force))
    elif args.action == "release":
        version = ReleaseVersion.parse(os.environ["GITHUB_REF_NAME"])
        if not os.environ["GITHUB_REF_NAME"].startswith("v"):
            raise SystemExit("Release tags must start with v")
        github_output(
            {
                "version": version.version,
                "prerelease": bool(version.prerelease),
                "cq_passed": reusable_cq(os.environ["GITHUB_SHA"]),
            }
        )
    else:
        files = (
            subprocess.check_output(
                ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=ROOT
            )
            .decode()
            .split("\0")
        )
        check_repository(ROOT, [name for name in files if name])


if __name__ == "__main__":
    main()
