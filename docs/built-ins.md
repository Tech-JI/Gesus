# Built-in extensions

Click the puzzle icon in a regular window to see enabled tools. Open a course before choosing **Grading scale & estimates** to go straight to its grades. Choose a Chrome extension to view its details.

- **Manage built-ins** opens **Settings → Built-in extensions** (`gc://settings/addons`). Each tool has its own switch. Canvas and media tools are on by default. Quick sign-in is off.
- **Manage Chrome extensions** opens the Chromium extension manager. Use it to enable, disable or remove installed extensions.

## Canvas

Sign in to [SJTU Canvas](https://oc.sjtu.edu.cn/) and enable campus services for the course dashboard.

- **Courses** — Search or pin a course. Open its grades, announcements, assignments or files.
- **Week** — Browse deadlines and completed work. Weeks start on Monday in Shanghai time. **Add task** creates a local reminder. Pins, reminders and display settings are stored per Canvas user on this device. Clearing Canvas site data removes them.
- **Hide grades** hides scores and feedback. **Original Canvas** restores the site dashboard.
- **Grades** — Select a cutoff or enter a percentage to estimate a grade. **Use page total** follows changes to the displayed total. Estimates use the course's `ENV.grading_scheme` and may reflect rounding. If the scale loads late, select **Read again**.

## Quick sign-in

Enable **Choose jAccount automatically** and select sites. On the next visit, Gesus selects the jAccount link on supported HTTPS sign-in pages. Complete verification and consent on the site. Clicking or typing cancels the pending selection.

MyDegree, Just in Time, Canvas and SJTU Academics are preselected. Enable SJTU LaTeX separately. The first jAccount sign-in to LaTeX may invalidate an existing password.

## Media tools

Start playback and choose **Media tools** from the puzzle menu. Select a player or click **Scan again**. Filter long lists by file, format or host.

| Action         | Settings and limits                                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Playback speed | 0.25× to 16×. Sites can reset the rate.                                                                                                   |
| Download       | Saves the direct file or DASH manifest. Copied links may contain private query parameters.                                                |
| Merge          | Combines unencrypted HLS video on demand into TS or fragmented MP4. Audio and video must share a stream. Maximum 4,000 parts and 512 MiB. |
| Save ZIP       | Exports up to 600 JPEGs or 256 MiB per archive. The longest side is at most 1,920 pixels.                                                 |

For **Save ZIP**, enter a start, end and interval in seconds. The minimum interval is 0.25 seconds. A range of 0–60 with a 10-second interval produces six images at 0, 10, 20, 30, 40 and 50 seconds.

Keep the page open during export. On completion or cancellation, Gesus restores the playback position and state if the same video is still loaded. Frame capture requires a seekable video with permission to read its pixels. Protected streams are unsupported.
