import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newProgram,
  newWeek,
  copyProgram,
  moveProgramRow,
} from "../src/programs.ts";
import {
  initialExecution,
  validateExecution,
  executionNumber,
  executionEstimatedMax,
} from "../src/program-execution.ts";
import { defaultCalculator, programFingerprint } from "../src/intensity.ts";
import {
  recoverLegacyExecution,
  validateLegacyExport,
  validateLegacySettings,
  type LegacyExport,
} from "../src/legacy-backup.ts";
import type { Program } from "../src/model.ts";
function recoverOne(program: Program, item: LegacyExport) {
  return recoverLegacyExecution([program], [item])[0];
}
function fixture() {
  const program = {
    ...newProgram("Prova", null, "cliente"),
    start_date: undefined,
    weeks: [newWeek()],
  };
  const row = program.weeks[0].sessions[0].rows[0];
  row.sets = 2;
  const item: LegacyExport = {
    id: "export",
    programId: program.id,
    accountId: "account",
    email: "coach@example.com",
    folderId: "folder",
    createdAt: "2026-10-25T10:00:00.000Z",
    fileId: "file",
    stage: "complete",
    mode: "link",
    recipient: "",
    program: null,
    sets: { [row.id]: 2 },
    manifest: {
      fingerprint: programFingerprint(program),
      client_id: program.client_id!,
      rows: [{ id: row.id, sets: 2, exercise_id: null }],
    },
    results: {
      read_at: "2026-10-25T11:00:00.000Z",
      rows: {
        [row.id]: [
          { weight: 50, reps: 5, rpe: 8 },
          { weight: 55, reps: 4, rpe: 9 },
        ],
      },
    },
  };
  return { program, row, item };
}
test("e1RM uses only the first executed set and the program chart without changing data", () => {
  const { program, row } = fixture();
  const chart = defaultCalculator().chart;
  assert.equal(executionEstimatedMax(row, chart), null);
  row.execution = initialExecution(row);
  row.execution.sets[1] = { weight: 100, reps: 1, rpe: 10, manual: {} };
  assert.equal(executionEstimatedMax(row, chart), null);
  const first = row.execution.sets[0];
  first.weight = 72.5;
  first.reps = 5;
  assert.equal(executionEstimatedMax(row, chart), null);
  first.rpe = 8;
  const before = structuredClone(program);
  assert.equal(executionEstimatedMax(row, chart), 72.5 / 0.811);
  assert.equal(executionEstimatedMax(row, { "5|8": 0.8 }), 90.625);
  assert.deepEqual(program, before);
  assert.equal(executionEstimatedMax(row, undefined), null);
  assert.equal(executionEstimatedMax(row, {}), null);
  first.rpe = 8.1;
  assert.equal(executionEstimatedMax(row, chart), null);
  first.rpe = 8;
  first.weight = null;
  assert.equal(executionEstimatedMax(row, chart), null);
  first.weight = 72.5;
  first.reps = null;
  assert.equal(executionEstimatedMax(row, chart), null);
});
test("merge: manual values and intentional clearing win, imported cells update", () => {
  const { program, row, item } = fixture();
  row.execution = initialExecution(row);
  row.execution.sets[0] = {
    weight: 60,
    reps: null,
    rpe: null,
    manual: { weight: true, reps: true },
  };
  const fingerprint = programFingerprint(program);
  const result = recoverOne(program, item);
  assert.deepEqual(result.weeks[0].sessions[0].rows[0].execution!.sets[0], {
    weight: 60,
    reps: null,
    rpe: 8,
    manual: { weight: true, reps: true },
  });
  assert.equal(programFingerprint(result), fingerprint);
  assert.deepEqual(recoverOne(result, item), result);
  assert.equal(row.execution.sets[0].rpe, null);
});
test("manual count does not reintroduce removed sets, extra local sets survive", () => {
  const { program, row, item } = fixture();
  row.execution = { ...initialExecution(row), countManual: true };
  row.execution.sets.pop();
  assert.equal(
    recoverOne(program, item).weeks[0].sessions[0].rows[0].execution!.sets
      .length,
    1,
  );
  row.execution.sets.push(
    ...initialExecution({ ...row, execution: undefined }).sets,
  );
  assert.equal(
    recoverOne(program, item).weeks[0].sessions[0].rows[0].execution!.sets
      .length,
    3,
  );
});
test("incompatible prescriptions and wrong program IDs never merge", () => {
  const { program, row, item } = fixture();
  assert.equal(recoverOne(program, { ...item, programId: "another" }), program);
  row.intensity = "70%";
  assert.equal(recoverOne(program, item), program);
});
test("recover latest compatible cache, copy only prescription and preserve moved results", () => {
  const { program, row, item } = fixture();
  const older = structuredClone(item);
  older.results!.read_at = "2026-10-25T12:00:00.000+02:00";
  older.results!.rows[row.id][0].weight = 10;
  const pending = structuredClone(item);
  pending.stage = "sharing";
  pending.results!.read_at = "2027-01-01T00:00:00.000Z";
  const result = recoverLegacyExecution([program], [older, pending, item])[0];
  assert.equal(
    result.weeks[0].sessions[0].rows[0].execution!.sets[0].weight,
    50,
  );
  assert.equal(
    copyProgram(result).weeks[0].sessions[0].rows[0].execution,
    undefined,
  );
  const week = result.weeks[0];
  week.sessions.push(newWeek().sessions[0]);
  const moved = moveProgramRow(
    week,
    { sessionId: week.sessions[0].id, rowId: row.id },
    { sessionId: week.sessions[1].id, beforeRowId: null },
  );
  assert.deepEqual(
    moved.sessions[1].rows[1].execution,
    result.weeks[0].sessions[0].rows[0].execution,
  );
});
test("validation rejects invalid numbers, oversized data and malformed manual masks", () => {
  const { program, row } = fixture();
  row.execution = initialExecution(row);
  assert.equal(executionNumber("42,5", "weight"), 42.5);
  assert.equal(executionNumber("", "reps"), null);
  for (const [text, field] of [
    ["0", "weight"],
    ["-1", "reps"],
    ["1.5", "reps"],
    ["11", "rpe"],
    ["Infinity", "weight"],
  ] as const)
    assert.throws(() => executionNumber(text, field));
  validateExecution(program);
  for (const execution of [
    { ...row.execution, sets: [] },
    { ...row.execution, comment: "x".repeat(5001) },
    { ...row.execution, sets: Array(101).fill(row.execution.sets[0]) },
    {
      ...row.execution,
      sets: [{ ...row.execution.sets[0], manual: { weight: false } }],
    },
    {
      ...row.execution,
      sets: [{ ...row.execution.sets[0], weight: undefined }],
    },
  ]) {
    assert.throws(() =>
      validateExecution({
        ...program,
        weeks: [
          {
            ...program.weeks[0],
            sessions: [
              {
                ...program.weeks[0].sessions[0],
                rows: [{ ...row, execution } as any],
              },
            ],
          },
        ],
      }),
    );
  }
});

test("historical settings are validated as data, including archives without account details", () => {
  const historical = {
    accountId: "",
    email: "",
    folderName: "",
    folderId: "",
    enabled: true,
    config: { clientId: "old.apps.example", apiKey: "key", appId: "123" },
  };
  const before = structuredClone(historical);
  validateLegacySettings(historical);
  validateLegacySettings({ ...historical, enabled: undefined });
  validateLegacySettings({ ...historical, config: undefined });
  assert.deepEqual(historical, before);
  for (const extra of [
    { token: "unexpected" },
    { config: { ...historical.config, secret: "unexpected" } },
    { config: { ...historical.config, appId: "bad" } },
    { folderId: "orphan" },
  ])
    assert.throws(() => validateLegacySettings({ ...historical, ...extra }));
});

test("recovery validates the recorded prescription, client and results before restoring", () => {
  const { item, row } = fixture();
  validateLegacyExport(item);
  const variants = [
    { manifest: { ...item.manifest!, client_id: "another" } },
    {
      manifest: {
        ...item.manifest!,
        rows: [...item.manifest!.rows, ...item.manifest!.rows],
      },
    },
    {
      manifest: {
        ...item.manifest!,
        rows: [{ id: row.id, sets: 1, exercise_id: null }],
      },
    },
    { results: { ...item.results!, rows: { [row.id]: [] } } },
    {
      results: {
        ...item.results!,
        rows: { unknown: item.results!.rows[row.id] },
      },
    },
    { results: { ...item.results!, read_at: "invalid" } },
    { token: "unexpected" },
  ];
  for (const extra of variants)
    assert.throws(() => validateLegacyExport({ ...item, ...extra }));
});

test("the newest incompatible record cannot displace compatible local results", () => {
  const { item, program } = fixture();
  const newer = structuredClone(item);
  newer.results!.read_at = "2026-10-25T13:00:00.000Z";
  const revision = structuredClone(program);
  revision.weeks[0].sessions[0].rows[0].notes = "Revision";
  newer.manifest!.fingerprint = programFingerprint(revision);
  const unrelated = { ...program, id: "another" };
  const [unmodified, recovered] = recoverLegacyExecution(
    [unrelated, program],
    [newer, item],
  );
  assert.equal(unmodified, unrelated);
  assert.deepEqual(recovered, recoverOne(program, item));
  assert.ok(recovered.weeks[0].sessions[0].rows[0].execution);
});
