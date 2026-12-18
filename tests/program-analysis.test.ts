import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeProgram,
  comparePrograms,
  comparisonOptions,
  reading,
} from "../src/program-analysis.ts";
import {
  newProgram,
  newWeek,
  newSession,
  newRow,
  copyWeek,
} from "../src/programs.ts";
import { clientLifts } from "../src/client-lifts.ts";
import { calculateProgram, defaultCalculator } from "../src/intensity.ts";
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

function prescribed(intensity: string, sets = 1, reps = 5) {
  return { ...row("Squat", sets), reps, intensity };
}

function withMaxima(...weeks: ProgramRow[][]) {
  return {
    ...block(...weeks),
    calculation: {
      config: defaultCalculator(),
      client_name: "Test",
      captured_at: "2026-10-25T12:00:00Z",
      maxima: [clientLifts[0].id, "variant"].map((exercise_id, i) => ({
        exercise_id,
        kg: i ? 150 : 200,
        date: "2026-10-25",
        step: 2.5,
      })),
    },
  };
}

test("tonnellaggio e volume relativo per riga con massimali distinti e settimane vuote", () => {
  const high = prescribed("120kg", 3, 6);
  const p = withMaxima(
    [prescribed("170kg", 1, 3), prescribed("75%", 4), high],
    [],
  );
  const before = structuredClone(p);
  const loads = calculateProgram(p);
  const tons = analyzeProgram(p, "tonnage", loads);
  const relative = analyzeProgram(p, "relativeVolume", loads);
  assert.deepEqual(tons.classes[0].weeks, [5670, 0]);
  assert.equal(tons.totals.average, 2835);
  assert.equal(relative.totals.total, 28.35);
  assert.deepEqual(
    relative.classes[0].rows.map((r) => r.value),
    [2.55, 15, 10.8],
  );
  assert.deepEqual(p, before);
  high.calculation = { maximum_id: "variant" };
  const changed = analyzeProgram(p, "relativeVolume", calculateProgram(p));
  assert.equal(changed.classes[0].rows[2].maximum, 150);
  assert.equal(changed.classes[0].rows[2].value, 14.4);
  assert.equal(changed.totals.total, 2.55 + 15 + 14.4);
});

test("carichi centrali arrotondati, cap, riferimenti e denominatore della riga destinazione", () => {
  const source = prescribed("@7");
  const p = withMaxima([
    source,
    prescribed("@8 cap 111kg"),
    prescribed("77%"),
    {
      ...prescribed("-10%"),
      calculation: { reference_row_id: source.id, maximum_id: "variant" },
    },
    { ...prescribed("-25%"), calculation: { reference_maximum_id: "variant" } },
  ]);
  const loads = calculateProgram(p);
  const relative = analyzeProgram(p, "relativeVolume", loads);
  assert.deepEqual(
    relative.classes[0].rows.map((r) => r.kg),
    [157.5, 110, 155, 142.5, 112.5],
  );
  assert.equal(relative.classes[0].rows[3].value, (142.5 * 5) / 150);
  assert.equal(relative.classes[0].rows[4].value, (112.5 * 5) / 200);
  assert.equal(
    analyzeProgram(p, "tonnage", loads).totals.total,
    (157.5 + 110 + 155 + 142.5 + 112.5) * 5,
  );
});

test("righe escluse distinte da settimane vuote e valori parziali", () => {
  const p = withMaxima(
    [
      newRow(),
      prescribed("80-90kg"),
      prescribed("libero"),
      { ...prescribed("30kg"), reps: null },
      { ...prescribed("30kg"), sets: null },
      { ...row("Petto", 3), intensity: "35kg", reps: 6 },
    ],
    [],
    [prescribed("100kg"), prescribed("")],
  );
  const loads = calculateProgram(p);
  assert.equal(analyzeProgram(p).totals.total, 8);
  const tons = analyzeProgram(p, "tonnage", loads);
  assert.equal(tons.incomplete.length, 5);
  assert.deepEqual(reading(tons.totals, 0), { value: 630, partial: true });
  const result = analyzeProgram(p, "relativeVolume", loads);
  assert.deepEqual(
    result.incomplete.map((r) => r.reason),
    [
      "Intervallo senza carico centrale",
      "Carico non disponibile",
      "Ripetizioni mancanti",
      "Serie mancanti",
      "1RM non disponibile",
      "Carico non disponibile",
    ],
  );
  assert.deepEqual(reading(result.totals, 0), { value: null, partial: false });
  assert.deepEqual(reading(result.totals, 1), { value: 0, partial: false });
  assert.deepEqual(reading(result.totals, 2), { value: 2.5, partial: true });
  assert.equal(reading(result.classes[1], "average").value, null);
  const comparison = comparePrograms(result, result);
  assert.equal(comparison.totals.variation, null);
  assert.equal(comparison.totals.weeks[2].difference, null);
  assert.equal(comparison.totals.weeks[1].difference, 0);
  assert.throws(() => comparePrograms(tons, result), /stessa metrica/);
});

test("il confronto usa la durata e il massimale del singolo blocco senza arrotondare le medie", () => {
  const a = withMaxima([prescribed("100kg")], [], []);
  const b = withMaxima([prescribed("100kg")]);
  b.calculation.maxima[0].kg = 125;
  const result = comparePrograms(
    analyzeProgram(a, "relativeVolume", calculateProgram(a)),
    analyzeProgram(b, "relativeVolume", calculateProgram(b)),
  );
  assert.equal(result.totals.variation, (2.5 / 3 - 4) / 4);
  assert.equal(result.classes[0].weeks[0].difference, -1.5);
  assert.equal(result.classes[0].weeks[1].difference, null);
});
