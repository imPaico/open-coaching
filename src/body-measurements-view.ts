import type { BodyMeasurement, BodyMetric } from "./body-measurements.ts";
import { currentRomeDate } from "./program-calendar.ts";

import {
  periodStart as bodyPeriodStart,
  type MeasurementPeriod as BodyPeriod,
} from "./measurement-period.ts";
export {
  periodStart as bodyPeriodStart,
  type MeasurementPeriod as BodyPeriod,
} from "./measurement-period.ts";

export function bodyPeriodEntries(
  entries: BodyMeasurement[],
  keys: readonly BodyMetric[],
  period: BodyPeriod,
  today = currentRomeDate(),
) {
  const start = period === "all" ? null : bodyPeriodStart(today, period);
  return entries
    .filter(
      (entry) =>
        keys.some((key) => entry.values[key] !== undefined) &&
        (start === null || (entry.date >= start && entry.date <= today)),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function latestBodyValue(entries: BodyMeasurement[], key: BodyMetric) {
  const entry = entries
    .filter((entry) => entry.values[key] !== undefined)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return entry ? { value: entry.values[key]!, date: entry.date } : undefined;
}
