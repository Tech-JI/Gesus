import { request } from "./bridge";

type Row = Record<string, any>;
const project = (row: Row, fields: string) =>
  Object.fromEntries(
    fields
      .split(" ")
      .filter((k) => ["number", "string", "boolean"].includes(typeof row[k]))
      .map((k) => [k, row[k]]),
  );
const section =
  "lessonTaskId courseId courseCode courseName courseNameEn termId termName lessonClassName lessonClassShortName lessonClassCode section teacherName teacherNameEn teachers totalCredit credit studentNum studiedStudentNum maxNum professionLimit";
const meeting =
  "lessonTaskId termId lessonDate sectionBeginTime sectionEndTime adjustStatus shiftLessonDate classRoomName classroomName";
async function fingerprint(...parts: string[]) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(parts)),
  );
  return [...new Uint8Array(hash)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
async function get(
  action: string,
  params?: object,
  extra?: Record<string, string>,
) {
  const url = new URL("https://coursesel.gc.sjtu.edu.cn/" + action + ".action");
  if (params) url.searchParams.set("jsonString", JSON.stringify(params));
  for (const [k, v] of Object.entries(extra || {})) url.searchParams.set(k, v);
  return JSON.parse((await request("read", { url: url.href })).text);
}
const turns = () => get("tpm/findStudentElectTurns_ElectTurn");
const owner = async () =>
  (await get("sys/globalInfoByVersion_Login", { version: "" })).session.userId;
async function registration() {
  const studentId = await owner();
  if (!studentId) throw Error("needs_login");
  const windows = (await turns()).map((r: Row) => ({
    title: r.electTurnName,
    start: r.beginTime,
    end: r.endTime,
  }));
  const records = await get("tpm/findAll_ElectResult", {
    studentId,
    electStatuss: ["1", "2", "3", "4"],
  });
  const ids = records.data.map((r: Row) => r.lessonTaskId).filter(Boolean),
    courses = [];
  for (let i = 0; i < ids.length; i += 50) {
    const lessonTaskIds = ids.slice(i, i + 50);
    const batch = await get("tpm/findAll_LessonTask", { lessonTaskIds });
    for (const r of batch.data)
      if (lessonTaskIds.includes(r.lessonTaskId))
        courses.push({
          title: r.courseName,
          code: r.courseCode,
          room: r.classRoomName,
          credits: r.credit,
          term: r.termName,
          weeks: r.weeks,
        });
  }
  return { windows, courses };
}
export async function planner(p: Row) {
  if (p.service === "registration") return registration();
  if (p.kind === "rounds")
    return (await turns()).map((r: Row) =>
      project(r, "electTurnId electTurnName beginTime endTime"),
    );
  if (p.kind === "calendar") {
    const v = await get(
      "tpm/findAll_LessonCalendar",
      { lessonTaskId: p.section },
      {
        start: "0",
        limit: "999",
        sort: '[{"property":"lessonDate","direction":"ASC"}]',
      },
    );
    return {
      success: v.success,
      total: v.total,
      data: v.data.map((r: Row) => project(r, meeting)),
    };
  }
  if (p.kind !== "preview" || !p.round) throw Error();
  const round = { electTurnId: p.round };
  const raw = await get("tpm/findLessonTasksPreview_ElectTurn", round);
  if (!raw.success || raw.data.electTurn.electTurnId !== p.round) throw Error();
  const tasks: Row[] = raw.data.lessonTasks;
  if (!tasks.length) return null;
  const term = tasks[0].termId;
  const [axis, account, busy, results] = await Promise.all([
    get("tpm/findSections_LessonCalendar"),
    owner().catch(() => null),
    get("tpm/findVirtualLessonCalendar_ElectTurn", {
      lessonTaskIds: "[]",
      removeLessonTaskIds: "[]",
    }).catch(() => null),
    get("tpm/findElectResult_ElectTurn", round).catch(() => null),
  ]);
  const scope =
    account && term ? await fingerprint(account, term, p.round) : null;
  const lessonTasks = await Promise.all(
    tasks.map(async (r) => ({
      ...project(r, section),
      token: scope ? await fingerprint(scope, r.lessonTaskId) : undefined,
    })),
  );
  const groups = ["studied", "draft", "elected", "drop"];
  let occupied = null,
    confirmed = null;
  if (
    busy?.success !== false &&
    groups.every((k) => Array.isArray(busy?.data?.[k]))
  ) {
    const current: Row[] = Array.isArray(results)
      ? results.filter(
          (r) =>
            (!r.termId || r.termId === term) &&
            (!r.termName || r.termName === tasks[0].termName) &&
            (!r.electTurnId || r.electTurnId === p.round),
        )
      : [];
    const rows = groups.flatMap((k) => busy.data[k]).concat(current);
    if (
      new Set(rows.map((r) => r.studentId).filter(Boolean)).size > 1 ||
      new Set([account, ...rows.map((r) => r.userId)].filter(Boolean)).size > 1
    )
      throw Error("needs_login");
    occupied = {
      data: Object.fromEntries(
        groups.map((k) => [
          k,
          busy.data[k].map((r: Row) => project(r, section + " " + meeting)),
        ]),
      ),
    };
    // Never display a draft, dropped, wait-listed or conflicting result as enrolled.
    if (Array.isArray(results))
      confirmed = tasks
        .filter((t) => {
          const match = (r: Row) => r.lessonTaskId === t.lessonTaskId;
          const records = current.filter(match);
          return (
            t.termId === term &&
            !Number(t.ifInWaitList) &&
            busy.data.studied.some((x: Row) => match(x) && x.termId === term) &&
            !groups.slice(1).some((k) => busy.data[k].some(match)) &&
            records.length &&
            records.every(
              (x) =>
                x.electStatus === "4" &&
                (!x.courseId || x.courseId === t.courseId) &&
                (!x.courseCode || x.courseCode === t.courseCode),
            )
          );
        })
        .map((t) => t.lessonTaskId);
  }
  return {
    scope,
    axis,
    occupied,
    confirmed,
    preview: { success: true, data: { electTurn: round, lessonTasks } },
  };
}
