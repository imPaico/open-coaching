import { classificationColor } from "./classifications.ts";
import type { Program, ProgramRow } from "./model.ts";
import { resolveMaximum, type Calculation } from "./intensity.ts";
import { hasPrescription } from "./programs.ts";
import { dayLabel, orderedSessions } from "./program-calendar.ts";

export const mainClasses = [
  "classification:squat",
  "classification:panca",
  "classification:stacco",
];
export type ClassId = string | null;
export type AnalysisMetric = "sets" | "tonnage" | "relativeVolume";
export type AnalysisRow = {
  weekId: string;
  sessionId: string;
  day: string;
  rowId: string;
  number: number;
  exercise: string;
  exerciseId: string | null;
  sets: number;
  reps: number | null;
  kg?: number;
  maximum?: number;
  value: number;
};
export type Series = {
  weeks: number[];
  total: number;
  average: number;
  incompleteWeeks?: Set<number>;
};
export type VolumeClass = Series & {
  id: ClassId;
  name: string;
  color: string;
  rows: AnalysisRow[];
};
export type ProgramAnalysis = {
  metric: AnalysisMetric;
  classes: VolumeClass[];
  totals: Series;
  incomplete: (AnalysisRow & { reason: string })[];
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
function add(series: Series, week: number, value: number) {
  series.weeks[week] += value;
  series.total += value;
  series.average = series.total / series.weeks.length;
}

// All valid contributions are positive. Zero with exclusions means no usable data.
export function reading(series: Series, at: number | "average" | "total") {
  const value = typeof at === "number" ? series.weeks[at] : series[at];
  const incomplete =
    typeof at === "number"
      ? series.incompleteWeeks?.has(at)
      : !!series.incompleteWeeks?.size;
  return {
    value: value === undefined || (incomplete && !value) ? null : value,
    partial: !!incomplete && value > 0,
  };
}

function contribution(
  row: ProgramRow,
  metric: AnalysisMetric,
  calculation: Calculation | undefined,
  snapshot: Program["calculation"],
) {
  if (row.sets === null) return "Serie mancanti";
  if (metric === "sets") return { value: row.sets };
  if (row.reps === null) return "Ripetizioni mancanti";
  if (calculation?.error) return calculation.error;
  const kg = calculation?.kg;
  if (kg === undefined)
    return calculation?.low !== undefined
      ? "Intervallo senza carico centrale"
      : "Carico non disponibile";
  const tonnage = row.sets * row.reps * kg;
  if (metric === "tonnage") return { value: tonnage, kg };
  const maximum = resolveMaximum(row, snapshot)?.kg;
  if (!maximum) return "1RM non disponibile";
  return { value: tonnage / maximum, kg, maximum };
}

export function analyzeProgram(
  program: Program,
  metric: AnalysisMetric = "sets",
  calculations?: Record<string, Calculation>,
): ProgramAnalysis {
  const classes = new Map<ClassId, VolumeClass>();
  const totals = emptySeries(program.weeks.length);
  const incomplete: ProgramAnalysis["incomplete"] = [];
  program.weeks.forEach((week, index) => {
    for (const session of orderedSessions(week)) {
      const day =
        program.start_date && session.day_index != null
          ? dayLabel(program.start_date, index, session.day_index)
          : session.name;
      session.rows.forEach((row, i) => {
        if (!hasPrescription(row)) return;
        const entry = {
          weekId: week.id,
          sessionId: session.id,
          day,
          rowId: row.id,
          number: i + 1,
          exerciseId: row.exercise_id,
          exercise: row.exercise_name.trim() || "Senza esercizio",
          sets: row.sets ?? 0,
          reps: row.reps,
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
        const result = contribution(
          row,
          metric,
          calculations?.[row.id],
          program.calculation,
        );
        if (typeof result === "string") {
          incomplete.push({ ...entry, value: 0, reason: result });
          (group.incompleteWeeks ??= new Set()).add(index);
          (totals.incompleteWeeks ??= new Set()).add(index);
          return;
        }
        group.rows.push({ ...entry, ...result });
        add(group, index, result.value);
        add(totals, index, result.value);
      });
    }
  });
  return {
    metric,
    classes: [...classes.values()].sort(order),
    totals,
    incomplete,
  };
}

function compareSeries(current: Series, reference: Series) {
  function pair(at: number | "average") {
    const a = reading(current, at);
    const b = reading(reference, at);
    return {
      current: a.value,
      reference: b.value,
      ...(a.partial && { currentPartial: true }),
      ...(b.partial && { referencePartial: true }),
    };
  }
  const average = pair("average");
  const variation =
    average.current === null ||
    !average.reference ||
    average.currentPartial ||
    average.referencePartial
      ? null
      : (average.current - average.reference) / average.reference;
  return {
    ...average,
    variation,
    weeks: Array.from(
      { length: Math.max(current.weeks.length, reference.weeks.length) },
      (_, index) => {
        const week = pair(index);
        return {
          ...week,
          difference:
            week.current === null ||
            week.reference === null ||
            week.currentPartial ||
            week.referencePartial
              ? null
              : week.current - week.reference,
        };
      },
    ),
  };
}
export function comparePrograms(
  current: ProgramAnalysis,
  reference: ProgramAnalysis,
) {
  if (current.metric !== reference.metric)
    throw new Error("Confronta blocchi con la stessa metrica");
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
