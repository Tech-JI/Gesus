# Campus integrations

## Sign-in

Open [Canvas](https://oc.sjtu.edu.cn/) to sign in directly in a tab. To sync the dashboard, enable campus services in **Settings → Privacy and security**. Gesus reuses your Canvas session.

The account button checks your current session. If SJTU asks you to sign in, choose **Password** or **QR code**. SJTU handles the password, verification code and scan. The dialog closes when Canvas confirms your account. Calendar and course data continue loading in the background.

If Canvas shows a session timeout, select the account button to start a fresh sign-in. The dialog retries a failed Canvas callback once. Choose **Sign in again** to start over or **Open Canvas in a tab** to continue on the website. You can also use **Sign in again** from the account menu to switch accounts.

## Dashboard refresh

The dashboard updates individual widgets and reuses mounted cards when the layout changes. Teaching weeks and semester progress come from the bundled calendar. Local tools, shortcuts, bookmarks and downloads use local state. Recent events and assignments share Canvas data and follow the existing Canvas auto-sync setting.

Academic widgets keep successful results in memory for the session. The timetable is keyed by academic year and term. It, SJTU credit data, MyDegree and labor hours expire at midnight in Shanghai and refresh when the dashboard is visible. Desktop windows share these daily reads while the same campus credentials are active. Closing Gesus clears this cache. Changing weeks and switching back to a previously loaded term reuse the schedule. Manual refresh bypasses the cache. If the portal is unavailable, the widget keeps its last successful data and can retry after five minutes.

## Timetable and planning

**My timetable** only displays the SJTU timetable. Previously saved manual drafts stay in the local profile and are excluded from the timetable and plan. To plan a course, add **Course planner** in **Customize home** or choose the **Study** preset.

The widget lists confirmed sections for the current GC round. It loads once per sign-in and shares the in-memory results with the dialog for up to five minutes. Use **Refresh** in the dialog to read again. A failed refresh keeps the last view with a warning. An empty list or expired round shows a closed notice. Upcoming rounds can have previews. A network error offers a retry and an expired session prompts sign-in. Expand a course and preview a section, or compare the sections of that course. The planner checks actual dates and times against the GC calendar and local choices. It includes pending GC appointments and flags incomplete data. A full class can still be previewed.

The desktop reader uses fixed GC GET queries. The virtual calendar always receives two empty lists. Selecting, replacing or removing a section only edits the local plan. The planner stores section fingerprints under a scope derived from the signed-in GC account, semester and round. If the scope cannot be verified, the plan stays in memory for the current session. The desktop UI does not expose the planner to MCP or poll for places.

| Portal and view                                                           | Data used by Gesus                                                                               | How the view is read                                                                                                                                                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [SJTU](https://i.sjtu.edu.cn/) personal timetable                         | Scheduled meetings, weeks, weekday, periods and room                                             | Open `/kbcx/xskbcx_cxXskbcxIndex.html` and query `/kbcx/xskbcx_cxXsgrkb.html` with academic start year `xnm` and term `xqm` (3 fall, 12 spring, 16 summer). Several meetings can belong to one course.                    |
| [GC Course Selection](https://coursesel.gc.sjtu.edu.cn/) · College Course | Searchable pages of course codes, titles and credits                                             | `/jdji/tpm/findOwnCollegeCourse_JiCourse.action`                                                                                                                                                                          |
| GC Course Selection · Electives                                           | Round names and opening and closing times                                                        | `/tpm/findStudentElectTurns_ElectTurn.action`                                                                                                                                                                             |
| GC Course Selection · Course planner                                      | Round preview and period times                                                                   | `/tpm/findLessonTasksPreview_ElectTurn.action` and `/tpm/findSections_LessonCalendar.action`                                                                                                                              |
| GC Course Selection · Confirmed sections                                  | Match current-round results to the personal calendar                                             | `/tpm/findElectResult_ElectTurn.action` with the selected round. Include only results with status `4` matching an exclusively studied section in the same term. Exclude mixed statuses, pending records and other rounds. |
| GC Course Selection · Calendar                                            | Current appointments and individual section meetings                                             | `/tpm/findVirtualLessonCalendar_ElectTurn.action` and `/tpm/findAll_LessonCalendar.action`                                                                                                                                |
| GC Course Selection · Registration Log                                    | The student's recorded courses with term, code, credits, room and week information when provided | Read the current student's results from `/tpm/findAll_ElectResult.action`, then look up the returned task IDs with `/tpm/findAll_LessonTask.action`.                                                                      |
| [Atlas](https://atlas.gcers.org/)                                         | Course reviews                                                                                   | On click, query the public `/api/courses/?code=…` without campus credentials. A unique, exact match opens `/course/{id}`. Otherwise open the course search. Atlas controls access to reviews.                             |

The planner compares account IDs and student IDs separately and retains neither in the UI. The registration log can include previous terms. The planner uses the selected round’s teaching calendar for times and does not infer enrollment from the log or from the virtual timetable.

## Credit progress

Add **Credit progress** in Customize home or use the **Study** preset. Expand a group to see its courses, grades and remaining requirements. Switch sources to check the university record.

- [GC MyDegree](https://degree.gc.sjtu.edu.cn/student/my_report) renders the report as HTML tables. The adapter extracts the report date, GPA, categories, course credits and grades, required courses and choice rules. The report combines earned and in-progress credit. A covered requirement may still depend on passing a current course. Keep non-credit entries separate.
- The SJTU transcript uses `/cjcx/cjcx_cxXsgrcj.html`. The primary program comes from `/jxzxjhgl/jxzxjhck_cxJxzxjhckIndex.html`. Gesus reads the requirement tree from `jxzxjhck_cxJxzxjhxdyqIndex.html` and the course lists from `jxzxjhxfyq_cxJxzxjhxfyqKcxx.html` in the same directory. The local estimate matches passing results by course code. Waivers, substitutions and shared requirements can change the official outcome. Consult the college for graduation decisions.

MyDegree first requests the report over HTTPS. If the session needs renewal, the portal uses a legacy HTTP authorization redirect. A separate client sends only the portal's public OAuth request parameters, including state, over that hop. Those parameters are visible on the network. Gesus checks the redirect destination and parameters before continuing. Session cookies and the authorization code travel over HTTPS. The adapter bypasses environment proxy settings.

## Second classroom

Add **Second classroom** in **Customize home**. The widget reads two independent services using your jAccount session. The event feed refreshes every 15 minutes on the visible dashboard. Time-sensitive labels are recalculated locally each minute. Labor hours refresh daily. The refresh button retries both services. Registration and changes to your academic record remain on the official sites.

- [SJTU activities](https://activity.sjtu.edu.cn/) provides the count and up to six recent pages of 20 entries through `/api/v1/activity/list/home`. Selecting a row opens `/activity/detail/<id>`. The list excludes past events and expired registration windows. The widget settings control a 7, 14, 30 or 90 day horizon, excluded terms, interest-only results and open-registration filtering. Matching keywords in the title, host or venue increase an event’s rank. Availability, deadlines within a day and start time break ties. Keyword preferences stay in the local profile.
- The [second classroom transcript](https://dektcjd.sjtu.edu.cn/) supplies the official labor total and records through `/student/education/labor`. The colored segments show the distribution of recorded hours across categories. Select the chart for dates, individual hours and the category legend. Gesus uses the reported total directly and makes no assumption about a graduation target. The transcript also reads lecture and cultural activity counts from `/student/education/noLabor`, volunteering and field work from `/voluntaryPracticeInfo/getInfo`, and scholarship and award counts from `/personalHonor/getHonor`. A dash indicates unavailable data.

## Dining and Canvas

[Campus Life](https://campuslife.sjtu.edu.cn/) serves Minhang hall readings at `/api/jczs/main` and floor data at `/api/jczs/sub?id=…`. The dashboard distinguishes a closed hall, a missing reading and time between meals. The historical chart labels the selected hall, floor and yesterday's peak. The visible dashboard refreshes about every two minutes during meals and every ten minutes between meals. Switching between halls reuses recent floor readings.

Canvas provides assignments, announcements, feedback and calendar events. Checking off a local task or dismissing an announcement changes only this profile. Use the restore control to show dismissed announcements again.

## Verification

The portal routes above are student website dependencies and can change independently of Gesus. Normal tests use fixtures. Maintainers with their own authorized desktop profile can opt into a read-only integration test by setting `GESUS_READ_ONLY_PROFILE` to the profile directory and running `cargo test --workspace live_student_reads -- --ignored`. Run `cargo test --workspace live_planner_reads -- --ignored` with the same environment variable and an enabled campus profile to check the planner during an open round. Run `cargo test --workspace live_activity_reads -- --ignored` with the same environment variable to verify the activity list and transcript. Some portal searches submit query forms using POST. No enrollment or account-edit action is part of this test. Keep profile contents, responses and screenshots of real records out of the repository.
