"""Release versions shared by packaging and CI."""

from __future__ import annotations

import os
import re
import tomllib
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_PATTERN = re.compile(
    r"v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"
    r"(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?"
    r"(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?"
)


@dataclass(frozen=True)
class ReleaseVersion:
    version: str
    base: str
    prerelease: str

    @classmethod
    def parse(cls, value: str) -> ReleaseVersion:
        match = _PATTERN.fullmatch(value)
        if not match:
            raise ValueError(f"Invalid release version: {value!r}")
        major, minor, patch, prerelease, metadata = match.groups()
        prerelease = prerelease or ""
        if any(p.isdecimal() and len(p) > 1 and p.startswith("0") for p in prerelease.split(".")):
            raise ValueError("Numeric prerelease identifiers cannot have leading zeroes")
        base = f"{major}.{minor}.{patch}"
        version = base + (f"-{prerelease}" if prerelease else "")
        if metadata:
            version += f"+{metadata}"
        return cls(version, base, prerelease)

    @property
    def precedence(self) -> tuple[int, int, int]:
        return tuple(int(part) for part in self.base.split("."))

    @property
    def debian(self) -> str:
        return self.version.replace("-", "~", 1)


def package_name(version: str, system: str, arch: str = "") -> str:
    """Public filenames use the release version, independent of package-manager versions."""
    if (system, arch) == ("android", ""):
        return f"Gesus_{version}_android"
    if (system, arch) == ("macos", "arm64"):
        return f"Gesus_{version}_macOS_arm64"
    if system not in {"windows", "linux"} or arch not in {"x64", "arm64"}:
        raise ValueError(f"Unsupported package: {system} {arch}")
    return f"Gesus_{version}_{system}_{'amd64' if arch == 'x64' else arch}"


def current_version() -> ReleaseVersion:
    configured = os.environ.get("GESUS_VERSION")
    if not configured:
        configured = tomllib.loads((ROOT / "Cargo.toml").read_text())["workspace"]["package"]["version"]
    return ReleaseVersion.parse(configured)


def github_output(values: dict[str, str | bool], path: str | None = None) -> None:
    lines = [
        f"{key}={str(value).lower() if isinstance(value, bool) else value}" for key, value in values.items()
    ]
    if path or os.environ.get("GITHUB_OUTPUT"):
        with open(path or os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            output.write("\n".join(lines) + "\n")
    else:
        print("\n".join(lines))
