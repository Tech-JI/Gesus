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
import tempfile
import zipfile
from pathlib import Path

from cef_locales import trim_locales
from prepare_cef import TARGETS, prepare
from run import runtime_env
from versioning import ROOT, current_version, package_name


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


def windows_runtime_file(path: Path) -> bool:
    return path.suffix.lower() not in {".lib", ".pdb"} and path.name not in {"CMakeLists.txt", "archive.json"}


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


def archive_mac(staging: Path, version: str) -> None:
    output, name = staging.parent, staging.name
    image = output / (name + ".dmg")
    if image.exists():
        raise SystemExit(f"Preserving existing artifact: {image}")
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
            str(image),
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
                str(image),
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


def archive_desktop(staging: Path, version: str, system: str, arch: str, target: str) -> None:
    output, name = staging.parent, staging.name
    for source in ("README.md", "LICENSE", "THIRD_PARTY.md", "docs/cef-rs-LICENSE-MIT.txt"):
        shutil.copy2(ROOT / source, staging / Path(source).name)
    (staging / "version.json").write_text(
        json.dumps({"version": version, "platform": system, "arch": arch, "target": target}) + "\n"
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
        # This ZIP is only transport to NSIS. Avoid compressing symbols and SDK files.
        with zipfile.ZipFile(archive, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as stream:
            for path in sorted(staging.rglob("*")):
                if path.is_file() and windows_runtime_file(path):
                    stream.write(path, path.relative_to(output))
    else:
        with tarfile.open(archive, "x:gz", compresslevel=6) as stream:
            stream.add(staging, arcname=name)
    print(archive)


def main() -> None:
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
    name = package_name(version.version, system, arch)
    staging = output / name
    if staging.exists():
        raise SystemExit(f"Preserving existing bundle: {staging}")
    binaries = args.bin_dir.resolve() if args.bin_dir else ROOT / "target" / args.target / args.profile
    suffix = ".exe" if system == "windows" else ""
    # On Windows the CEF bundler generates gesus.exe from bootstrap.exe.
    check_architecture(binaries / ("gesus.dll" if system == "windows" else "gesus"), system, arch)
    for executable in ("gesus-mcp", "gesus-bundle"):
        check_architecture(binaries / (executable + suffix), system, arch)
    if system == "macos":
        check_architecture(binaries / "gesus-helper", system, arch)
    sdk = prepare(args.target)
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
        shutil.copy2(sdk / "LICENSE.txt", renamed / "Contents/Resources/cef-LICENSE.txt")
        configure_mac(renamed, version.version, version.base)
        archive_mac(staging, version.version)
    else:
        if system == "windows":
            check_architecture(staging / "gesus.exe", system, arch)
        trim_locales(staging)
        shutil.copy2(binaries / ("gesus-mcp" + suffix), staging)
        archive_desktop(staging, version.version, system, arch, args.target)
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as stream:
            stream.write(f"bundle={staging}\n")


if __name__ == "__main__":
    main()
