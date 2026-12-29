import type { Preferences } from "./types";
import { tr } from "./i18n.ts";

type LocalData = Pick<Preferences, "notes" | "todos">;

export function localBackup({ notes, todos }: LocalData) {
  const format = "gesus-notes-v1";
  const clean = mergeBackup({ format, notes, todos }, { notes: "", todos: [] });
  if (clean.todos.length !== todos.length)
    throw Error(
      tr(
        "存在重复的待办编号，无法完整备份。",
        "Duplicate task IDs prevent a complete backup.",
      ),
    );
  return JSON.stringify({ format, ...clean });
}

// Whitelist only the local fields. A backup must never patch preferences or
// replace edits made since the backup (including an updated completion state).
export function mergeBackup(input: unknown, current: LocalData): LocalData {
  const invalid = () =>
    Error(tr("无法识别此便签备份。", "Invalid notes backup."));
  const file = input as Record<string, unknown>;
  if (
    !file ||
    file.format !== "gesus-notes-v1" ||
    typeof file.notes !== "string" ||
    !Array.isArray(file.todos) ||
    file.todos.length > 2000
  )
    throw invalid();
  const notes =
    !file.notes ||
    current.notes === file.notes ||
    current.notes.endsWith("\n\n" + file.notes)
      ? current.notes
      : [current.notes, file.notes].filter(Boolean).join("\n\n");
  const ids = new Set(current.todos.map((t) => t.id));
  const todos = [...current.todos];
  for (const row of file.todos) {
    if (
      !row ||
      typeof row.id !== "string" ||
      !row.id ||
      row.id.length > 128 ||
      typeof row.text !== "string" ||
      !row.text.trim() ||
      typeof row.done !== "boolean" ||
      (row.due_at != null &&
        (typeof row.due_at !== "string" ||
          !Number.isFinite(Date.parse(row.due_at))))
    )
      throw invalid();
    if (ids.has(row.id)) continue;
    ids.add(row.id);
    todos.push({
      id: row.id,
      text: row.text,
      done: row.done,
      ...(row.due_at ? { due_at: row.due_at } : {}),
    });
  }
  // The local bridge caps each request (including its envelope) at 1 MiB.
  if (
    todos.length > 2000 ||
    new Blob([JSON.stringify({ notes, todos })]).size > 1_000_000
  )
    throw Error(
      tr("合并后内容过大。", "Combined notes and tasks are too large."),
    );
  return { notes, todos };
}
