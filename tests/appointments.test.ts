import test from "node:test";
import assert from "node:assert/strict";
import {
  datesForMonth,
  datesForWeek,
  positionDay,
  overlapsDay,
  eventPayload,
  defaultEnd,
  instant,
  validateInput,
  type Appointment,
} from "../src/appointments.ts";
const event: Appointment = {
  id: crypto.randomUUID(),
  revision: crypto.randomUUID(),
  clientName: "Marco Rossi",
  title: "Allenamento",
  clientId: "c",
  start: "2026-12-14T15:00",
  end: "2026-12-14T16:00",
  allDay: false,
  location: "Palestra",
  description: "Prova",
  etag: null,
  deleted: false,
};
test("Italian calendar, DST gap and fold, overnight and invalid dates", () => {
  assert.equal(datesForMonth("2026-12-14")[0], "2026-11-30");
  assert.equal(datesForWeek("2027-01-03")[0], "2026-12-28");
  assert.equal(defaultEnd("2026-12-31T23:40"), "2027-01-01T00:40");
  assert.equal(defaultEnd("2026-03-29T01:30"), "2026-03-29T03:30");
  assert.throws(() => instant("2026-03-29T02:05"));
  assert.equal(
    instant("2026-10-25T02:30").toISOString(),
    "2026-10-25T00:30:00.000Z",
  );
  assert.throws(() => validateInput({ ...event, end: event.start }));
  assert.throws(() =>
    validateInput({
      ...event,
      allDay: true,
      start: "2026-02-29",
      end: "2026-03-02",
    }),
  );
});
test("timed overlaps share columns, midnight end is exclusive", () => {
  const overnight = {
    ...event,
    start: "2026-12-13T23:00",
    end: "2026-12-14T15:30",
  };
  const later = { ...event, start: event.end, end: "2026-12-15T00:00" };
  const slots = positionDay([event, overnight, later], "2026-12-14");
  assert.deepEqual(
    slots.map((s) => [s.start, s.end, s.column, s.columns]),
    [
      [0, 930, 0, 2],
      [900, 960, 1, 2],
      [960, 1440, 0, 1],
    ],
  );
  assert.ok(!overlapsDay(later, "2026-12-15"));
});
test("Google body contains only event details and private replay markers", () => {
  const local = {
    ...event,
    email: "private@example.test",
    history: [1],
    maxima: [2],
  };
  assert.deepEqual(eventPayload(local), {
    summary: "Marco Rossi — Allenamento",
    location: "Palestra",
    description: "Prova",
    start: { dateTime: "2026-12-14T14:00:00.000Z", timeZone: "Europe/Rome" },
    end: { dateTime: "2026-12-14T15:00:00.000Z", timeZone: "Europe/Rome" },
    extendedProperties: {
      private: {
        openCoachingId: event.id,
        openCoachingRevision: event.revision,
      },
    },
  });
  const full = {
    ...event,
    allDay: true,
    start: "2026-12-14",
    end: "2026-12-17",
  };
  assert.ok(overlapsDay(full, "2026-12-16"));
  assert.ok(!overlapsDay(full, "2026-12-17"));
  assert.deepEqual(eventPayload(full).end, { date: "2026-12-17" });
});
