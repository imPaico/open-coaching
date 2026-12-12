import type { Program } from "./model.ts";

export type HistoryContext = { weekId: string; field?: string };
type Entry = { before: Program; after: Program; context: HistoryContext };
export type ProgramHistory = {
  past: Entry[];
  future: Entry[];
  group?: { key: string; time: number };
};
export const newHistory = (): ProgramHistory => ({ past: [], future: [] });

export function recordHistory(
  history: ProgramHistory,
  before: Program,
  after: Program,
  context: HistoryContext,
  key?: string,
  now = Date.now(),
  composing = false,
): boolean {
  if (before === after || JSON.stringify(before) === JSON.stringify(after))
    return false;
  const previous = history.past.at(-1);
  if (
    previous &&
    key &&
    history.group?.key === key &&
    (composing || now - history.group.time < 1000)
  ) {
    previous.after = after;
  } else {
    history.past.push({ before, after, context });
    if (history.past.length > 100) history.past.shift();
  }
  history.future = [];
  history.group = key ? { key, time: now } : undefined;
  return true;
}

export function stepHistory(
  history: ProgramHistory,
  direction: "undo" | "redo",
) {
  history.group = undefined;
  const entry = (direction === "undo" ? history.past : history.future).pop();
  if (!entry) return null;
  (direction === "undo" ? history.future : history.past).push(entry);
  return {
    program: direction === "undo" ? entry.before : entry.after,
    context: entry.context,
  };
}
