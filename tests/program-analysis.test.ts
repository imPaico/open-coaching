import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeProgram,
  comparePrograms,
  comparisonOptions,
} from "../src/program-analysis.ts";
import {
  newProgram,
  newWeek,
  newSession,
  newRow,
  copyWeek,
} from "../src/programs.ts";
import type { ProgramRow } from "../src/model.ts";

function row(
  name: string,
  sets: number | null,
  exercise = "Variante",
): ProgramRow {
  return {
    ...newRow(),
    classification_id: name ? "classification:" + name.toLowerCase() : null,
    classification_name: name,
    exercise_name: exercise,
    sets,
  };
}
function block(...weeks: ProgramRow[][]) {
  return {
    ...newProgram("Blocco", null, "cliente"),
    start_date: "2026-11-02",
    weeks: weeks.map((rows, i) => ({
      ...newWeek("Settimana " + (i + 1)),
      sessions: [{ ...newSession("Giorno A"), day_index: 0, rows }],
    })),
  };
}

test("una sola classificazione per riga, anche per varianti, ruoli e note facoltative", () => {
  const a = row("Squat", 1, "Low Bar");
  const b = {
    ...row("Squat", 4, "Low Bar"),
    role_tag: { name: "primary", id: "a", number: 1 },
  };
  const c = { ...row("Squat", 3, "High Bar"), notes: "Facoltativo" };
  const p = block(
    [row("Dorso", 3), row("Stacco", 4), row("Panca", 2), a, b, c],
    [],
  );
  p.weeks[0].sessions.unshift({
    ...newSession(),
    day_index: 4,
    rows: [row("Squat", 4, "Paused")],
  });
  const result = analyzeProgram(p);
  assert.deepEqual(
    result.classes.map((v) => v.name),
    ["Squat", "Panca", "Stacco", "Dorso"],
  );
  const squat = result.classes[0];
  assert.deepEqual(squat.weeks, [12, 0]);
  assert.equal(squat.average, 6);
  assert.equal(squat.rows.length, 4);
  assert.equal(squat.rows[0].rowId, a.id);
  assert.equal(squat.rows[0].day, "Lunedì – 02/11/2026");
  assert.deepEqual(result.totals, { total: 21, average: 10.5, weeks: [21, 0] });
});

test("campi mancanti, righe vuote e sessioni storiche", () => {
  const p = block([
    newRow(),
    row("", null),
    row("", 2),
    { ...newRow(), notes: "istruzioni" },
    row("Petto", null),
  ]);
  p.start_date = "";
  const result = analyzeProgram(p);
  assert.deepEqual(
    result.incomplete.map((r) => r.number),
    [2, 4, 5],
  );
  assert.equal(result.classes[1].name, "Senza classificazione");
  assert.equal(result.classes[1].rows[0].day, "Giorno A");
  assert.equal(result.totals.total, 2);
  assert.equal(result.classes[0].total, 0);
});

test("snapshot storici aggregati per ID anche dopo rinomina e duplicazione", () => {
  const original = { ...row("Spinta", 3), classification_color: "#112233" };
  const p = block([
    original,
    { ...original, id: "altro", classification_name: "Push" },
    { ...original, id: "terzo", classification_id: "custom" },
  ]);
  p.weeks.push(copyWeek(p.weeks[0]));
  const before = structuredClone(p);
  const result = analyzeProgram(p);
  assert.equal(result.classes.length, 2);
  assert.equal(result.classes[0].color, "#112233");
  assert.equal(result.classes[0].name, "Spinta");
  assert.deepEqual(result.classes[0].weeks, [6, 6]);
  assert.deepEqual(result.totals.weeks, [9, 9]);
  assert.deepEqual(p, before);
});

test("medie senza arrotondamento, classi assenti e durate diverse", () => {
  const current = analyzeProgram(
    block([row("Panca", 7), row("Dorso", 3)], [], []),
  );
  const base = analyzeProgram(block([row("Panca", 5), row("Squat", 4)], []));
  const { classes, totals } = comparePrograms(current, base);
  assert.equal(classes[0].variation, -1);
  assert.equal(classes[1].variation, (7 / 3 - 2.5) / 2.5);
  assert.equal(classes[2].variation, null);
  assert.deepEqual(classes[1].weeks[0], {
    current: 7,
    reference: 5,
    difference: 2,
  });
  assert.deepEqual(classes[0].weeks[2], {
    current: 0,
    reference: null,
    difference: null,
  });
  assert.equal(totals.current, 10 / 3);
  assert.equal(totals.reference, 4.5);
  assert.equal(comparePrograms(base, current).totals.weeks[2].current, null);
});
test("riferimento precedente per data e isolamento per cliente", () => {
  const current = block([]);
  const prior = { ...block([]), start_date: "2026-10-12", folder_id: "folder" };
  const legacy = {
    ...block([]),
    start_date: null,
    updated_at: "2026-10-30T10:00:00Z",
  };
  const future = { ...block([]), start_date: "2026-12-07" };
  const input = [
    current,
    prior,
    legacy,
    future,
    { ...block([]), client_id: "altro" },
  ];
  assert.deepEqual(comparisonOptions(input, current), {
    options: [future, legacy, prior],
    previous: prior,
  });
  assert.equal(comparisonOptions(input, prior).previous, undefined);
  assert.deepEqual(
    comparisonOptions(input, { ...current, client_id: null }).options,
    [],
  );
});
