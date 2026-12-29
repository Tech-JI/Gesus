# Browser coverage

Gesus uses CEF 158. This table describes the application controls and integrations implemented in this repository.

| Area             | Behavior                                                                                                                                                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tabs and windows | Create, close, reopen, reorder, detach, merge, duplicate, pin, mute, search and switch tabs. Compressed horizontal tabs keep their width for 500 ms after the last close so repeated clicks hit the next close button. Closing the final tab closes its window. |
| Navigation       | Inline domain completion, local history, bookmarks, open tabs and opt-in search suggestions. Back, forward, reload, stop, zoom, fullscreen and an optional bookmarks bar.                                                                                       |
| Saved pages      | Bookmark editor, folder management, HTML import and export, searchable reading list and history. Removing a folder moves its bookmarks to the bar. History removal leaves downloads and site sessions intact.                                                   |
| Bookmark import  | Merges unique HTTP(S) URLs, skips credentials and unsupported schemes, and uses a single folder level. Nested folder paths, icons and source timestamps are not preserved.                                                                                      |
| Downloads        | System or chosen destination, optional prompt, filename collision handling, pause, resume, cancel, open, reveal and persistent records. Removing a record leaves the file on disk.                                                                              |
| Page tools       | Find, print preview, PDF output, developer tools, local QR codes and contextual page, link and image commands.                                                                                                                                                  |
| Extensions       | Extension manager in a dedicated tab, developer mode, unpacked MV3 loading and a separate compatibility window for extension actions.                                                                                                                           |
| Campus           | Official sign-in view, local session reuse, Canvas calendar, assignments, announcements and feedback. The bundled academic calendar covers 2026–27. See [campus integrations](campus.md) for timetables, planning, credit reports, second classroom and dining. |
| Personalization  | Docking, toolbar buttons, light/dark/system modes, palettes, backgrounds, Chinese and English UI, dashboard presets and layout files. Some service messages and original campus content retain their source language.                                           |

## Built-in extensions

The puzzle menu lists enabled [built-ins](built-ins.md) and Chrome extensions. On regular web pages the menu checks whether each enabled built-in has loaded, is outside its scope or needs attention. These indicators reflect page state and do not confirm sign-in or permissions. The menu opens extension details and provides separate management links. Private windows disable both types.

## Local Chrome extensions

Choose **Extensions → Load local CRX…** or **Load extension** on a completed CRX download. Review the extension ID, site access and permissions before confirming. Gesus checks the CRX3 signature, stores an unpacked copy in the Gesus profile and asks Chromium to load it in Developer mode. Only approve files from sources you trust. A valid signature does not establish trust in the publisher. Local extensions are not updated automatically. Supported packages use Manifest V3 and are limited to 64 MB compressed and 256 MB unpacked.

Use **Open extension details** to manage site access and, for userscript managers, **Allow User Scripts**. Loading an existing ID leaves the installed extension in place. Private windows do not support extension import.

**Settings → Extensions** separates required and optional requests, content scripts and permissions granted by Chromium. The first check saves a comparison record in the Gesus profile. Gesus checks again at startup, after leaving the extension manager and every minute while visible. Changes to an unpacked manifest can trigger a notice even when the version stays the same. Chromium may already have applied an update when the notice appears. **Mark reviewed** updates the local record without granting any permissions.

## Downloads

The toolbar button shows a spinner for unknown file sizes, a percentage for known sizes and a check mark when the last download finishes. Open its panel for filenames, transfer speeds, estimated time remaining and controls. A newly opened blank attachment tab or Bing redirect tab returns to its source once a save destination is set. A normal page stays open.

When the transfer reaches 100%, **Saving file** can appear while Chromium finishes writing. The Downloads page shows the destination path once the file is complete. Opening or locating a file checks whether it still exists. **Retry download** starts a new transfer for eligible direct links after a temporary failure. For redirected links or URLs with query parameters, return to the original website.

## Address bar and context menus

A matching domain fills the address bar with the remaining characters selected. Continue typing to replace the selection, press Backspace to remove it or choose the separate search row. A button next to an open page switches to the existing tab. Shift+Delete removes a selected history suggestion. Composition with an input method keeps its own selection.

Choose the site icon to review the current connection, available certificate information and read-only Chromium permissions for the camera, microphone, notifications and pop-ups. You can also turn online search suggestions on or off here.

**Settings → On startup → Online search suggestions** is off by default. Turning it on sends eligible search terms to your selected provider after a brief pause. Local matches work offline. Private windows disable suggestions.

Right-click an image to open it in a background tab, save it, copy the pixels or copy its address. HTTP(S) images also offer a QR code and, in regular windows, Google Lens. QR generation runs locally. The Lens confirmation displays the full URL, including any query parameters, before sending it to Google. Embedded images and protected media can have fewer actions. Right-click a link to open it in a new tab or window, save the target or copy its address. **Save Page As** downloads the page source, without archiving linked files.

## Tabs and quitting

Right-click a tab to act on it without switching to it. **Close other tabs** and **Close tabs to the right** keep pinned tabs. If a page has unsaved changes, cancelling the prompt keeps the entire group open. The Chromium extension manager reuses its existing tab.

Closing the last tab closes its window. **Exit** and macOS **⌘Q** close all regular windows in the process. Save errors cancel the close. If a renderer stops responding, recent edits may be lost.

## Private windows

Open the menu and select **New private window**. Each private window has its own session, even when another private window is open. A shield replaces the account button and explains the privacy limits. Home and new tabs show the privacy limits and focus the address bar. The address bar accepts URLs and searches without using regular bookmarks or history.

Tabs can share cookies, local storage and navigation state during a private session. Closing the window discards that session. Tab restore, moving tabs between windows, campus widgets, extensions and MCP access are disabled. **Ctrl+N** inside a private window starts another private session. Downloads prompt for a location. The download list is temporary and files you save are retained.

Private browsing does not hide traffic from sites or network operators. Operating system traces, files you export, clipboard contents and changes made on a website can outlive a session.

## Reading list

Open a web page and select **+** beside **Reading list** in the browser menu. The list saves local links. It does not track read status or keep offline page copies.

## History

Visits are grouped by date. Remove a single visit, check multiple rows or select all visible search results. Review the confirmation before deleting a visit. Changing a search or collapsing a day clears selections that become hidden. **Clear history** previews the number of visits in the last hour, day, week, four weeks, a custom date range or all time. Both custom dates are inclusive in local time. Time ranges cover the entire Gesus visit list. These controls leave Chromium’s separate storage, cookies, site sessions and downloaded files intact.

## Keyboard reference

On macOS, use ⌘ for common browser and editing commands. Use ⌘[ and ⌘] for navigation, ⌘Y for history, ⇧⌘J for downloads and ⌘, for settings. ⌘H hides the application. Ctrl+Tab and ⇧Ctrl+Tab cycle tabs. The Edit menu and ⌘A, ⌘C, ⌘X, ⌘V, ⌘Z and ⇧⌘Z act on the focused editor. Right-click the address bar to paste and go or search.

With focus on a tab, use the arrow keys along the strip, Home or End to select another tab. Delete closes it. The mouse wheel scrolls overflowing horizontal tab strips.

| Keys                                            | Action                                                     |
| ----------------------------------------------- | ---------------------------------------------------------- |
| Ctrl+L, Alt+Enter                               | Focus the address bar, open the current entry in a new tab |
| Up, Down, Enter                                 | Select an address suggestion and open it                   |
| Escape                                          | Dismiss suggestions, then restore the current page address |
| Alt+Left, Alt+Right, F5                         | Back, forward, reload                                      |
| Ctrl+Shift+N                                    | Open a new private window                                  |
| Ctrl+T, Ctrl+W, Ctrl+Shift+T, Ctrl+N            | New tab, close tab, restore closed tab, new window         |
| Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+1 through Ctrl+9 | Switch tabs                                                |
| Ctrl+Shift+A, Ctrl+Shift+B                      | Search tabs, toggle bookmarks bar                          |
| Ctrl+D, Ctrl+H, Ctrl+J                          | Bookmark, history, downloads                               |
| Ctrl+S, Ctrl+R, Ctrl+Shift+R                    | Save page source, reload, reload without cache             |
| Ctrl+F, Ctrl+P, F11, F12                        | Find, print, fullscreen, developer tools                   |

## Limits

Complete password and passkey management, tab groups, full site permission controls, Google profile sync, one-click Web Store installation and resuming interrupted transfers across restarts remain out of scope for this build. Session restore combines up to 50 web tabs into one window and keeps their pin and mute settings. Internal pages and window geometry are excluded.

Native regression tests cover CEF views, tab transfers, session handling, downloads and extensions. The macOS debug suite uses background windows and app-local events. Foreground focus and campus sign-in require manual verification on the affected site.
