# Architecture

| Location                    | Responsibility                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `crates/core`               | Profile selection, settings, URL validation and version comparison                                               |
| `crates/desktop`            | CEF lifecycle, windows, native views, campus adapters and local control                                          |
| `crates/mcp`                | Optional stdio client bridge to a running instance                                                               |
| `crates/desktop/src/addons` | Page scripts and styles grouped by `canvas/`, `booking/` and `media/`, plus quick sign-in and the reader adapter |
| `desktop/tools`             | Build the embedded reader and remuxer, regenerate application icons                                              |
| `desktop/src`               | TypeScript browser shell, dashboard, localization and calendar worker                                            |
| `desktop/public/fonts`      | Embedded typefaces and licenses                                                                                  |
| `desktop/tests`             | Unit tests, Playwright checks and local native fixtures                                                          |
| `scripts`                   | Launch, repository checks, packaging, smoke tests and release tooling                                            |

## Build and runtime

Rust launches the bundled CEF runtime, manages native windows and sessions, and implements the campus and MCP adapters. Vite compiles the TypeScript shell into static assets that run inside Chromium. The `bundle` npm script also produces `gesus-reader.js` and `gesus-remux.js`. The Rust build requires all three outputs. Python coordinates development builds, packaging and regression tests. Installed builds run without Python or Node.js.

## Windows and navigation

Each window owns a shell, active tab, dock geometry and transient panels. Regular windows share a profile, downloads and campus adapters. Alloy BrowserViews render ordinary websites. The extension manager uses a persistent Chrome BrowserView. Detaching a tab moves the existing view so its page state survives the transfer.

On macOS, web views, the sign-in page and menus share a CEF panel hierarchy in the main window. Other platforms use overlay controllers. Close requests collect page decisions and flush pending edits before closing web views and then the shell. CEF can call `CanClose` synchronously during `try_close_browser`. The caller releases the engine borrow before calling CEF.

The trusted shell has a persistent CEF request context under `Shell` inside the profile, separate from the sites and extensions context. Startup waits for context initialization before creating the shell. The extension manager reapplies each window’s content bounds during native layout, keeping its Chrome view below the browser controls. Switching to an internal page hides the retained view.

The shell renders internal `gc://` routes. Each tab keeps internal history alongside Chromium's web history. Returning from an internal page can reveal a retained live view. The native shell receives an embedded build through a session-specific loopback URL. Requests to the command endpoint require the session token.

The mixed history in `tab_history.rs` records internal routes and Chromium entry indexes. It retains the live web view while a settings or history page is visible. Address suggestions use a separate non-activating CEF surface over ordinary tabs, with the input and active option kept in the shell. The optional suggestion client sends only a validated query to the selected provider. It does not reuse the browsing cookie jar.

## Appearance and built-ins

`desktop/src/palette.js` computes colours for the shell, its panels, the campus sign-in UI and Canvas. A selected background is resized and encoded as WebP. The profile stores it separately in `background.json`. The settings route grants SJTU Canvas access to one image ID at a time. Replacing the image invalidates that permission. Page scripts receive neither the profile path nor the browser’s other site rules.

Canvas Plus attaches to the main SJTU Canvas document. A removable stylesheet themes the site. Separate shadow roots hold the dashboard, planner and grade scale. Changes to the palette keep the active week, draft and entered estimate intact. The planner reads the site’s same-origin API and stores local reminders by Canvas user. The grade panel observes the page’s published `ENV.grading_scheme` and displayed total.

`desktop/tools/build-reader.mjs` extracts the dynamic theme engine from the pinned Dark Reader package. The build checks the adaptation points and emits a single local script with its license. CEF sends the script to eligible web documents and sends only revised options for subsequent style changes. The engine has no extension messaging, privileged fetch service or separate background process. Settings, private windows, PDFs, jAccount and SJTU Canvas are excluded.

Booking Plus reads the visible room and lab schedule or library map in the original document. Its adapters keep eligibility, participants and submission on the site. Media tools run in the page and use a separate local remuxer when the user selects an output container. Both features are disabled in private windows.

## Private sessions

Each private window runs in its own `--private` process. A regular parent passes the interface language and search provider, leaving profile paths, startup URLs and debugging flags behind. The process uses fresh preferences and a unique temporary root for Chromium installation files, locks and the trusted shell. Normal shutdown removes the temporary root. A forced termination can leave temporary runtime files behind.

The engine creates an explicit off-the-record request context for web content and checks its cache path before opening the window. Web views require that context. A separate shell context avoids sharing a CEF theme observer. Private sessions skip cookie capture, Canvas polling, session restore, history and download metadata writes. The local command server exposes only the actions required for private browsing to the authenticated shell. It rejects external calls and never publishes a control file.

The Linux private-window test runs a regular and a private process against the same loopback fixture. It checks HttpOnly cookies, local storage, popups, absence of fixture markers in the temporary profile, normal shutdown and a fresh session.

## Dashboard

`model.ts` defines the available widgets and size bounds. `widget-gestures.ts` previews pointer changes and commits them on release. Widths use two, three or six tracks on a six-column grid. Rows are 48 pixels tall with 12-pixel gaps. The packer in `layout.ts` tracks the first free row of each column. It respects a manually chosen starting column and otherwise chooses the highest available position. A drop preview uses the same algorithm. A short settling animation follows the release velocity unless reduced motion is enabled. The task divider stores its preferred percentage separately from card geometry. CSS reserves space for the list and switches to a stacked view below 365 pixels. Narrow windows collapse to one column without replacing stored widths. Container queries adapt the contents to each widget. The Rust validator applies the same limits to saved settings. Layout files contain dock settings, theme, selected shortcut IDs and widget geometry.

`hall.ts` projects the GCHome Longbin Hall model onto a canvas. It caches the architectural strokes, draws particles separately and releases observers and animation callbacks when the page changes.

## Data boundaries

The profile contains Chromium data, history, bookmarks, preferences, cached campus credentials and Canvas data. Set `GESUS_PROFILE` to override the default directory. The legacy `GC_BROWSER_PROFILE` and existing GC Browser profiles remain supported.

With campus services enabled, Gesus restores host-only cookies without a Domain attribute. A fresh sign-in uses a temporary CEF request context. The dialog uses the SJTU form and transfers the new session to the profile only after Canvas confirms the account.

Canvas synchronization accepts only same-origin API, calendar and feed URLs. A worker normalizes Canvas and ICS events. Announcement dismissals are keyed by Canvas user and announcement ID. Local course drafts, tasks and notes belong to the browser profile. A shared device should use separate profiles for separate people.

The optional `gesus-mcp` executable reads the running profile's `control.json` and communicates over stdio with its client. Page operations use snapshot revisions and element references. Treat page contents as untrusted input. Keep the bridge disabled unless a trusted local client needs it.
