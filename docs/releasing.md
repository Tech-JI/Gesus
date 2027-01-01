# Releasing Gesus

## Quality checks

CQ runs on pull requests and pushes to `main`. Standalone pushes to `dev` do not trigger CQ. Start a manual run for a full check. The initial policy scan looks for generated files, private profile data, credential patterns and broken local links. The final **CQ Gate** verifies every selected job. Branch protection can require this gate.

| Changes                                               | Checks                                                            |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| Documentation or issue templates                      | Documentation formatting and policy                               |
| Android code only                                     | Android type checks, unit tests, quick UI checks and preview APK  |
| Node unit tests only                                  | Formatting, type checking and Node tests                          |
| UI tests only                                         | Frontend checks and the extended Playwright suite                 |
| Shell UI or scripts injected into web pages           | Frontend, Playwright and Linux native checks                      |
| Rust                                                  | Linux formatting, Clippy, unit tests and native regression suites |
| Release or packaging scripts                          | Python lint, formatting, unit tests and actionlint                |
| Android workflow only                                 | Android and script checks                                         |
| Other workflows, toolchain, manual CQ or full release | All jobs                                                          |

Shared UI and bundled page script changes also select Android. Code pushes to `dev-app` run the standalone [Android APK workflow](../.github/workflows/android.yml) to avoid duplicating the desktop suites on pull requests. The `android-preview` artifact contains a single debug-signed APK and expires after five days.

The native job builds one complete UI bundle, then runs up to two isolated suites at a time. Changes to built-ins, media or booking also run the FFmpeg and booking fixtures. Native test harness and SDK preparation changes run both script and native checks. [scripts/ci.py](../scripts/ci.py) combines these rules for mixed changes.

## Application icon

Edit `desktop/public/gesus.svg` for the full Blue Tiger and `desktop/public/gesus-small.svg` for the simplified face used on tabs and in native icons up to 32 pixels. From `desktop/`, run `npm ci`, `npx playwright-core install chromium` and `npm run icons`. Include the regenerated files under `crates/desktop/resources/` with the SVG change. The browser uses the SVG for internal pages and PNGs for CEF windows. Linux packages ship the SVG, the macOS bundle uses the ICNS file, and the Windows bundler embeds the ICO in its copy of the CEF launcher.

## Versioning

Maintainers choose a SemVer tag beginning with `v`. Pushing the tag starts Release. The workflow strips the prefix and supplies `GESUS_VERSION` to Rust and packaging. Development manifests keep `0.0.0-dev`. Automation does not create commits or tags.

| Tag            | Application   | Debian          | Channel    |
| -------------- | ------------- | --------------- | ---------- |
| `v0.0.1-beta2` | `0.0.1-beta2` | `0.0.1~beta2-1` | Prerelease |
| `v0.0.1-rc1`   | `0.0.1-rc1`   | `0.0.1~rc1-1`   | Prerelease |
| `v0.0.1`       | `0.0.1`       | `0.0.1-1`       | Stable     |

Apple bundle fields use the numeric base version. The full version is recorded in `GesusVersion`. Release builds receive the originating repository through `GC_RELEASE_REPOSITORY`. Stable installations check stable releases. Prereleases also check the prerelease channel.

## Pipeline

1. Validate the tag and look for a successful push CQ on the same commit. Run a full CQ if no reusable run exists.
2. Build the shell, Dark Reader and remuxer together. Distribute that bundle to all five targets. Each target checks the packaged MCP version and opens a local page in both Chinese and English profiles.
3. Build the x64 and arm64 Windows installers in parallel from the staging ZIPs. Verify the seven desktop packages and the Android APK when enabled. Generate `SHA256SUMS.txt`, `release-manifest.json` and provenance attestations.
4. Upload the assets to a draft, verify the server digests and publish. Retries resume a matching draft. Conflicting assets or an existing public release stop publication.

| Platform     | Architectures | Release files  |
| ------------ | ------------- | -------------- |
| Ubuntu 24.04 | x64, arm64    | DEB, tar.gz    |
| Windows      | x64, arm64    | Setup.exe      |
| macOS        | arm64         | DMG            |
| Android 8.0+ | ARM phones    | APK (optional) |

To publish `Gesus_<version>_android.apk`, configure all four [Android signing secrets](../app/README.en.md#github-actions). With none set, the tag publishes desktop packages only. Incomplete configuration fails before packaging. The signed APK must be at most 1.5 MiB.

File names use the tag without the leading `v`, for example `Gesus_0.0.1_macOS_arm64.dmg`. On macOS, drag `Gesus.app` to `Applications`. On Windows, run the installer for your processor.

The publish job needs write access to contents, OIDC tokens and attestations. Add release notes in `docs/releases/<tag>.md` or let GitHub generate them using `.github/release.yml`. The publisher appends download links for each platform. Windows binaries are unsigned. macOS builds lack Developer ID notarization. Updates require manual installation.

## Local packaging check

Use the same `GESUS_VERSION` for compilation, packaging and smoke tests. The default is `0.0.0-dev`. Use a fresh `CEF_PATH` for a new SDK and set it before both preparation and Cargo. Existing release artifacts are preserved. Choose another `--output` directory to rebuild the same version.

### Linux x64

```sh
export CEF_PATH="$PWD/.cef-cache"
export GESUS_VERSION=0.0.0-dev
npm ci --prefix desktop
npm run build --prefix desktop
python3 scripts/prepare_cef.py --target x86_64-unknown-linux-gnu
cargo build --workspace --release --locked --target x86_64-unknown-linux-gnu
python3 scripts/package.py --target x86_64-unknown-linux-gnu
xvfb-run -a -s '-screen 0 1600x1000x24' python3 scripts/smoke.py --bundle "artifacts/release/Gesus_${GESUS_VERSION}_linux_amd64" --version "$GESUS_VERSION"
```

### Windows x64

Run these commands in PowerShell on Windows. The CEF sandbox uses a launcher generated by the bundler and a Rust DLL. Only the DLL needs a PDB for bundling. Debug symbols and SDK files are excluded from the staging ZIP. The Windows Rust targets link the MSVC runtime statically so a fresh installation can start without a separate runtime installer.

```powershell
$env:CEF_PATH = Join-Path $PWD ".cef-cache"
$env:GESUS_VERSION = "0.0.0-dev"
$env:CARGO_PROFILE_RELEASE_DEBUG = "1"
$target = "x86_64-pc-windows-msvc"
npm ci --prefix desktop
npm run build --prefix desktop
py -3 scripts/prepare_cef.py --target $target
cargo build --workspace --release --locked --target $target --lib --bin gesus-bundle --bin gesus-mcp
py -3 scripts/package.py --target $target
py -3 scripts/smoke.py --bundle "artifacts/release/Gesus_$($env:GESUS_VERSION)_windows_amd64" --version $env:GESUS_VERSION
```

Copy the resulting ZIP to a Linux checkout of the same revision with NSIS installed. Use the directory containing the ZIP as the first argument. The command below assumes the ZIP is in `artifacts/release`.

```sh
export GESUS_VERSION=0.0.0-dev
python3 scripts/package_windows.py artifacts/release artifacts/installers --arch x64
```

Omit `--arch` to build both installers from their respective ZIPs in parallel. NSIS uses solid zlib compression to reduce packaging time at the cost of larger downloads. The smoke test exercises the staged bundle before installer generation.

On Windows, verify first launch, the Start menu shortcut and an upgrade from an earlier beta. On a clean install, confirm that **Create a desktop shortcut** is checked on the last page. Click **Finish**, launch Gesus from the shortcut and verify that uninstall removes it. Repeat with the box cleared and check that only the Start menu shortcut appears. Silent installs skip the finish page.
