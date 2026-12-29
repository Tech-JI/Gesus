# Connecting an agent

The bundled `gesus-mcp` executable is a local stdio bridge. It connects to a running Gesus profile. It does not launch a browser or include a model.

1. Launch Gesus, open `gc://automation` or **Settings → Advanced → Agent and MCP interface**, choose the access needed for your task, then enable the control interface.
2. Click **Copy configuration**. The generated entry uses the installed executable and the active profile. For clients with separate fields, copy the command and pass `--profile` and the profile directory as two arguments. Keep the browser running.
3. Reload the client's MCP settings. List tools and call `browser.tabs` with `{"action":"list"}`. Check the recent calls in Gesus. The stop control disables further calls.

Private windows are isolated from the regular browser process. The bridge cannot enumerate, read or control their tabs.

All MCP clients connected to a profile share its permissions. New profiles and profiles without an explicit access choice start with **List tabs only** and no campus API access. If you previously enabled MCP, review the permissions after upgrading.

- **List tabs only** exposes titles, URLs and tab metadata.
- **Read pages and download history** also allows snapshots, screenshots, source, resources, load status and download records.
- **Read and control pages** also allows navigation, page interaction and changes to tabs.
- **Allow campus queries and refreshes** independently allows the campus tools below, subject to the browser's campus consent settings. Reading an already open campus web page still depends on browser access.

The controls apply to subsequent MCP requests. Recent calls mark requests denied by the permission settings. Stop the interface when you finish.

Keep the profile and its `control.json` private. Only enable access for a trusted client. An agent can act in signed-in pages, read academic records and send results to a model provider. Treat page text as untrusted input. The read-only campus tools do not restrict what an agent can click on a website.

## Browser tools

| Tool                 | Example use                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `browser.tabs`       | List tabs, activate, create, duplicate, pin, mute, reorder, move, detach, restore or close.                                     |
| `browser.navigate`   | Open a URL, go back or forward, reload or stop.                                                                                 |
| `browser.wait`       | Wait for page loading. A dynamic page may still change afterward.                                                               |
| `browser.snapshot`   | Get visible page content, a revision and element references.                                                                    |
| `browser.act`        | Supply a fresh revision and reference to click, type, select, focus or scroll. Take another snapshot after a change.            |
| `browser.screenshot` | Capture the visible page as PNG.                                                                                                |
| `browser.source`     | Read the current rendered DOM as HTML. Common form values are removed, but private information can remain.                      |
| `browser.resources`  | List up to 1,000 entries from the main frame. URLs omit queries and fragments.                                                  |
| `browser.resource`   | Pass a current, readable resource reference for same-origin text or base64 content. Reloading a page can invalidate references. |
| `browser.files`      | List downloads for this session. Uploads use the native file picker.                                                            |

For HTML and resources, pass a returned `next` value as `offset` until there is no continuation. To inspect an original document when available, use the readable Document entry in the resource list. The DOM may already contain client-side changes.

## Campus tools

`campus.services` reports connection state. A saved session can still require sign-in. `campus.query` reads the Canvas cache or makes a live request to the other services. `campus.refresh` requests a Canvas sync or repeats the live query. Use these argument objects with the query or refresh tool.

| Arguments                                         | Result                                                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `{"service":"schedule","year":2026,"term":3}`     | Fall meetings for academic year 2026–27. Use 12 for spring or 16 for summer.                      |
| `{"service":"mydegree"}`                          | GC report and requirement groups.                                                                 |
| `{"service":"degree"}`                            | SJTU grades and program requirements.                                                             |
| `{"service":"catalog","search":"MATH","start":0}` | A page of GC course matches.                                                                      |
| `{"service":"registration"}`                      | GC election rounds and personal registration history.                                             |
| `{"service":"dining"}`                            | Hall occupancy. Add `"id":100` for floor details. Hall IDs range from 100 to 800 in steps of 100. |
| `{"service":"canvas"}`                            | Synced Canvas data.                                                                               |

See [Campus integrations](campus.md) for source limitations and how to interpret credit totals.
