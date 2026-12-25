#!/usr/bin/env python3
"""Describe only this release's assets and generate SHA-256 checksums."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path

from versioning import current_version


def inventory(folder: Path, version: str) -> list[dict]:
    rows = []
    for path in sorted(folder.iterdir()):
        if path.is_file() and (path.name.endswith(".tar.gz") or path.suffix in {".zip", ".deb", ".dmg"}):
            if version not in path.name and version.replace("-", "~", 1) not in path.name:
                raise ValueError(f"Unrelated artifact: {path.name}")
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            rows.append({"name": path.name, "bytes": path.stat().st_size, "sha256": digest})
    if len(rows) != 8:
        raise ValueError(f"Expected 8 assets (2 macOS, 4 Linux, 2 Windows); found {len(rows)}")
    for platform, count in (
        ("macos-universal", 2),
        ("windows-x64", 1),
        ("windows-arm64", 1),
        ("linux-x64", 1),
        ("linux-arm64", 1),
        ("_amd64.deb", 1),
        ("_arm64.deb", 1),
    ):
        if sum(platform in row["name"] for row in rows) != count:
            raise ValueError(f"Missing or duplicate release target: {platform}")
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    version = current_version().version
    rows = inventory(args.folder, version)
    with (args.folder / "release-manifest.json").open("x") as stream:
        json.dump(
            {"schema": 1, "version": version, "commit": os.environ.get("GITHUB_SHA", ""), "assets": rows},
            stream,
            indent=2,
        )
        stream.write("\n")
    with (args.folder / "SHA256SUMS").open("x") as stream:
        stream.writelines(f"{row['sha256']}  {row['name']}\n" for row in rows)


if __name__ == "__main__":
    main()
