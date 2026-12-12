import type { Program, ProgramRow } from "./model.ts";
import { percent, type Calculator, type Performed } from "./intensity.ts";

export const executionFields = ["weight", "reps", "rpe"] as const;
export type ExecutionField = (typeof executionFields)[number];
export type ExecutionSet = Performed & {
  manual: Partial<Record<ExecutionField, true>>;
};
export type Execution = {
  sets: ExecutionSet[];
  comment: string;
  countManual: boolean;
};
export const emptyExecutionSet = (): ExecutionSet => ({
  weight: null,
  reps: null,
  rpe: null,
  manual: {},
});
export const executionCount = (row: ProgramRow) =>
  row.execution?.sets.length ?? Math.min(row.sets ?? 1, 100);
export const initialExecution = (row: ProgramRow): Execution =>
  row.execution ?? {
    sets: Array.from({ length: executionCount(row) }, emptyExecutionSet),
    comment: "",
    countManual: false,
  };
export function executionEstimatedMax(
  row: ProgramRow,
  chart: Calculator["chart"] | undefined,
): number | null {
  const first = row.execution?.sets[0];
  if (!chart || !first?.weight || !first.reps || !first.rpe) return null;
  if (!chart[`${first.reps}|${first.rpe}`]) return null;
  const coefficient = percent(chart, first.reps, first.rpe);
  const estimate = first.weight / coefficient;
  return coefficient > 0 && coefficient <= 1 && Number.isFinite(estimate)
    ? estimate
    : null;
}
export function executionNumber(
  text: string,
  field: ExecutionField,
): number | null {
  if (!text.trim()) return null;
  const value = Number(text.replace(",", "."));
  if (
    !Number.isFinite(value) ||
    value <= 0 ||
    (field === "reps" && !Number.isSafeInteger(value)) ||
    (field === "rpe" && value > 10)
  )
    throw new Error(
      field === "rpe"
        ? "RPE deve essere maggiore di 0 e al massimo 10."
        : field === "reps"
          ? "Le ripetizioni devono essere un intero positivo."
          : "Il carico deve essere un numero positivo.",
    );
  return value;
}
export function validateExecution(program: Program) {
  for (const week of program.weeks)
    for (const session of week.sessions)
      for (const row of session.rows) {
        const value = row.execution;
        if (value === undefined) continue;
        if (
          !value ||
          !Array.isArray(value.sets) ||
          value.sets.length < 1 ||
          value.sets.length > 100 ||
          typeof value.comment !== "string" ||
          value.comment.length > 5000 ||
          typeof value.countManual !== "boolean" ||
          Object.keys(value).some(
            (k) => !["sets", "comment", "countManual"].includes(k),
          )
        )
          throw new Error("Esecuzione non valida.");
        for (const set of value.sets) {
          if (
            !set ||
            !set.manual ||
            typeof set.manual !== "object" ||
            Array.isArray(set.manual) ||
            Object.entries(set.manual).some(
              ([k, v]) =>
                !executionFields.includes(k as ExecutionField) || v !== true,
            ) ||
            Object.keys(set).some(
              (k) => !["weight", "reps", "rpe", "manual"].includes(k),
            )
          )
            throw new Error("Serie eseguita non valida.");
          for (const key of executionFields) {
            if (
              set[key] !== null &&
              (typeof set[key] !== "number" ||
                executionNumber(String(set[key]), key) !== set[key])
            )
              throw new Error("Valore eseguito non valido.");
          }
        }
      }
}
