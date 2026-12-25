#!/usr/bin/env python3
"""Assemble the macOS release from both architecture archives."""

import argparse
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

from macos_universal import merge
from versioning import current_version


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--slices", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    version = current_version().version
    output = args.output.resolve()
    name = f"Gesus-{version}-macos-universal"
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
        for file in ("README.md", "LICENSE", "THIRD_PARTY.md", "cef-rs-LICENSE-MIT.txt"):
            shutil.copy2(slices[1] / file, staging / file)
    for extension in (".zip", ".dmg"):
        if (output / (name + extension)).exists():
            raise SystemExit(f"Preserving existing artifact: {name + extension}")
    subprocess.run(
        ["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(staging), str(output / (name + ".zip"))],
        check=True,
    )
    (staging / "Applications").symlink_to("/Applications")
    subprocess.run(
        [
            "hdiutil",
            "create",
            "-volname",
            "Gesus",
            "-srcfolder",
            str(staging),
            "-ov",
            "-format",
            "UDZO",
            str(output / (name + ".dmg")),
        ],
        check=True,
    )


if __name__ == "__main__":
    main()
