import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newProgram as emptyProgram,
  copyProgram,
  descendants,
  validateFolders,
  reordered,
  moveProgramRow,
  moveProgramWeek,
  newWeek,
  encodeCells,
  parseCells,
  pasteCells,
  fillCells,
  newRow,
} from "../src/programs.ts";
import {
  newHistory,
  recordHistory,
  stepHistory,
} from "../src/program-history.ts";
// Existing grid/history cases use a populated legacy program; calendar creation has separate coverage.
const newProgram = (name: string, folder: string | null) => ({
  ...emptyProgram(name, folder),
  start_date: undefined,
  weeks: [newWeek()],
});
const folders = [
  { id: "a", name: "A", parent_id: null, updated_at: "" },
  { id: "b", name: "B", parent_id: "a", updated_at: "" },
  { id: "c", name: "C", parent_id: "b", updated_at: "" },
];
test("cartelle: discendenti, destinazioni mancanti e cicli", () => {
  assert.deepEqual([...descendants(folders, "a")], ["a", "b", "c"]);
  assert.doesNotThrow(() => validateFolders(folders));
  assert.throws(() =>
    validateFolders([{ ...folders[0], parent_id: "c" }, ...folders.slice(1)]),
  );
  assert.throws(() =>
    validateFolders([{ ...folders[0], parent_id: "missing" }]),
  );
  assert.throws(() => validateFolders([folders[0], folders[0]]));
});
test("copie indipendenti con nuovi ID, ordine stabile ai bordi", () => {
  const original = newProgram("Forza", "a");
  original.weeks[0].sessions[0].rows[0].exercise_id = "squat";
  const copy = copyProgram(original);
  assert.notEqual(copy.id, original.id);
  assert.notEqual(copy.weeks[0].id, original.weeks[0].id);
  assert.notEqual(
    copy.weeks[0].sessions[0].id,
    original.weeks[0].sessions[0].id,
  );
  assert.notEqual(
    copy.weeks[0].sessions[0].rows[0].id,
    original.weeks[0].sessions[0].rows[0].id,
  );
  assert.equal(copy.weeks[0].sessions[0].rows[0].exercise_id, "squat");
  copy.weeks[0].sessions[0].rows[0].intensity = "4x6";
  assert.equal(original.weeks[0].sessions[0].rows[0].intensity, "");
  assert.deepEqual(reordered(["a", "b", "c"], 1, -1), ["b", "a", "c"]);
  assert.deepEqual(reordered(["a", "b"], 0, -1), ["a", "b"]);
});
test("TSV: multilinea, virgolette, CRLF, celle vuote e round trip", () => {
  const data = [
    ["Squat", "3x5\n2x3", "7–8", '"lento"\tpausa'],
    ["", "", "", ""],
  ];
  assert.deepEqual(parseCells(encodeCells(data)), data);
  assert.deepEqual(parseCells("A\tB\r\nC\tD\r\n"), [
    ["A", "B"],
    ["C", "D"],
  ]);
  assert.throws(() => parseCells('"unfinished'));
  assert.throws(() => parseCells('"closed"broken'));
});
test("incolla atomico, nuove righe e riferimento al catalogo rimosso solo sul nome", () => {
  const rows = newProgram("A", null).weeks[0].sessions[0].rows;
  rows[0].exercise_id = "squat";
  const next = pasteCells(rows, 0, 2, "4\t6\t75%\tpausa\n3\t8\t70%\t");
  assert.equal(next.length, 2);
  assert.equal(next[0].exercise_id, "squat");
  assert.equal(next[1].intensity, "70%");
  assert.equal(rows[0].intensity, "");
  assert.throws(() => pasteCells(rows, 0, 4, "a\tb\tc"));
  assert.throws(() => pasteCells(rows, 0, 1, "a".repeat(151)));
  assert.equal(rows.length, 1);
  assert.equal(pasteCells(rows, 0, 1, "Free text")[0].exercise_id, null);
});

test("spostamento righe: inserimento vicino e lontano senza scambiare le altre righe", () => {
  const week = newProgram("Forza", null).weeks[0];
  const session = week.sessions[0];
  session.rows = ["A", "B", "C", "D"].map((id) => ({
    ...session.rows[0],
    id,
    exercise_name: id,
  }));
  const before = structuredClone(week);
  const source = { sessionId: session.id, rowId: "A" };
  const move = (rowId: string, beforeRowId: string | null) =>
    moveProgramRow(
      week,
      { ...source, rowId },
      { sessionId: session.id, beforeRowId },
    ).sessions[0].rows.map((row) => row.id);
  assert.deepEqual(move("A", "D"), ["B", "C", "A", "D"]);
  assert.deepEqual(move("D", "A"), ["D", "A", "B", "C"]);
  assert.deepEqual(move("B", "A"), ["B", "A", "C", "D"]);
  assert.deepEqual(move("B", "D"), ["A", "C", "B", "D"]);
  assert.deepEqual(move("A", null), ["B", "C", "D", "A"]);
  assert.deepEqual(week, before);
});

test("spostamento fra sessioni: ID, catalogo e contenuti preservati, origine vuota conservata", () => {
  const week = newProgram("Forza", null).weeks[0];
  const session = week.sessions[0];
  const row = session.rows[0];
  Object.assign(row, {
    exercise_id: "catalog-id",
    exercise_name: "Squat",
    intensity: "3x5\n2x3",
    sets: 4,
    reps: 6,
    notes: "Pausa\n2 secondi",
  });
  week.sessions.push({ id: "target", name: "Sessione B", rows: [] });
  const before = structuredClone(week);
  const moved = moveProgramRow(
    week,
    { sessionId: session.id, rowId: row.id },
    { sessionId: "target", beforeRowId: null },
  );
  assert.equal(moved.sessions.length, 2);
  assert.deepEqual(moved.sessions[0].rows, []);
  assert.equal(moved.sessions[1].rows[0], row);
  assert.equal(moved.sessions.flatMap((s) => s.rows).length, 1);
  assert.deepEqual(week, before);
  const destinationRow = { ...row, id: "existing" };
  week.sessions[1].rows.push(destinationRow);
  assert.deepEqual(
    moveProgramRow(
      week,
      { sessionId: session.id, rowId: row.id },
      { sessionId: "target", beforeRowId: "existing" },
    ).sessions[1].rows,
    [row, destinationRow],
  );
});

test("spostamento invariato o non valido: restituisce la settimana senza modifiche", () => {
  const week = newProgram("Forza", null).weeks[0];
  const session = week.sessions[0];
  const source = { sessionId: session.id, rowId: session.rows[0].id };
  for (const beforeRowId of [null, source.rowId, "missing"]) {
    assert.equal(
      moveProgramRow(week, source, { sessionId: session.id, beforeRowId }),
      week,
    );
  }
  assert.equal(
    moveProgramRow(week, source, { sessionId: "missing", beforeRowId: null }),
    week,
  );
  assert.equal(
    moveProgramRow(
      week,
      { ...source, rowId: "missing" },
      { sessionId: session.id, beforeRowId: null },
    ),
    week,
  );
  assert.equal(
    moveProgramRow(
      week,
      { ...source, sessionId: "missing" },
      { sessionId: session.id, beforeRowId: null },
    ),
    week,
  );
});

test("cronologia: raggruppamento, pausa, composizione, redo e operazioni senza effetto", () => {
  const p = newProgram("A", null),
    h = newHistory(),
    ctx = { weekId: p.weeks[0].id, field: "name" };
  const b = { ...p, name: "B" },
    c = { ...p, name: "C" },
    d = { ...p, name: "D" };
  assert.equal(recordHistory(h, p, p, ctx), false);
  recordHistory(h, p, b, ctx, "name", 0);
  recordHistory(h, b, c, ctx, "name", 999);
  assert.equal(h.past.length, 1);
  assert.equal(stepHistory(h, "undo")!.program, p);
  assert.equal(stepHistory(h, "redo")!.program, c);
  recordHistory(h, c, d, ctx, "name", 2000);
  recordHistory(h, d, b, ctx, "name", 3000);
  assert.equal(h.past.length, 3);
  recordHistory(h, b, c, ctx, "name", 9000, true);
  assert.equal(h.past.length, 3);
  assert.equal(stepHistory(h, "undo")!.program, d);
  assert.equal(recordHistory(h, d, { ...d }, ctx), false);
  assert.equal(h.future.length, 1);
  recordHistory(h, d, b, ctx);
  assert.equal(h.future.length, 0);
  assert.equal(stepHistory(h, "redo"), null);
});

test("cronologia: limite 100, contesto e ripristino esatto di ID e riferimenti", () => {
  let p = newProgram("A", null);
  p.weeks[0].sessions[0].rows[0].exercise_id = "catalog";
  const h = newHistory(),
    ctx = { weekId: p.weeks[0].id };
  for (let i = 1; i <= 105; i++) {
    const next = { ...p, name: String(i) };
    recordHistory(h, p, next, ctx);
    p = next;
  }
  assert.equal(h.past.length, 100);
  for (let i = 0; i < 100; i++) {
    const result = stepHistory(h, "undo")!;
    p = result.program;
    assert.equal(result.context, ctx);
    assert.equal(p.weeks[0].sessions[0].rows[0].exercise_id, "catalog");
  }
  assert.equal(p.name, "5");
  assert.equal(stepHistory(h, "undo"), null);
});

test("riempimento: numeri, riferimenti, bordi e rifiuto atomico di testo nei numeri", () => {
  const rows = [
    {
      ...newRow(),
      exercise_name: "Squat",
      exercise_id: "catalog",
      sets: 4,
      reps: 6,
      intensity: "75%",
    },
    newRow(),
    newRow(),
  ];
  const before = structuredClone(rows);
  const down = fillCells(
    rows,
    { top: 0, bottom: 2, left: 1, right: 5 },
    "down",
  );
  assert.deepEqual(
    down.map((r) => [r.exercise_id, r.sets, r.reps, r.intensity]),
    Array(3).fill(["catalog", 4, 6, "75%"]),
  );
  assert.equal(
    fillCells(rows, { top: 1, bottom: 1, left: 2, right: 2 }, "down")[1].sets,
    4,
  );
  assert.equal(
    fillCells(rows, { top: 0, bottom: 0, left: 3, right: 3 }, "right")[0].reps,
    4,
  );
  assert.throws(
    () => fillCells(rows, { top: 0, bottom: 2, left: 1, right: 5 }, "right"),
    /interi positivi/,
  );
  assert.equal(
    fillCells(rows, { top: 0, bottom: 0, left: 0, right: 0 }, "down"),
    rows,
  );
  assert.equal(
    fillCells(rows, { top: 0, bottom: 0, left: 0, right: 0 }, "right"),
    rows,
  );
  assert.deepEqual(rows, before);
});

test("settimane: inserimento vicino/lontano, bordi e nessuna perdita di dati", () => {
  const weeks = [newWeek("A"), newWeek("B"), newWeek("C"), newWeek("D")];
  weeks[0].sessions[0].rows[0] = {
    ...newRow(),
    exercise_id: "catalog-id",
    exercise_name: "Squat",
    intensity: "4x6",
    sets: 4,
    reps: 6,
    notes: "Pausa",
  };
  const [a, b, c, d] = weeks;
  assert.deepEqual(moveProgramWeek(weeks, a.id, null), [b, c, d, a]);
  assert.deepEqual(moveProgramWeek(weeks, d.id, a.id), [d, a, b, c]);
  assert.deepEqual(moveProgramWeek(weeks, a.id, c.id), [b, a, c, d]);
  assert.equal(moveProgramWeek(weeks, a.id, b.id), weeks);
  assert.equal(moveProgramWeek(weeks, a.id, a.id), weeks);
  assert.equal(moveProgramWeek(weeks, d.id, null), weeks);
  assert.equal(moveProgramWeek(weeks, "missing", null), weeks);
  assert.equal(moveProgramWeek(weeks, a.id, "missing"), weeks);
  const result = moveProgramWeek(weeks, a.id, null);
  assert.equal(result[3], a);
  assert.equal(new Set(result.map((w) => w.id)).size, weeks.length);
  assert.deepEqual(weeks, [a, b, c, d]);
});

test("classificazioni: cambio atomico, testo libero, snapshot e TSV a sei colonne", async () => {
  const {
    initialClassifications,
    initialClassification,
    upgradeLegacyProgram,
  } = await import("../src/classifications.ts");
  const { classifyRow, positiveInteger } = await import("../src/programs.ts");
  const squat = initialClassifications.find((c) => c.name === "Squat")!;
  const bench = initialClassifications.find((c) => c.name === "Panca")!;
  const exercises = [
    {
      id: "e",
      name: "Squat",
      source_id: null,
      tags: [],
      classification_id: squat.id,
    },
  ];
  const row = {
    ...classifyRow(newRow(), squat, exercises),
    exercise_id: "e",
    exercise_name: "Squat",
    sets: 4,
    reps: 6,
    intensity: "75%",
    notes: "pausa",
  };
  assert.equal(classifyRow(row, squat, exercises).exercise_id, "e");
  const changed = classifyRow(row, bench, exercises);
  assert.deepEqual(
    [
      changed.exercise_id,
      changed.exercise_name,
      changed.sets,
      changed.reps,
      changed.intensity,
      changed.notes,
    ],
    [null, "", 4, 6, "75%", "pausa"],
  );
  const pasted = pasteCells(
    [row],
    0,
    0,
    "Panca\tPanca libera\t3\t8\tRPE 8\tpausa",
    initialClassifications,
    exercises,
  )[0];
  assert.deepEqual(
    [
      pasted.classification_id,
      pasted.exercise_id,
      pasted.exercise_name,
      pasted.sets,
      pasted.reps,
      pasted.intensity,
    ],
    [bench.id, null, "Panca libera", 3, 8, "RPE 8"],
  );
  const snapshot = structuredClone(row);
  for (const bad of [
    "Sconosciuta\tx\t4\t6",
    "Panca\tx\t0\t6",
    "Panca\tx\t4\t1.5",
    "Panca\tx\t-2\t6",
    "Panca\tx\t4\tAMRAP",
  ])
    assert.throws(() =>
      pasteCells([row], 0, 0, bad, initialClassifications, exercises),
    );
  assert.deepEqual(row, snapshot);
  for (const bad of ["0", "-1", "1.5", "1e3", "Infinity", "9007199254740992"])
    assert.throws(() => positiveInteger(bad));
  assert.equal(positiveInteger(""), null);
  assert.equal(positiveInteger("4"), 4);
  const renamed = initialClassifications.map((c) => ({
    ...c,
    name: "Nuovo " + c.name,
    active: false,
  }));
  const target = newRow();
  assert.deepEqual(
    fillCells(
      [row, target],
      { top: 0, bottom: 1, left: 0, right: 5 },
      "down",
      renamed,
      exercises,
    )[1],
    { ...row, id: target.id },
  );
  const ambiguous = {
    id: "e",
    name: "test",
    source_id: null,
    tags: [
      { tag_id: "muscle:chest", role: "primary" as const },
      { tag_id: "muscle:shoulders", role: "primary" as const },
    ],
  };
  assert.equal(initialClassification(ambiguous), null);
  assert.equal(
    initialClassification({
      ...ambiguous,
      tags: [
        { tag_id: "muscle:lats", role: "primary" },
        { tag_id: "muscle:traps", role: "primary" },
      ],
    }),
    "classification:dorso",
  );
  const legacy = newProgram("old", null);
  legacy.weeks[0].sessions[0].rows = [
    {
      id: "r",
      exercise_id: null,
      exercise_name: "Old",
      scheme: "4x6",
      rpe: "8",
      notes: "Keep",
    } as any,
  ];
  const upgraded = upgradeLegacyProgram(legacy).weeks[0].sessions[0].rows[0];
  assert.equal(upgraded.intensity, "4x6\nRPE: 8");
  assert.equal(upgraded.sets, null);
});
