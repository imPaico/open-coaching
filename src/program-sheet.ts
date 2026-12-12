import { orderedSessions, dayLabel } from "./program-calendar.ts";
import { exerciseReference, loadStep } from "./intensity.ts";
import type { Program, ProgramRow } from "./model.ts";

const filledRow = (row: ProgramRow) =>
  [row.exercise_name, row.classification_name, row.intensity, row.notes].some(
    (text) => text.trim(),
  ) ||
  row.sets !== null ||
  row.reps !== null ||
  Boolean(row.role_tag);

export function exportRows(program: Program) {
  return program.weeks.flatMap((week, wi) =>
    orderedSessions(week).flatMap((session) => {
      const context = `${week.name} · ${sessionLabel(program, wi, session)}`;
      return session.rows.filter(filledRow).map((row) => ({ row, context }));
    }),
  );
}

function sessionLabel(
  program: Program,
  wi: number,
  session: Program["weeks"][number]["sessions"][number],
) {
  return program.start_date
    ? `${dayLabel(program.start_date, wi, session.day_index!)} · ${session.name}`
    : session.name;
}

export function prescriptionText(row: ProgramRow, count: number) {
  return [
    row.classification_name,
    row.role_tag ? `${row.role_tag.number} · ${row.role_tag.name}` : "",
    `Sets: ${count}\nReps: ${row.reps ?? ""}\nIntensità: ${row.intensity}\nNote: ${row.notes}`,
  ]
    .filter(Boolean)
    .join("\n");
}

// Wrapped text in the merged prescription must fit across its component rows.
export function textHeight(text: string, characters: number) {
  return Math.max(
    42,
    text
      .split("\n")
      .reduce(
        (n, line) => n + Math.max(1, Math.ceil(line.length / characters)),
        0,
      ) *
      20 +
      12,
  );
}

export function prepareProgramSheets(
  program: Program,
  counts: Record<string, number>,
) {
  // History is reserved by Excel. _Calcoli belongs to our hidden worksheet.
  const names = new Set(["_calcoli", "history"]);
  const references = new Map<string, number>();
  const technical: {
    row: ProgramRow;
    maximum: number | undefined;
    step: number;
  }[] = [];
  const weeks = program.weeks.map((week, wi) => {
    const base =
      week.name
        .replace(/[\[\]:*?/\\]/g, " ")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/^[\s']+|[\s']+$/g, "") || `Settimana ${wi + 1}`;
    let title = base.slice(0, 31).replace(/[\uD800-\uDBFF]$|'+$/g, ""),
      suffix = 2;
    while (names.has(title.toLowerCase())) {
      const tail = ` (${suffix++})`;
      title =
        base.slice(0, 31 - tail.length).replace(/[\uD800-\uDBFF]$/, "") + tail;
    }
    names.add(title.toLowerCase());
    const blocks: {
      row: ProgramRow;
      start: number;
      count: number;
      detailRows: number;
    }[] = [];
    const sessions: { name: string; start: number }[] = [];
    let cursor = 0,
      columns = 4;
    for (const session of orderedSessions(week)) {
      sessions.push({
        name: sessionLabel(program, wi, session),
        start: cursor,
      });
      cursor += 2;
      for (const row of session.rows) {
        // Keep a stable technical cell even for rows without a visible block.
        references.set(row.id, technical.length);
        const exercise = exerciseReference(row);
        technical.push({
          row,
          maximum: program.calculation?.maxima.find(
            (m) => m.exercise_id === exercise,
          )?.kg,
          step: loadStep(row, program.calculation),
        });
        if (!filledRow(row)) continue;
        const count = row.sets ?? counts[row.id];
        if (!Number.isInteger(count) || count < 1 || count > 100)
          throw new Error(
            `Indica un numero di serie da 1 a 100 per ${row.exercise_name || "l’esercizio senza nome"}.`,
          );
        const detailRows = Math.max(
          4,
          Math.ceil(textHeight(prescriptionText(row, count), 50) / 540),
        );
        blocks.push({ row, start: cursor, count, detailRows });
        columns = Math.max(columns, 3 + count);
        cursor += detailRows + 3;
      }
      cursor++;
    }
    return {
      title,
      blocks,
      sessions,
      columns,
    };
  });
  return { weeks, technical, references };
}
