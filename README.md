# Gesus

A desktop browser for students at Shanghai Jiao Tong University's Global College. The new tab page brings GC and SJTU teaching weeks, Canvas deadlines and campus tools into the same view. Rust hosts Chromium through CEF. TypeScript renders the browser controls and dashboard.

![Gesus dashboard with Longbin Hall, campus shortcuts, teaching weeks and local tasks](docs/screenshots/dashboard.png)

[Run from source](#running-from-source) · [Browser features and limitations](docs/BROWSER_COMPATIBILITY.md) · [Campus integrations](docs/campus.md) · [Privacy and automation](#privacy-and-automation) · [Contributing](CONTRIBUTING.md)

## Using the dashboard

- Drag a header or hold a blank area for 350 ms. Drop onto a neighbor to reorder or into an open column to align with its edge. Pull the right edge, bottom edge or corner to resize. Escape cancels the gesture.
- Adjust the divider between the progress ring and the task list with the mouse or arrow keys. Double-click it or press Enter to restore the original ratio. Narrow cards stack the controls.
- Pick from 18 widgets under **Customize home**. Existing profiles retain their arrangement. Select **Choose a preset → Default layout** for the paired dashboard, or **Study** to include credit progress.
- Open your weekly timetable and pick an empty cell to plan a class. Drafts stay on this device. Compare your GC report with the SJTU transcript in **Credit progress**.
- Add **Second classroom** to see upcoming events and your labor hours. Use the gear to rank events by interests and availability. Select the hours chart to inspect the transcript by category and activity.
- Check Minhang dining availability directly on the dashboard. Between meals, explore yesterday’s floor traffic and peak times.
- Pick campus shortcuts including [Atlas](https://atlas.gcers.org/), Canvas and MyDegree. Existing profiles keep their selection. Use **Customize shortcuts → Reset shortcuts** to restore the defaults.
- Add local tasks without signing in. Edit their titles and due dates, check them off or delete them. To sync Canvas, enable campus services and [sign in](docs/campus.md#sign-in) from the account button or a Canvas tab. Dismissing an announcement hides it on this device. **Restore dismissed announcements** brings it back. Canvas submissions and read receipts stay under Canvas control.
- Move the pointer over Longbin Hall to change the viewing angle. The drawing respects reduced motion and has a pause button.

Screenshots use sample data. [Second classroom](docs/screenshots/activities.png) · [Labor hours](docs/screenshots/hours.png) · [Between meals](docs/screenshots/dining-zh.png) · [Dark appearance](docs/screenshots/dashboard-dark.png)

## Built-in extensions

Open **Settings → Appearance** for light, dark or system mode, accent colours, backgrounds and toolbar buttons. [Dark web pages](docs/built-ins.md#dark-web-pages) follows the browser theme by default. The browser menu lets you make exceptions for individual sites.

Click the puzzle icon and choose [**Canvas Plus**](docs/built-ins.md#canvas-plus) for course cards, the weekly planner and grade estimates. The scale appears when the course publishes its cutoffs. [**Booking Plus**](docs/built-ins.md#booking-plus) compares GC meeting rooms and lab workstations, opens the college’s frequent participant picker and locates free SJTU library seats on the original floor plan. Choose [**Manage built-ins**](docs/built-ins.md) to configure Canvas, Booking Plus, jAccount shortcuts and media tools, or **Manage Chrome extensions** for installed extensions. On a web page, choose **Media tools** to change playback speed, download media or export frames as a ZIP.

## Running from source

Use the Rust toolchain in `rust-toolchain.toml`, Node.js from `.node-version`, Python 3.11 or newer and native build tools. The first Rust build downloads a platform-specific CEF SDK. Allow several gigabytes of free space.

On Ubuntu 24.04, install the build and test dependencies.

```sh
sudo apt-get install build-essential pkg-config libglib2.0-dev libnss3 libatk-bridge2.0-0 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libgbm1 libasound2t64 libgtk-3-0t64 dpkg-dev desktop-file-utils xvfb imagemagick poppler-utils
```

On macOS, install Xcode Command Line Tools. On Windows, install Visual Studio C++ Build Tools and the Windows SDK.

```sh
npm ci --prefix desktop
python3 scripts/run.py
```

Run both commands from the repository root. On Windows, use `py -3` in place of `python3`.

On Linux, debug launches use the CEF runtime in Cargo’s build directory. The launcher reuses the UI when its inputs and output are unchanged. Use `python3 scripts/run.py --rebuild-ui` to force a rebuild or `python3 scripts/run.py --bundle` to test packaging. Python runs the development scripts. The installed browser runs without Python.

For a disposable test profile, set `GESUS_PROFILE` to a new directory outside the checkout before launching. To work on the interface alone, run `npm run dev --prefix desktop`. The web preview uses local storage and has no access to native sessions.

## Privacy and automation

Choose **New private window** in the browser menu, press **Ctrl+Shift+N**, or run `python3 scripts/run.py --private`. Each window starts blank, with a [shield in the toolbar](docs/screenshots/private-info.png). Tabs in that window can share temporary website sign-ins. Closing the window ends the session. Private windows do not import your regular profile, save visits, sync campus accounts, run extensions or publish an MCP endpoint. Downloads you save remain on disk. Websites and network operators can still observe your activity.

In regular windows, history, saved campus sessions, calendar subscriptions, downloads metadata, notes and preferences live in your browser profile. Treat that directory as private. Campus sync contacts the relevant services. The optional local MCP bridge is off by default. Enabling it lets connected clients operate tabs and read page contents. Gesus does not bundle a model.

See [Architecture](docs/architecture.md) for the data boundaries and [Connecting an agent](docs/automation.md) for MCP setup and examples.

## Distribution

See [GitHub Releases](https://github.com/Tech-JI/Gesus/releases) for available builds. The [release workflow](docs/releasing.md) targets Ubuntu x64 and arm64, Windows x64 and arm64, and macOS on Apple Silicon. Updates require a manual download. macOS builds use ad hoc signatures and Windows builds are unsigned.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md)
