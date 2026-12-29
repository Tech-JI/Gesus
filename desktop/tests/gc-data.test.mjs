import test from "node:test";
import assert from "node:assert/strict";
import {
  parseRounds,
  parseCalendar,
  parsePreview,
  atlasTarget,
  courseCatalog,
  courseFacts,
} from "../src/gc-data.ts";
const meeting = {
  termId: "term",
  lessonTaskId: "a",
  lessonDate: "2027-02-17",
  sectionBeginTime: "08:00:00",
  sectionEndTime: "08:45:00",
  adjustStatus: 0,
};
const section = {
  ...meeting,
  courseCode: "AI1201",
  courseId: "C1",
  courseName: "AI",
  termName: "SP2027",
  maxNum: "90",
  studentNum: 90,
  professionLimit: 0,
};
const axis = {
  success: true,
  data: {
    sections: {
      am: [{ beginTime: "08:00", endTime: "08:45" }],
      pm: [],
      em: [],
    },
  },
};
const preview = {
  success: true,
  data: { electTurn: { electTurnId: "r" }, lessonTasks: [section] },
};
test("empty and malformed registration data are distinct", () => {
  assert.deepEqual(parseRounds([]), []);
  assert.throws(() => parseRounds("<html>"));
  assert.throws(() => parseRounds([{ electTurnId: "1" }]));
  assert.equal(
    parsePreview(
      { ...preview, data: { ...preview.data, lessonTasks: [] } },
      "r",
      axis,
      {},
    ),
    null,
  );
  assert.throws(() => parsePreview(preview, "different", axis, null));
  assert.equal(parsePreview(preview, "r", axis, null).complete, false);
  const data = parsePreview(preview, "r", axis, {
    data: { studied: [meeting], elected: [], draft: [meeting], drop: [] },
  });
  assert.equal(data.complete, true);
  assert.equal(data.existing.length, 1);
  assert.equal(data.existing[0].meetings.length, 1);
  assert.equal(data.classes[0].used, 90);
});
test("semester, section, adjustments and pagination must match", () => {
  const raw = { success: true, total: 1, data: [meeting] };
  assert.equal(parseCalendar(raw, "term", "a")[0].date, "2027-02-17");
  assert.throws(() => parseCalendar(raw, "other", "a"));
  assert.throws(() => parseCalendar(raw, "term", "other"));
  assert.throws(() => parseCalendar({ ...raw, total: 2 }, "term", "a"));
  assert.throws(() =>
    parseCalendar(
      { ...raw, data: [{ ...meeting, adjustStatus: 1 }] },
      "term",
      "a",
    ),
  );
});
test("partial matches do not select Atlas IDs, exact unique matches do", () => {
  const page = {
    results: [
      { course_code: "AI1201J", id: 10 },
      { course_code: "AI1201", id: 12 },
    ],
    count: 2,
  };
  assert.equal(
    atlasTarget("ai1201", page),
    "https://atlas.gcers.org/course/12",
  );
  for (const r of [
    undefined,
    { ...page, next: "2" },
    { ...page, results: [page.results[1], page.results[1]] },
    { ...page, results: [page.results[0]] },
  ])
    assert.equal(
      atlasTarget("AI1201", r),
      "https://atlas.gcers.org/courses?code=AI1201",
    );
});

test("course references use only complete, unambiguous exact matches", () => {
  const catalog = [{ code: "MATH1560J", id: 232 }];
  const body = {
    count: 1,
    next: false,
    results: [
      {
        course_code: "MATH1560J",
        id: 218,
        last_offered: "25FA",
        review_count: 17,
      },
    ],
  };
  assert.deepEqual(courseFacts("math1560j", body, catalog), {
    directory: courseCatalog + "course-info/?id=232",
    reviews: 17,
    offered: "25FA",
  });
  assert.deepEqual(courseFacts("MATH1560", body, catalog), {
    directory: courseCatalog,
    reviews: null,
    offered: "",
  });
  assert.deepEqual(
    courseFacts("MATH1560J", { ...body, next: true }, [
      ...catalog,
      { code: "MATH1560J", id: 99 },
    ]),
    { directory: courseCatalog, reviews: null, offered: "" },
  );
});
