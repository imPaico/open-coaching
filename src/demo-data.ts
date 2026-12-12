import type { Snapshot, Program, ProgramRow } from "./model.ts";
import { defaultCalculator, calculateSession } from "./intensity.ts";
import { clientLifts, currentMaxima } from "./client-history.ts";
import { upgradeClientRm } from "./client-rm.ts";
import { bodyFields } from "./body-measurements.ts";
import { calendarDate, currentRomeDate } from "./program-calendar.ts";

export const demoClientId = "demo:luca:v1";
export type DemoOptions = { date?: string };
export type DemoResult = {
  status: "created" | "exists";
  clientId: string;
  counts: {
    programs: number;
    weeks: number;
    sessions: number;
    rows: number;
    measurements: number;
    bodyMeasurements: number;
  };
};
export function demoDate(options: DemoOptions): string {
  if (
    !options ||
    typeof options !== "object" ||
    Array.isArray(options) ||
    Object.keys(options).some((k) => k !== "date")
  )
    throw new Error("Opzioni demo non valide.");
  const date = options.date ?? currentRomeDate();
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    date < "1901-01-01" ||
    date > "9998-12-31" ||
    !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
  )
    throw new Error("Usa una data valida YYYY-MM-DD tra 1901 e 9998.");
  return date;
}
export function demoCounts(data: Snapshot): DemoResult["counts"] {
  const client = data.clients?.find((c) => c.id === demoClientId);
  const programs = data.programs.filter((p) => p.client_id === demoClientId);
  const weeks = programs.flatMap((p) => p.weeks);
  const sessions = weeks.flatMap((w) => w.sessions);
  return {
    programs: programs.length,
    weeks: weeks.length,
    sessions: sessions.length,
    rows: sessions.reduce((n, s) => n + s.rows.length, 0),
    measurements: client?.history?.length ?? 0,
    bodyMeasurements: client?.bodyMeasurements?.length ?? 0,
  };
}
export function createDemoData(data: Snapshot, options: DemoOptions) {
  const date = demoDate(options);
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const start = calendarDate(date, -((weekday + 6) % 7) - 51 * 7);
  const config = defaultCalculator();
  const exerciseIds = [
    ...clientLifts.map((l) => l.id),
    "fedb:Bent_Over_Barbell_Row",
    "fedb:Dumbbell_Bench_Press",
  ];
  const exercises = exerciseIds.map((id) => {
    const e = data.exercises.find((e) => e.id === id);
    if (!e)
      throw new Error(`Esercizio necessario alla demo non disponibile: ${id}.`);
    return e;
  });
  const dates = Array.from({ length: 12 }, (_, month) => {
    const d = new Date(`${start}T00:00:00Z`);
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + month);
    const last = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate();
    d.setUTCDate(Math.min(day, last));
    return d.toISOString().slice(0, 10);
  });
  const history = dates.flatMap((day, month) =>
    clientLifts.map((lift, i) => ({
      id: `${demoClientId}:rm:${month}:${i}`,
      exercise_id: lift.id,
      date: day,
      kg:
        [120, 80, 150][i] +
        month * [2.5, 2.5, 5][i] -
        (month % 4 === 2 ? 2.5 : 0),
      step: 2.5,
    })),
  );
  const base = [33, 32.5, 55, 54.5, 38, 96, 101, 37, 36.5, 28, 27.5];
  const client = upgradeClientRm(
    {
      id: demoClientId,
      name: "Luca Demo",
      email: "luca.demo@example.invalid",
      archived: false,
      history,
      maxima: currentMaxima([], history),
      bodyMeasurements: dates.map((day, month) => ({
        id: `${demoClientId}:body:${month}`,
        date: day,
        values: Object.fromEntries(
          bodyFields.map((field, i) => [
            field.key,
            Number(
              (
                base[i] +
                month * (field.key === "hips" ? -0.15 : 0.12) +
                (month % 3 === 1 ? -0.2 : 0)
              ).toFixed(1),
            ),
          ]),
        ),
      })),
    },
    config,
  );
  const folder = {
    id: `${demoClientId}:folder`,
    name: "Storico demo — 12 mesi",
    client_id: demoClientId,
    parent_id: null,
    updated_at: `${date}T12:00:00.000Z`,
  };
  const programs: Program[] = Array.from({ length: 13 }, (_, block) => {
    const blockStart = calendarDate(start, block * 28);
    const maxima = currentMaxima(
      [],
      history.filter((m) => m.date <= blockStart),
    );
    const calculation = {
      config: structuredClone(config),
      maxima,
      client_name: client.name,
      captured_at: `${blockStart}T00:00:00.000Z`,
    };
    return {
      id: `${demoClientId}:program:${block}`,
      client_id: demoClientId,
      folder_id: folder.id,
      name: `Blocco ${String(block + 1).padStart(2, "0")} — ${["Accumulo", "Forza", "Scarico"][block % 3]}`,
      start_date: blockStart,
      updated_at: folder.updated_at,
      calculation,
      weeks: Array.from({ length: 4 }, (_, week) => ({
        id: `${demoClientId}:week:${block}:${week}`,
        name: `Settimana ${week + 1}`,
        sessions: [0, 2, 4].map((day, sessionIndex) => {
          const sessionId = `${demoClientId}:session:${block}:${week}:${day}`;
          const sessionDate = calendarDate(blockStart, week * 7 + day);
          const serial = (block * 4 + week) * 3 + sessionIndex;
          const rows: ProgramRow[] = exercises.map((_, rowIndex) => {
            const e =
              exercises[
                rowIndex < 3 ? (rowIndex + sessionIndex) % 3 : rowIndex
              ];
            const c = data.classifications.find(
              (c) => c.id === e.classification_id,
            );
            return {
              id: `${sessionId}:row:${rowIndex}`,
              exercise_id: e.id,
              exercise_name: e.name,
              classification_id: c?.id ?? null,
              classification_name: c?.name ?? "",
              classification_group: c?.group ?? null,
              classification_color: c?.color ?? null,
              classification_group_name: c
                ? (data.classificationGroups?.find((g) => g.id === c.group)
                    ?.name ?? c.group)
                : null,
              sets: week === 3 ? 2 : 3,
              reps: rowIndex < 3 ? (week === 3 ? 5 : 6) : 10,
              intensity:
                rowIndex < 3
                  ? week === 3
                    ? "@6"
                    : "@8"
                  : rowIndex === 3
                    ? "50 kg"
                    : "25 kg",
              calculation: rowIndex < 3 ? { exercise_id: e.id } : undefined,
              notes:
                week === 3
                  ? "Scarico: cura tecnica e recupero."
                  : "Movimento controllato; recupero 2–3 minuti.",
            };
          });
          const session = {
            id: sessionId,
            name: `Sessione ${sessionIndex + 1}`,
            day_index: day,
            rows,
          };
          const loads = calculateSession(session, calculation);
          if (sessionDate <= date && serial % 19 !== 7)
            rows.forEach((row, i) => {
              if (serial % 13 === 5 && i > 2) return;
              const adjustment =
                i === 0 && serial % 9 === 0
                  ? 1
                  : i === 1 && serial % 11 === 0
                    ? -1
                    : 0;
              row.execution = {
                countManual: adjustment !== 0,
                comment:
                  adjustment > 0
                    ? "Serie aggiuntiva completata con buona tecnica."
                    : adjustment < 0
                      ? "Una serie in meno per affaticamento."
                      : "Esecuzione regolare.",
                sets: Array.from(
                  { length: row.sets! + adjustment },
                  (_, set) => ({
                    weight: loads[row.id].kg ?? (i === 3 ? 50 : 25),
                    reps: serial % 13 === 5 && set === 1 ? null : row.reps,
                    rpe: week === 3 ? 6 : set === 0 ? 8 : 8.5,
                    manual: { weight: true, reps: true, rpe: true },
                  }),
                ),
              };
            });
          return session;
        }),
      })),
    };
  });
  return { client, folders: [folder], programs };
}
