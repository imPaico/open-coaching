import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultCalculator, type Client } from "../src/intensity.ts";
import { clientLifts, upgradeClientHistory } from "../src/client-history.ts";
import {
  prepareRmChange,
  upgradeClientRm,
  validateClientRm,
  rmRows,
  type RmChange,
} from "../src/client-rm.ts";
const squat = clientLifts[0].id,
  bench = clientLifts[1].id,
  config = defaultCalculator();
const empty = () =>
  upgradeClientRm({
    id: "anna",
    name: "Anna",
    email: "",
    archived: false,
    maxima: [],
    history: [],
  });
const mutation = (
  reps = 1,
  kg = 155,
  date = "2026-01-01",
  id = "a",
  step = 2.5,
): RmChange => ({
  clientId: "anna",
  exerciseId: squat,
  step,
  upserts: [
    {
      editing: false,
      measurement: { id, exercise_id: squat, kg, date, step, reps },
    },
  ],
  deleteIds: [],
});
const add = (c: Client, reps: number, kg: number, date: string, id: string) =>
  prepareRmChange(c, config, mutation(reps, kg, date, id)).next;
test("1RM rilevato, ultimo manuale anche inferiore e nessun calcolo da altre stime", () => {
  let c = add(empty(), 1, 155, "2026-01-01", "a");
  const before = structuredClone(c);
  let preview = prepareRmChange(c, config, mutation(7, 150, "2026-02-01", "b"));
  assert.deepEqual(c, before);
  assert(preview.needsConfirmation);
  c = preview.next;
  assert.equal(rmRows(c, squat)[0].kg, 185);
  assert.equal(rmRows(c, squat)[0].kind, "estimated");
  assert.equal(rmRows(c, squat)[6].kind, "measured");
  c = add(c, 8, 130, "2026-03-01", "c");
  assert.equal(c.maxima[0].kg, 165);
  assert.equal(rmRows(c, squat)[6].kg, 150);
  assert.equal(rmRows(c, squat)[7].kg, 130);
  assert.equal(c.history!.find((m) => m.id === "a")!.kg, 155);
  c = add(c, 2, 200, "2025-01-01", "older");
  assert.equal(c.maxima[0].kg, 165);
});
test("batch richiede scelta esplicita, ordini persistiti, duplicati e atomicità", () => {
  const c = empty(),
    input = mutation(7, 150, "2026-01-01", "seven");
  input.upserts.push(mutation(8, 130, "2026-01-01", "eight").upserts[0]);
  assert.throws(() => prepareRmChange(c, config, input), /Scegli/);
  input.referenceId = "eight";
  let next = prepareRmChange(c, config, input).next;
  assert.equal(next.maxima[0].kg, 165);
  assert.equal(next.rmCalculations![squat].referenceId, "eight");
  input.referenceId = "seven";
  next = prepareRmChange(c, config, input).next;
  assert.equal(next.maxima[0].kg, 185);
  assert.throws(
    () =>
      prepareRmChange(
        next,
        config,
        mutation(7, 180, "2026-01-01", "duplicate"),
      ),
    /già una rilevazione/,
  );
  assert.deepEqual(c, empty());
  validateClientRm(next);
});
test("correzioni, eliminazione riferimento, eliminazione completa, senza dati", () => {
  let c = add(
    add(empty(), 1, 155, "2026-01-01", "a"),
    8,
    140,
    "2026-02-01",
    "b",
  );
  const change = mutation(8, 130, "2026-02-01", "b");
  change.upserts[0].editing = true;
  let preview = prepareRmChange(c, config, change);
  assert(preview.needsConfirmation);
  assert.equal(preview.after[0].kg, 165);
  c = preview.next;
  preview = prepareRmChange(c, config, {
    ...mutation(),
    upserts: [],
    deleteIds: ["b"],
  });
  assert(preview.needsConfirmation);
  assert.equal(preview.after[0].kg, 155);
  assert.equal(preview.after[0].kind, "measured");
  c = preview.next;
  preview = prepareRmChange(c, config, {
    ...mutation(),
    upserts: [],
    deleteIds: ["a"],
  });
  assert(preview.after.every((r) => r.kg === null));
  assert.equal(preview.next.maxima.length, 0);
});
test("configurazione congelata, ricalcolo esplicito senza nuovi pesi, coefficienti mancanti", () => {
  const c = add(empty(), 8, 140, "2026-01-01", "a"),
    original = structuredClone(c);
  const updated = defaultCalculator();
  updated.chart["8|10"] = 0.7;
  assert.equal(rmRows(c, squat)[0].kg, 177.5);
  const preview = prepareRmChange(c, updated, { ...mutation(), upserts: [] });
  assert.equal(preview.after[0].kg, 200);
  assert(preview.needsConfirmation);
  assert.deepEqual(c, original);
  delete updated.chart["3|10"];
  assert.throws(
    () => prepareRmChange(c, updated, { ...mutation(), upserts: [] }),
    /3 ripetizioni/,
  );
});
test("migrazione conserva ID, dati, massimali e snapshot; altri esercizi separati", () => {
  const old = upgradeClientHistory({
    id: "anna",
    name: "Anna",
    email: "",
    archived: false,
    maxima: [
      { exercise_id: squat, kg: 155, date: "2026-01-01", step: 2.5 },
      { exercise_id: "variant", kg: 80, date: "2026-01-01", step: 1.25 },
    ],
  });
  const next = upgradeClientRm(old);
  assert.deepEqual(next.maxima, old.maxima);
  assert.equal(next.history![0].id, old.history![0].id);
  assert.equal(next.history![0].reps, 1);
  assert.equal(next.history![0].order, 1);
  validateClientRm(next);
  const changed = prepareRmChange(
    next,
    config,
    mutation(8, 140, "2026-02-01", "b"),
  ).next;
  assert.deepEqual(
    changed.maxima.find((m) => m.exercise_id === "variant"),
    old.maxima[1],
  );
});
test("validazione confini worker: appartenenza, ID, data, ripetizioni, valori, coerenza", () => {
  const c = add(empty(), 1, 155, "2026-01-01", "a");
  assert.throws(() =>
    prepareRmChange(c, config, { ...mutation(), clientId: "other" }),
  );
  for (const invalid of [
    { reps: 0 },
    { reps: 9 },
    { reps: 2.5 },
    { date: "2026-02-30" },
    { kg: 0 },
    { kg: NaN },
    { step: -1 },
    { exercise_id: bench },
  ]) {
    const input = mutation(8, 140, "2026-02-01", "b");
    Object.assign(input.upserts[0].measurement, invalid);
    assert.throws(() => prepareRmChange(c, config, input));
  }
  for (const invalid of [
    { deleteIds: ["foreign"], upserts: [] },
    {
      upserts: [
        {
          ...mutation().upserts[0],
          editing: true,
          measurement: { ...mutation().upserts[0].measurement, id: "foreign" },
        },
      ],
    },
  ])
    assert.throws(() =>
      prepareRmChange(c, config, { ...mutation(), ...invalid }),
    );
  const broken = structuredClone(c);
  broken.maxima[0].kg = 999;
  assert.throws(() => validateClientRm(broken));
  const badOrder = structuredClone(c);
  badOrder.history![0].order = 0;
  assert.throws(() => validateClientRm(badOrder));
});
test("stesso valore senza input modificati non crea osservazioni; retrodatato non cambia passo corrente", () => {
  const c = add(empty(), 1, 155, "2026-02-01", "a");
  const preview = prepareRmChange(c, config, { ...mutation(), upserts: [] });
  assert(!preview.needsConfirmation);
  assert.deepEqual(preview.next, c);
  const next = prepareRmChange(
    c,
    config,
    mutation(8, 130, "2025-01-01", "older", 5),
  ).next;
  assert.equal(next.maxima[0].step, 2.5);
});
test("migrazione con coefficienti assenti non inventa dati e non blocca altre alzate", () => {
  const calculator = defaultCalculator();
  delete calculator.chart["4|10"];
  const c = upgradeClientRm(
    upgradeClientHistory({
      id: "anna",
      name: "Anna",
      email: "",
      archived: false,
      maxima: [{ exercise_id: bench, kg: 100, date: "2026-01-01", step: 2.5 }],
    }),
    calculator,
  );
  validateClientRm(c);
  assert.throws(() => rmRows(c, bench), /4 ripetizioni/);
  const next = prepareRmChange(c, config, mutation()).next;
  assert.equal(next.maxima.find((m) => m.exercise_id === bench)!.kg, 100);
});

test("correzione invariata non riordina le rilevazioni della stessa data", () => {
  const c = add(
    add(empty(), 1, 155, "2026-01-01", "a"),
    8,
    140,
    "2026-01-01",
    "b",
  );
  const change = mutation(1, 155, "2026-01-01", "a");
  change.upserts[0].editing = true;
  const result = prepareRmChange(c, config, change);
  assert.deepEqual(result.next, c);
  assert.equal(result.next.rmCalculations![squat].referenceId, "b");
});
