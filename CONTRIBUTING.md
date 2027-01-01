# Contributing to Gesus

Install the [build dependencies](README.md#running-from-source). Run commands from the repository root. Use the versions in `.node-version` and `rust-toolchain.toml`.

## Development

```sh
npm ci --prefix desktop
python3 scripts/run.py
```

Run `npm ci --prefix desktop` again after a lockfile change. To use a separate profile on macOS or Linux, launch with `GESUS_PROFILE="$(mktemp -d)" python3 scripts/run.py`. For UI development, use `npm run dev --prefix desktop`. The preview has no access to the desktop profile.

## Checks by change

| Change                            | Commands                                                                                                                                                                           |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop UI or injected JS and CSS | `npm --prefix desktop run format:check` · `npm --prefix desktop run check` · `npm --prefix desktop test`                                                                           |
| Android or shared UI              | Follow the [Android build and test instructions](app/README.en.md#build-and-test). Run the full mobile suite for layout and gesture changes.                                       |
| Rust                              | `cargo fmt --all --check` · `cargo clippy --workspace --all-targets --locked -- -D warnings` · `cargo test --workspace --locked`                                                   |
| Python or packaging               | `python3 -m pip install -r requirements-dev.txt` · `python3 -m ruff check scripts` · `python3 -m ruff format --check scripts` · `python3 -m unittest discover -s scripts/tests -v` |
| Documentation                     | `desktop/node_modules/.bin/prettier --check '*.md' 'app/*.md' 'docs/**/*.md' '.github/*.md'`                                                                                       |

Before the first Rust build or after changing UI inputs, run `npm --prefix desktop run build` and `python3 scripts/prepare_cef.py`. A plain Vite build omits two scripts required by the native host. Keep `CEF_PATH` consistent between SDK preparation, Cargo and packaging.

### Browser UI

`npm --prefix desktop run test:ui` checks the shell, dashboard and campus fixtures. Set `CHROME_PATH` to a Chromium executable if needed. Run `npm --prefix desktop run test:ui:extended` once for the full suite. It includes the smaller suite plus appearance, layout, downloads and injected extensions.

### Native integration

Build the UI and SDK as above, then run `cargo build --workspace --locked` on Linux. Each suite starts a disposable profile on its own Xvfb display.

```sh
python3 scripts/native_tests.py --jobs 2
```

Add `--addons` for booking, media and other built-ins. This requires FFmpeg with libx264, ffprobe and Python 3. For a single native suite, see the `test:*` commands in [desktop/package.json](desktop/package.json). On macOS, point `GC_BROWSER_BINARY` at the executable inside the debug app bundle. The [live campus checks](docs/campus.md#verification) are opt-in.

## Pull requests

Describe the change and the checks you ran. Keep profiles, personal records and credentials out of commits and attachments. Run `git diff --check` and `python3 scripts/ci.py policy` before pushing. See [Releasing Gesus](docs/releasing.md) for the CQ job selection and platform packaging steps.
