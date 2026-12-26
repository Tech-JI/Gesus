# Browser coverage

Gesus uses CEF 158. This table describes the application controls and integrations implemented in this repository.

| Area             | Behavior                                                                                                                                                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tabs and windows | Create, close, reopen, reorder, detach, merge, duplicate, pin, mute, search and switch tabs. Closing the final tab closes its window.                                                                                                                           |
| Navigation       | Address or search input with ranked local bookmark and history suggestions. Back, forward, reload, stop, zoom, fullscreen and an optional bookmarks bar.                                                                                                        |
| Saved pages      | Bookmark editor, folder management, HTML import and export, searchable reading list and history. Removing a folder moves its bookmarks to the bar. History removal leaves downloads and site sessions intact.                                                   |
| Bookmark import  | Merges unique HTTP(S) URLs, skips credentials and unsupported schemes, and uses a single folder level. Nested folder paths, icons and source timestamps are not preserved.                                                                                      |
| Downloads        | System or chosen destination, optional prompt, filename collision handling, pause, resume, cancel, open, reveal and persistent records. Removing a record leaves the file on disk.                                                                              |
| Page tools       | Find in page, print preview, PDF output and developer tools.                                                                                                                                                                                                    |
| Extensions       | Extension manager in a dedicated tab, developer mode, unpacked MV3 loading and a separate compatibility window for extension actions.                                                                                                                           |
| Campus           | Official sign-in view, local session reuse, Canvas calendar, assignments, announcements and feedback. The bundled academic calendar covers 2026–27. See [campus integrations](campus.md) for timetables, planning, credit reports, second classroom and dining. |
| Personalization  | Docking, light and dark themes, Simplified Chinese and English UI, dashboard presets and layout files. Some service messages and original campus content retain their source language.                                                                          |

## Built-in extensions

The puzzle menu lists enabled [built-ins](built-ins.md) and Chrome extensions. It opens extension details and provides separate management links. Private windows disable both types.

## Tabs and quitting

Right-click a tab to act on it without switching to it. **Close other tabs** and **Close tabs to the right** keep pinned tabs. If a page has unsaved changes, cancelling the prompt keeps the entire group open. The Chromium extension manager reuses its existing tab.

Closing the last tab closes its window. **Exit** and macOS **⌘Q** close all regular windows in the process. Save errors cancel the close. If a renderer stops responding, recent edits may be lost.

## Private windows

Open the menu and select **New private window**. Each private window has its own session, even when another private window is open. A shield replaces the account button and explains the privacy limits. Home and new tabs are blank. The address bar accepts URLs and searches without using regular bookmarks or history.

Tabs can share cookies, local storage and navigation state during a private session. Closing the window discards that session. Tab restore, moving tabs between windows, campus widgets, extensions and MCP access are disabled. **Ctrl+N** inside a private window starts another private session. Downloads prompt for a location. The download list is temporary and files you save are retained.

Private browsing does not hide traffic from sites or network operators. Operating system traces, files you export, clipboard contents and changes made on a website can outlive a session.

## History

Remove a single visit, check multiple rows or select all visible search results. Changing a search clears selections that become hidden. **Clear history** previews the number of visits in the last hour, day, week, four weeks, a custom date range or all time. Both custom dates are inclusive in local time. Time ranges cover the entire Gesus visit list. These controls leave Chromium’s separate storage, cookies, site sessions and downloaded files intact.

## Keyboard reference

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
| Ctrl+F, Ctrl+P, F11, F12                        | Find, print, fullscreen, developer tools                   |

## Limits

Complete password and passkey management, tab groups, full site permission controls, Google profile sync, one-click Web Store installation, CRX import and resuming interrupted transfers across restarts remain out of scope for this build. Session restore combines up to 50 web tabs into one window and keeps their pin and mute settings. Internal pages and window geometry are excluded.

Native regression tests cover CEF views, tab transfers, session handling, downloads and extensions. The macOS debug suite uses background windows and app-local events. Foreground focus and campus sign-in require manual verification on the affected site.
