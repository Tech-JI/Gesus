# Contributing to Gesus

Install the [build dependencies](README.md#running-from-source). Run commands from the repository root.

## Development

```sh
npm ci --prefix desktop
python3 scripts/run.py
```

For a separate profile on macOS or Linux, run `GESUS_PROFILE="$(mktemp -d)" python3 scripts/run.py`. For UI development, use `npm run dev --prefix desktop`.

## Checks

| Change  | Commands                                                                                                                         |
| ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Rust    | `cargo fmt --all --check` · `cargo clippy --workspace --all-targets --locked -- -D warnings` · `cargo test --workspace --locked` |
| Desktop | `npm --prefix desktop run format:check` · `npm --prefix desktop run check` · `npm --prefix desktop test`                         |
| Python  | `python3 -m pip install -r requirements-dev.txt` · `python3 -m ruff check scripts` · `python3 -m unittest discover -s scripts`   |

Run `npm --prefix desktop run test:ui` for the UI suite. Set `CHROME_PATH` to a Chromium executable if needed. Use `test:ui:extended` for layout and extension checks.

For native tests, run `npm --prefix desktop run build` and `cargo build --workspace --locked`. On Linux, run `python3 scripts/native_tests.py` with Xvfb. On macOS, set `GC_BROWSER_BINARY` to the executable inside the debug app bundle. Run `npm --prefix desktop run test:session-native` for session and window checks. The optional `test:addons-native` suite requires FFmpeg with libx264, ffprobe and Python 3.

## Pull requests

Describe the change and the checks you ran. Keep profiles, personal records and credentials out of commits and attachments. Run `git diff --check` and `python3 scripts/ci.py policy` before pushing.
