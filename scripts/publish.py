#!/usr/bin/env python3
"""Upload a complete draft with generated notes; publish only after every asset matches."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import urllib.parse
from pathlib import Path

from versioning import ROOT, ReleaseVersion, current_version, package_name


def gh(*args: str) -> dict:
    return json.loads(subprocess.check_output(["gh", "api", *args], text=True))


def downloads(repo: str, tag: str, version: str, *, android: bool = False) -> str:
    base = f"https://github.com/{repo}/releases/download/{tag}"
    mac = package_name(version, "macos", "arm64")
    rows = [
        "## Downloads",
        "",
        "| Platform | Processor | Download |",
        "| --- | --- | --- |",
        f"| macOS | Apple Silicon | [DMG]({base}/{mac}.dmg) |",
    ]
    if android:
        apk = package_name(version, "android")
        rows.append(f"| Android 8.0+ | ARM phones | [APK]({base}/{apk}.apk) |")
    for arch, label in (("x64", "Intel / AMD (x64)"), ("arm64", "ARM64")):
        linux = package_name(version, "linux", arch)
        windows = package_name(version, "windows", arch)
        rows.extend(
            [
                f"| Ubuntu 24.04+ | {label} | [DEB]({base}/{linux}.deb) · [tar.gz]({base}/{linux}.tar.gz) |",
                f"| Windows | {label} | [Setup.exe]({base}/{windows}_Setup.exe) |",
            ]
        )
    rows.extend(
        [
            "",
            "On macOS, open the DMG and drag **Gesus.app** into **Applications**. "
            "On Windows, run **Setup.exe** for your processor to install Gesus for the current user.",
            "",
            f"[SHA-256 checksums]({base}/SHA256SUMS.txt) · [Release manifest]({base}/release-manifest.json)",
        ]
    )
    return "\n\n" + "\n".join(rows) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    version = current_version()
    tag = os.environ["GITHUB_REF_NAME"]
    repo = os.environ["GITHUB_REPOSITORY"]
    endpoint = f"repos/{repo}/releases"
    releases = []
    for page in range(1, 11):
        batch = gh(f"{endpoint}?per_page=100&page={page}")
        releases.extend(batch)
        if len(batch) < 100:
            break
    existing = next((r for r in releases if r["tag_name"] == tag), None)
    if existing and not existing["draft"]:
        raise SystemExit("This tag is already published; refusing to replace its assets")
    notes_file = ROOT / "docs/releases" / f"v{version.version}.md"
    if notes_file.is_file():
        notes = notes_file.read_text(encoding="utf-8").strip()
    else:
        notes = gh(
            f"{endpoint}/generate-notes",
            "-f",
            f"tag_name={tag}",
            "-f",
            "configuration_file_path=.github/release.yml",
        )["body"]
    table = downloads(repo, tag, version.version, android=os.environ.get("GESUS_ANDROID") == "true")
    # A rerun may resume a draft, but never touch a published release.
    if existing:
        release = existing
        if release.get("target_commitish") != os.environ["GITHUB_SHA"]:
            raise SystemExit("Existing draft belongs to a different commit")
    else:
        release = gh(
            endpoint,
            "-f",
            f"tag_name={tag}",
            "-f",
            f"target_commitish={os.environ['GITHUB_SHA']}",
            "-f",
            f"name=Gesus {version.version}",
            "-f",
            f"body={notes + table}",
            "-F",
            "draft=true",
            "-F",
            f"prerelease={str(bool(version.prerelease)).lower()}",
        )
    assets = {a["name"]: a for a in gh(f"{endpoint}/{release['id']}/assets?per_page=100")}
    files = sorted(p for p in args.folder.iterdir() if p.is_file())
    for path in files:
        with path.open("rb") as stream:
            digest = "sha256:" + hashlib.file_digest(stream, "sha256").hexdigest()
        old = assets.get(path.name)
        if old:
            if old.get("digest") == digest and old["size"] == path.stat().st_size:
                continue
            raise SystemExit(f"Draft asset differs; refusing to overwrite: {path.name}")
        url = release["upload_url"].split("{")[0] + "?name=" + urllib.parse.quote(path.name)
        uploaded = gh(
            url,
            "--method",
            "POST",
            "--header",
            "Content-Type: application/octet-stream",
            "--input",
            str(path),
        )
        if uploaded.get("digest") != digest:
            raise SystemExit(f"Uploaded digest mismatch: {path.name}")
    actual = gh(f"{endpoint}/{release['id']}/assets?per_page=100")
    if {a["name"] for a in actual} != {p.name for p in files}:
        raise SystemExit("Draft contains missing or unexpected assets")
    make_latest = not version.prerelease
    for previous in releases:
        if previous["draft"] or previous["prerelease"]:
            continue
        try:
            if ReleaseVersion.parse(previous["tag_name"]).precedence >= version.precedence:
                make_latest = False
        except ValueError:
            continue
    gh(
        f"{endpoint}/{release['id']}",
        "--method",
        "PATCH",
        "-f",
        f"tag_name={tag}",
        "-F",
        "draft=false",
        "-F",
        f"prerelease={str(bool(version.prerelease)).lower()}",
        "-f",
        f"make_latest={str(make_latest).lower()}",
        "-f",
        f"body={notes + table}",
    )
    print(release["html_url"])


if __name__ == "__main__":
    main()
