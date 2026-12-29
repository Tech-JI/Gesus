// Synthetic, offline data. Never passed to production profiles.
export const fixtureDay = "2026-12-24";
export function canvasFixture(
  origin = "https://oc.sjtu.edu.cn",
  days = Array.from({ length: 8 }, (_, i) => `2026-12-${21 + (i % 5)}`),
) {
  const planner = days.map((day, i) => ({
    plannable_type: "assignment",
    plannable_id: i + 1,
    course_id: 12,
    plannable_date: day + "T08:00:00Z",
    plannable: {
      id: i + 1,
      title: i === 0 ? "Final Exam" : "Practice " + (i + 1),
      due_at: day + "T08:00:00Z",
    },
    submissions: { graded: true },
    html_url: origin + "/courses/12/assignments/" + (i + 1),
  }));
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//GC Offline Test//EN",
    "X-WR-TIMEZONE:Asia/Shanghai",
    ...planner.flatMap((p) => [
      "BEGIN:VEVENT",
      "UID:event-assignment-" + p.plannable_id,
      "DTSTART:" + p.plannable_date.replace(/[-:]/g, ""),
      "DTEND:" + p.plannable_date.replace(/[-:]/g, ""),
      "SUMMARY:" + p.plannable.title,
      "URL:" + p.html_url,
      "END:VEVENT",
    ]),
    "BEGIN:VEVENT",
    "UID:all-day-offline",
    "DTSTART;VALUE=DATE:20261224",
    "DTEND;VALUE=DATE:20261226",
    "SUMMARY:两天活动",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:repeat-offline",
    "DTSTART;TZID=Asia/Shanghai:20261221T090000",
    "DTEND;TZID=Asia/Shanghai:20261221T100000",
    "RRULE:FREQ=DAILY;COUNT=3",
    "EXDATE;TZID=Asia/Shanghai:20261222T090000",
    "SUMMARY:讨论",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return {
    status: "ready",
    origin,
    user_id: "offline-user-7",
    name: "离线测试",
    feed_url: origin + "/feeds/calendars/user_OFFLINE_SECRET.ics",
    ics,
    planner,
    courses: [
      { id: 12, name: "(2026-2027-1)-MATH2560J-01-Honors Calculus IV" },
    ],
    todo: [],
    feedback: [
      {
        id: 81,
        course_id: 12,
        score: 16,
        grade: "16",
        graded_at: "2026-12-23T08:00:00Z",
        html_url: origin + "/courses/12/assignments/1",
        assignment: { id: 1, name: "Final Exam", points_possible: 130 },
      },
    ],
    announcements: [
      {
        id: 91,
        course_id: 12,
        title: "考试通知",
        message: "<p>请查看课程安排。</p>",
        read_state: "unread",
        html_url: origin + "/courses/12/discussion_topics/91",
        posted_at: "2026-12-23T09:00:00Z",
      },
    ],
    warnings: [],
    range: { start: "2026-11-01", end: "2027-03-01" },
    api_updated_at: 1798099200000,
    ics_updated_at: 1798099200000,
  };
}
