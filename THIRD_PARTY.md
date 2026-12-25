# Third-party materials

- CEF / Chromium is obtained through the pinned `cef` and `cef-dll-sys` crates. Their bundled runtime contains its upstream license and credit materials. Keep those files when packaging.
- The Rust CEF bindings are from https://github.com/tauri-apps/cef-rs under Apache-2.0 OR MIT. The macOS application initialization in `crates/desktop/src/mac.rs` is adapted from its cefsimple example. A copy of the MIT license is in `docs/cef-rs-LICENSE-MIT.txt`.
- The MCP server uses the official Rust SDK `rmcp` under Apache-2.0.
- The Longbin Hall illustration, shared calendar data, shortcut SVGs and Maple font subset come from the GCHome project.
- The Gesus icon is a custom rendering of the college's Blue Tiger mascot based on a supplied sticker. Visual references include the [college sports meeting](https://gc.sjtu.edu.cn/cn/off-the-press-zh/2022-11-19/135221/) and an [SJTU mascot photograph](https://news.sjtu.edu.cn/zhxw/20230715/186123.html). The photographs are not bundled.
- The UI embeds the Maple Mono NF CN Regular and Bold fonts in WOFF2 format. The [SIL Open Font License](desktop/public/fonts/Maple-LICENSE.txt) is included in the embedded assets.
- Calendar parsing and recurrence use [ICAL.js 2.2.1](https://github.com/kewisch/ical.js/tree/v2.2.1) under MPL-2.0. The [license](desktop/public/fonts/ICAL-LICENSE.txt) is included in the embedded assets.
- Vite, TypeScript, Playwright Core and other dependencies retain their upstream licenses. `Cargo.lock` and `desktop/package-lock.json` record the dependency graph.

The task panel, browser menus and local session architecture draw on design references from Better Canvas, Chromium and RunningMan. Gesus implements these features in Rust and TypeScript.
