import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateRow,
  defaultCalculator,
  evaluate,
  parseExpression,
  percent,
  compileExpression,
  validateProgramCalculation,
  validateCalculator,
} from "../src/intensity.ts";
import { newRow, copySession } from "../src/programs.ts";
import { clientLifts, initialMaximumReferences } from "../src/client-lifts.ts";
const config = defaultCalculator();
const source = {
  ...newRow(),
  exercise_id: "squat",
  sets: 1,
  reps: 5,
  intensity: "@8",
};
const row = {
  ...newRow(),
  exercise_id: "squat",
  sets: 4,
  reps: 8,
  intensity: "@8",
  calculation: { exercise_id: "squat" },
};
const session = { id: "s", name: "A", rows: [source, row] };
const snapshot = {
  config,
  client_name: "Test",
  captured_at: new Date().toISOString(),
  maxima: [{ exercise_id: "squat", kg: 100, step: 2.5, date: "2026-10-20" }],
};
test("varianti: 1RM specifico, riferimento configurato e programmi storici", () => {
  const [, bench, deadlift] = clientLifts;
  const press = "fedb:Bench_Press_-_Powerlifting";
  const sumo = "fedb:Sumo_Deadlift";
  const references = initialMaximumReferences(
    new Set([press, sumo, bench.id, deadlift.id]),
  );
  const data = {
    ...snapshot,
    config: { ...config, maximumReferences: references },
    maxima: [
      { ...snapshot.maxima[0], exercise_id: bench.id },
      { ...snapshot.maxima[0], exercise_id: deadlift.id, kg: 200 },
    ],
  };
  const variant = {
    ...source,
    exercise_id: press,
    classification_id: null,
  };
  const calc = (exercise_id: string, intensity: string) =>
    calculateRow({ ...variant, exercise_id, intensity }, session, data);
  assert.equal(calc(press, "@8").text, "80–82,5 kg");
  assert.equal(calc(press, "@8").maximumId, bench.id);
  assert.equal(calc(sumo, "@8").text, "157,5–167,5 kg");
  assert.equal(calc(press, "80%").kg, 80);
  assert.equal(calc(sumo, "80%").kg, 160);
  assert.equal(calc(press, "75kg").maximumId, undefined);
  assert.equal(
    calc("fedb:Dumbbell_Bench_Press", "@8").error,
    "Dato mancante: max1rm",
  );
  assert.equal(
    calculateRow(variant, session, { ...data, config }).error,
    "Dato mancante: max1rm",
  );
  assert.equal(
    calculateRow(variant, session, { ...data, maxima: [] }).error,
    "Dato mancante: max1rm",
  );
  data.config.steps = { [press]: 1 };
  assert.equal(calc(press, "77%").kg, 77);
  data.maxima.push({
    ...snapshot.maxima[0],
    exercise_id: press,
    kg: 90,
    step: 5,
  });
  assert.equal(calc(press, "80%").kg, 70);
  assert.equal(calc(press, "80%").maximumId, press);
  delete references[sumo];
  assert.equal(calc(sumo, "80%").error, "Dato mancante: max1rm");
  assert.throws(
    () =>
      validateCalculator({ ...config, maximumReferences: { [press]: sumo } }),
    /Massimale di riferimento/,
  );
});

test("RTS and verified extension: exact coverage, no extrapolation", () => {
  assert.equal(Object.keys(config.chart).length, 126);
  assert.equal(percent(config.chart, 8, 8), 0.739);
  assert.equal(percent(config.chart, 12, 8.5), 0.64);
  assert.equal(percent(config.chart, 10, 5), 0.599);
  assert.throws(() => percent(config.chart, 11, 6));
  assert.throws(() => percent(config.chart, 8, 8.25));
});
test("confirmed 1RM is the only basis; removed formats produce no load", () => {
  assert.equal(calculateRow(row, session, snapshot).kg, 75);
  assert.equal(
    calculateRow({ ...row, intensity: "77%" }, session, snapshot).kg,
    77.5,
  );
  for (const intensity of ["77% e1rm", "@8 1erm"]) {
    const result = calculateRow({ ...row, intensity }, session, snapshot);
    assert.equal(result.kg, undefined);
    assert.equal(result.text, "Testo libero");
  }
  for (const variable of ["e1rm", "top_weight", "top_reps", "top_rpe"]) {
    const bad = structuredClone(snapshot);
    bad.config.rules[0].load = variable;
    assert.throws(
      () => validateCalculator(bad.config),
      /non sono più supportate/,
    );
    assert.doesNotThrow(() => validateCalculator(bad.config, true));
  }
});
test("decimals, cap and independent range", () => {
  assert.equal(
    calculateRow({ ...row, intensity: "@8,5" }, session, snapshot).kg,
    75,
  );
  assert.equal(
    calculateRow({ ...row, intensity: "@8 cap 73kg" }, session, snapshot).kg,
    72.5,
  );
  const r = calculateRow(
    { ...row, intensity: "@8 80–90kg" },
    session,
    snapshot,
  );
  assert.equal(r.kg, 75);
  assert.equal(r.outside, true);
  assert.equal(r.low, 80);
  assert.equal(
    calculateRow({ ...row, intensity: "80-90kg" }, session, undefined).text,
    "80–90 kg",
  );
});
test("RPE suggestion spans ±2.5% of the unrounded table load, then uses the exercise step", () => {
  const result = calculateRow(row, session, snapshot);
  assert.deepEqual(result.suggestedRange, { low: 72.5, high: 75 });
  assert.equal(result.text, "72,5–75 kg");
  const exact = structuredClone(snapshot);
  exact.maxima[0].step = 0.0001;
  const range = calculateRow(row, session, exact).suggestedRange!;
  assert.ok(Math.abs(range.low - 73.9 * 0.975) < 1e-8);
  assert.ok(Math.abs(range.high - 73.9 * 1.025) < 1e-8);
  assert.deepEqual(
    calculateRow({ ...row, reps: 1, intensity: "RPE 10" }, session, snapshot)
      .suggestedRange,
    { low: 97.5, high: 102.5 },
  );
  assert.deepEqual(
    calculateRow({ ...row, intensity: "@8 cap 73kg" }, session, snapshot)
      .suggestedRange,
    { low: 72.5, high: 72.5 },
  );
  const prescribed = calculateRow(
    { ...row, intensity: "@8 80–90kg" },
    session,
    snapshot,
  );
  assert.deepEqual(prescribed.suggestedRange, result.suggestedRange);
  assert.equal(
    prescribed.text,
    "80–90 kg · 72,5–75 kg stimati · Fuori intervallo",
  );
  for (const intensity of ["77%", "100kg", "80–90kg"])
    assert.equal(
      calculateRow({ ...row, intensity }, session, snapshot).suggestedRange,
      undefined,
    );
});
test("custom table formulas also produce a range, without rewriting saved rules", () => {
  const custom = structuredClone(snapshot);
  custom.config.rules.unshift({
    ...config.rules.at(-1)!,
    id: "custom-table",
    pattern: "custom",
    load: "max1rm * min(pct(reps, 8), 1)",
  });
  const before = JSON.stringify(custom);
  assert.deepEqual(
    calculateRow({ ...row, intensity: "custom" }, session, custom)
      .suggestedRange,
    { low: 72.5, high: 75 },
  );
  assert.equal(JSON.stringify(custom), before);
  custom.maxima[0].kg = 1;
  assert.match(
    calculateRow(row, session, custom).error!,
    /Nessun carico positivo/,
  );
});
test("missing maximum, coefficients and free text never invent loads", () => {
  assert.equal(
    calculateRow({ ...row, intensity: "libero" }, session, snapshot).text,
    "Testo libero",
  );
  assert.match(calculateRow(row, session, undefined).text, /max1rm/);
  assert.match(
    calculateRow({ ...row, reps: 15 }, session, snapshot).text,
    /fuori tabella/,
  );
});
test("precedence and safe, lazy math expressions", () => {
  const c = structuredClone(snapshot);
  c.config.rules.unshift({
    ...c.config.rules.at(-1)!,
    id: "custom",
    pattern: "@8",
    load: "42.5",
  });
  assert.equal(calculateRow(row, session, c).kg, 42.5);
  assert.equal(
    evaluate(
      parseExpression("if(1 < 2, max(2, 3)^2, missing)"),
      {},
      config.chart,
    ),
    9,
  );
  assert.equal(evaluate(parseExpression("round(-2.5)"), {}, config.chart), -3);
  assert.equal(
    compileExpression(parseExpression("round(-2.5)"), {}, () => ""),
    "ROUND((0-2.5),0)",
  );
  assert.throws(() => parseExpression("window.alert(1)"));
  assert.throws(() => parseExpression("constructor(100)"));
  assert.throws(() => parseExpression("toString(100)"));
  assert.throws(() => evaluate(parseExpression("1/0"), {}, config.chart));
  assert.equal(
    compileExpression(parseExpression("floor(-1.2)"), {}, () => ""),
    "INT((0-1.2))",
  );
});
test("copy preserves maximum reference without mutating the original", () => {
  const copy = copySession(session);
  assert.equal(copy.rows[1].calculation?.exercise_id, "squat");
  assert.notEqual(copy.rows[0].id, source.id);
  assert.notEqual(copy.rows[1].calculation, row.calculation);
  assert.equal(row.calculation.exercise_id, "squat");
});

test("exercise steps and lazy formulas: missing unused maximum is allowed", () => {
  const s = {
    ...snapshot,
    maxima: [],
    config: { ...config, steps: { squat: 1 } },
  };
  assert.equal(
    calculateRow({ ...row, intensity: "101kg" }, session, s).kg,
    101,
  );
  s.config.rules = [
    {
      ...config.rules.at(-1)!,
      pattern: "free",
      load: "if(reps > 6, 101, max1rm)",
    },
  ];
  assert.equal(calculateRow({ ...row, intensity: "free" }, session, s).kg, 101);
  s.config.rules[0].load = "round(10,0.5)";
  assert.match(
    calculateRow({ ...row, intensity: "free" }, session, s).text,
    /non validi/,
  );
  s.config.rules[0].load = "1e308";
  s.config.steps.squat = 0.1;
  assert.equal(
    calculateRow({ ...row, intensity: "free" }, session, s).kg,
    undefined,
  );
  assert.ok(calculateRow({ ...row, intensity: "free" }, session, s).error);
  s.config.rules[0].load = "1/0";
  assert.match(
    calculateRow({ ...row, intensity: "free" }, session, s).text,
    /non valido/,
  );
});

test("paste and fill do not leave a maximum linked to the replaced exercise", async () => {
  const { pasteCells, fillCells } = await import("../src/programs.ts");
  const free = {
    ...row,
    exercise_id: null,
    exercise_name: "Variante squat",
    calculation: { ...row.calculation, exercise_id: "squat" },
  };
  const pasted = pasteCells([free], 0, 1, "Panca libera")[0];
  assert.equal(pasted.calculation?.exercise_id, null);
  const filled = fillCells(
    [free, { ...newRow(), calculation: { exercise_id: "bench" } }],
    { top: 1, bottom: 1, left: 1, right: 1 },
    "down",
  );
  assert.equal(filled[1].calculation?.exercise_id, "squat");
  assert.equal(free.calculation.exercise_id, "squat");
  const right = fillCells(
    [free],
    { top: 0, bottom: 0, left: 1, right: 1 },
    "right",
  );
  assert.equal(right[0].calculation?.exercise_id, "squat");
});

test("la categoria Stacco prevale sul 1RM del sumo e la scelta manuale prevale sulla categoria", () => {
  const [, bench, deadlift] = clientLifts;
  const sumo = "fedb:Sumo_Deadlift";
  const variant = {
    ...source,
    exercise_id: sumo,
    classification_id: "classification:stacco",
  };
  const data = {
    ...snapshot,
    maxima: [
      { ...snapshot.maxima[0], exercise_id: deadlift.id, kg: 200 },
      { ...snapshot.maxima[0], exercise_id: sumo, kg: 120 },
      { ...snapshot.maxima[0], exercise_id: bench.id, kg: 100 },
    ],
  };
  assert.equal(calculateRow(variant, session, data).text, "157,5–167,5 kg");
  assert.equal(
    calculateRow({ ...variant, intensity: "80%" }, session, data).kg,
    160,
  );
  assert.equal(
    calculateRow({ ...variant, exercise_id: null }, session, data).kg,
    162.5,
  );
  assert.equal(
    calculateRow(
      { ...variant, calculation: { maximum_id: bench.id } },
      session,
      data,
    ).kg,
    80,
  );
  const missing = calculateRow(variant, session, {
    ...data,
    maxima: data.maxima.slice(1),
  });
  assert.equal(missing.error, "Dato mancante: max1rm");
  assert.equal(missing.requiresMaximum, true);
});

test("classificazioni standard, regola personalizzata e copia del riferimento", () => {
  const custom = {
    ...config.rules[0],
    pattern: "meta",
    load: "max1rm / 2",
    cap: "",
    low: "",
    high: "",
  };
  const data = {
    ...snapshot,
    config: { ...config, rules: [custom, ...config.rules] },
    maxima: clientLifts.map((l, i) => ({
      ...snapshot.maxima[0],
      exercise_id: l.id,
      kg: 100 + 50 * i,
    })),
  };
  for (const [i, lift] of clientLifts.entries()) {
    const r = {
      ...row,
      classification_id: "classification:" + lift.name.toLowerCase(),
      intensity: "meta",
    };
    assert.equal(calculateRow(r, session, data).kg, 50 + 25 * i);
    assert.equal(
      calculateRow({ ...r, intensity: "100kg" }, session, data).requiresMaximum,
      false,
    );
    const manual = { ...r, calculation: { maximum_id: clientLifts[0].id } };
    assert.equal(
      copySession({ ...session, rows: [manual] }).rows[0].calculation
        ?.maximum_id,
      clientLifts[0].id,
    );
  }
});
