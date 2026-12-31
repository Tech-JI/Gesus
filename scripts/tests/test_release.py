"""Release invariants: no network calls, repository writes or Git tags."""

import hashlib
import io
import json
import os
import plistlib
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from cef_locales import trim_locales
from ci import check_repository, classify, reusable_cq
from package import archive_desktop, archive_mac, check_architecture, configure_mac
from package_windows import installer
from prepare_cef import CEF, CEF_SHA256, FFMPEG_SHA256, TARGETS, download, prepare
from publish import downloads
from release_manifest import inventory
from run import publish_linux_bundle, runtime_env, ui_stamp
from versioning import ReleaseVersion, current_version, github_output


class Launcher(unittest.TestCase):
    @patch("run.platform.system", return_value="Linux")
    def test_bundler_can_load_sibling_cef(self, _system):
        directory = Path("target/aarch64-unknown-linux-gnu/release").resolve()
        with patch.dict(os.environ, {"LD_LIBRARY_PATH": "existing"}):
            self.assertEqual(runtime_env(directory)["LD_LIBRARY_PATH"], f"{directory}{os.pathsep}existing")
            self.assertEqual(os.environ["LD_LIBRARY_PATH"], "existing")
            del os.environ["LD_LIBRARY_PATH"]
            self.assertEqual(runtime_env(directory)["LD_LIBRARY_PATH"], str(directory))

    def test_native_icon_sizes(self):
        resources = Path(__file__).resolve().parents[2] / "crates/desktop/resources"

        def png_size(data):
            self.assertTrue(data.startswith(b"\x89PNG\r\n\x1a\n"))
            width, height = struct.unpack_from(">II", data, 16)
            self.assertEqual(width, height)
            return width

        for size in (16, 32, 64, 128):
            self.assertEqual(png_size((resources / f"gesus-{size}.png").read_bytes()), size)

        icon = (resources / "mac/gesus.icns").read_bytes()
        self.assertEqual(struct.unpack_from(">4sI", icon), (b"icns", len(icon)))
        offset = 8
        sizes = {}
        while offset < len(icon):
            kind, length = struct.unpack_from(">4sI", icon, offset)
            self.assertGreater(length, 8)
            self.assertLessEqual(offset + length, len(icon))
            sizes[kind] = png_size(icon[offset + 8 : offset + length])
            offset += length
        self.assertEqual(sizes[b"ic10"], 1024)
        self.assertEqual(set(sizes.values()), {16, 32, 64, 128, 256, 512, 1024})

    def test_ui_stamp_tracks_source_and_build_output(self):
        with tempfile.TemporaryDirectory() as folder:
            ui = Path(folder) / "desktop"
            for name in ("src", "dist"):
                (ui / name).mkdir(parents=True)
            source = ui / "src/main.ts"
            output = ui / "dist/index.html"
            source.write_text("first")
            output.write_text("page")
            original = ui_stamp(ui)
            self.assertEqual(ui_stamp(ui), original)
            source.write_text("second")
            updated = ui_stamp(ui)
            self.assertNotEqual(updated, original)
            output.write_text("partial build")
            self.assertNotEqual(ui_stamp(ui), updated)

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux library replacement")
    def test_rebundle_preserves_running_process_library(self):
        def stage(target, directory, release):
            (directory / "libcef.so").write_bytes(b"new")
            binary = directory / "gesus"
            binary.write_bytes(b"ready")
            return binary

        with tempfile.TemporaryDirectory() as folder, patch("run.bundle", stage):
            root = Path(folder)
            output = root / "debug"
            output.mkdir()
            library = output / "libcef.so"
            library.write_bytes(b"original library")
            with library.open("rb") as live:
                result = publish_linux_bundle(root, output, False)
                self.assertEqual(live.read(), b"original library")
                self.assertEqual(library.read_bytes(), b"new")
                self.assertEqual(result.read_bytes(), b"ready")


class Versions(unittest.TestCase):
    def test_tag_and_packaging_versions(self):
        for value in ("v0.0.1-beta2", "0.0.1-beta.2", "v2.3.4-rc1+build.7", "v10.0.0"):
            parsed = ReleaseVersion.parse(value)
            self.assertEqual(parsed.version, value.removeprefix("v"))
        version = ReleaseVersion.parse("v0.0.1-beta2")
        self.assertEqual(version.debian, "0.0.1~beta2")
        self.assertEqual(version.base, "0.0.1")
        self.assertEqual(version.prerelease, "beta2")
        self.assertLess(ReleaseVersion.parse("v1.9.0").precedence, ReleaseVersion.parse("v1.10.0").precedence)

    def test_reject_invalid_or_injectable_tags(self):
        for value in (
            "v01.0.0",
            "v1",
            "v1.0.0-01",
            "v1.0.0-",
            "v1.0.0\nversion=x",
            "refs/tags/v1.0.0",
            "v1.0.0;echo hi",
        ):
            with self.subTest(value=value), self.assertRaises(ValueError):
                ReleaseVersion.parse(value)

    def test_env_version_and_workflow_outputs(self):
        with patch.dict(os.environ, {"GESUS_VERSION": "0.0.1-beta2"}):
            self.assertEqual(current_version().version, "0.0.1-beta2")
        with tempfile.TemporaryDirectory() as temporary:
            output = Path(temporary) / "output"
            github_output({"version": "0.0.1-beta2", "prerelease": True}, str(output))
            self.assertEqual(output.read_text(), "version=0.0.1-beta2\nprerelease=true\n")

    def test_apple_numeric_metadata(self):
        with tempfile.TemporaryDirectory() as temporary:
            app = Path(temporary) / "Gesus.app"
            main = app / "Contents/Info.plist"
            main.parent.mkdir(parents=True)
            main.write_bytes(
                plistlib.dumps({"CFBundleIdentifier": "cn.techji.gesus", "CFBundleVersion": "0.0.1-beta2"})
            )
            resources = app / "Contents/Frameworks/Chromium Embedded Framework.framework/Resources"
            for name in ("en", "en_NEUTER", "zh_CN", "zh_CN_FEMININE", "en_GB", "zh_TW"):
                locale = resources / (name + ".lproj")
                locale.mkdir(parents=True)
                (locale / "locale.pak").write_bytes(b"locale")
            (resources / "icudtl.dat").write_bytes(b"icu")
            (resources / "resources.pak").write_bytes(b"web")

            def check_signing(command, **kwargs):
                self.assertEqual(command[0], "codesign")
                self.assertEqual(
                    {p.stem for p in resources.glob("*.lproj")},
                    {"en", "en_NEUTER", "zh_CN", "zh_CN_FEMININE"},
                )

            with patch("package.subprocess.run", side_effect=check_signing) as signer:
                configure_mac(app, "0.0.1-beta2", "0.0.1")
            self.assertEqual([call.args[0][1] for call in signer.call_args_list], ["--force", "--verify"])
            self.assertEqual((resources / "icudtl.dat").read_bytes(), b"icu")
            self.assertEqual((resources / "resources.pak").read_bytes(), b"web")
            data = plistlib.loads(main.read_bytes())
            self.assertEqual(data["CFBundleVersion"], "0.0.1")
            self.assertEqual(data["CFBundleShortVersionString"], "0.0.1")
            self.assertEqual(data["GesusVersion"], "0.0.1-beta2")


class QualityPolicy(unittest.TestCase):
    def test_public_tree_policy(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for bad in [
                "docs/archive/work.html",
                "profile/control.json",
                "copy/.env.local",
                "canvas-cache.json",
                "app/local.properties",
                "app/build/outputs/mapping.txt",
                "app/.gradle/cache",
                "release.apk",
                "upload.aab",
                "android.jks",
                "backup/debug.keystore",
            ]:
                with self.assertRaises(SystemExit):
                    check_repository(root, [bad])
            (root / "README.md").write_text("![Preview](shot.png)")
            with self.assertRaises(SystemExit):
                check_repository(root, ["README.md"])
            (root / "shot.png").touch()
            check_repository(root, ["README.md", "shot.png", ".env.example"])

    def test_ignore_and_public_tree_policy_cover_interrupted_profile_writes(self):
        paths = [
            "campus-credentials.json.tmp",
            "copy/preferences.json.new",
            "canvas-cache.json.tmp",
            "downloads.json.tmp",
            "backup/gesus-private-example/README",
            "copy/Local Storage/data",
            "copy/History-journal",
            "browser.log",
            "core.1234",
            "profile/notes",
            "secret.pem",
        ]
        root = Path(__file__).resolve().parents[2]
        ignored = subprocess.check_output(
            ["git", "-c", "core.excludesFile=" + os.devnull, "check-ignore", "--no-index", "--stdin"],
            cwd=root,
            input="\n".join([*paths, ".env.example", "crates/core/src/lib.rs", "Cargo.lock"]) + "\n",
            text=True,
        )
        self.assertEqual(ignored.splitlines(), paths)
        for name in paths:
            with self.subTest(name=name), self.assertRaises(SystemExit):
                check_repository(root, [name])

    def test_private_content_is_rejected_without_echoing_secrets(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for value in [
                "/home" + "/example/private",
                "C:" + "\\Users" + "\\someone\\project",
                "/session/" + "a" * 32,
                "ghp_" + "b" * 36,
                "studentId=" + "1" * 12,
                "student@" + "sjtu.edu.cn",
                "JSESSIONID=" + "c" * 32,
                "/feeds/calendars/user_" + "d" * 24 + ".ics",
            ]:
                (root / "sample.txt").write_text(value)
                with self.assertRaises(SystemExit) as issue:
                    check_repository(root, ["sample.txt"])
                self.assertNotIn(value, str(issue.exception))
            for name in (
                "capture.har",
                "backup/Shell/Preferences",
                "copy/Default/Network/Cookies",
                "export.ics",
            ):
                with self.assertRaises(SystemExit):
                    check_repository(root, [name])

    def test_paths_avoid_unrelated_checks(self):
        self.assertEqual(
            classify(["README.md"]),
            dict(
                frontend=False, native=False, scripts=False, docs=True, ui=False, addons=False, android=False
            ),
        )
        self.assertEqual(
            classify(["crates/core/src/lib.rs"]),
            dict(
                frontend=False, native=True, scripts=False, docs=False, ui=False, addons=False, android=False
            ),
        )
        self.assertTrue(classify(["desktop/src/main.ts"])["frontend"])
        self.assertTrue(classify(["scripts/prepare_cef.py"])["native"])
        for path in ("scripts/package.py", "scripts/windows.nsi", "scripts/tests/test_release.py"):
            checks = classify([path])
            self.assertTrue(checks["scripts"])
            self.assertFalse(checks["native"])
        for path in ("desktop/tests/model.test.mjs", "desktop/tests/downloads-ui.mjs"):
            checks = classify([path])
            self.assertTrue(checks["frontend"])
            self.assertFalse(checks["native"])
        self.assertFalse(classify(["desktop/tests/model.test.mjs"])["ui"])
        manual = "desktop/tests/manual/stress-native.mjs"
        self.assertEqual(classify([manual]), classify(["desktop/tests/model.test.mjs"]))
        self.assertTrue(classify([manual, "crates/desktop/src/engine.rs"])["native"])
        for name in ("ui-server.mjs", "sjtu-canvas-mark.png"):
            checks = classify([f"desktop/tests/fixtures/{name}"])
            self.assertTrue(checks["ui"])
            self.assertFalse(checks["native"])
        for name in ("shell.mjs", "canvas.mjs", "reader-native.mjs", "extension-permissions.mjs"):
            checks = classify([f"desktop/tests/fixtures/{name}"])
            self.assertTrue(checks["native"])
            self.assertFalse(checks["ui"])
        shared = classify(["desktop/tests/fixtures/shared.mjs"])
        self.assertTrue(shared["native"] and shared["ui"])
        self.assertTrue(classify(["desktop/tests/downloads-ui.mjs"])["ui"])
        for name in ("appearance", "project", "student-services"):
            checks = classify([f"desktop/tests/{name}-ui.mjs"])
            self.assertTrue(checks["native"])
            self.assertEqual(checks["ui"], name != "student-services")
            self.assertEqual(checks["addons"], name != "appearance")
        for name in ("atlas-login", "canvas-archive"):
            self.assertTrue(classify([f"desktop/tests/{name}-native.mjs"])["addons"])
        self.assertTrue(classify(["crates/desktop/src/addons/media/frames.js"])["ui"])
        for path in ("desktop/tests/booking-native.mjs", "crates/desktop/src/addons/booking/library.js"):
            checks = classify([path])
            self.assertTrue(checks["native"] and checks["frontend"] and checks["addons"])
        self.assertTrue(all(classify([".github/workflows/cq.yml"]).values()))
        self.assertTrue(all(classify([], force=True).values()))
        self.assertTrue(all(classify(["unknown-config"]).values()))

    def test_android_and_shared_shell_inputs(self):
        for path in ("app/web/home.ts", "app/src/main/AndroidManifest.xml", "app/build.gradle.kts"):
            self.assertEqual({key for key, value in classify([path]).items() if value}, {"android"})
        for path in ("app/README.md", "app/screenshots/home.png"):
            self.assertEqual(classify([path]), classify(["README.md"]))
        for path in (
            "desktop/package-lock.json",
            "desktop/vite.config.ts",
            "desktop/src/main.ts",
            "desktop/tools/build-media.mjs",
            "desktop/public/gesus.svg",
            "crates/desktop/src/addons/booking/library.js",
            "crates/desktop/src/student_sync/profile.js",
        ):
            self.assertTrue(classify([path])["android"], path)
        self.assertFalse(classify(["desktop/tests/model.test.mjs"])["android"])
        self.assertFalse(classify(["crates/desktop/src/engine.rs"])["android"])

    def test_only_exact_successful_push_is_reused(self):
        with patch(
            "ci.github_get",
            return_value={"workflow_runs": [{"status": "completed", "conclusion": "success"}]},
        ) as api:
            self.assertTrue(reusable_cq("abc123"))
            self.assertIn("head_sha=abc123&event=push", api.call_args.args[0])
        with patch(
            "ci.github_get",
            return_value={"workflow_runs": [{"status": "completed", "conclusion": "failure"}]},
        ):
            self.assertFalse(reusable_cq("abc123"))
        with patch("ci.github_get", return_value={"workflow_runs": []}):
            self.assertFalse(reusable_cq("abc123"))


class Packaging(unittest.TestCase):
    def test_windows_and_linux_locale_packs(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            locales = root / "locales"
            locales.mkdir()
            keep = {"en-US", "zh-CN", "zh-CN_MASCULINE", "en-US_NEUTER"}
            for name in keep | {"en-GB", "de", "de_FEMININE", "zh-TW"}:
                (locales / (name + ".pak")).write_bytes(b"locale")
            (root / "resources.pak").write_bytes(b"web")
            trim_locales(root)
            self.assertEqual({p.stem for p in locales.iterdir()}, keep)
            self.assertEqual((root / "resources.pak").read_bytes(), b"web")

    def test_incomplete_locale_set_fails_before_trimming(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            locales = root / "locales"
            locales.mkdir()
            for name in ("zh-CN", "es"):
                (locales / (name + ".pak")).write_bytes(b"locale")
            with self.assertRaisesRegex(ValueError, "en-US"):
                trim_locales(root)
            self.assertTrue((locales / "es.pak").is_file())

    def test_media_download_rejects_wrong_checksum(self):
        with (
            tempfile.TemporaryDirectory() as temporary,
            patch("urllib.request.urlopen", return_value=io.BytesIO(b"broken")),
            self.assertRaisesRegex(ValueError, "SHA-256 mismatch"),
        ):
            download(Path(temporary), "owner/repo", "release", "sdk", "0" * 64)

    @patch("prepare_cef.download", side_effect=AssertionError("unexpected download"))
    def test_media_cache_matches_the_target_and_codec_pins(self, _download):
        with tempfile.TemporaryDirectory() as temporary, patch.dict(os.environ, {"CEF_PATH": temporary}):
            for target, (system, arch) in TARGETS.items():
                platform = system + (arch if system == "macos" or arch == "arm64" else "64")
                sdk = Path(temporary) / CEF.split("+")[0] / f"cef_{system}_{target.split('-')[0]}"
                sdk.mkdir(parents=True)
                extension = "xz" if system == "windows" else "bz2"
                metadata = {
                    "type": "minimal",
                    "name": f"cef_binary_{CEF}_{platform}_minimal.tar.{extension}",
                    "sha256": CEF_SHA256[platform],
                }
                if system == "linux":
                    metadata["ffmpeg_sha256"] = FFMPEG_SHA256[arch]
                    (sdk / "libffmpeg.so").write_bytes(b"component")
                manifest = sdk / "archive.json"
                manifest.write_text(json.dumps(metadata))
                self.assertEqual(prepare(target), sdk.resolve())
                del metadata["ffmpeg_sha256" if system == "linux" else "sha256"]
                manifest.write_text(json.dumps(metadata))
                with self.assertRaisesRegex(ValueError, "Incompatible CEF cache"):
                    prepare(target)

    def test_target_matrix_and_binary_validation(self):
        self.assertEqual(len(TARGETS), 5)
        self.assertEqual([value for value in TARGETS.values() if value[0] == "macos"], [("macos", "arm64")])
        with tempfile.TemporaryDirectory() as temporary:
            binary = Path(temporary) / "app"
            for arch, machine in (("x64", 62), ("arm64", 183)):
                header = bytearray(64)
                header[:4] = b"\x7fELF"
                header[18:20] = struct.pack("<H", machine)
                binary.write_bytes(header)
                check_architecture(binary, "linux", arch)
                with self.assertRaises(ValueError):
                    check_architecture(binary, "linux", "arm64" if arch == "x64" else "x64")
            for arch, machine in (("x64", 0x8664), ("arm64", 0xAA64)):
                header = bytearray(64)
                header[:2] = b"MZ"
                header[60:64] = struct.pack("<I", 64)
                binary.write_bytes(header + b"PE\0\0" + struct.pack("<H", machine))
                check_architecture(binary, "windows", arch)

    def test_mac_archives_preserve_the_signed_app_and_check_the_mounted_dmg(self):
        with tempfile.TemporaryDirectory() as temporary:
            staging = Path(temporary) / "Gesus_1.2.3_macOS_arm64"
            app = staging / "Gesus.app"
            app.mkdir(parents=True)

            def run(command, *, check):
                if command[:2] == ["hdiutil", "attach"]:
                    mount = Path(command[command.index("-mountpoint") + 1])
                    (mount / "Applications").symlink_to("/Applications")
                if command[0] == "codesign":
                    self.assertIn("--verify", command)
                    self.assertEqual(Path(command[-1]).name, "Gesus.app")

            with patch("package.subprocess.run", side_effect=run) as calls:
                archive_mac(staging, "1.2.3")
            commands = [call.args[0] for call in calls.call_args_list]
            self.assertEqual([c[0] for c in commands], ["hdiutil", "hdiutil", "codesign", "hdiutil"])
            self.assertEqual(commands[0][-1], str(staging) + ".dmg")
            self.assertEqual(commands[-1][1], "detach")
            self.assertEqual((staging / "Applications").readlink(), Path("/Applications"))

    def test_windows_staging_zip_omits_build_inputs(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            bundle = root / "app"
            (bundle / "locales").mkdir(parents=True)
            for name in (
                "gesus.dll",
                "gesus.pdb",
                "libcef.lib",
                "archive.json",
                "CMakeLists.txt",
                "locales/zh-CN.pak",
            ):
                (bundle / name).write_bytes(b"fixture")
            archive_desktop(bundle, "1.2.3", "windows", "x64", "x86_64-pc-windows-msvc")
            with zipfile.ZipFile(root / "app.zip") as archive:
                files = set(archive.namelist())
            self.assertTrue({"app/gesus.dll", "app/locales/zh-CN.pak", "app/version.json"} <= files)
            self.assertFalse(
                files & {"app/gesus.pdb", "app/libcef.lib", "app/archive.json", "app/CMakeLists.txt"}
            )

    def test_windows_setup_uses_only_matching_runtime_files(self):
        with tempfile.TemporaryDirectory() as temporary, patch.dict(os.environ, {"GESUS_VERSION": "1.2.3"}):
            folder = Path(temporary)
            name = "Gesus_1.2.3_windows_arm64"
            bundle = folder / (name + ".zip")
            with zipfile.ZipFile(bundle, "w") as archive:
                for file in ("gesus.exe", "gesus.pdb", "libcef.lib", "locales/en-US.pak"):
                    archive.writestr(f"{name}/{file}", "test")
                archive.writestr(
                    f"{name}/version.json",
                    json.dumps({"platform": "windows", "arch": "arm64", "version": "1.2.3"}),
                )

            def compile_setup(command, *, check):
                defines = dict(arg[2:].split("=", 1) for arg in command if arg.startswith("-D"))
                self.assertEqual(defines["ARCH"], "ARM64")
                self.assertEqual(Path(defines["OUTPUT"]).name, name + "_Setup.exe")
                self.assertEqual(
                    {p.name for p in Path(defines["SOURCE"]).rglob("*") if p.is_file()},
                    {"gesus.exe", "version.json", "en-US.pak"},
                )
                removal = Path(defines["REMOVE"]).read_text()
                self.assertIn(r"locales\en-US.pak", removal)
                self.assertNotIn("RMDir /r", removal)

            with (
                patch("package_windows.check_architecture"),
                patch("package_windows.subprocess.run", side_effect=compile_setup) as compiler,
            ):
                installer(folder, folder, "arm64")
                compiler.assert_called_once()
            with zipfile.ZipFile(folder / "Gesus_1.2.3_windows_amd64.zip", "w") as archive:
                archive.writestr(
                    "Gesus_1.2.3_windows_amd64/version.json",
                    json.dumps({"platform": "windows", "arch": "arm64", "version": "1.2.3"}),
                )
            with self.assertRaisesRegex(ValueError, "Wrong Windows package"):
                installer(folder, folder, "x64")

    def test_release_inventory_requires_all_platforms(self):
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            names = [
                "Gesus_0.0.1-beta2_macOS_arm64.dmg",
                "Gesus_0.0.1-beta2_linux_amd64.tar.gz",
                "Gesus_0.0.1-beta2_linux_arm64.tar.gz",
                "Gesus_0.0.1-beta2_linux_amd64.deb",
                "Gesus_0.0.1-beta2_linux_arm64.deb",
                "Gesus_0.0.1-beta2_windows_amd64_Setup.exe",
                "Gesus_0.0.1-beta2_windows_arm64_Setup.exe",
            ]
            for name in names:
                (folder / name).write_bytes(b"test")
            notes = downloads("Tech-JI/Gesus", "v0.0.1-beta2", "0.0.1-beta2")
            for name in names + ["SHA256SUMS.txt", "release-manifest.json"]:
                self.assertIn(
                    f"https://github.com/Tech-JI/Gesus/releases/download/v0.0.1-beta2/{name})", notes
                )
            self.assertNotIn(".zip", notes)
            self.assertNotIn("macOS_amd64", notes)
            rows = inventory(folder, "0.0.1-beta2")
            self.assertEqual(len(rows), 7)
            self.assertEqual(rows[0]["sha256"], hashlib.sha256(b"test").hexdigest())
            self.assertNotIn(".apk", notes)
            with self.assertRaisesRegex(ValueError, "Missing release packages"):
                inventory(folder, "0.0.1-beta2", android=True)
            apk = "Gesus_0.0.1-beta2_android.apk"
            (folder / apk).write_bytes(b"android")
            with self.assertRaisesRegex(ValueError, "Unrelated artifact"):
                inventory(folder, "0.0.1-beta2")
            android_rows = inventory(folder, "0.0.1-beta2", android=True)
            self.assertEqual({row["name"] for row in android_rows}, {*names, apk})
            self.assertIn(f"/{apk})", downloads("Tech-JI/Gesus", "v0.0.1-beta2", "0.0.1-beta2", android=True))
            (folder / apk).unlink()
            (folder / names[0]).unlink()
            with self.assertRaises(ValueError):
                inventory(folder, "0.0.1-beta2")
            (folder / "Gesus_0.0.1-beta2_macOS_amd64.dmg").write_bytes(b"old")
            with self.assertRaisesRegex(ValueError, "Unrelated artifact"):
                inventory(folder, "0.0.1-beta2")


if __name__ == "__main__":
    unittest.main()
