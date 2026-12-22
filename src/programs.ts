import { classificationColor } from "./classifications.ts";
import { currentMonday } from "./program-calendar.ts";
import type {
  Classification,
  Exercise,
  Folder,
  Program,
  ProgramRow,
  ProgramSession,
  ProgramWeek,
} from "./model.ts";
export const columns = [
  "classification_name",
  "exercise_name",
  "sets",
  "reps",
  "intensity",
  "notes",
] as const;
export const columnLabels = [
  "Classificazione",
  "Esercizio",
  "Sets",
  "Reps",
  "Intensità",
  "Note",
];
export const newRow = (): ProgramRow => ({
  id: crypto.randomUUID(),
  exercise_id: null,
  exercise_name: "",
  classification_id: null,
  classification_name: "",
  classification_group: null,
  sets: null,
  reps: null,
  intensity: "",
  notes: "",
});
export const newSession = (name = "Sessione 1"): ProgramSession => ({
  id: crypto.randomUUID(),
  name,
  rows: [newRow()],
});
export const newWeek = (
  name = "Settimana 1",
  calendar = false,
): ProgramWeek => ({
  id: crypto.randomUUID(),
  name,
  sessions: calendar ? [] : [newSession()],
});
export const newProgram = (
  name: string,
  folder_id: string | null,
  client_id?: string,
): Program => ({
  start_date: currentMonday(),
  client_id,
  id: crypto.randomUUID(),
  name,
  folder_id,
  updated_at: new Date().toISOString(),
  weeks: [newWeek("Settimana 1", true)],
});
function copyRowIds(sessions: ProgramSession[]) {
  return new Map(
    sessions.flatMap((s) =>
      s.rows.map((r) => [r.id, crypto.randomUUID()] as const),
    ),
  );
}

function cloneSession(
  session: ProgramSession,
  ids: ReadonlyMap<string, string>,
  external: (id: string) => string | null,
): ProgramSession {
  return {
    ...session,
    id: crypto.randomUUID(),
    rows: session.rows.map(({ execution, ...row }) => {
      const copy = { ...row, id: ids.get(row.id)! };
      const source = row.calculation?.reference_row_id;
      if (row.calculation) copy.calculation = { ...row.calculation };
      if (source)
        copy.calculation!.reference_row_id =
          ids.get(source) ?? external(source);
      return copy;
    }),
  };
}
export function copySession(session: ProgramSession) {
  return cloneSession(session, copyRowIds([session]), (id) => id);
}

function correspondingRow(source: ProgramRow, day: ProgramSession) {
  const name = source.exercise_name.trim().toLowerCase();
  const matches = day.rows.filter((row) =>
    source.exercise_id && row.exercise_id
      ? row.exercise_id === source.exercise_id
      : name && row.exercise_name.trim().toLowerCase() === name,
  );
  if (matches.length === 1) return matches[0].id;
  const exact = matches.filter(
    (row) =>
      row.classification_id === source.classification_id &&
      row.role_tag?.id === source.role_tag?.id,
  );
  return exact.length === 1 ? exact[0].id : null;
}

export function copyWeek(
  week: ProgramWeek,
  weeks: ProgramWeek[] = [week],
): ProgramWeek {
  const ids = copyRowIds(week.sessions);
  const index = weeks.findIndex((w) => w.id === week.id);
  const sources = new Map<
    string,
    { row: ProgramRow; weekIndex: number; day: ProgramSession["day_index"] }
  >();
  weeks.forEach((w, weekIndex) => {
    if (weekIndex === index) return;
    for (const session of w.sessions)
      for (const row of session.rows)
        sources.set(row.id, { row, weekIndex, day: session.day_index });
  });
  const external = (id: string) => {
    const source = sources.get(id);
    if (!source) return null;
    // Later weeks already advance by one when the copy is inserted.
    if (source.weekIndex > index) return id;
    if (source.day == null) return null;
    const day = weeks[source.weekIndex + 1]?.sessions.find(
      (s) => s.day_index === source.day,
    );
    return day ? correspondingRow(source.row, day) : null;
  };
  return {
    ...week,
    id: crypto.randomUUID(),
    sessions: week.sessions.map((s) => cloneSession(s, ids, external)),
  };
}
export type SessionDropTarget = { day: number } | { beforeId: string | null };
export function moveProgramSession(
  week: ProgramWeek,
  id: string,
  target: SessionDropTarget,
): ProgramWeek {
  const source = week.sessions.find((session) => session.id === id);
  if (!source) return week;
  if ("day" in target) {
    if (
      source.day_index == null ||
      !Number.isInteger(target.day) ||
      target.day < 0 ||
      target.day > 6 ||
      target.day === source.day_index
    )
      return week;
    return {
      ...week,
      sessions: week.sessions
        .map((session) =>
          session.id === id
            ? { ...session, day_index: target.day }
            : session.day_index === target.day
              ? { ...session, day_index: source.day_index }
              : session,
        )
        .sort((a, b) => a.day_index! - b.day_index!),
    };
  }
  if (
    source.day_index != null ||
    target.beforeId === id ||
    (target.beforeId !== null &&
      !week.sessions.some((s) => s.id === target.beforeId))
  )
    return week;
  const sessions = week.sessions.filter((session) => session.id !== id);
  sessions.splice(
    target.beforeId === null
      ? sessions.length
      : sessions.findIndex((s) => s.id === target.beforeId),
    0,
    source,
  );
  return sessions.every((s, index) => s === week.sessions[index])
    ? week
    : { ...week, sessions };
}
export function copyProgram(program: Program): Program {
  const ids = copyRowIds(program.weeks.flatMap((w) => w.sessions));
  return {
    ...program,
    ...(program.start_date ? { start_date: currentMonday() } : {}),
    id: crypto.randomUUID(),
    name: `${program.name} (copia)`.slice(0, 150),
    weeks: program.weeks.map((w) => ({
      ...w,
      id: crypto.randomUUID(),
      sessions: w.sessions.map((s) => cloneSession(s, ids, () => null)),
    })),
  };
}
export function reordered<T>(items: T[], index: number, offset: number): T[] {
  const next = [...items],
    target = index + offset;
  if (
    index < 0 ||
    index >= items.length ||
    target < 0 ||
    target >= items.length
  )
    return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
export type RowLocation = { sessionId: string; rowId: string };
export type RowDropTarget = { sessionId: string; beforeRowId: string | null };

export function withoutLoadReference(row: ProgramRow): ProgramRow {
  if (
    !row.calculation ||
    !(
      "reference_row_id" in row.calculation ||
      "reference_maximum_id" in row.calculation
    )
  )
    return row;
  const {
    reference_row_id: _,
    reference_maximum_id: _maximum,
    ...calculation
  } = row.calculation;
  return { ...row, calculation };
}
export function updateProgramRow(
  program: Program,
  weekId: string,
  rowId: string,
  update: (row: ProgramRow) => ProgramRow,
): Program {
  const weeks = program.weeks.map((week) => {
    if (week.id !== weekId) return week;
    const sessions = week.sessions.map((session) => {
      const index = session.rows.findIndex((row) => row.id === rowId);
      if (index < 0) return session;
      const rows = session.rows.slice();
      rows[index] = update(rows[index]);
      return { ...session, rows };
    });
    return { ...week, sessions };
  });
  return { ...program, weeks };
}

export function reconcileProgramReferences(program: Program) {
  const ids = new Set(
    program.weeks.flatMap((w) =>
      w.sessions.flatMap((s) => s.rows.map((row) => row.id)),
    ),
  );
  let changed = false;
  const weeks = program.weeks.map((week) => {
    let updated = false;
    const sessions = week.sessions.map((session) => {
      if (
        !session.rows.some(
          (r) =>
            r.calculation?.reference_row_id &&
            !ids.has(r.calculation.reference_row_id),
        )
      )
        return session;
      changed = updated = true;
      return { ...session, rows: reconcileLoadReferences(session.rows, ids) };
    });
    return updated ? { ...week, sessions } : week;
  });
  return changed ? { ...program, weeks } : program;
}
export function reconcileLoadReferences(
  rows: ProgramRow[],
  ids = new Set(rows.map((row) => row.id)),
): ProgramRow[] {
  return rows.map((row) =>
    row.calculation?.reference_row_id &&
    !ids.has(row.calculation.reference_row_id)
      ? { ...row, calculation: { ...row.calculation, reference_row_id: null } }
      : row,
  );
}

export function moveProgramWeek(
  weeks: ProgramWeek[],
  id: string,
  beforeId: string | null,
): ProgramWeek[] {
  const source = weeks.find((week) => week.id === id);
  if (
    !source ||
    beforeId === id ||
    (beforeId !== null && !weeks.some((week) => week.id === beforeId))
  )
    return weeks;
  const next = weeks.filter((week) => week.id !== id);
  next.splice(
    beforeId === null
      ? next.length
      : next.findIndex((week) => week.id === beforeId),
    0,
    source,
  );
  return next.every((week, index) => week === weeks[index]) ? weeks : next;
}

export function moveProgramRow(
  week: ProgramWeek,
  source: RowLocation,
  target: RowDropTarget,
): ProgramWeek {
  const origin = week.sessions.find((s) => s.id === source.sessionId);
  const destination = week.sessions.find((s) => s.id === target.sessionId);
  const row = origin?.rows.find((r) => r.id === source.rowId);
  if (!origin || !destination || !row) return week;
  if (
    target.beforeRowId !== null &&
    !destination.rows.some((r) => r.id === target.beforeRowId)
  )
    return week;
  if (origin === destination && target.beforeRowId === row.id) return week;
  const remaining = destination.rows.filter((r) => r.id !== row.id);
  const index =
    target.beforeRowId === null
      ? remaining.length
      : remaining.findIndex((r) => r.id === target.beforeRowId);
  const rows = [...remaining.slice(0, index), row, ...remaining.slice(index)];
  if (origin === destination && rows.every((r, i) => r === origin.rows[i]))
    return week;
  return {
    ...week,
    sessions: week.sessions.map((s) =>
      s === destination
        ? { ...s, rows }
        : s === origin
          ? {
              ...s,
              rows: s.rows.filter((r) => r.id !== row.id),
            }
          : s,
    ),
  };
}

export function descendants(folders: Folder[], id: string): Set<string> {
  const found = new Set([id]);
  const children = new Map<string, string[]>();
  for (const folder of folders)
    if (folder.parent_id)
      children.set(folder.parent_id, [
        ...(children.get(folder.parent_id) ?? []),
        folder.id,
      ]);
  const pending = [id];
  while (pending.length)
    for (const child of children.get(pending.pop()!) ?? [])
      if (!found.has(child)) {
        found.add(child);
        pending.push(child);
      }
  return found;
}
export function validateFolders(folders: Folder[]): void {
  const known = new Map(folders.map((folder) => [folder.id, folder]));
  if (known.size !== folders.length) throw new Error("Cartelle duplicate.");
  const done = new Set<string>();
  for (const folder of folders) {
    const path = new Set<string>();
    let current: Folder | undefined = folder;
    while (current && !done.has(current.id)) {
      if (path.has(current.id))
        throw new Error("Una cartella non può contenere se stessa.");
      path.add(current.id);
      if (current.parent_id && !known.has(current.parent_id))
        throw new Error("Cartella di destinazione non disponibile.");
      current = current.parent_id ? known.get(current.parent_id) : undefined;
    }
    for (const id of path) done.add(id);
  }
}
export function encodeCells(cells: string[][]): string {
  return cells
    .map((row) =>
      row
        .map((value) =>
          /[\t\r\n"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value,
        )
        .join("\t"),
    )
    .join("\n");
}
export function parseCells(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    value = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else value += char;
    } else if (char === "\t" || char === "\n" || char === "\r") {
      row.push(value);
      value = "";
      closed = false;
      if (char !== "\t") {
        rows.push(row);
        row = [];
        if (char === "\r" && text[i + 1] === "\n") i++;
      }
    } else if (char === '"' && !value && !closed) quoted = true;
    else {
      if (closed)
        throw new Error("Il testo incollato non è una tabella valida.");
      value += char;
    }
  }
  if (quoted)
    throw new Error("Il testo incollato contiene virgolette non chiuse.");
  if (value || row.length || !rows.length || closed) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}
export const cellText = (row: ProgramRow, column: number): string =>
  String(row[columns[column]] ?? "");
export function positiveInteger(value: string): number | null {
  if (!value.trim()) return null;
  if (
    !/^[0-9]+$/.test(value.trim()) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) < 1
  )
    throw new Error("Sets e Reps devono essere numeri interi positivi.");
  return Number(value);
}
export function classifyRow(
  row: ProgramRow,
  classification: Classification | null,
  exercises: Exercise[],
): ProgramRow {
  const changed = row.classification_id !== (classification?.id ?? null);
  const compatible =
    row.exercise_id &&
    exercises.some(
      (e) =>
        e.id === row.exercise_id && e.classification_id === classification?.id,
    );
  return {
    ...row,
    ...(changed && row.calculation
      ? { calculation: { ...row.calculation, maximum_id: undefined } }
      : {}),
    classification_id: classification?.id ?? null,
    classification_name: classification?.name ?? "",
    classification_group: classification?.group ?? null,
    classification_color: classification
      ? (classification.color ?? classificationColor(classification.id))
      : null,
    classification_group_name: classification
      ? (classification.group_name ?? classification.group)
      : null,
    role_tag: classification ? (row.role_tag ?? null) : null,
    ...(changed && classification && !compatible
      ? {
          exercise_id: null,
          exercise_name: "",
          ...(row.calculation
            ? {
                calculation: {
                  ...row.calculation,
                  maximum_id: undefined,
                  exercise_id: null,
                },
              }
            : {}),
        }
      : {}),
  };
}
export function pasteCells(
  rows: ProgramRow[],
  startRow: number,
  startColumn: number,
  text: string,
  classifications: Classification[] = [],
  exercises: Exercise[] = [],
): ProgramRow[] {
  const cells = parseCells(text);
  if (
    startRow < 0 ||
    startColumn < 0 ||
    cells.some((row) => row.length + startColumn > columns.length)
  )
    throw new Error(
      "Il blocco supera le sei colonne della sessione. Nessuna cella è stata modificata.",
    );
  const next = rows.map((row) => ({ ...row }));
  while (next.length < startRow + cells.length) next.push(newRow());
  cells.forEach((values, y) =>
    values.forEach((value, x) => {
      const key = columns[startColumn + x];
      const max =
        key === "exercise_name"
          ? 150
          : key === "classification_name"
            ? 100
            : 5000;
      if (value.length > max)
        throw new Error(
          `Testo troppo lungo nella colonna ${columnLabels[startColumn + x]} (massimo ${max} caratteri).`,
        );
      const row = next[startRow + y];
      if (key === "classification_name") {
        const classification = classifications.find(
          (c) =>
            c.active &&
            c.name.toLocaleLowerCase("it") ===
              value.trim().toLocaleLowerCase("it"),
        );
        if (value.trim() && !classification)
          throw new Error(
            "Classificazione non disponibile. Nessuna cella è stata modificata.",
          );
        next[startRow + y] = classifyRow(
          row,
          classification ?? null,
          exercises,
        );
      } else if (key === "sets" || key === "reps")
        row[key] = positiveInteger(value);
      else {
        row[key] = value;
        if (key === "intensity") next[startRow + y] = withoutLoadReference(row);
        if (key === "exercise_name") {
          row.exercise_id = null;
          if (row.calculation)
            row.calculation = {
              ...row.calculation,
              maximum_id: undefined,
              exercise_id: null,
            };
        }
      }
    }),
  );
  return next;
}

export type CellRange = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};
export function fillCells(
  rows: ProgramRow[],
  range: CellRange,
  direction: "down" | "right",
  classifications: Classification[] = [],
  exercises: Exercise[] = [],
): ProgramRow[] {
  const { top, bottom, left, right } = range;
  if (
    top < 0 ||
    bottom >= rows.length ||
    left < 0 ||
    right >= columns.length ||
    top > bottom ||
    left > right
  )
    return rows;
  const single = top === bottom && left === right;
  const sourceRow = single && direction === "down" ? top - 1 : top;
  const sourceCol = single && direction === "right" ? left - 1 : left;
  if (sourceRow < 0 || sourceCol < 0) return rows;
  if (direction === "down") {
    const source = rows[sourceRow];
    const next = rows.map((row) => ({ ...row }));
    for (let i = top; i <= bottom; i++) {
      if (left === 0)
        next[i] = classifyRow(
          next[i],
          source.classification_id
            ? {
                id: source.classification_id,
                name: source.classification_name,
                group: source.classification_group!,
                color: source.classification_color ?? undefined,
                group_name: source.classification_group_name ?? undefined,
                active: true,
              }
            : null,
          exercises,
        );
      if (left === 0)
        next[i].role_tag = source.role_tag ? { ...source.role_tag } : null;
      for (let c = Math.max(1, left); c <= right; c++) {
        const key = columns[c];
        if (key === "sets" || key === "reps") next[i][key] = source[key];
        else next[i][key] = String(source[key] ?? "");
      }
      if (left <= 4 && right >= 4 && i !== sourceRow)
        next[i] = withoutLoadReference(next[i]);
      if (left <= 1 && right >= 1) {
        next[i].exercise_id = source.exercise_id;
        if (next[i].calculation || source.calculation?.exercise_id)
          next[i].calculation = {
            ...next[i].calculation,
            maximum_id:
              i === sourceRow ? source.calculation?.maximum_id : undefined,
            exercise_id: source.calculation?.exercise_id ?? null,
          };
      }
    }
    return next;
  }
  const values = rows
    .slice(top, bottom + 1)
    .map((row) =>
      columns
        .slice(left, right + 1)
        .map((key) => String(row[columns[sourceCol]] ?? "")),
    );
  const next = pasteCells(
    rows,
    top,
    left,
    encodeCells(values),
    classifications,
    exercises,
  );
  // The source exercise is unchanged when filling into other columns.
  if (direction === "right" && left === 1)
    for (let i = top; i <= bottom; i++) {
      next[i].exercise_id = rows[i].exercise_id;
      if (rows[i].calculation)
        next[i].calculation = {
          ...next[i].calculation,
          maximum_id: rows[i].calculation?.maximum_id,
          exercise_id: rows[i].calculation?.exercise_id ?? null,
        };
    }
  return next;
}
