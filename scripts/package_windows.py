"""Create per-user Windows installers from the two tested Windows bundles."""

import argparse
import json
import re
import subprocess
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from package import check_architecture, windows_runtime_file
from versioning import ROOT, current_version, package_name


def installer(source: Path, output: Path, arch: str) -> None:
    version = current_version()
    name = package_name(version.version, "windows", arch)
    dest = output.resolve() / (name + "_Setup.exe")
    if dest.exists():
        raise SystemExit(f"Preserving existing installer: {dest}")
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)
        bundle = folder / name
        with zipfile.ZipFile(source / (name + ".zip")) as archive:
            for member in archive.infolist():
                relative = Path(member.filename).relative_to(name)
                if not re.fullmatch(r"(?:locales/)?[\w-][\w.-]*", relative.as_posix()):
                    raise ValueError(f"Invalid Windows bundle entry: {member.filename}")
                if not windows_runtime_file(relative):
                    continue
                archive.extract(member, folder)
        metadata = json.loads((bundle / "version.json").read_text())
        if (metadata["version"], metadata["platform"], metadata["arch"]) != (
            version.version,
            "windows",
            arch,
        ):
            raise ValueError(f"Wrong Windows package: {name}")
        for binary in ("gesus.exe", "gesus.dll", "gesus-mcp.exe", "libcef.dll"):
            check_architecture(bundle / binary, "windows", arch)
        remove = folder / "remove.nsh"
        with remove.open("w", encoding="utf-8") as stream:
            for path in sorted(bundle.rglob("*")):
                if path.is_file():
                    relative = str(path.relative_to(bundle)).replace("/", "\\")
                    stream.write(f'Delete "$INSTDIR\\{relative}"\n')
            stream.write('RMDir "$INSTDIR\\locales"\n')
        print(f"Building {dest.name}", flush=True)
        subprocess.run(
            [
                "makensis",
                "-V2",
                f"-DSOURCE={bundle}",
                f"-DREMOVE={remove}",
                f"-DOUTPUT={dest}",
                f"-DICON={ROOT / 'crates/desktop/resources/gesus.ico'}",
                f"-DVERSION={version.version}",
                f"-DBASE={version.base}",
                f"-DARCH={'ARM64' if arch == 'arm64' else 'AMD64'}",
                str(ROOT / "scripts/windows.nsi"),
            ],
            check=True,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--arch", choices=("x64", "arm64"), help="Build just one installer")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    architectures = [args.arch] if args.arch else ["x64", "arm64"]
    with ThreadPoolExecutor(max_workers=len(architectures)) as pool:
        jobs = [pool.submit(installer, args.source, args.output, arch) for arch in architectures]
        for job in jobs:
            job.result()
