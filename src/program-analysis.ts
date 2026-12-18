import { classificationColor } from "./classifications.ts";
import type { Program } from "./model.ts";
import { hasPrescription } from "./programs.ts";
import { dayLabel, orderedSessions } from "./program-calendar.ts";

export const mainClasses = [
  "classification:squat",
  "classification:panca",
  "classification:stacco",
];
export type ClassId = string | null;
export type AnalysisRow = {
  weekId: string;
  sessionId: string;
  day: string;
  rowId: string;
  number: number;
  exercise: string;
  exerciseId: string | null;
  sets: number;
};
export type Series = {
  weeks: number[];
  total: number;
  average: number;
};
export type VolumeClass = Series & {
  id: ClassId;
  name: string;
  color: string;
  rows: AnalysisRow[];
};
export type ProgramAnalysis = {
  classes: VolumeClass[];
  totals: Series;
  incomplete: AnalysisRow[];
};

function order(
  a: Pick<VolumeClass, "id" | "name">,
  b: Pick<VolumeClass, "id" | "name">,
) {
  const rank = (id: ClassId) => {
    if (id === null) return 4;
    const index = mainClasses.indexOf(id);
    return index < 0 ? 3 : index;
  };
  return rank(a.id) - rank(b.id) || a.name.localeCompare(b.name, "it");
}

function emptySeries(length: number): Series {
  return { weeks: Array<number>(length).fill(0), total: 0, average: 0 };
}
function add(series: Series, week: number, sets: number) {
  series.weeks[week] += sets;
  series.total += sets;
  series.average = series.total / series.weeks.length;
}
export function analyzeProgram(program: Program): ProgramAnalysis {
  const classes = new Map<ClassId, VolumeClass>();
  const totals = emptySeries(program.weeks.length);
  const incomplete: AnalysisRow[] = [];
  program.weeks.forEach((week, index) => {
    for (const session of orderedSessions(week)) {
      const day =
        program.start_date && session.day_index != null
          ? dayLabel(program.start_date, index, session.day_index)
          : session.name;
      session.rows.forEach((row, i) => {
        if (!hasPrescription(row)) return;
        const entry: AnalysisRow = {
          weekId: week.id,
          sessionId: session.id,
          day,
          rowId: row.id,
          number: i + 1,
          exerciseId: row.exercise_id,
          exercise: row.exercise_name.trim() || "Senza esercizio",
          sets: row.sets ?? 0,
        };
        const id = row.classification_id;
        let group = classes.get(id);
        if (!group) {
          group = {
            ...emptySeries(program.weeks.length),
            id,
            name:
              id === null ? "Senza classificazione" : row.classification_name,
            color: row.classification_color ?? classificationColor(id ?? ""),
            rows: [],
          };
          classes.set(id, group);
        }
        if (row.sets === null) {
          incomplete.push(entry);
          return;
        }
        group.rows.push(entry);
        add(group, index, row.sets);
        add(totals, index, row.sets);
      });
    }
  });
  return { classes: [...classes.values()].sort(order), totals, incomplete };
}

function compareSeries(current: Series, reference: Series) {
  const variation =
    reference.average === 0
      ? null
      : (current.average - reference.average) / reference.average;
  return {
    current: current.average,
    reference: reference.average,
    variation,
    weeks: Array.from(
      { length: Math.max(current.weeks.length, reference.weeks.length) },
      (_, index) => {
        const a = current.weeks[index] ?? null;
        const b = reference.weeks[index] ?? null;
        return {
          current: a,
          reference: b,
          difference: a === null || b === null ? null : a - b,
        };
      },
    ),
  };
}
export function comparePrograms(
  current: ProgramAnalysis,
  reference: ProgramAnalysis,
) {
  const a = new Map(current.classes.map((c) => [c.id, c]));
  const b = new Map(reference.classes.map((c) => [c.id, c]));
  const classes = [...new Set([...a.keys(), ...b.keys()])]
    .map((id) => {
      const row = a.get(id) ?? b.get(id)!;
      return {
        id,
        name: row.name,
        color: row.color,
        ...compareSeries(
          a.get(id) ?? emptySeries(current.totals.weeks.length),
          b.get(id) ?? emptySeries(reference.totals.weeks.length),
        ),
      };
    })
    .sort(order);
  return { classes, totals: compareSeries(current.totals, reference.totals) };
}
export type ProgramComparison = ReturnType<typeof comparePrograms>;

export function comparisonOptions(programs: Program[], current: Program) {
  const date = (p: Program) => p.start_date ?? p.updated_at.slice(0, 10);
  const options = programs
    .filter(
      (p) =>
        current.client_id &&
        p.client_id === current.client_id &&
        p.id !== current.id,
    )
    .sort(
      (a, b) =>
        date(b).localeCompare(date(a)) ||
        b.updated_at.localeCompare(a.updated_at),
    );
  const previous = options.find(
    (p) =>
      p.start_date && current.start_date && p.start_date < current.start_date,
  );
  return { options, previous };
}
