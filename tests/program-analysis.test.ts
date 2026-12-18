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
import { analyzeE1rm, summarizeE1rm } from "../src/program-e1rm.ts";
import { initialExecution } from "../src/program-execution.ts";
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

function performed(
  name: string,
  weight: number | null,
  id: string | null = null,
) {
  const result = row("Squat", null, name);
  result.exercise_id = id;
  result.execution = initialExecution(result);
  Object.assign(result.execution.sets[0], { weight, reps: 1, rpe: 10 });
  return result;
}

test("e1RM usa solo la prima serie eseguita, la tabella del blocco e la precisione della griglia", () => {
  const a = performed("Squat", null);
  a.execution!.sets.push({ weight: 240, reps: 1, rpe: 10, manual: {} });
  const p = withMaxima([a, prescribed("120kg", 3, 6)]);
  assert.deepEqual(analyzeE1rm(p).trends, []);
  const first = a.execution!.sets[0];
  first.weight = 161;
  first.rpe = 8;
  p.calculation.config.chart["1|8"] = 0.9;
  const before = structuredClone(p);
  const [trend] = analyzeE1rm(p).trends;
  assert.equal(trend.points[0].kg, 178.9);
  assert.equal(summarizeE1rm(trend).change, undefined);
  assert.equal(trend.points[0].maximum?.kg, 200);
  assert.deepEqual(p, before);
  delete p.calculation.config.chart["1|8"];
  assert.deepEqual(analyzeE1rm(p).trends, []);
});

test("e1RM distingue varianti con massimale comune, conserva le righe e aggrega per ID o nome libero normalizzato", () => {
  const a = performed("Barbell Full Squat", 220, "bar");
  const b = performed("Squat", 215, "bar");
  const c = performed("High Bar", 195, "high");
  const d = performed("High Bar", 170);
  const e = performed(" high    BAR ", 175);
  const later = performed("Barbell Full Squat", 225, "bar");
  later.classification_id = "altro";
  later.classification_name = "Altro";
  later.calculation = { maximum_id: "variant" };
  const p = withMaxima([a, b, c, d, e], [later]);
  const { trends } = analyzeE1rm(p);
  assert.equal(trends.length, 3);
  assert.deepEqual(
    trends.map((t) => t.points.map((p) => p.kg)),
    [[220, 225], [195], [175]],
  );
  assert.deepEqual(
    trends[0].points[0].readings.map((r) => r.row.id),
    [a.id, b.id],
  );
  assert.deepEqual([...trends[0].classes.values()], ["Squat", "Altro"]);
  const summary = summarizeE1rm(trends[0]);
  assert.equal(summary.last.weekId, p.weeks[1].id);
  assert.equal(summary.last.sessionId, p.weeks[1].sessions[0].id);
  assert.equal(summary.last.maximum?.kg, 150);
  assert.equal(summary.first, 220);
  assert.equal(summary.best, 225);
  assert.equal(summary.change?.kg, 5);
  assert.equal(summary.change?.percent, (5 / 220) * 100);
  assert.deepEqual(summary.fromMaximum, { kg: 75, percent: 50 });
});

test("e1RM tratteggia solo le sedute mancanti dello stesso esercizio e aggiorna in ordine di calendario", () => {
  const gap = performed("Low", null);
  const p = withMaxima(
    [performed("Low", null)],
    [performed("Low", 210)],
    [performed("High", 180)],
    [gap],
    [performed("Low", 200)],
    [performed("Low", null)],
  );
  p.weeks[1].sessions.unshift({
    ...newSession(),
    day_index: 3,
    rows: [performed("Low", 215), performed("Low", null)],
  });
  const points = () => analyzeE1rm(p).trends[0].points;
  assert.deepEqual(
    points().map((x) => [x.index, x.kg, x.gapBefore]),
    [
      [1, 210, false],
      [2, 215, false],
      [5, 200, true],
    ],
  );
  assert.equal(points()[1].label, "Giovedì – 12/11/2026");
  gap.execution!.sets[0].weight = 220;
  assert.deepEqual(
    points().map((p) => p.gapBefore),
    [false, false, false, false],
  );
  const summary = summarizeE1rm(analyzeE1rm(p).trends[0]);
  assert.equal(summary.best, 220);
  assert.equal(summary.change?.kg, -10);
  gap.execution!.sets[0].rpe = null;
  assert.equal(points()[2].gapBefore, true);
  p.start_date = "";
  assert.equal(points()[2].label, "S5 · Giorno A");
});

test("e1RM conserva tutti i pari merito e omette solo il confronto ambiguo o senza riferimento", () => {
  const a = performed("Low", 200);
  const b = performed("Low", 200);
  const p = withMaxima([performed("Low", 160)], [a, b, performed("Low", 180)]);
  const summary = () => summarizeE1rm(analyzeE1rm(p).trends[0]);
  assert.deepEqual(summary().fromMaximum, { kg: 0, percent: 0 });
  b.calculation = { maximum_id: "variant" };
  assert.equal(summary().last.differentMaxima, true);
  assert.equal(summary().last.readings.filter((r) => r.kg === 200).length, 2);
  assert.equal(summary().fromMaximum, undefined);
  assert.deepEqual(summary().change, { kg: 40, percent: 25 });
  a.calculation = { maximum_id: "variant" };
  p.calculation.maxima = [];
  assert.equal(summary().last.differentMaxima, false);
  assert.equal(summary().fromMaximum, undefined);
  assert.deepEqual(summary().change, { kg: 40, percent: 25 });
});
