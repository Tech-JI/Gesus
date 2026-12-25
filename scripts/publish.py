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

from versioning import ReleaseVersion, current_version


def gh(*args: str) -> dict:
    return json.loads(subprocess.check_output(["gh", "api", *args], text=True))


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
    notes = gh(
        f"{endpoint}/generate-notes",
        "-f",
        f"tag_name={tag}",
        "-f",
        "configuration_file_path=.github/release.yml",
    )["body"]
    table = "\n\n## Downloads\n\n| Platform | Architecture | Format |\n| --- | --- | --- |\n| macOS | Universal (Apple Silicon + Intel) | DMG / ZIP |\n| Ubuntu 24.04+ | amd64 / arm64 | DEB / tar.gz |\n| Windows | amd64 / arm64 | ZIP |\n\nVerify downloads with `SHA256SUMS`. Build provenance is available through GitHub artifact attestations.\n"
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
