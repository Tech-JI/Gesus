# Gesus

A desktop browser for students at Shanghai Jiao Tong University's Global College. The new tab page brings GC and SJTU teaching weeks, Canvas deadlines and campus tools into the same view. Rust hosts Chromium through CEF. TypeScript renders the browser controls and dashboard.

The [Android preview](app/README.en.md) uses Android System WebView, supports My SJTU sign-in and offers a phone layout for the dashboard, calendar and Canvas. [安卓使用指南](app/README.md)

[中文上手指南](docs/getting-started.zh-CN.md) · [Install](#install) · [Run from source](#running-from-source) · [Browser features and limitations](docs/BROWSER_COMPATIBILITY.md) · [Campus integrations](docs/campus.md) · [Privacy and automation](#privacy-and-automation) · [Contributing](CONTRIBUTING.md)

![Gesus dashboard with sample teaching weeks, campus card spending, unread mail, study tasks and a weekly timetable](docs/screenshots/dashboard.png)

_The dashboard above uses sample data. Campus card and SJTU Mail sync are off by default._

## Install

Choose a build on [GitHub Releases](https://github.com/Tech-JI/Gesus/releases). Features described on the development branch may be newer than the latest release.

- **Windows** — Use the `windows_amd64_Setup.exe` build for Intel or AMD processors and `windows_arm64_Setup.exe` for Windows on Arm. The unsigned installer adds a Start menu shortcut for the current user. On the last page, clear **Create a desktop shortcut** if you prefer to use only the Start menu.
- **macOS** — Open the Apple Silicon DMG and drag Gesus to Applications. The app uses an ad hoc signature.
- **Ubuntu 24.04** — Choose the DEB or tar.gz archive for amd64 or arm64.

You can browse without signing in. To connect the dashboard, review the campus services prompt and use the account button to sign in through SJTU. You can change this later under **Settings → Privacy and security**. Choose English or 简体中文 under **Settings → Languages**.

## Using the dashboard

- Switch **My timetable** between day and week views. Add **Campus card** and **SJTU Mail** under **Customize home → Add widgets**, then use each widget’s settings to turn on sync.
- Drag a header or hold a blank area for 350 ms. Drop onto a neighbor to reorder or into an open column to align with its edge. Pull the right edge, bottom edge or corner to resize. Escape cancels the gesture.
- Adjust the divider between the progress ring and the task list with the mouse or arrow keys. Double-click it or press Enter to restore the original ratio. Narrow cards stack the controls.
- Pick from 22 widgets under **Customize home**. Existing profiles retain their arrangement. Select **Choose a preset → Default layout** for the paired dashboard, or **Study** to include the planner and credit progress.
- **My timetable** shows the SJTU schedule. Add **Course planner** to see confirmed registrations for this round, compare GC sections by date, open Atlas reviews and save a local plan. Compare your GC report with the SJTU transcript in **Credit progress**.
- Add **Second classroom** to see upcoming events and your labor hours. Use the gear to rank events by interests and availability. Select the hours chart to inspect the transcript by category and activity.
- Check Minhang dining availability directly on the dashboard. Between meals, explore yesterday’s floor traffic and peak times.
- Pick campus shortcuts including [Atlas](https://atlas.gcers.org/), Canvas and MyDegree. Existing profiles keep their selection. Use **Customize shortcuts → Reset shortcuts** to restore the defaults.
- Add local tasks without signing in. Edit their titles and due dates, check them off or delete them. To sync Canvas, enable campus services and [sign in](docs/campus.md#sign-in) from the account button or a Canvas tab. Dismissing an announcement hides it on this device. **Restore dismissed announcements** brings it back. Canvas submissions and read receipts stay under Canvas control.
- Move the pointer over Longbin Hall to change the viewing angle. The drawing respects reduced motion and has a pause button.

Screenshots use sample data. [Second classroom](docs/screenshots/activities.png) · [Labor hours](docs/screenshots/hours.png) · [Between meals](docs/screenshots/dining-zh.png) · [Dark appearance](docs/screenshots/dashboard-dark.png)

## Built-in extensions

Open **Settings → Appearance** for light, dark or system mode, accent colours, backgrounds and toolbar buttons. [Dark web pages](docs/built-ins.md#dark-web-pages) follows the browser theme by default. The browser menu lets you make exceptions for individual sites.

Open the puzzle menu in a regular window.

- [Canvas Plus](docs/built-ins.md#canvas-plus) adds course cards, a weekly planner and grade estimates when Canvas publishes a matching scale.
- [Booking Plus](docs/built-ins.md#booking-plus) compares rooms, lab workstations and library seats. Review and submit reservations on the original site.
- [Project Plus](docs/built-ins.md#project-plus) opens the workshop form for 3D printing or laser cutting. Choose the material and color or thickness, then review the quote on the workshop site.
- Use [Media tools](docs/built-ins.md#media-tools) to change playback speed, download media or export frames as a ZIP.
- **Manage built-ins** includes [quick sign-in](docs/built-ins.md#quick-sign-in). **Manage Chrome extensions** opens the extension manager. To install a trusted local CRX, see [Local Chrome extensions](docs/BROWSER_COMPATIBILITY.md#local-chrome-extensions).

## Running from source

Use the Rust toolchain in `rust-toolchain.toml`, Node.js from `.node-version`, Python 3.11 or newer and native build tools. The launcher downloads and verifies a platform-specific CEF SDK before the first build. Allow several gigabytes of free space.

On Ubuntu 24.04, install the build and test dependencies.

```sh
sudo apt-get install build-essential cmake ninja-build pkg-config libglib2.0-dev libnss3 libatk-bridge2.0-0 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libgbm1 libasound2t64 libgtk-3-0t64 dpkg-dev desktop-file-utils xvfb imagemagick poppler-utils
```

On macOS, install Xcode Command Line Tools. On Windows, install Visual Studio C++ Build Tools and the Windows SDK. Make sure CMake and Ninja are on your PATH.

```sh
npm ci --prefix desktop
python3 scripts/run.py
```

Run both commands from the repository root. On Windows, use `py -3` in place of `python3`.

On Linux, debug launches use the CEF runtime in Cargo’s build directory. The launcher reuses the UI when its inputs and output are unchanged. Use `python3 scripts/run.py --rebuild-ui` to force a rebuild or `python3 scripts/run.py --bundle` to test packaging. Python runs the development scripts. The installed browser runs without Python.

For a disposable test profile, set `GESUS_PROFILE` to a new directory outside the checkout before launching. To work on the interface alone, run `npm run dev --prefix desktop`. The web preview uses local storage and has no access to native sessions.

## Privacy and automation

Choose **New private window** in the browser menu, press **Ctrl+Shift+N**, or run `python3 scripts/run.py --private`. Each window opens with a privacy overview and a [shield in the toolbar](docs/screenshots/private-info.png). Tabs in that window can share temporary website sign-ins. Closing the window ends the session. Private windows do not import your regular profile, save visits, sync campus accounts, run extensions or publish an MCP endpoint. Downloads you save remain on disk. Websites and network operators can still observe your activity.

In regular windows, history, saved campus sessions, calendar subscriptions, downloads metadata, notes and preferences live in your browser profile. Treat that directory as private. Campus sync contacts the relevant services. The optional local MCP bridge is off by default. Enabling it lets connected clients operate tabs and read page contents. Gesus does not bundle a model.

See [Architecture](docs/architecture.md) for the data boundaries and [Connecting an agent](docs/automation.md) for MCP setup and examples.

## Distribution

Updates require a manual download. See [Releasing Gesus](docs/releasing.md) for platform checks, installer generation and checksums.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md)
