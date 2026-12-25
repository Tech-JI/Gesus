# Releasing Gesus

## Quality checks

Pull requests and pushes to `main` run CQ. The path classifier selects documentation, UI, native and packaging checks. Workflow and toolchain changes select every check. The final **CQ Gate** aggregates those results and can be required by branch protection. Configure branch protection separately in GitHub.

The native and frontend jobs can run concurrently. The native job caches the embedded UI by build inputs and runs up to two Linux regression suites at once on separate X displays and disposable profiles. The UI job uses Playwright with a fixed test clock. The repository policy checks for generated files, profile data and common credential patterns without printing the matched content. Dependabot groups weekly updates for Actions, Cargo, npm and pip.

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
2. Build the UI once. Compile x64 and arm64 on native Linux, macOS and Windows runners. Check architecture, launch with a temporary profile, render a local page and verify the MCP version.
3. Merge macOS slices, including CEF and helper processes. Preserve both V8 snapshots and apply ad hoc signatures. Validate the universal application on Apple Silicon.
4. Check the inventory of eight packages, generate `SHA256SUMS` and `release-manifest.json`, and request build provenance attestations.
5. Upload to a draft, verify the server digests and publish. A retry can resume a matching draft. The publisher rejects conflicting assets and existing public releases.

| Platform     | Architectures | Artifacts   |
| ------------ | ------------- | ----------- |
| Ubuntu 24.04 | x64, arm64    | DEB, tar.gz |
| Windows      | x64, arm64    | ZIP         |
| macOS        | Universal     | DMG, ZIP    |

The publish job needs write access to contents, OIDC tokens and attestations. Release notes use the categories in `.github/release.yml`. Windows binaries are unsigned. macOS builds lack Developer ID notarization. Updates require manual installation.

## Local packaging check

```sh
npm ci --prefix desktop
npm run build --prefix desktop
cargo build --workspace --release --locked --target x86_64-unknown-linux-gnu
python3 scripts/package.py --target x86_64-unknown-linux-gnu
```

The default output is `artifacts/release`. Existing output is preserved. Pick a fresh directory with `--output` for another run of the same version and architecture.
