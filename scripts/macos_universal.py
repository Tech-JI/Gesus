#!/usr/bin/env python3
"""Merge both signed app slices, including CEF and helpers, then sign the result."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import tempfile
from pathlib import Path

MACHO = {
    b"\xcf\xfa\xed\xfe",
    b"\xce\xfa\xed\xfe",
    b"\xfe\xed\xfa\xcf",
    b"\xfe\xed\xfa\xce",
    b"\xca\xfe\xba\xbe",
    b"\xbe\xba\xfe\xca",
    b"\xca\xfe\xba\xbf",
}


def macho(path: Path) -> bool:
    if not path.is_file() or path.is_symlink():
        return False
    with path.open("rb") as stream:
        return stream.read(4) in MACHO


def merge(x64: Path, arm64: Path, output: Path) -> None:
    if output.exists():
        raise ValueError(f"Output already exists: {output}")
    shutil.copytree(arm64, output, symlinks=True, ignore=shutil.ignore_patterns("_CodeSignature"))
    paths = {p.relative_to(x64) for p in x64.rglob("*")} | {p.relative_to(arm64) for p in arm64.rglob("*")}
    for relative in sorted(paths):
        if "_CodeSignature" in relative.parts:
            continue
        a, b, dest = x64 / relative, arm64 / relative, output / relative
        if a.is_symlink() or b.is_symlink():
            if not (a.is_symlink() and b.is_symlink() and a.readlink() == b.readlink()):
                raise ValueError(f"Mismatched symlink: {relative}")
            continue
        if a.is_dir() or b.is_dir():
            if not a.is_dir() or not b.is_dir():
                raise ValueError(f"Mismatched directory: {relative}")
            continue
        if macho(a) or macho(b):
            if not (macho(a) and macho(b)):
                raise ValueError(f"Missing Mach-O slice: {relative}")
            with tempfile.TemporaryDirectory(prefix="gesus-lipo-") as temporary:
                inputs = []
                for source, arch in ((a, "x86_64"), (b, "arm64")):
                    thin = Path(temporary) / arch
                    arches = subprocess.check_output(["lipo", "-archs", str(source)], text=True).split()
                    if arch not in arches:
                        raise ValueError(f"Missing {arch}: {source}")
                    if len(arches) > 1:
                        subprocess.run(["lipo", str(source), "-thin", arch, "-output", str(thin)], check=True)
                    else:
                        shutil.copy2(source, thin)
                    inputs.append(str(thin))
                subprocess.run(["lipo", "-create", *inputs, "-output", str(dest)], check=True)
            shutil.copymode(b, dest)
        elif not (a.exists() and b.exists()):
            # CEF ships separate V8 snapshots and WebUI caches for each processor.
            arch = "x86_64" if a.exists() else "arm64"
            if relative.name not in {f"v8_context_snapshot.{arch}.bin", f"webui_code_cache.{arch}.pak"}:
                raise ValueError(f"Unexpected architecture-specific resource: {relative}")
            if a.exists():
                shutil.copy2(a, dest)
        elif a.read_bytes() != b.read_bytes():
            raise ValueError(f"Mismatched resource: {relative}")
    subprocess.run(["codesign", "--force", "--deep", "--sign", "-", str(output)], check=True)
    subprocess.run(["codesign", "--verify", "--deep", "--strict", str(output)], check=True)
    for path in output.rglob("*"):
        if macho(path):
            subprocess.run(["lipo", str(path), "-verify_arch", "x86_64", "arm64"], check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--x64", type=Path, required=True)
    parser.add_argument("--arm64", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    merge(args.x64, args.arm64, args.output)


if __name__ == "__main__":
    main()
