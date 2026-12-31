#!/usr/bin/env python3
"""Describe only this release's assets and generate SHA-256 checksums."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path

from versioning import current_version, package_name


def inventory(folder: Path, version: str, *, android: bool = False) -> list[dict]:
    expected = {package_name(version, "macos", "arm64") + ".dmg"}
    if android:
        expected.add(package_name(version, "android") + ".apk")
    for arch in ("x64", "arm64"):
        expected.add(package_name(version, "windows", arch) + "_Setup.exe")
        for ext in (".deb", ".tar.gz"):
            expected.add(package_name(version, "linux", arch) + ext)
    rows = []
    for path in sorted(folder.iterdir()):
        if path.is_file() and (
            path.name.endswith(".tar.gz") or path.suffix in {".zip", ".deb", ".dmg", ".exe", ".apk"}
        ):
            if path.name not in expected:
                raise ValueError(f"Unrelated artifact: {path.name}")
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            rows.append({"name": path.name, "bytes": path.stat().st_size, "sha256": digest})
    missing = expected.difference(row["name"] for row in rows)
    if missing:
        raise ValueError("Missing release packages: " + ", ".join(sorted(missing)))
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    version = current_version().version
    rows = inventory(args.folder, version, android=os.environ.get("GESUS_ANDROID") == "true")
    with (args.folder / "release-manifest.json").open("x") as stream:
        json.dump(
            {"schema": 1, "version": version, "commit": os.environ.get("GITHUB_SHA", ""), "assets": rows},
            stream,
            indent=2,
        )
        stream.write("\n")
    with (args.folder / "SHA256SUMS.txt").open("x") as stream:
        stream.writelines(f"{row['sha256']}  {row['name']}\n" for row in rows)


if __name__ == "__main__":
    main()
