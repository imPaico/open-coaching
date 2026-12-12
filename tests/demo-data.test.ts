import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoData, demoCounts, demoDate } from "../src/demo-data.ts";
import { catalog, catalogTags } from "../src/catalog.ts";
import {
  initialClassifications,
  initialClassificationGroups,
  initialProgramTags,
} from "../src/classifications.ts";
import { validateClientRm } from "../src/client-rm.ts";
import { validateBodyMeasurements } from "../src/body-measurements.ts";
import {
  validateProgramCalculation,
  calculateSession,
} from "../src/intensity.ts";
import { validateExecution } from "../src/program-execution.ts";
import {
  validateProgramCalendar,
  calendarDate,
} from "../src/program-calendar.ts";
import type { Snapshot } from "../src/model.ts";
const data: Snapshot = {
  exercises: catalog,
  tags: catalogTags,
  classifications: initialClassifications,
  classificationGroups: initialClassificationGroups,
  programTags: initialProgramTags,
  clients: [],
  folders: [],
  programs: [],
};
for (const date of ["2026-10-30", "2024-02-29", "2026-01-01"])
  test(`demo coerente e riproducibile al ${date}`, () => {
    const before = structuredClone(data);
    const demo = createDemoData(data, { date });
    assert.deepEqual(demo, createDemoData(data, { date }));
    assert.deepEqual(data, before);
    assert.deepEqual(
      demoCounts({
        ...data,
        clients: [demo.client],
        folders: demo.folders,
        programs: demo.programs,
      }),
      {
        programs: 13,
        weeks: 52,
        sessions: 156,
        rows: 780,
        measurements: 36,
        bodyMeasurements: 12,
      },
    );
    validateClientRm(demo.client);
    validateBodyMeasurements(demo.client.bodyMeasurements);
    assert.equal(
      new Set(demo.client.bodyMeasurements!.map((m) => m.date.slice(0, 7)))
        .size,
      12,
    );
    const ids = new Set<string>();
    let extra = 0,
      reduced = 0,
      empty = 0,
      partial = 0;
    for (const p of demo.programs) {
      validateProgramCalendar(p);
      validateProgramCalculation(p);
      validateExecution(p);
      assert.equal(p.calculation!.maxima.length, 3);
      assert.ok(p.calculation!.maxima.every((m) => m.date <= p.start_date!));
      p.weeks.forEach((w, wi) =>
        w.sessions.forEach((s) => {
          const loads = calculateSession(s, p.calculation);
          const day = calendarDate(p.start_date!, wi * 7 + s.day_index!);
          for (const row of s.rows) {
            assert.ok(!ids.has(row.id));
            ids.add(row.id);
            if (day > date) assert.equal(row.execution, undefined);
            if (!row.execution) {
              empty++;
              continue;
            }
            assert.equal(row.execution.sets[0].weight, loads[row.id].kg);
            if (row.execution.sets.length > row.sets!) extra++;
            if (row.execution.sets.length < row.sets!) reduced++;
            if (row.execution.sets.some((s) => s.reps === null)) partial++;
          }
        }),
      );
    }
    assert.ok(extra && reduced && empty && partial);
  });
test("rifiuta opzioni e date invalide, catalogo incompleto", () => {
  for (const date of ["2026-02-30", "2026-13-01", "hello", "0000-01-01"])
    assert.throws(() => demoDate({ date }));
  assert.throws(() => demoDate({ sql: "delete" } as any));
  assert.throws(
    () => createDemoData({ ...data, exercises: [] }, { date: "2026-10-30" }),
    /Esercizio/,
  );
});
