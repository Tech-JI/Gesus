"""Select CEF localization packs in a staged release bundle."""

from pathlib import Path

LANGUAGES = ("zh-CN", "en-US")
VARIANTS = ("", "_FEMININE", "_MASCULINE", "_NEUTER")


def trim_locales(bundle: Path, *, macos: bool = False) -> None:
    if macos:
        directory = bundle / "Contents/Frameworks/Chromium Embedded Framework.framework/Resources"
        names = ("zh_CN", "en")
        suffix = ".lproj/locale.pak"
    else:
        directory = bundle / "locales"
        names = LANGUAGES
        suffix = ".pak"
    if not directory.resolve().is_relative_to(bundle.resolve()):
        raise ValueError(f"CEF locales outside the release bundle: {directory}")
    for name in names:
        required = directory / (name + suffix)
        if not required.is_file() or not required.stat().st_size:
            raise ValueError(f"Missing required CEF locale: {required}")
    keep = {directory / (name + variant + suffix) for name in names for variant in VARIANTS}
    for pack in directory.glob("*" + suffix):
        if pack in keep or pack.parent.is_symlink():
            continue
        pack.unlink()
        if macos and not any(pack.parent.iterdir()):
            pack.parent.rmdir()
