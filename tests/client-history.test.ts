import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clientLifts,
  currentMaxima,
  liftRecords,
  upgradeClientHistory,
  validateClientHistory,
  withClientHistory,
  type Measurement,
} from "../src/client-history.ts";
import type { Client } from "../src/intensity.ts";
const squat = clientLifts[0].id;
const measure = (
  id: string,
  date: string,
  kg: number,
  step = 2.5,
): Measurement => ({ id, exercise_id: squat, date, kg, step });
const client: Client = {
  id: "anna",
  name: "Anna",
  email: "",
  archived: false,
  maxima: [],
  history: [],
};
test("record, parità e ultima rilevazione sono indipendenti, inserimento retrodatato", () => {
  const history = [
    measure("a", "2026-01-01", 150),
    measure("b", "2026-03-01", 120, 5),
    measure("c", "2026-02-01", 150),
  ];
  const next = withClientHistory(client, history);
  assert.equal(liftRecords(history, squat).best?.id, "c");
  assert.equal(liftRecords(history, squat).latest?.id, "b");
  assert.deepEqual(next.maxima, [
    { exercise_id: squat, date: "2026-03-01", kg: 120, step: 5 },
  ]);
  assert.deepEqual(client.history, []);
});
test("correzione, cancellazione ultima e ultima rimasta aggiornano il corrente", () => {
  let next = withClientHistory(client, [
    measure("a", "2026-01-01", 150),
    measure("b", "2026-02-01", 100),
  ]);
  next = withClientHistory(next, [
    measure("a", "2026-01-01", 160),
    measure("b", "2026-02-01", 110),
  ]);
  assert.equal(next.maxima[0].kg, 110);
  next = withClientHistory(
    next,
    next.history!.filter((m) => m.id !== "b"),
  );
  assert.equal(next.maxima[0].kg, 160);
  assert.deepEqual(withClientHistory(next, []).maxima, []);
  assert.equal(liftRecords([], squat).best, undefined);
});
test("valida date uniche per alzata, ID, pesi, passi e coerenza dei correnti", () => {
  const m = measure("a", "2026-01-01", 100);
  assert.throws(
    () => withClientHistory(client, [m, { ...m, id: "b" }]),
    /già una rilevazione/,
  );
  assert.throws(
    () => withClientHistory(client, [m, { ...m, date: "2026-01-02" }]),
    /non valida/,
  );
  for (const invalid of [
    { kg: 0 },
    { step: -1 },
    { date: "2026-02-30" },
    { exercise_id: "variant" },
    { kg: Infinity },
  ])
    assert.throws(() => withClientHistory(client, [{ ...m, ...invalid }]));
  const good = withClientHistory(client, [
    m,
    { ...m, id: "b", exercise_id: clientLifts[1].id },
  ]);
  validateClientHistory(good);
  assert.throws(
    () => validateClientHistory({ ...good, maxima: [] }),
    /non corrispondono/,
  );
  assert.throws(() => validateClientHistory({ ...client, history: undefined }));
});
test("migrazione solo dai tre massimali correnti, varianti separate e dati preservati", () => {
  const original: Client = {
    ...client,
    history: undefined,
    maxima: clientLifts
      .map((lift, i) => ({
        exercise_id: lift.id,
        kg: 100 + i,
        date: "2026-01-01",
        step: 1.25,
      }))
      .concat([
        { exercise_id: "variant", kg: 50, date: "2026-01-02", step: 5 },
      ]),
  };
  const before = structuredClone(original);
  const next = upgradeClientHistory(original);
  validateClientHistory(next);
  assert.deepEqual(original, before);
  assert.equal(next.history!.length, 3);
  assert.equal(new Set(next.history!.map((m) => m.id)).size, 3);
  assert.deepEqual(next.maxima, original.maxima);
  assert.deepEqual(currentMaxima(next.maxima, []), [original.maxima[3]]);
  assert.deepEqual(
    withClientHistory(next, next.history!).history,
    next.history,
  );
});
