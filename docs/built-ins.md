# Built-in extensions

Click the puzzle icon in a regular window to see enabled tools. Choose **Canvas Plus** to customize Canvas, **Booking Plus** to find a room, lab or library seat, or **Media tools** on a page with a player. Select a Chrome extension to view its details.

- **Manage built-ins** opens **Settings → Built-in extensions** (`gc://settings/addons`). Canvas Plus, Booking Plus, Project Plus and media tools are enabled by default. Quick sign-in is off.
- **Manage Chrome extensions** opens the Chromium extension manager.

## Canvas Plus

Open **Canvas Plus** from the puzzle menu or select its name under **Manage built-ins**. The settings page (`gc://settings/canvas`) previews the changes with sample courses and applies them to open [SJTU Canvas](https://oc.sjtu.edu.cn/) tabs. Opening the settings from a course also gives you a shortcut to its grades. The main switch turns off all Canvas enhancements and keeps your choices.

- **Appearance** follows the browser’s light or dark mode. Keep the browser accent or choose Moss, Apricot or Iris. Turn off **Theme the entire Canvas site** to keep Canvas’s own colours outside the added tools. Personal background images require permission for each image under **Settings → Appearance**.
- **Dashboard** requires sign-in and [campus services](campus.md#sign-in). Pin courses, choose a cover style and show or hide course search, grades and upcoming work. With search enabled, use ⌘K on macOS or Ctrl+K on other platforms. **Hide grades** also hides recent feedback. **Original Canvas** restores the site’s dashboard.
- **Planner** collects the week’s work across courses. On course Home, Assignments, Quizzes and Grades, expand **Course tasks** to see that course’s work. The planner stays off individual assignment and quiz pages. Choose a progress ring, bar or text, group by day, and start the week on Monday, Sunday or today. Dates use Shanghai time. The filters show open or completed work. **Add task** makes a local reminder, optionally tied to a course. Editing or completing a reminder leaves Canvas submissions unchanged. Pins, reminders and dashboard visibility are stored per Canvas user in this browser. Clearing Canvas site data removes them.
- **Grading scale and estimates** appears only when Canvas displays a grade for the course total and supplies matching cutoffs. A percentage alone leaves the panel hidden, even if Canvas supplies a default scale. Expand the panel to select a cutoff or enter a percentage. **Use page total** resumes following Canvas’s displayed grade, including when the percentage is rounded. Disable this feature separately under **Grades page**.

- **Outer ring** is off by default. Choose the calendar month or all available tasks. The website requests planner items from ten calendar years before the current year through ten years after it. The dashboard uses synced and local tasks.
- **Course files** requires campus consent. On a course Files page, download the course ZIP or right-click a folder link for its ZIP. Shift-right-click opens the regular menu. Archives preserve directories. A file can follow one signed HTTPS redirect to SJTU attachment storage. Unsupported transfers, permission errors, cancellation or exceeding 10,000 entries or 512 MiB stop the archive.

## Project Plus

Open [the workshop](https://make.sjtu.edu.cn/) from the puzzle menu. Choose **3D printing** for a model or **Laser cutting** for a DXF drawing. Select a location, then choose material and color or sheet material and thickness. The available options, queue, quote and order submission come from the workshop. Use **Original view** to see the original controls. The home page also links to CAD, model conversion, equipment loans and lab booking.

## Booking Plus

Choose **Booking Plus** in the puzzle menu or open `gc://settings/booking` in a regular window. [GC meeting rooms](https://booking.gc.sjtu.edu.cn/web/resource/ROOM/blocks), [GC lab schedule](https://labbooking.gc.sjtu.edu.cn/v6/booking/lab) and [SJTU library seats](https://libseat.sjtu.edu.cn/#/ic/home) have separate switches. For rooms and labs, choose a default duration, show only free resources, or put favourites first.

- **Find a time** by clicking or dragging on the schedule. Adjust either end in 15-minute steps. Choose another row to compare the same interval, or move to the next gap after a conflict. Filter rooms by capacity and equipment. Expand a lab to choose an individual station.
- **Frequent participants** opens the college’s own list. Select people, confirm them in the picker and check the count on the form. **Continue** opens the original booking form directly. The subject carries over only when the site shows the expected resource, date and times and the field is empty.
- **Library seats** shows current free counts by library, floor and area. Search across libraries or sort by free seats. Select an area and use the library’s date and time controls. Duration shortcuts use the available end times. The list beside the map reflects the selected interval, so its counts can differ from the home page.
- **Find a seat** by number and filter by full or partial availability. Selecting a number highlights the original map. The floor plan follows the browser theme. Solid, split and hollow dots indicate free, partially free and occupied seats. Choose **Original plan** to see the original floor colours without losing your selection. **Details** opens the library’s own seat workflow. **Frequent seats** opens the library’s saved list. Check the rules and submit on the library site yourself.
- **Original site** restores the full menu, calendar, resource details and management tools. Use it for selections outside the displayed range. Booking Plus keeps the original fields, editor, eligibility checks and approval process. Review the college’s latest availability and submit the form yourself.

The view uses the schedule loaded on the page. On arrival or when switching seat maps, a loading screen gives the assistant up to four seconds to recognize the layout. If the site is still loading, you can use the original page. Room and lab favourites are stored in the current site’s local storage and may be shared by accounts using that browser profile. Booking Plus does not store a list of people or persist form drafts.

## Dark web pages

Open **Settings → Appearance → Dark web pages** (`gc://settings/appearance/reader`). By default pages follow the browser theme and pages already using dark colours are skipped. Choose **Always on** or **Off**, or adjust brightness, contrast and warmth. From a web page, the browser menu can enable or disable this feature for the current hostname. Remove a rule in settings to resume the global behaviour. **Off** pauses all rules.

Gesus bundles a reduced [Dark Reader](https://github.com/darkreader/darkreader) engine. It runs locally in ordinary top-level web documents in regular windows. It skips internal pages, PDF documents, SJTU Canvas and jAccount. Some cross-origin stylesheets, embedded frames and page-specific controls may retain their original colours.

## Quick sign-in

Enable **Quick sign-in** and select sites. On the next visit, Gesus selects the jAccount link on supported HTTPS sign-in pages. Complete verification and consent on the site. Clicking or typing cancels the pending selection.

MyDegree, Just in Time, Canvas and SJTU Academics are preselected. **Just in Time and GC APPs** covers both `bpm.gc.sjtu.edu.cn` and [GC APPs](https://i.gc.sjtu.edu.cn/login). Enable SJTU LaTeX separately. The first jAccount sign-in to LaTeX may invalidate an existing password.

Select **Atlas · Questionnaire** to open the questionnaire tab and remember a public course destination for up to 15 minutes. **Submit Atlas login questionnaire** is a separate opt-in. Keep the tab in focus while Atlas verifies the session. Once the site is ready, Gesus clicks its continuation button and skips the redundant clipboard write for this action. Manual copies remain unchanged. Gesus uses the site's eight-digit hint in the matching SJTU form in the same tab, once within two minutes. Complete any interactive checks or requests for consent on the original site.

## Media tools

Start playback and choose **Media tools** from the puzzle menu. Select a player or click **Scan again**. Filter long lists by file, format or host.

Under **Download video**, choose a source, a format and 1–8 download threads (default 4). The thread count limits simultaneous requests for byte ranges or HLS segments. If the server ignores ranges or hides the range information, Gesus uses one connection. Keep the tab open until the file reaches Downloads. You can cancel from the panel.

- **Original** preserves a direct file byte for byte. For unencrypted HLS video on demand, it joins the segments into TS or fragmented MP4. Audio and video must share a stream. The playlist limit is 4,000 parts.
- **MP4** and **MKV** package the original encoded video and audio without re-encoding. **M4A audio** extracts the audio track. The selected container must support the original codecs.
- On **Bilibili** video pages, the source menu can show qualities supplied by the player. When audio and video arrive separately, Gesus combines the matching tracks into MP4 by default. If the page exposes only one track or the pair is ambiguous, play the video and scan again.
- Configurable downloads require page access to the media bytes and have a combined input limit of 512 MiB. For larger direct files, choose **Direct** under **Media sources** to use the browser download manager. **Manifest** saves only the DASH playlist. Copied URLs can contain private query parameters.

**Playback speed** ranges from 0.25× to 16×. Sites can reset the rate.

**Save ZIP** exports up to 600 JPEGs or 256 MiB per archive. The longest side is at most 1,920 pixels. Enter a start, end and interval in seconds. The minimum interval is 0.25 seconds. A range of 0–60 with a 10-second interval produces six images at 0, 10, 20, 30, 40 and 50 seconds.

Keep the page open during frame capture. On completion or cancellation, Gesus restores the playback position and state if the same video is still loaded. Frame capture requires a seekable video with permission to read its pixels. Protected streams are unsupported.
