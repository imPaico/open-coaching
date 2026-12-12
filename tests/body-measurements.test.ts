import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bodyFields,
  parseBodyValues,
  validateBodyMeasurements,
  saveBodyMeasurement,
  deleteBodyMeasurement,
} from "../src/body-measurements.ts";
import { currentRomeDate } from "../src/program-calendar.ts";
import type { Client } from "../src/intensity.ts";
const client: Client = {
  id: "a",
  name: "Anna",
  email: "",
  archived: false,
  maxima: [],
  history: [],
};
const entry = { id: "one", date: "2024-02-29", values: { armRight: 30.5 } };

test("partial measurements, decimal comma, missing legacy history and all eleven metrics", () => {
  assert.equal(bodyFields.length, 11);
  assert.deepEqual(
    parseBodyValues({ armRight: " 30,5 ", armLeft: "", neck: "35.2" }),
    { armRight: 30.5, neck: 35.2 },
  );
  assert.doesNotThrow(() => validateBodyMeasurements(undefined));
  assert.doesNotThrow(() => validateBodyMeasurements([entry]));
  assert.doesNotThrow(() =>
    validateBodyMeasurements([
      {
        ...entry,
        values: Object.fromEntries(bodyFields.map((f) => [f.key, 40])),
      },
    ]),
  );
  for (const text of ["NaN", "1e2", "0x20", "-2", "3,4,5", "Infinity", "12 cm"])
    assert.throws(() => parseBodyValues({ neck: text }));
});
test("invalid dates, empty measurements, bad metrics, values and duplicate IDs/dates are rejected", () => {
  for (const values of [
    {},
    null,
    [],
    { neck: 0 },
    { neck: -1 },
    { neck: NaN },
    { neck: Infinity },
    { neck: "30" },
    { waist: 40 },
  ])
    assert.throws(() => validateBodyMeasurements([{ ...entry, values }]));
  for (const date of [
    "2026-02-29",
    "2026-02-30",
    "0000-01-01",
    "2026-1-01",
    "bad",
    null,
  ])
    assert.throws(() => validateBodyMeasurements([{ ...entry, date }]));
  assert.throws(() => validateBodyMeasurements([{ ...entry, id: "" }]));
  assert.throws(() =>
    validateBodyMeasurements([entry, { ...entry, date: "2026-01-01" }]),
  );
  assert.throws(
    () => validateBodyMeasurements([entry, { ...entry, id: "two" }]),
    /Esiste già/,
  );
});
test("create/edit/delete preserve client data, reject missing IDs and daily collisions atomically", () => {
  const saved = saveBodyMeasurement(client, entry, false);
  assert.equal(client.bodyMeasurements, undefined);
  assert.deepEqual(saved.maxima, client.maxima);
  assert.deepEqual(saved.history, client.history);
  assert.throws(() => saveBodyMeasurement(saved, entry, false));
  assert.throws(() => saveBodyMeasurement(client, entry, true));
  assert.throws(() => deleteBodyMeasurement(client, entry.id));
  assert.throws(() =>
    saveBodyMeasurement(saved, { ...entry, id: "two" }, false),
  );
  const changed = saveBodyMeasurement(
    saved,
    { ...entry, values: { armLeft: 31 } },
    true,
  );
  assert.deepEqual(changed.bodyMeasurements, [
    { ...entry, values: { armLeft: 31 } },
  ]);
  assert.deepEqual(
    deleteBodyMeasurement(changed, entry.id).bodyMeasurements,
    [],
  );
});
test("today uses Rome even across UTC midnight and DST boundaries", () => {
  assert.equal(currentRomeDate(new Date("2026-10-20T22:30:00Z")), "2026-10-21");
  assert.equal(currentRomeDate(new Date("2026-10-25T23:30:00Z")), "2026-10-26");
  assert.equal(currentRomeDate(new Date("2026-03-29T22:30:00Z")), "2026-03-30");
});

test("periods use inclusive calendar months with clamped month ends, leap years and Rome dates", async () => {
  const { bodyPeriodStart, bodyPeriodEntries } =
    await import("../src/body-measurements-view.ts");
  assert.equal(bodyPeriodStart("2024-03-31", 1), "2024-02-29");
  assert.equal(bodyPeriodStart("2026-03-31", 1), "2026-02-28");
  assert.equal(bodyPeriodStart("2026-01-31", 3), "2025-10-31");
  assert.equal(bodyPeriodStart("2026-08-31", 6), "2026-02-28");
  const entries = ["2026-02-27", "2026-02-28", "2026-03-31", "2026-04-01"].map(
    (date) => ({ id: date, date, values: { neck: 30 } }),
  );
  assert.deepEqual(
    bodyPeriodEntries(entries, ["neck"], 1, "2026-03-31").map((e) => e.date),
    ["2026-03-31", "2026-02-28"],
  );
  assert.equal(
    bodyPeriodEntries(entries, ["neck"], "all", "2026-03-31").length,
    4,
  );
  assert.equal(bodyPeriodEntries(entries, ["armRight"], "all").length, 0);
  assert.equal(bodyPeriodEntries(entries, ["neck"], 1, "2027-01-01").length, 0);
  const rome = currentRomeDate(new Date("2026-03-30T22:30:00Z"));
  assert.equal(rome, "2026-03-31");
  assert.equal(bodyPeriodEntries(entries, ["neck"], 1, rome).length, 2);
});

test("latest side values are independent of entry order and incomplete later entries", async () => {
  const { latestBodyValue } = await import("../src/body-measurements-view.ts");
  const entries = [
    { id: "new", date: "2026-03-31", values: { armRight: 32 } },
    { id: "old", date: "2026-01-01", values: { armLeft: 30, armRight: 31 } },
    { id: "other", date: "2026-04-01", values: { neck: 40 } },
  ];
  assert.deepEqual(latestBodyValue(entries, "armRight"), {
    value: 32,
    date: "2026-03-31",
  });
  assert.deepEqual(latestBodyValue(entries, "armLeft"), {
    value: 30,
    date: "2026-01-01",
  });
  assert.equal(latestBodyValue(entries, "hips"), undefined);
  assert.equal(entries[0].id, "new");
});

test("shared chart scale makes small changes visible and handles constant values and zero", async () => {
  const { adaptiveChartDomain } = await import("../src/chart-domain.ts");
  assert.deepEqual(adaptiveChartDomain([30, 30.5]), [29.875, 30.625]);
  assert.deepEqual(adaptiveChartDomain([20, 40]), [15, 45]);
  assert.deepEqual(adaptiveChartDomain([30, 30]), [27.5, 32.5]);
  assert.deepEqual(adaptiveChartDomain([200, 200]), [195, 205]);
  assert.deepEqual(adaptiveChartDomain([0.5, 0.5]), [0, 3]);
  assert.deepEqual(adaptiveChartDomain([0.1, 1]), [0, 1.225]);
});
