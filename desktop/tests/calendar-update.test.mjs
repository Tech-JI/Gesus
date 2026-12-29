import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  calendarSource,
  gcMakeup,
  installYear,
  mainCampusRule,
  termAt,
  terms,
} from "../src/calendar.ts";
import { parseGrid } from "../src/calendar-pdf.ts";
import { teachingTerms, adjustedDay } from "../src/calendar-classes.ts";

// Recreate the text geometry of the 2026–27 PDF without redistributing the PDF.
function grid() {
  const cells = [["Global College Academic Calendar for 2026-2027", 160, 774]];
  const x = [119, 161, 188, 211, 233, 255, 277, 297, 316, 397];
  "SJTU GC Mon Tues Wed Thu Fri Sat Sun Events"
    .split(" ")
    .forEach((s, i) => cells.push([s, x[i], 761]));
  for (let w = 0; w < 51; w++) {
    const y = 749 - w * 12;
    if (w < 18 || (w >= 22 && w < 40))
      cells.push([String(w < 18 ? w + 1 : w - 21), 137, y]);
    if (w < 14 || (w >= 22 && w < 32) || (w >= 34 && w < 47))
      cells.push([String(w < 14 ? w + 1 : w < 32 ? w - 21 : w - 33), 174, y]);
    for (let j = 0; j < 7; j++) {
      const d = new Date(addDays("2026-09-14", 7 * w + j));
      cells.push([
        w + j === 0 ? "Sep" : String(d.getUTCDate()),
        x[j + 2] + 2,
        y,
      ]);
    }
  }
  cells.push(
    ["Sept 14 Classes Begin", 334, 737],
    ["Feb 17 Classes Begin", 334, 485],
  );
  return cells;
}
test("both week columns must agree with consecutive dates and reset independently", () => {
  const cells = grid(),
    year = parseGrid(cells, 2026, calendarSource);
  assert.deepEqual(year.terms, terms);
  assert.equal(year.end, "2027-09-06");
  assert.throws(() => parseGrid(cells.slice(0, 200), 2026, calendarSource));
  assert.throws(() => parseGrid(cells, 2027, calendarSource));
  assert.throws(() =>
    installYear({ ...year, source: "https://example.com/spoof.pdf" }),
  );
  assert.throws(() => installYear({ ...year, end: "2027-02-15" }));
  assert.equal(termAt("SJTU", "2027-05-08").week, 12);
});
test("substitution excludes GC and leaves ambiguous courses unmodified", () => {
  const m = {
    campus: "闵行",
    college: "数学科学学院",
    code: "MATH1000",
    day: "1",
    weeks: "1-18",
  };
  const gc = { ...m, college: "浦江国际学院" };
  const unknown = { ...m, college: null };
  const sat = { ...m, day: 6 };
  const rows = [m, gc, unknown, sat];
  assert.deepEqual(adjustedDay(rows, "2027-05-08", 12), {
    classes: [m],
    review: [unknown],
  });
  assert.deepEqual(adjustedDay(rows, "2027-05-03", 12).classes, [gc, unknown]);
  assert.equal(mainCampusRule("2027-09-26").weekday, 2);
  assert.equal(mainCampusRule("2027-10-09").weekday, 3);
  assert.equal(mainCampusRule("2027-02-16").weekday, 0);
  assert.equal(mainCampusRule("2027-02-17"), undefined);
  assert.equal(termAt("SJTU", "2027-02-15").week, 1);
});

test("GC only moves recurring classes with an explicit in-term make-up in the GC calendar", () => {
  const friday = {
    code: "MATH1560J",
    title: "Calculus",
    day: 5,
    weeks: "1-14",
  };
  const oneOff = { ...friday, title: "Lab", weeks: "3" };
  const sunday = { ...friday, title: "Project", day: 7 };
  const rows = [friday, oneOff, sunday];
  assert.deepEqual(adjustedDay(rows, "2026-09-20", 1).classes, [
    friday,
    sunday,
  ]);
  assert.deepEqual(adjustedDay(rows, "2026-10-02", 3).classes, [oneOff]);
  assert.equal(gcMakeup("2026-10-10"), undefined);
  const year = parseGrid(grid(), 2026, calendarSource);
  const replace = (title) =>
    installYear({
      ...year,
      events: [...year.events, ["2026-09-19", "2026-09-20", title, title]],
    });
  replace("Substitute Class for Oct.2");
  assert.equal(gcMakeup("2026-09-19").week, 3);
  assert.deepEqual(adjustedDay(rows, "2026-09-19", 1).classes, [friday]);
  for (const invalid of [
    "Substitute Class for Oct.32",
    "Substitute Class for Octopus.2",
    "Substitute Class for Mar.5",
    "Substitute Class for Sept.19",
    "Substitute Class for Oct.2?",
  ]) {
    replace(invalid);
    assert.equal(gcMakeup("2026-09-19"), undefined);
  }
  installYear(year);
});

// Run with GC_CALENDAR_PDF pointing to the original 2026–27 GC PDF.
test(
  "official PDF text layer yields 51 weeks and 22 dated entries",
  { skip: !process.env.GC_CALENDAR_PDF },
  async () => {
    const { readFile } = await import("node:fs/promises");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = getDocument({
      data: new Uint8Array(await readFile(process.env.GC_CALENDAR_PDF)),
      isEvalSupported: false,
      useWasm: false,
      disableFontFace: true,
      useSystemFonts: true,
      stopAtErrors: true,
    });
    try {
      const doc = await task.promise;
      const page = await doc.getPage(1);
      const { items } = await page.getTextContent();
      const data = parseGrid(
        items.flatMap((item) =>
          "str" in item && item.str.trim()
            ? [[item.str.trim(), item.transform[4], item.transform[5]]]
            : [],
        ),
        2026,
        calendarSource,
        gcMakeup,
      );
      assert.deepEqual(data.terms, terms);
      assert.equal(data.end, "2027-09-06");
      assert.equal(data.events.length, 22);
      installYear(data);
      assert.equal(gcMakeup("2026-09-20")?.original, "2026-10-02");
      assert.equal(gcMakeup("2026-10-02")?.makeup, "2026-09-20");
      assert.equal(
        data.events.find(([date]) => date === "2027-02-17")[3],
        "Classes Begin",
      );
    } finally {
      await task.destroy();
    }
  },
);

test("summer overlaps spring, then continues with GC weeks alone", () => {
  assert.deepEqual(teachingTerms("2027-05-10"), [
    { year: 2026, term: 12, week: 13 },
    { year: 2026, term: 16, week: 1 },
  ]);
  assert.deepEqual(teachingTerms("2027-07-05"), [
    { year: 2026, term: 16, week: 9 },
  ]);
  assert.deepEqual(teachingTerms("2027-08-15"), []);
  const c = {
    campus: "闵行",
    college: "数学科学学院",
    code: "MATH1000",
    period: "1-2",
    room: "A",
    day: 1,
    weeks: "1-18",
  };
  const special = { ...c, day: 6, weeks: "12" };
  for (const code of ["MATH1000", ""]) {
    const a = { ...special, code },
      b = { ...special, code, room: "B" };
    assert.deepEqual(adjustedDay([a, b], "2027-05-08", 12).classes, [a, b]);
  }
  assert.deepEqual(adjustedDay([c, special], "2027-05-08", 12).classes, [
    special,
  ]);
});
