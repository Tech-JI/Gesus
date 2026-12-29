import assert from "node:assert/strict";
import test from "node:test";
import { localBackup, mergeBackup } from "../src/local-backup.ts";

test("the exporter only produces backups the local bridge can restore", () => {
  assert.throws(() => localBackup({ notes: "文".repeat(340_000), todos: [] }));
  const task = { id: "a", text: "one", done: false };
  assert.throws(() => localBackup({ notes: "", todos: [task, task] }));
  const raw = localBackup({
    notes: "n",
    todos: [{ ...task, extra: "hidden" }],
  });
  assert.doesNotMatch(raw, /hidden/);
});

test("local backup excludes campus and settings data, restores additively and skips duplicates", () => {
  const current = {
    notes: "current",
    todos: [{ id: "1", text: "task", done: true }],
  };
  const old = {
    notes: "old",
    todos: [
      { ...current.todos[0], done: false },
      { id: "2", text: "extra", done: false, due_at: null },
    ],
    campus_consent: true,
    bookmarks: ["private"],
  };
  const raw = localBackup(old);
  assert.doesNotMatch(raw, /campus_consent|private/);
  const backup = { ...JSON.parse(raw), campus_consent: true };
  const result = mergeBackup(backup, current);
  assert.deepEqual(result, {
    notes: "current\n\nold",
    todos: [current.todos[0], { id: "2", text: "extra", done: false }],
  });
  assert.deepEqual(mergeBackup(backup, result), result);
  for (const todos of [
    [null],
    [{ id: "3", text: "X", done: false, due_at: {} }],
    Array(2001).fill({}),
  ]) {
    assert.throws(() => mergeBackup({ ...backup, todos }, current));
  }
  assert.deepEqual(current, {
    notes: "current",
    todos: [{ id: "1", text: "task", done: true }],
  });
});
