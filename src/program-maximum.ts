import { isClientLift } from "./client-lifts.ts";
import { prepareRmChange, type RmPreview } from "./client-rm.ts";
import {
  defaultCalculator,
  validateMaxima,
  type MaxRecord,
} from "./intensity.ts";
import type { Snapshot, ProgramRow } from "./model.ts";

export type MaximumRequest = {
  programId: string;
  clientId: string;
  rowId: string;
  exerciseId: string;
  measurement?: Pick<MaxRecord, "kg" | "step" | "date">;
};
export type MaximumPreview = {
  token: string;
  changes?: Pick<RmPreview, "before" | "after">;
};

export function withMaximum(row: ProgramRow, id?: string): ProgramRow {
  const calculation = { ...row.calculation };
  if (id) calculation.maximum_id = id;
  else delete calculation.maximum_id;
  return { ...row, calculation };
}

export function prepareProgramMaximum(data: Snapshot, input: MaximumRequest) {
  const { clientId, programId, rowId, exerciseId, measurement } = input;
  const client = data.clients?.find((c) => c.id === clientId);
  const original = data.programs.find(
    (p) => p.id === programId && p.client_id === clientId,
  );
  if (!client || !original || !data.exercises.some((e) => e.id === exerciseId))
    throw new Error("Cliente, programma o esercizio non disponibile.");
  const program = structuredClone(original);
  const row = program.weeks
    .flatMap((w) => w.sessions)
    .flatMap((s) => s.rows)
    .find((r) => r.id === rowId);
  if (!row) throw new Error("Riga non disponibile.");
  const calculator = data.calculator ?? defaultCalculator();
  const existing = client.maxima.find((m) => m.exercise_id === exerciseId);
  let next = client;
  let changes: MaximumPreview["changes"];
  if (measurement !== undefined) {
    if (existing)
      throw new Error("Massimale già registrato. Usa il valore del profilo.");
    const max = {
      exercise_id: exerciseId,
      kg: measurement.kg,
      date: measurement.date,
      step: measurement.step,
    };
    validateMaxima([max]);
    if (isClientLift(exerciseId)) {
      const result = prepareRmChange(client, calculator, {
        clientId,
        exerciseId,
        step: max.step,
        deleteIds: [],
        upserts: [
          {
            editing: false,
            measurement: { ...max, reps: 1, id: crypto.randomUUID() },
          },
        ],
      });
      next = result.next;
      if (result.needsConfirmation)
        changes = { before: result.before, after: result.after };
    } else next = { ...client, maxima: [...client.maxima, max] };
  }
  const max = next.maxima.find((m) => m.exercise_id === exerciseId);
  if (!max) throw new Error("Massimale non disponibile nel profilo.");
  const now = new Date().toISOString();
  program.calculation ??= {
    client_name: client.name,
    config: structuredClone(calculator),
    maxima: [],
    captured_at: now,
  };
  const maxima = program.calculation.maxima;
  if (maxima.some((m) => m.exercise_id === exerciseId))
    throw new Error(
      "Massimale già presente nel programma. Selezionalo nell’elenco.",
    );
  maxima.push(max);
  row.calculation = withMaximum(row, exerciseId).calculation;
  program.updated_at = now;
  return { client: next, program, changes };
}
