# Third-party materials

- CEF / Chromium is obtained through the pinned `cef` and `cef-dll-sys` crates. Their bundled runtime contains its upstream license and credit materials. Keep those files when packaging.
- The Rust CEF bindings are from https://github.com/tauri-apps/cef-rs under Apache-2.0 OR MIT. The macOS application initialization in `crates/desktop/src/mac.rs` is adapted from its cefsimple example. A copy of the MIT license is in `docs/cef-rs-LICENSE-MIT.txt`.
- The MCP server uses the official Rust SDK `rmcp` under Apache-2.0.
- The Longbin Hall illustration, shared calendar data, shortcut SVGs and Maple font subset come from the GCHome project.
- The [Shanghai Jiao Tong University](https://vi.sjtu.edu.cn/) emblem from [SJTU Canvas](https://oc.sjtu.edu.cn/) is used only in the offline browser test fixture. The browser keeps the site's own logo.
- The Gesus icon is a custom rendering of the college's Blue Tiger mascot based on a supplied sticker. Visual references include the [college sports meeting](https://gc.sjtu.edu.cn/cn/off-the-press-zh/2022-11-19/135221/) and an [SJTU mascot photograph](https://news.sjtu.edu.cn/zhxw/20230715/186123.html). The photographs are not bundled.
- The desktop UI embeds the Maple Mono NF CN Regular and Bold fonts in WOFF2 format. The [SIL Open Font License](desktop/public/fonts/Maple-LICENSE.txt) is included in the embedded assets.
- Android uses system fonts and Android System WebView. The APK includes the license texts for Material Web, Lit, lit-html, lit-element and @lit/reactive-element. [app/package-lock.json](app/package-lock.json) records their versions.
- Calendar parsing and recurrence use [ICAL.js 2.2.1](https://github.com/kewisch/ical.js/tree/v2.2.1) under MPL-2.0. The [license](desktop/public/fonts/ICAL-LICENSE.txt) is included in the embedded assets.
- Media tools use [Mediabunny 1.66.8](https://github.com/Vanilagy/mediabunny/tree/v1.66.8) under [MPL-2.0](desktop/public/fonts/ICAL-LICENSE.txt) for local demuxing and muxing. The source is also distributed in the pinned npm package.
- Vite, TypeScript, Playwright Core and other dependencies retain their upstream licenses. `Cargo.lock` and `desktop/package-lock.json` record the dependency graph.

The task panel, browser menus and local session architecture draw on design references from Better Canvas, Chromium and RunningMan. Gesus implements these features in Rust and TypeScript.

## Browser features

- [Dark Reader 4.9.135](https://github.com/darkreader/darkreader) · Copyright (c) 2026 Dark Reader Ltd. All rights reserved. Gesus builds a reduced version of the dynamic theme API for web pages. See `desktop/tools/build-reader.mjs`.
- [QR Code Generator for JavaScript 2.0.4](https://github.com/kazuhikoarase/qrcode-generator) · Copyright (c) 2009 Kazuhiko Arase. The word 'QR Code' is a registered trademark of DENSO WAVE INCORPORATED.
- [arboard 3.7.0](https://github.com/1Password/arboard) · Copyright (c) 2022 The Arboard contributors.
- [crx3 2.0.1](https://github.com/imputnet/omaha) · Copyright (c) 2026 imput.
- [zip 9.10.1](https://github.com/zip-rs/zip2) · Copyright (c) 2014 Mathijs van de Nes.

The following MIT license applies to these five components.

```text
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

- The academic calendar reader uses [PDF.js 5.4.624](https://github.com/mozilla/pdf.js/tree/v5.4.624) under [Apache-2.0](desktop/public/fonts/PDFJS-LICENSE.txt). The worker runs locally.
