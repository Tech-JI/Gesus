#!/usr/bin/env python3
"""Assemble the macOS release from both architecture archives."""

import argparse
import subprocess
import tarfile
import tempfile
from pathlib import Path

from macos_universal import merge
from versioning import current_version, package_name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--slices", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    version = current_version().version
    output = args.output.resolve()
    name = package_name(version, "macos")
    staging = output / name
    if staging.exists():
        raise SystemExit(f"Preserving existing bundle: {staging}")
    staging.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix="gesus-universal-") as temporary:
        extracted = Path(temporary)
        for arch in ("x64", "arm64"):
            archive = args.slices / f"Gesus-{version}-macos-{arch}.tar.gz"
            with tarfile.open(archive) as stream:
                stream.extractall(extracted, filter="data")
        slices = [extracted / f"Gesus-{version}-macos-{arch}" for arch in ("x64", "arm64")]
        merge(slices[0] / "Gesus.app", slices[1] / "Gesus.app", staging / "Gesus.app")
    for extension in (".zip", ".dmg"):
        if (output / (name + extension)).exists():
            raise SystemExit(f"Preserving existing artifact: {name + extension}")
    subprocess.run(
        [
            "ditto",
            "-c",
            "-k",
            "--sequesterRsrc",
            "--keepParent",
            str(staging / "Gesus.app"),
            str(output / (name + ".zip")),
        ],
        check=True,
    )
    (staging / "Applications").symlink_to("/Applications")
    subprocess.run(
        [
            "hdiutil",
            "create",
            "-volname",
            f"Gesus {version}",
            "-srcfolder",
            str(staging),
            "-format",
            "UDZO",
            str(output / (name + ".dmg")),
        ],
        check=True,
    )

    with tempfile.TemporaryDirectory(prefix="gesus-dmg-") as mount:
        subprocess.run(
            [
                "hdiutil",
                "attach",
                "-readonly",
                "-nobrowse",
                "-mountpoint",
                mount,
                str(output / (name + ".dmg")),
            ],
            check=True,
        )
        try:
            root = Path(mount)
            link = root / "Applications"
            if not link.is_symlink() or link.readlink() != Path("/Applications"):
                raise ValueError("The DMG must support dragging Gesus.app into Applications")
            subprocess.run(
                ["codesign", "--verify", "--strict", "--deep", str(root / "Gesus.app")], check=True
            )
        finally:
            subprocess.run(["hdiutil", "detach", mount], check=True)


if __name__ == "__main__":
    main()
