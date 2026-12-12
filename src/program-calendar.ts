import type { Program, ProgramSession, ProgramWeek } from "./model.ts";

export const weekdays = [
  "Lunedì",
  "Martedì",
  "Mercoledì",
  "Giovedì",
  "Venerdì",
  "Sabato",
  "Domenica",
];
export function calendarDate(start: string, offset: number) {
  const date = new Date(`${start}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
const romeDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const italianDate = new Intl.DateTimeFormat("it-IT", {
  timeZone: "UTC",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
export function currentRomeDate(now = new Date()) {
  const parts = romeDate.formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function currentMonday(now = new Date()) {
  const today = currentRomeDate(now);
  const day = new Date(`${today}T00:00:00Z`).getUTCDay();
  return calendarDate(today, -((day + 6) % 7));
}
export function dayLabel(start: string, week: number, day: number) {
  const date = new Date(`${calendarDate(start, week * 7 + day)}T00:00:00Z`);
  return `${weekdays[day]} – ${italianDate.format(date)}`;
}
export function orderedSessions(week: ProgramWeek): ProgramSession[] {
  return [...week.sessions].sort(
    (a, b) => (a.day_index ?? 0) - (b.day_index ?? 0),
  );
}
export function validateProgramCalendar(program: Program) {
  const start = program.start_date;
  if (start != null) {
    if (
      typeof start !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
      start.startsWith("0000")
    )
      throw new Error("Data iniziale del programma non valida.");
    const date = new Date(`${start}T00:00:00Z`);
    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== start ||
      date.getUTCDay() !== 1
    )
      throw new Error("La data iniziale deve essere un lunedì valido.");
    // All dates displayed by the program must remain in the supported calendar.
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(
        calendarDate(start, program.weeks.length * 7 - 1),
      )
    )
      throw new Error("Date del programma fuori intervallo.");
  }
  for (const week of program.weeks) {
    const days = new Set<number>();
    for (const session of week.sessions) {
      const day = session.day_index;
      if (
        start == null
          ? day != null
          : !Number.isInteger(day) || day! < 0 || day! > 6 || days.has(day!)
      )
        throw new Error(
          "Ogni giorno può contenere una sola sessione, da lunedì a domenica.",
        );
      if (day != null) days.add(day);
    }
  }
}
