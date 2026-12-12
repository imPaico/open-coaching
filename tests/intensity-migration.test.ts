import { test } from "node:test";
import assert from "node:assert/strict";
import { convertIntensity } from "../src/intensity-migration.ts";
import {
  calculateProgram,
  validateCalculator,
  validateProgramCalculation,
} from "../src/intensity.ts";
import { intensityFixture } from "./intensity-fixture.ts";

test("v9 clears only affected prescriptions, removes obsolete rules and links, preserves history and snapshots", () => {
  const input = intensityFixture(),
    original = structuredClone(input);
  const next = convertIntensity(input);
  assert.deepEqual(next.report, { clearedIntensities: 3, removedRules: 6 });
  assert.deepEqual(input, original);
  assert.deepEqual(next.programs[1], original.programs[1]);
  assert.deepEqual(
    next.programs[0].calculation!.maxima,
    original.programs[0].calculation!.maxima,
  );
  const rows = next.programs[0].weeks[0].sessions[0].rows;
  assert.deepEqual(
    rows.map((r) => r.intensity),
    ["", "", "", "@8", "80kg", "memo e1rm"],
  );
  for (const [i, row] of rows.entries()) {
    const { intensity, calculation, ...content } = row;
    const {
      intensity: oldText,
      calculation: oldCalculation,
      ...oldContent
    } = original.programs[0].weeks[0].sessions[0].rows[i];
    assert.deepEqual(content, oldContent);
    assert.deepEqual(calculation, { exercise_id: oldCalculation!.exercise_id });
  }
  assert.equal(calculateProgram(next.programs[0])["row-3"].kg, 142.5);
  next.programs.forEach((p) => validateProgramCalculation(p));
  validateCalculator(next.calculator!);
  assert.deepEqual(convertIntensity(next).report, {
    clearedIntensities: 0,
    removedRules: 0,
  });
  assert.deepEqual(
    (next as typeof next & typeof input).clients,
    original.clients,
  );
  assert.deepEqual(
    (next as typeof next & typeof input).exported,
    original.exported,
  );
});

test("standard aliases/caps/ranges are cleared without a matching legacy rule; fixed loads and free text survive", () => {
  const input = intensityFixture();
  input.programs[0].calculation!.config.rules = [];
  const rows = input.programs[0].weeks[0].sessions[0].rows;
  const texts = [
    "RPE 8,5 e1rm cap 90kg",
    "77.5% 1erm 80–90kg",
    "@8 e1rm",
    "@8 cap 90kg",
    "80–90kg",
    "memo e1rm",
  ];
  rows.forEach((r, i) => (r.intensity = texts[i]));
  assert.deepEqual(
    convertIntensity(input).programs[0].weeks[0].sessions[0].rows.map(
      (r) => r.intensity,
    ),
    ["", "", "", ...texts.slice(3)],
  );
});

test("first matching rule wins and unfinished unrelated rules survive conversion", () => {
  const input = intensityFixture(),
    config = input.programs[0].calculation!.config;
  config.rules.unshift({
    ...config.rules[2],
    id: "first",
    load: "max1rm * 0.8",
  });
  config.rules.push({
    ...config.rules[2],
    id: "unfinished",
    pattern: "(",
    load: "min(",
  });
  const next = convertIntensity(input);
  assert.equal(
    next.programs[0].weeks[0].sessions[0].rows[2].intensity,
    "backoff",
  );
  assert.ok(
    next.programs[0].calculation!.config.rules.some(
      (r) => r.id === "unfinished",
    ),
  );
});
