#!/usr/bin/env python3
"""Package already compiled native binaries; never invoke Cargo here."""

from __future__ import annotations

import argparse
import json
import os
import plistlib
import shutil
import subprocess
import tarfile
import zipfile
from pathlib import Path

from cef_locales import trim_locales
from run import runtime_env
from versioning import ROOT, current_version, package_name

TARGETS = {
    "x86_64-unknown-linux-gnu": ("linux", "x64"),
    "aarch64-unknown-linux-gnu": ("linux", "arm64"),
    "x86_64-pc-windows-msvc": ("windows", "x64"),
    "aarch64-pc-windows-msvc": ("windows", "arm64"),
    "x86_64-apple-darwin": ("macos", "x64"),
    "aarch64-apple-darwin": ("macos", "arm64"),
}


def check_architecture(binary: Path, system: str, arch: str) -> None:
    with binary.open("rb") as stream:
        header = stream.read(64)
        if system == "linux":
            expected = 62 if arch == "x64" else 183
            if header[:4] != b"\x7fELF" or int.from_bytes(header[18:20], "little") != expected:
                raise ValueError(f"Wrong ELF architecture: {binary}")
        elif system == "windows":
            stream.seek(int.from_bytes(header[60:64], "little"))
            pe = stream.read(6)
            expected = 0x8664 if arch == "x64" else 0xAA64
            if header[:2] != b"MZ" or pe[:4] != b"PE\0\0" or int.from_bytes(pe[4:], "little") != expected:
                raise ValueError(f"Wrong PE architecture: {binary}")
        else:
            subprocess.run(
                ["lipo", str(binary), "-verify_arch", "x86_64" if arch == "x64" else "arm64"], check=True
            )


def configure_mac(app: Path, version: str, base: str) -> None:
    trim_locales(app, macos=True)
    # Apple version fields must be numeric. Full SemVer remains in GesusVersion.
    for path in app.rglob("Info.plist"):
        if path.is_symlink():
            continue
        with path.open("rb") as stream:
            info = plistlib.load(stream)
        if str(info.get("CFBundleIdentifier", "")).startswith("cn.techji.gesus"):
            info.update(CFBundleShortVersionString=base, CFBundleVersion=base, GesusVersion=version)
            with path.open("wb") as stream:
                plistlib.dump(info, stream)
    subprocess.run(["codesign", "--force", "--deep", "--sign", "-", str(app)], check=True)
    subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True)


def main() -> None:
    os.environ.setdefault("CEF_PATH", str(ROOT / "target/cef-cache"))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", required=True, choices=TARGETS)
    parser.add_argument("--bin-dir", type=Path, help="Use an existing native build directory")
    parser.add_argument("--profile", choices=("debug", "release"), default="release")
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts/release")
    args = parser.parse_args()
    system, arch = TARGETS[args.target]
    version = current_version()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    # macOS architecture slices are private inputs to the universal job.
    name = (
        f"Gesus-{version.version}-macos-{arch}"
        if system == "macos"
        else package_name(version.version, system, arch)
    )
    staging = output / name
    if staging.exists():
        raise SystemExit(f"Preserving existing bundle: {staging}")
    binaries = args.bin_dir.resolve() if args.bin_dir else ROOT / "target" / args.target / args.profile
    suffix = ".exe" if system == "windows" else ""
    for executable in ("gesus", "gesus-mcp", "gesus-bundle"):
        check_architecture(binaries / (executable + suffix), system, arch)
    subprocess.run(
        [str(binaries / ("gesus-bundle" + suffix)), "--output", str(staging), "--bin-dir", str(binaries)],
        cwd=ROOT,
        env=runtime_env(binaries),
        check=True,
    )
    if system == "macos":
        app = next(staging.glob("*.app"))
        renamed = staging / "Gesus.app"
        app.rename(renamed)
        shutil.copy2(binaries / "gesus-mcp", renamed / "Contents/MacOS/gesus-mcp")
        # Keep legal notices with the app when users drag it out of the DMG.
        for source in ("LICENSE", "THIRD_PARTY.md", "docs/cef-rs-LICENSE-MIT.txt"):
            shutil.copy2(ROOT / source, renamed / "Contents/Resources" / Path(source).name)
        configure_mac(renamed, version.version, version.base)
    else:
        trim_locales(staging)
        shutil.copy2(binaries / ("gesus-mcp" + suffix), staging)
    for source in ("README.md", "LICENSE", "THIRD_PARTY.md", "docs/cef-rs-LICENSE-MIT.txt"):
        shutil.copy2(ROOT / source, staging / Path(source).name)
    (staging / "version.json").write_text(
        json.dumps({"version": version.version, "platform": system, "arch": arch, "target": args.target})
        + "\n"
    )
    if system == "linux":
        for binary in ("gesus", "gesus-mcp", "libcef.so", "libvk_swiftshader.so", "libvulkan.so.1"):
            if (staging / binary).exists():
                subprocess.run(["strip", "--strip-unneeded", str(staging / binary)], check=True)
        (staging / "gesus").rename(staging / "gesus-bin")
        launcher = staging / "gesus"
        launcher.write_text(
            '#!/bin/sh\nAPP_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexport LD_LIBRARY_PATH="$APP_DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"\nexec "$APP_DIR/gesus-bin" "$@"\n'
        )
        launcher.chmod(0o755)
        subprocess.run(
            [
                "python3",
                str(ROOT / "scripts/package_deb.py"),
                "--bundle",
                str(staging),
                "--output",
                str(output / (name + ".deb")),
                "--arch",
                "amd64" if arch == "x64" else "arm64",
            ],
            check=True,
        )
    extension = ".zip" if system == "windows" else ".tar.gz"
    archive = output / (name + extension)
    if archive.exists():
        raise SystemExit(f"Preserving existing archive: {archive}")
    if system == "windows":
        with zipfile.ZipFile(archive, "x", compression=zipfile.ZIP_DEFLATED) as stream:
            for path in sorted(staging.rglob("*")):
                if path.is_file():
                    stream.write(path, path.relative_to(output))
    else:
        with tarfile.open(archive, "x:gz") as stream:
            stream.add(staging, arcname=name)
    print(archive)
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as stream:
            stream.write(f"bundle={staging}\n")


if __name__ == "__main__":
    main()
