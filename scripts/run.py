#!/usr/bin/env python3
"""Build and launch using the correct CEF platform bootstrap and helpers."""

import argparse
import hashlib
import os
import platform
import shutil
import subprocess
import tempfile
from pathlib import Path

from prepare_cef import prepare
from versioning import ROOT

UI = ROOT / "desktop"


def ui_stamp(ui: Path) -> str:
    # Include the output so a partial build, a manual edit or a different
    # checkout cannot accidentally be embedded on a subsequent launch.
    digest = hashlib.sha256()
    paths = [ui.parent / ".node-version", ui / "node_modules/.package-lock.json"]
    paths.extend(p for p in ui.iterdir() if p.is_file())
    for directory in ("src", "public", "dist", "tools"):
        paths.extend(p for p in (ui / directory).rglob("*") if p.is_file())
    for path in sorted(paths):
        digest.update(path.relative_to(ui.parent).as_posix().encode() + b"\0")
        if path.is_file():
            with path.open("rb") as f:
                digest.update(hashlib.file_digest(f, "sha256").digest())
    return digest.hexdigest()


def build_ui(force: bool) -> None:
    marker = ROOT / "target/gesus-ui.sha256"
    if not force and marker.is_file() and (UI / "dist/index.html").is_file():
        if marker.read_text() == ui_stamp(UI):
            return
    subprocess.run(["npm.cmd" if os.name == "nt" else "npm", "run", "build"], cwd=UI, check=True)
    marker.parent.mkdir(parents=True, exist_ok=True)
    marker.write_text(ui_stamp(UI))


def runtime_env(directory: Path) -> dict[str, str]:
    """Find CEF beside the bundler or browser without changing the parent's loader path."""
    env = os.environ.copy()
    if platform.system() == "Linux":
        previous = env.get("LD_LIBRARY_PATH")
        env["LD_LIBRARY_PATH"] = str(directory.resolve()) + (os.pathsep + previous if previous else "")
    return env


def bundle(target: Path, output: Path, release: bool) -> Path:
    command = [
        str(target / ("gesus-bundle.exe" if os.name == "nt" else "gesus-bundle")),
        "--output",
        str(output),
        "--bin-dir",
        str(target),
    ]
    if release:
        command.append("--release")
    subprocess.run(command, cwd=ROOT, env=runtime_env(target), check=True)
    mcp_name = "gesus-mcp.exe" if os.name == "nt" else "gesus-mcp"
    mcp_dir = output / "gesus.app/Contents/MacOS" if platform.system() == "Darwin" else output
    shutil.copy2(target / mcp_name, mcp_dir / mcp_name)
    if platform.system() == "Darwin":
        app = output / "gesus.app"
        subprocess.run(["codesign", "--force", "--deep", "--sign", "-", str(app)], check=True)
        return app / "Contents/MacOS/gesus"
    return output / ("gesus.exe" if os.name == "nt" else "gesus")


def publish_linux_bundle(target: Path, output: Path, release: bool) -> Path:
    # Truncating a library mapped by a running process can raise SIGBUS.
    # Stage on the same filesystem and swap each inode, executable last.
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".bundle-", dir=output.parent) as directory:
        staged = Path(directory)
        executable = bundle(target, staged, release)
        for path in staged.rglob("*"):
            if path.is_file() and path != executable:
                destination = output / path.relative_to(staged)
                destination.parent.mkdir(parents=True, exist_ok=True)
                path.replace(destination)
        return executable.replace(output / executable.name)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--release", action="store_true")
    parser.add_argument("--rebuild-ui", action="store_true", help="Force a clean UI build")
    parser.add_argument("--bundle", action="store_true", help="Exercise packaging on Linux debug builds")
    args, extra = parser.parse_known_args()
    prepare()
    build_ui(args.rebuild_ui or args.release)
    build = ["cargo", "build", "--workspace", "--locked"]
    if os.name == "nt":
        build.extend(["--lib", "--bin", "gesus-bundle", "--bin", "gesus-mcp"])
    if args.release:
        if os.name == "nt":
            # cef-rs copies the DLL's PDB into its staging directory.
            os.environ.setdefault("CARGO_PROFILE_RELEASE_DEBUG", "1")
        build.append("--release")
    subprocess.run(build, cwd=ROOT, check=True)
    profile = "release" if args.release else "debug"
    target = ROOT / os.environ.get("CARGO_TARGET_DIR", "target") / profile
    output = ROOT / "target/run" / profile
    if (
        platform.system() == "Linux"
        and not args.release
        and not args.bundle
        and (target / "libcef.so").is_file()
    ):
        # Cargo already puts CEF and the MCP bridge next to the debug binary.
        # Avoid copying the entire runtime into a second tree on every run.
        output = target
        binary = target / "gesus"
    elif platform.system() == "Linux":
        binary = publish_linux_bundle(target, output, args.release)
    else:
        binary = bundle(target, output, args.release)
    subprocess.run([str(binary), *extra], cwd=output, env=runtime_env(output), check=True)


if __name__ == "__main__":
    main()
