import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateProgram,
  calculateSession,
  calculateRow,
  defaultCalculator,
  relativePercent,
  dependentRows,
  validateProgramCalculation,
  programFingerprint,
} from "../src/intensity.ts";
import {
  newRow,
  newProgram,
  copySession,
  copyWeek,
  copyProgram,
  reconcileLoadReferences,
  reconcileProgramReferences,
  moveProgramRow,
  pasteCells,
  fillCells,
} from "../src/programs.ts";
import ExcelJS from "exceljs";
import { buildProgramWorkbook } from "../src/program-xlsx.ts";
import type { ProgramRow } from "../src/model.ts";

const row = (
  id: string,
  intensity: string,
  reference?: string | null,
): ProgramRow => ({
  ...newRow(),
  id,
  exercise_name: id,
  exercise_id: "squat",
  intensity,
  sets: 1,
  reps: 8,
  calculation: reference === undefined ? {} : { reference_row_id: reference },
});
const fixture = (
  rows = [row("a", "100kg"), row("b", "-10%", "a"), row("c", "-10%", "b")],
) => ({
  ...newProgram("Relative", null, "client"),
  start_date: undefined,
  calculation: {
    config: defaultCalculator(),
    maxima: [{ exercise_id: "squat", kg: 100, step: 1, date: "2026-10-22" }],
    client_name: "Test",
    captured_at: "2026-10-22T10:00:00Z",
  },
  weeks: [
    { id: "w", name: "Week", sessions: [{ id: "s", name: "Session", rows }] },
  ],
});

test("relative parser: complete syntax, decimal separators and bounded percentages", () => {
  for (const [text, value] of [
    ["-10%", 10],
    [" - 2,5 % ", 2.5],
    ["-0.1%", 0.1],
    ["-99.9%", 99.9],
  ] as const)
    assert.equal(relativePercent(text), value);
  for (const text of [
    "-",
    "-10",
    "-0%",
    "-100%",
    "-101%",
    "-1e2%",
    "-1.2.3%",
    "-10% cap 90kg",
    "10%",
    "x-10%",
  ])
    assert.equal(relativePercent(text), undefined);
  const p = fixture();
  p.calculation.config.rules.unshift({
    ...defaultCalculator().rules.at(-1)!,
    id: "negative",
    pattern: "-.*",
    load: "999",
  });
  const s = p.weeks[0].sessions[0];
  assert.equal(calculateRow(row("x", "-100%"), s, p.calculation).kg, undefined);
  assert.equal(calculateRow(row("x", "-10%", "a"), s, p.calculation).kg, 90);
});
test("dynamic chains resolve forward references and round every destination using its own step", () => {
  const p = fixture();
  const s = p.weeks[0].sessions[0];
  s.rows.reverse();
  let result = calculateProgram(p);
  assert.equal(result.b.kg, 90);
  assert.equal(result.c.kg, 81);
  s.rows.find((r) => r.id === "a")!.intensity = "110kg";
  result = calculateProgram(p);
  assert.equal(result.b.kg, 99);
  assert.equal(result.c.kg, 89);
  const b = s.rows.find((r) => r.id === "b")!;
  b.exercise_id = "bench";
  p.calculation.config.steps = { bench: 2.5 };
  result = calculateProgram(p);
  assert.equal(result.b.kg, 100);
  assert.equal(result.c.kg, 90);
  assert.equal(calculateRow(b, s, p.calculation).kg, 100);
});
test("RPE uses its numeric central load; pure ranges and errors are not numeric sources", () => {
  const p = fixture();
  const s = p.weeks[0].sessions[0];
  s.rows[0].intensity = "@8";
  p.calculation.maxima[0].step = 2.5;
  assert.equal(calculateProgram(p).b.kg, 67.5);
  for (const text of ["80–90kg", "libero", "@99"]) {
    s.rows[0].intensity = text;
    const result = calculateProgram(p);
    assert.equal(result.b.error, "Carico di riferimento non disponibile");
    assert.equal(result.c.kg, undefined);
  }
  s.rows[0].intensity = "1kg";
  assert.equal(calculateProgram(p).b.kg, undefined);
});
test("missing, not chosen, foreign and circular references fail explicitly and cannot save cycles", () => {
  const p = fixture();
  const s = p.weeks[0].sessions[0];
  assert.equal(
    calculateRow(row("x", "-10%"), s, p.calculation).error,
    "Scegli riferimento",
  );
  assert.equal(
    calculateRow(row("x", "-10%", null), s, p.calculation).error,
    "Riferimento mancante",
  );
  s.rows[1].calculation!.reference_row_id = "missing";
  assert.equal(calculateProgram(p).b.error, "Riferimento mancante");
  assert.throws(() => validateProgramCalculation(p), /questo programma/);
  s.rows[1].calculation!.reference_row_id = "a";
  s.rows[0].intensity = "-10%";
  s.rows[0].calculation!.reference_row_id = "c";
  assert.equal(dependentRows(s.rows, "a").has("c"), true);
  assert.throws(() => validateProgramCalculation(p), /circolare/);
  assert.equal(calculateProgram(p).a.error, "Riferimento circolare");
  s.rows[0].calculation!.reference_row_id = "a";
  assert.throws(() => validateProgramCalculation(p), /circolare/);
  s.rows[0].calculation!.reference_row_id = null;
  assert.doesNotThrow(() => validateProgramCalculation(p));
});
test("long chains do not recurse through the JS stack", () => {
  const rows = [row("r0", "100000kg")];
  for (let i = 1; i < 3000; i++) rows.push(row(`r${i}`, "-0.01%", `r${i - 1}`));
  const p = fixture(rows.reverse());
  const result = calculateProgram(p);
  assert.ok(result.r2999.kg! > 0);
});
test("copy, removal and cross-session moves preserve or disconnect stable IDs atomically", () => {
  const p = fixture();
  const w = p.weeks[0],
    s = w.sessions[0];
  const before = JSON.stringify(p);
  for (const copied of [
    copySession(s),
    copyWeek(w).sessions[0],
    copyProgram(p).weeks[0].sessions[0],
  ]) {
    assert.equal(
      copied.rows[1].calculation?.reference_row_id,
      copied.rows[0].id,
    );
    assert.equal(
      copied.rows[2].calculation?.reference_row_id,
      copied.rows[1].id,
    );
    assert.notEqual(copied.rows[0].id, s.rows[0].id);
    assert.equal(
      calculateSession(copied, p.calculation)[copied.rows[2].id].kg,
      81,
    );
  }
  const deleted = reconcileLoadReferences(s.rows.slice(1));
  assert.equal(deleted[0].calculation?.reference_row_id, null);
  assert.equal(deleted[1].calculation?.reference_row_id, "b");
  const next = moveProgramRow(
    { ...w, sessions: [...w.sessions, { id: "s2", name: "Other", rows: [] }] },
    { sessionId: "s", rowId: "b" },
    { sessionId: "s2", beforeRowId: null },
  );
  assert.equal(next.sessions[0].rows[1].calculation?.reference_row_id, "b");
  assert.equal(next.sessions[1].rows[0].calculation?.reference_row_id, "a");
  assert.equal(JSON.stringify(p), before);
  const reordered = moveProgramRow(
    w,
    { sessionId: "s", rowId: "a" },
    { sessionId: "s", beforeRowId: null },
  );
  assert.equal(
    reordered.sessions[0].rows[0].calculation?.reference_row_id,
    "a",
  );
});
test("TSV and fill clear overwritten links without altering their source", () => {
  const p = fixture(),
    rows = p.weeks[0].sessions[0].rows;
  const pasted = pasteCells(rows, 1, 4, "-20%\n-5%");
  assert.equal(pasted[1].calculation?.reference_row_id, undefined);
  assert.equal(pasted[2].calculation?.reference_row_id, undefined);
  const filled = fillCells(
    rows,
    { top: 1, bottom: 2, left: 4, right: 4 },
    "down",
  );
  assert.equal(filled[1].calculation?.reference_row_id, "a");
  assert.equal(filled[2].calculation?.reference_row_id, undefined);
  assert.equal(rows[2].calculation?.reference_row_id, "b");
  assert.notEqual(
    programFingerprint(p),
    programFingerprint({
      ...p,
      weeks: [
        {
          ...p.weeks[0],
          sessions: [{ ...p.weeks[0].sessions[0], rows: pasted }],
        },
      ],
    }),
  );
});
async function exportedCalculations(program: ReturnType<typeof fixture>) {
  const workbook = new ExcelJS.Workbook();
  const file = await buildProgramWorkbook(
    program,
    {},
    calculateProgram(program),
  );
  await workbook.xlsx.load(file as never);
  return workbook.getWorksheet("_Calcoli")!;
}

test("XLSX uses protected numeric formulas and chained F-cell references with fractional percentages", async () => {
  const p = fixture();
  p.weeks[0].sessions[0].rows[0].intensity = "@8";
  p.weeks[0].sessions[0].rows[1].intensity = "-2,5%";
  const technical = await exportedCalculations(p);
  assert.equal(technical.columnCount, 6);
  assert.equal((technical.model as any).sheetProtection.sheet, true);
  assert.doesNotMatch(technical.getCell("F1").formula, /" kg"/);
  assert.match(technical.getCell("F2").formula, /\$F\$1\*\(1-2\.5\/100\)/);
  assert.match(technical.getCell("F3").formula, /\$F\$2/);
  assert.doesNotMatch(JSON.stringify(technical.model), /top_weight/);
});

test("XLSX resolves forward references across sessions and rejects foreign program IDs", async () => {
  const p = fixture();
  const s = p.weeks[0].sessions[0];
  const source = s.rows.shift()!;
  p.weeks[0].sessions.push({
    id: "other-session",
    name: "Other",
    rows: [source],
  });
  const calculations = calculateProgram(p);
  assert.equal(calculations.b.kg, 90);
  const linked = await exportedCalculations(p);
  assert.match(linked.getCell("F1").formula, /\$F\$3/);
  assert.equal(linked.getCell("F1").result, 90);
  p.weeks[0].sessions.pop();
  assert.throws(() => validateProgramCalculation(p), /questo programma/);
  const technical = await exportedCalculations(p);
  assert.equal(technical.getCell("F1").value, "Riferimento mancante");
  assert.equal(technical.getCell("F1").formula, undefined);
});

test("maximum references use the program snapshot and destination step, including dependent rows", () => {
  const p = fixture();
  const rows = p.weeks[0].sessions[0].rows;
  rows[1].calculation = { reference_maximum_id: "squat" };
  rows[1].exercise_id = null;
  p.calculation.maxima[0].kg = 180;
  p.calculation.maxima[0].step = 1;
  assert.equal(calculateProgram(p).b.kg, 162.5);
  assert.equal(calculateProgram(p).c.kg, 146);
  const fingerprint = programFingerprint(p);
  p.calculation.maxima[0].kg = 200;
  assert.equal(calculateProgram(p).b.kg, 180);
  assert.notEqual(programFingerprint(p), fingerprint);
  p.calculation.maxima = [];
  assert.doesNotThrow(() => validateProgramCalculation(p));
  assert.equal(
    calculateProgram(p).b.error,
    "Carico di riferimento non disponibile",
  );
  assert.equal(calculateProgram(p).c.kg, undefined);
});

test("maximum references survive copies and moves but not textual paste or fill", () => {
  const p = fixture(),
    w = p.weeks[0],
    s = w.sessions[0];
  s.rows[1].calculation = { reference_maximum_id: "squat" };
  s.rows[2].calculation = { reference_maximum_id: "squat" };
  for (const copied of [
    copySession(s),
    copyWeek(w).sessions[0],
    copyProgram(p).weeks[0].sessions[0],
  ]) {
    assert.equal(copied.rows[1].calculation?.reference_maximum_id, "squat");
    assert.equal(
      calculateSession(copied, p.calculation)[copied.rows[1].id].kg,
      90,
    );
  }
  const moved = moveProgramRow(
    { ...w, sessions: [...w.sessions, { id: "s2", name: "Other", rows: [] }] },
    { sessionId: "s", rowId: "b" },
    { sessionId: "s2", beforeRowId: null },
  );
  assert.equal(
    moved.sessions[1].rows[0].calculation?.reference_maximum_id,
    "squat",
  );
  assert.equal(
    pasteCells(s.rows, 1, 4, "-20%")[1].calculation?.reference_maximum_id,
    undefined,
  );
  assert.equal(
    fillCells(s.rows, { top: 1, bottom: 2, left: 4, right: 4 }, "down")[2]
      .calculation?.reference_maximum_id,
    undefined,
  );
  const fingerprint = programFingerprint(p);
  s.rows[1].calculation = { reference_row_id: "a" };
  assert.notEqual(programFingerprint(p), fingerprint);
});

test("maximum reference validation rejects conflicting and malformed sources", () => {
  const p = fixture(),
    r = p.weeks[0].sessions[0].rows[1];
  for (const value of [null, 8, "", "a".repeat(101)]) {
    r.calculation = { reference_maximum_id: value as string };
    assert.throws(
      () => validateProgramCalculation(p),
      /Massimale di riferimento/,
    );
  }
  r.calculation = { reference_maximum_id: "squat", reference_row_id: null };
  assert.throws(
    () => validateProgramCalculation(p),
    /Massimale di riferimento/,
  );
  r.calculation = { reference_maximum_id: "squat" };
  assert.doesNotThrow(() => validateProgramCalculation(p));
});

test("XLSX uses frozen maximum values and native formulas, with explicit missing-source errors", async () => {
  const p = fixture();
  p.calculation.maxima[0].kg = 180.5;
  p.weeks[0].sessions[0].rows[1].intensity = "-2,5%";
  p.weeks[0].sessions[0].rows[1].calculation = {
    reference_maximum_id: "squat",
  };
  const technical = await exportedCalculations(p);
  assert.match(technical.getCell("F2").formula, /180\.5\*\(1-2\.5\/100\)/);
  assert.match(technical.getCell("F3").formula, /\$F\$2/);
  p.calculation.maxima = [];
  assert.equal(
    (await exportedCalculations(p)).getCell("F2").value,
    "Carico di riferimento non disponibile",
  );
});

function weeksFixture() {
  const p = fixture();
  p.calculation.maxima[0].step = 2.5;
  p.weeks = [
    {
      id: "w1",
      name: "Prima",
      sessions: [
        { id: "s1", name: "A", day_index: 0, rows: [row("a", "160kg")] },
      ],
    },
    {
      id: "w2",
      name: "Seconda",
      sessions: [
        {
          id: "s2",
          name: "B",
          day_index: 0,
          rows: [
            { ...row("bench", "80kg"), exercise_id: "bench" },
            row("b", "170kg"),
          ],
        },
        {
          id: "s3",
          name: "C",
          day_index: 4,
          rows: [row("c", "-8%", "a"), row("d", "-10%", "b")],
        },
      ],
    },
  ];
  return p;
}
test("riferimenti tra settimane, ricalcolo, copia completa, cicli e formule XLSX", async () => {
  const p = weeksFixture();
  validateProgramCalculation(p);
  assert.equal(calculateProgram(p).c.kg, 147.5);
  const technical = await exportedCalculations(p);
  assert.match(technical.getCell("F4").formula, /\$F\$1/);
  assert.equal(technical.getCell("F4").result, 147.5);
  const copy = copyProgram(p);
  const source = copy.weeks[0].sessions[0].rows[0];
  const target = copy.weeks[1].sessions[1].rows[0];
  assert.notEqual(source.id, "a");
  assert.equal(target.calculation?.reference_row_id, source.id);
  source.intensity = "170kg";
  assert.equal(calculateProgram(copy)[target.id].kg, 157.5);
  assert.equal(calculateProgram(p).c.kg, 147.5);
  source.intensity = "-5%";
  source.calculation = { reference_row_id: target.id };
  assert.throws(() => validateProgramCalculation(copy), /circolare/);
  assert.equal(
    calculateProgram(copy)[target.id].error,
    "Riferimento circolare",
  );
});
test("la duplicazione avanza per giorno ed esercizio, rimappa i legami interni e preserva gli originali", () => {
  const p = weeksFixture();
  const w = p.weeks[1],
    copy = copyWeek(w, p.weeks);
  p.weeks.push(copy);
  validateProgramCalculation(p);
  const [c, d] = copy.sessions[1].rows;
  assert.equal(c.calculation?.reference_row_id, "b");
  assert.equal(calculateProgram(p)[c.id].kg, 157.5);
  assert.equal(d.calculation?.reference_row_id, copy.sessions[0].rows[1].id);
  assert.equal(w.sessions[1].rows[0].calculation?.reference_row_id, "a");
  assert.equal(
    copySession(w.sessions[1]).rows[0].calculation?.reference_row_id,
    "a",
  );
});
test("ruolo e classificazione risolvono i doppioni, nessuna scelta arbitraria se manca la serie", () => {
  const p = weeksFixture(),
    w = p.weeks[1];
  const previous = p.weeks[0].sessions[0].rows[0];
  const day = w.sessions[0];
  const duplicate = () => copyWeek(w, p.weeks).sessions[1].rows[0];
  day.rows.push(row("other", "180kg"));
  assert.equal(duplicate().calculation?.reference_row_id, null);
  previous.classification_id = day.rows[1].classification_id = "main";
  assert.equal(duplicate().calculation?.reference_row_id, "b");
  day.rows[2].classification_id = "main";
  previous.role_tag = day.rows[2].role_tag = {
    id: "tag",
    name: "Primary",
    number: 1,
  };
  assert.equal(duplicate().calculation?.reference_row_id, "other");
  day.day_index = 2;
  assert.equal(duplicate().calculation?.reference_row_id, null);
  assert.equal(duplicate().intensity, "-8%");
  day.day_index = 0;
  previous.exercise_id = null;
  previous.exercise_name = "Squat pausa";
  day.rows[1].exercise_id = null;
  day.rows[1].exercise_name = " squat PAUSA ";
  assert.equal(duplicate().calculation?.reference_row_id, "b");
});

test("l'eliminazione di una settimana scollega solo le sorgenti rimosse e consente di annullare", () => {
  const p = weeksFixture();
  const next = reconcileProgramReferences({ ...p, weeks: p.weeks.slice(1) });
  const [target, internal] = next.weeks[0].sessions[1].rows;
  assert.equal(target.calculation?.reference_row_id, null);
  assert.equal(internal.calculation?.reference_row_id, "b");
  assert.equal(calculateProgram(next).c.error, "Riferimento mancante");
  validateProgramCalculation(next);
  assert.equal(calculateProgram(p).c.kg, 147.5);
});
