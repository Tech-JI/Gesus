"""Prepare a pinned, media-enabled SDK in the layout used by cef-rs."""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tarfile
import tempfile
import tomllib
import urllib.request
import zipfile
from pathlib import Path

from versioning import ROOT

CEF = "158.0.7+g8900448+chromium-158.0.8127.108"
RELEASE = f"{CEF}-r2"
WINDOWS_RELEASE = "v158.0.7-6"
FFMPEG = "0.121.0"
TARGETS = {
    "x86_64-unknown-linux-gnu": ("linux", "x64"),
    "aarch64-unknown-linux-gnu": ("linux", "arm64"),
    "x86_64-pc-windows-msvc": ("windows", "x64"),
    "aarch64-pc-windows-msvc": ("windows", "arm64"),
    "x86_64-apple-darwin": ("macos", "x64"),
    "aarch64-apple-darwin": ("macos", "arm64"),
}
CEF_SHA256 = {
    "linux64": "2408fcb9bb4f31721406c2c6ac0e52a0784e31345cac88f07d84f090d3d4c556",
    "linuxarm64": "99967aa139def90a079c92cf450ea0ccdd9fc5eb2bd3573a731837bf07cdbea5",
    "macosarm64": "81f3c6a7bd5bfd7bcb421b52cf119d1c0f216715e60b459e35d5ba33b9146dca",
    "macosx64": "3057ce47d3fa17bc2407df3b73aeeff8373701c96ac5d0e31461693336a80f40",
    "windows64": "ca84419feecfe77e0b42c46ff8a92dd6b0ae836c4e956b95c54b41849ffa4e8c",
    "windowsarm64": "56b9fdb6b3d26d3b3b2510d7854acb039f9bd96776f04804bec454a1d543cdd6",
}
FFMPEG_SHA256 = {
    "x64": "38fc9c42f528da48cec2b20dc73fc109a0095ead15e23d62ad47e20f75ad0ab6",
    "arm64": "68ed661dff4afd793272a15d5acb0a9fdbf42dbb8da73c24c5fed538f2ddd2a5",
}


def download(directory: Path, repo: str, tag: str, name: str, digest: str) -> Path:
    path = directory / name
    url = f"https://github.com/{repo}/releases/download/{tag}/{name}"
    print(f"Downloading {name}", flush=True)
    with urllib.request.urlopen(url, timeout=120) as response, path.open("xb") as output:
        shutil.copyfileobj(response, output)
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"SHA-256 mismatch for {name}")
    return path


def prepare(target: str | None = None) -> Path:
    if not target:
        info = subprocess.check_output(["rustc", "-vV"], cwd=ROOT, text=True)
        target = next(line.removeprefix("host: ") for line in info.splitlines() if line.startswith("host: "))
    system, arch = TARGETS[target]
    platform = system + ("64" if arch == "x64" and system != "macos" else arch)
    version = CEF.split("+")[0]
    packages = tomllib.loads((ROOT / "Cargo.lock").read_text())["package"]
    binding = next(p["version"] for p in packages if p["name"] == "cef-dll-sys")
    if binding.partition("+")[2] != version:
        raise ValueError(f"Update the media SDK pins for cef-dll-sys {binding}")
    cache = Path(os.environ.get("CEF_PATH", ROOT / "target/cef-media")).resolve()
    relative = Path(version) / f"cef_{system}_{target.split('-')[0]}"
    sdk = cache / relative
    base = f"cef_binary_{CEF}_{platform}_minimal"
    if system == "windows":
        repo, release = "Devolutions/cef-distro", WINDOWS_RELEASE
        filename = f"cef-{version}-windows-{arch}.tar.xz"
    else:
        repo, release = "vetra-browser/cef-builds", RELEASE
        filename = base + ".tar.bz2"
    metadata = {
        "type": "minimal",
        "name": base + (".tar.xz" if system == "windows" else ".tar.bz2"),
        "sha256": CEF_SHA256[platform],
    }
    if system == "linux":
        metadata["ffmpeg_sha256"] = FFMPEG_SHA256[arch]
    if sdk.exists() and "CEF_PATH" not in os.environ:
        # A direct Cargo build may have populated this path with the upstream SDK.
        manifest = sdk / "archive.json"
        if not manifest.exists() or json.loads(manifest.read_text()).get("sha256") != metadata["sha256"]:
            cache = cache / release
            sdk = cache / relative
    os.environ["CEF_PATH"] = str(cache)
    if sdk.exists():
        installed = json.loads((sdk / "archive.json").read_text())
        if not metadata.items() <= installed.items() or (
            system == "linux" and not (sdk / "libffmpeg.so").is_file()
        ):
            raise ValueError(f"Incompatible CEF cache at {sdk}. Use a fresh CEF_PATH.")
        return sdk
    sdk.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=sdk.parent) as directory:
        temp = Path(directory)
        archive = download(temp, repo, release, filename, metadata["sha256"])
        with archive.open("rb") as stream:
            metadata["sha1"] = hashlib.file_digest(stream, "sha1").hexdigest()
        with tarfile.open(archive) as stream:
            stream.extractall(temp, filter="data")
        source = temp / base
        stage = source / "Release"
        for name in ("cmake", "CMakeLists.txt", "include", "libcef_dll", "CREDITS.html", "LICENSE.txt"):
            (source / name).rename(stage / name)
        if system != "macos":
            for resource in (source / "Resources").iterdir():
                resource.rename(stage / resource.name)
        if system == "linux":
            codecs = download(
                temp,
                "nwjs-ffmpeg-prebuilt/nwjs-ffmpeg-prebuilt",
                FFMPEG,
                f"{FFMPEG}-linux-{arch}.zip",
                metadata["ffmpeg_sha256"],
            )
            with zipfile.ZipFile(codecs) as stream:
                (stage / "libffmpeg.so").write_bytes(stream.read("libffmpeg.so"))
        (stage / "archive.json").write_text(json.dumps(metadata))
        stage.rename(sdk)
    return sdk


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=TARGETS)
    print(prepare(parser.parse_args().target))
