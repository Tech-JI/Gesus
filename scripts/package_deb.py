#!/usr/bin/env python3
"""Package an existing Linux CEF bundle as an installable Debian package."""

import argparse
import hashlib
import math
import shutil
import subprocess
import tempfile
from pathlib import Path

from cef_locales import trim_locales
from versioning import current_version

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--bundle", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--stage", type=Path)
parser.add_argument("--arch", choices=("amd64", "arm64"), required=True)
args = parser.parse_args()
bundle = args.bundle.resolve()
output = args.output.expanduser().resolve()
if output.exists():
    raise SystemExit(f"Output already exists, preserving it: {output}")
release = current_version()
version = release.debian
arch = args.arch
if subprocess.check_output(["dpkg", "--print-architecture"], text=True).strip() != arch:
    raise SystemExit("Build Debian packages on a runner matching the target architecture")
if arch not in ("amd64", "arm64"):
    raise SystemExit(f"Unsupported Debian architecture: {arch}")
stage = args.stage.resolve() if args.stage else Path(tempfile.mkdtemp(prefix="gesus-deb-"))
if any(stage.iterdir()):
    raise SystemExit(f"Staging directory must be empty: {stage}")
app = stage / "opt/gesus"
app.mkdir(parents=True)
required = [
    "gesus-bin",
    "gesus-mcp",
    "libcef.so",
    "libffmpeg.so",
    "chrome-sandbox",
    "icudtl.dat",
    "resources.pak",
    "v8_context_snapshot.bin",
    "chrome_100_percent.pak",
    "chrome_200_percent.pak",
]
for name in required:
    if not (bundle / name).is_file():
        raise SystemExit(f"Bundle is incomplete: {name}")
# Copy only distributable runtime files, never directories created by a running browser.
for source in bundle.iterdir():
    if source.is_file() and (
        source.name in required
        or source.suffix in (".so", ".pak", ".dat", ".bin")
        or source.name.startswith("libvulkan.so")
        or source.name == "vk_swiftshader_icd.json"
    ):
        shutil.copyfile(source, app / source.name)
        (app / source.name).chmod(
            0o755
            if source.name in ("gesus-bin", "gesus-mcp", "chrome-sandbox") or ".so" in source.name
            else 0o644
        )
shutil.copytree(bundle / "locales", app / "locales")
trim_locales(app)
for f in app.rglob("*"):
    if f.is_dir():
        f.chmod(0o755)
    elif f.parent.name == "locales":
        f.chmod(0o644)
# Strip the package copies only. Original development binaries remain intact.
binaries = [
    "gesus-bin",
    "gesus-mcp",
    "libcef.so",
    "libffmpeg.so",
    "libvk_swiftshader.so",
    "libvulkan.so.1",
]
for binary in binaries:
    if (app / binary).exists():
        subprocess.run(["strip", "--strip-unneeded", str(app / binary)], check=True)
# Chromium's packaged SUID helper is root-owned by dpkg-deb --root-owner-group.
(app / "chrome-sandbox").chmod(0o4755)
bindir = stage / "usr/bin"
bindir.mkdir(parents=True)
(bindir / "gesus").write_text(
    '#!/bin/sh\nAPP_DIR=/opt/gesus\nexport LD_LIBRARY_PATH="$APP_DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"\nexec "$APP_DIR/gesus-bin" "$@"\n'
)
(bindir / "gesus-mcp").write_text('#!/bin/sh\nexec /opt/gesus/gesus-mcp "$@"\n')
for f in bindir.iterdir():
    f.chmod(0o755)
desktop = stage / "usr/share/applications/gesus.desktop"
desktop.parent.mkdir(parents=True)
desktop.write_text(
    "[Desktop Entry]\nType=Application\nName=Gesus\nName[zh_CN]=Gesus\nComment=Campus browser with a customizable local dashboard\nComment[zh_CN]=可自定义首页的 GC 学院浏览器\nExec=/usr/bin/gesus\nIcon=gesus\nStartupWMClass=gesus\nTerminal=false\nCategories=Network;WebBrowser;\nStartupNotify=false\n"
)
subprocess.run(["desktop-file-validate", str(desktop)], check=True)
icon = stage / "usr/share/icons/hicolor/scalable/apps/gesus.svg"
icon.parent.mkdir(parents=True)
shutil.copyfile(bundle / "gesus.svg", icon)
for size in (16, 32):
    small = stage / f"usr/share/icons/hicolor/{size}x{size}/apps/gesus.png"
    small.parent.mkdir(parents=True)
    shutil.copyfile(ROOT / f"crates/desktop/resources/gesus-{size}.png", small)
docs = stage / "usr/share/doc/gesus"
docs.mkdir(parents=True)
for name in [
    "README.md",
    "LICENSE",
    "THIRD_PARTY.md",
    "cef-rs-LICENSE-MIT.txt",
    "CREDITS.html",
    "LICENSE.txt",
]:
    if (bundle / name).exists():
        shutil.copyfile(bundle / name, docs / name)
# Derive ABI requirements from the actual package binaries on the build system.
source = stage / "debian"
source.mkdir()
(source / "control").write_text(
    "Source: gesus\nSection: web\nPriority: optional\nMaintainer: TechJI\n\nPackage: gesus\nArchitecture: any\nDescription: Gesus campus browser\n"
)
cmd = ["dpkg-shlibdeps", "-O", "--ignore-missing-info", "-l" + str(app)]
for name in binaries:
    if (app / name).exists():
        cmd += ["-e" + str(app / name)]
deps = subprocess.run(cmd, cwd=stage, check=True, text=True, capture_output=True)
line = next((entry for entry in deps.stdout.splitlines() if entry.startswith("shlibs:Depends=")), None)
if not line:
    raise SystemExit("Could not derive Debian shared-library dependencies")
depends = line.removeprefix("shlibs:Depends=")
if "libgtk-3-" not in depends:
    depends += ", libgtk-3-0t64 | libgtk-3-0"
# Remove build-only metadata before generating installed size and checksums.
shutil.rmtree(source)
control = stage / "DEBIAN"
control.mkdir()
installed_size = math.ceil(sum(f.stat().st_size for f in stage.rglob("*") if f.is_file()) / 1024)
(control / "control").write_text(
    f"Package: gesus\nVersion: {version}-1\nSection: web\nPriority: optional\nArchitecture: {arch}\nMaintainer: TechJI\nInstalled-Size: {installed_size}\nDepends: {depends}\nDescription: Gesus campus browser\n Native Chromium browser with local dashboard layout and optional MCP control.\n"
)
checksums = []
for f in sorted(stage.rglob("*")):
    if f.is_file() and "DEBIAN" not in f.relative_to(stage).parts:
        digest = hashlib.md5()
        with f.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        checksums.append(f"{digest.hexdigest()}  {f.relative_to(stage)}")
(control / "md5sums").write_text("\n".join(checksums) + "\n")
output.parent.mkdir(parents=True, exist_ok=True)
subprocess.run(
    ["dpkg-deb", "--root-owner-group", "-Zzstd", "-z10", "--build", str(stage), str(output)], check=True
)
print("Debian package:", output)
print("Staging directory:", stage)
print("Installed size:", installed_size, "KiB")
