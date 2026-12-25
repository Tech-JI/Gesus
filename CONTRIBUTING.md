# Contributing to Gesus

Start with the [build instructions](README.md#running-from-source) and [architecture](docs/architecture.md). Use an isolated browser profile and local fixtures. Keep private calendar URLs, account data, history, control tokens and production profiles out of tests, screenshots and issues.

## Keep local data out of Git

Set `GESUS_PROFILE` to a directory outside the checkout when testing. The default profile may contain a real campus session. On Linux and macOS, use a fresh directory for a single run.

```sh
GESUS_PROFILE="$(mktemp -d)" python3 scripts/run.py
```

The directory remains available for inspection after the browser exits. Keep it private. Use synthetic fixtures for screenshots. Before committing, run `python3 scripts/ci.py policy`, review `git diff --cached` and check the author shown by `git var GIT_AUTHOR_IDENT`. Ignore rules cannot protect a file that is already tracked.

## Local checks

Run these commands from the repository root with a Python virtual environment active.

```sh
npm ci --prefix desktop
npm run format:check --prefix desktop
npm run build --prefix desktop
npm test --prefix desktop
npm run test:ui --prefix desktop
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
python3 -m pip install -r requirements-dev.txt
python3 -m ruff check scripts
python3 -m ruff format --check scripts
python3 -m unittest discover -s scripts/tests -v
python3 scripts/ci.py policy
```

The UI test uses Chrome at `/usr/bin/google-chrome` on Linux. Set `CHROME_PATH` to another Chromium executable or install the matching Playwright browser and set `GC_USE_BUNDLED_CHROMIUM=1`.

On Linux, run the native suites with Xvfb, ImageMagick, Poppler and a working Chromium sandbox.

```sh
cargo build --workspace --locked
python3 scripts/native_tests.py --jobs 2
```

Omit `--jobs` to run serially on a resource-constrained machine. Each suite uses its own temporary profile and X display. The extension test compares pixels from that display with the switch hit area.

## Pull requests

Describe the problem, the user-visible change, tests performed and any platform gaps. Include a regression test for a fixed bug. For dashboard changes, check both themes, both languages, keyboard operation, reduced motion and narrow windows. Test window, tab, download and CEF changes inside the native application.

Keep repository documentation in English. Use Prettier from `desktop/node_modules/.bin` for Markdown and frontend files, Ruff for Python and rustfmt for Rust. Preserve license notices when adding assets. See [Releasing](docs/releasing.md) for maintainer procedures.
