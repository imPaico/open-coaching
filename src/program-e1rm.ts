import {
  resolveMaximum,
  resolveMaximumId,
  type MaxRecord,
} from "./intensity.ts";
import type { Program, ProgramRow } from "./model.ts";
import { dayLabel, orderedSessions } from "./program-calendar.ts";
import { executionEstimatedMax } from "./program-execution.ts";

type Reading = { row: ProgramRow; number: number; kg: number };
export type EstimatePoint = {
  index: number;
  weekId: string;
  sessionId: string;
  label: string;
  kg: number;
  gapBefore: boolean;
  readings: Reading[];
  maximum?: MaxRecord;
  differentMaxima: boolean;
};
export type ExerciseTrend = {
  id: string;
  name: string;
  classes: Map<string, string>;
  points: EstimatePoint[];
};

export function analyzeE1rm(program: Program) {
  const exercises = new Map<string, ExerciseTrend>();
  const missing = new Set<string>();
  const labels: string[] = [];
  const snapshot = program.calculation;
  for (const [weekIndex, week] of program.weeks.entries()) {
    for (const session of orderedSessions(week)) {
      const index = labels.length;
      const label =
        program.start_date && session.day_index != null
          ? dayLabel(program.start_date, weekIndex, session.day_index)
          : `S${weekIndex + 1} · ${session.name}`;
      labels.push(label);
      const byExercise = new Map<ExerciseTrend, Reading[]>();
      for (const [i, row] of session.rows.entries()) {
        const name = row.exercise_name.trim().replace(/\s+/g, " ");
        if (!row.exercise_id && !name) continue;
        const id = row.exercise_id
          ? "id:" + row.exercise_id
          : "name:" + name.toLowerCase();
        let exercise = exercises.get(id);
        if (!exercise) {
          exercise = {
            id,
            name: name || "Esercizio senza nome",
            classes: new Map(),
            points: [],
          };
          exercises.set(id, exercise);
        }
        exercise.classes.set(
          row.classification_id ?? "none",
          row.classification_name || "Senza classificazione",
        );
        const readings = byExercise.get(exercise) ?? [];
        byExercise.set(exercise, readings);
        const estimate = executionEstimatedMax(row, snapshot?.config.chart);
        if (estimate !== null) {
          // Compare at the precision shown in the grid, including ties.
          readings.push({
            row,
            number: i + 1,
            kg: Math.round(estimate * 10) / 10,
          });
        }
      }
      for (const [exercise, readings] of byExercise) {
        if (!readings.length) {
          missing.add(exercise.id);
          continue;
        }
        const kg = Math.max(...readings.map((r) => r.kg));
        const winners = readings.filter((r) => r.kg === kg);
        const references = new Set(
          winners.map((r) => resolveMaximumId(r.row, snapshot)),
        );
        exercise.points.push({
          index,
          weekId: week.id,
          sessionId: session.id,
          label,
          kg,
          readings,
          gapBefore: exercise.points.length > 0 && missing.has(exercise.id),
          differentMaxima: references.size > 1,
          maximum:
            references.size > 1
              ? undefined
              : resolveMaximum(winners[0].row, snapshot),
        });
        missing.delete(exercise.id);
      }
    }
  }
  return {
    labels,
    trends: [...exercises.values()].filter((e) => e.points.length > 0),
  };
}

export function summarizeE1rm({ points }: ExerciseTrend) {
  const first = points[0].kg;
  const last = points[points.length - 1];
  function difference(base?: number) {
    if (!base) return;
    const kg = last.kg - base;
    return { kg, percent: (kg / base) * 100 };
  }
  return {
    first,
    best: Math.max(...points.map((p) => p.kg)),
    last,
    change: points.length > 1 ? difference(first) : undefined,
    fromMaximum: difference(last.maximum?.kg),
  };
}
