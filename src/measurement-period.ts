export type MeasurementPeriod = "all" | 1 | 3 | 6;

export function periodStart(today: string, months: number) {
  const end = new Date(`${today}T00:00:00Z`);
  const start = new Date(end);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - months);
  const last = new Date(start);
  last.setUTCMonth(last.getUTCMonth() + 1);
  last.setUTCDate(0);
  start.setUTCDate(Math.min(end.getUTCDate(), last.getUTCDate()));
  return start.toISOString().slice(0, 10);
}
