import { calendarDate } from "./program-calendar.ts";

export type AppointmentInput = {
  title: string;
  clientId: string | null;
  start: string;
  end: string;
  allDay: boolean;
  location: string;
  description: string;
};
export type Appointment = AppointmentInput & {
  id: string;
  revision: string;
  clientName: string;
  etag: string | null;
  deleted: boolean;
};
export type CalendarLink = {
  calendarId: string;
  accountId: string;
  active: boolean;
};
export type CalendarJob = {
  id: string;
  attempted: string | null;
  error: string;
  conflict: string | null;
  attempts: number;
  retryAt: number;
};
export type Agenda = {
  events: Appointment[];
  jobs: CalendarJob[];
  link: CalendarLink | null;
};
export type Version = { id: string; revision: string };
export type CalendarResult = Version &
  (
    | { ok: true; etag: string | null }
    | { ok: false; error: string; conflict: string | null; retryAt: number }
  );
export type CalendarRequests = {
  calendar: { input: undefined; output: Agenda };
  saveAppointment: {
    input: { event: AppointmentInput; previous?: Version };
    output: Agenda;
  };
  deleteAppointment: { input: Version; output: Agenda };
  linkCalendar: { input: CalendarLink; output: Agenda };
  startCalendarSync: {
    input: Version & { accountId: string; calendarId: string };
    output: Agenda;
  };
  finishCalendarSync: { input: CalendarResult; output: Agenda };
  retryCalendarSync: {
    input: Version & { confirm: string | null };
    output: Agenda;
  };
};

export class CalendarError extends Error {}
export const zone = "Europe/Rome";
const localTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: zone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const wallTime = (date: Date) =>
  localTime.format(date).replace(" ", "T");
// Resolve a wall clock against both offsets in Rome. During the autumn fold
// the earlier occurrence wins. A spring gap never matches either instant.
export function instant(time: string) {
  const base = Date.parse(time + "Z");
  for (const offset of [2, 1]) {
    const date = new Date(base - offset * 3600000);
    if (Number.isFinite(base) && wallTime(date) === time) return date;
  }
  throw new CalendarError(
    "Orario non valido in Italia. Controlla la data e il cambio dell’ora.",
  );
}
export function defaultEnd(start: string) {
  try {
    const end = wallTime(new Date(instant(start).getTime() + 3600000));
    if (end > start) return end;
  } catch {
    return "";
  }
  return new Date(Date.parse(start + "Z") + 3600000).toISOString().slice(0, 16);
}
export function dayStart(day: string) {
  return calendarDate(day, -((new Date(day + "T00:00Z").getUTCDay() + 6) % 7));
}
export function datesForWeek(day: string) {
  const first = dayStart(day);
  return Array.from({ length: 7 }, (_, i) => calendarDate(first, i));
}
export function datesForMonth(day: string) {
  const first = dayStart(day.slice(0, 7) + "-01");
  const length =
    calendarDate(first, 35).slice(0, 7) === day.slice(0, 7) ? 42 : 35;
  return Array.from({ length }, (_, i) => calendarDate(first, i));
}
export function monthShift(day: string, by: number) {
  const date = new Date(day.slice(0, 7) + "-01T00:00Z");
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 10);
}
export function overlapsDay(e: Appointment, day: string) {
  return (
    e.start.slice(0, 10) <= day && e.end > (e.allDay ? day : day + "T00:00")
  );
}
export function titleOf(e: Appointment) {
  return e.clientName ? e.clientName + " — " + e.title : e.title;
}
export function eventPayload(e: Appointment) {
  const endpoint = (time: string) =>
    e.allDay
      ? { date: time }
      : { dateTime: instant(time).toISOString(), timeZone: zone };
  return {
    summary: titleOf(e),
    location: e.location,
    description: e.description,
    start: endpoint(e.start),
    end: endpoint(e.end),
    extendedProperties: {
      private: { openCoachingId: e.id, openCoachingRevision: e.revision },
    },
  };
}
export function positionDay(events: Appointment[], day: string) {
  const minute = (s: string) =>
    Number(s.slice(11, 13)) * 60 + Number(s.slice(14));
  const slots = events
    .filter((e) => !e.allDay && overlapsDay(e, day))
    .map((event) => {
      const start = event.start.slice(0, 10) < day ? 0 : minute(event.start);
      const end = event.end.slice(0, 10) > day ? 1440 : minute(event.end);
      return { event, start, end, column: 0, columns: 1 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  let cluster: typeof slots = [],
    ends: number[] = [];
  for (const slot of slots) {
    if (ends.every((end) => end <= slot.start)) {
      cluster = [];
      ends = [];
    }
    const free = ends.findIndex((end) => end <= slot.start);
    slot.column = free < 0 ? ends.length : free;
    ends[slot.column] = Math.max(slot.end, slot.start + 20);
    cluster.push(slot);
    if (ends.length > 1) for (const item of cluster) item.columns = ends.length;
  }
  return slots;
}
export function ensureCalendar(
  ok: unknown,
  message = "Dati calendario non validi.",
): asserts ok {
  if (!ok) throw new CalendarError(message);
}
const text = (value: unknown, max: number) =>
  typeof value === "string" && value.length <= max && !value.includes("\0");
const uuid = (value: unknown) =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    value,
  );
export const validEtag = (value: unknown) =>
  typeof value === "string" && /^"[^"\s]{1,250}"$/.test(value);
function keys(obj: object, allowed: string) {
  const list = allowed.split(" ");
  return (
    Object.keys(obj).length === list.length &&
    list.every((k) => Object.hasOwn(obj, k))
  );
}
export function validateInput(e: AppointmentInput) {
  ensureCalendar(
    text(e.title, 250) && e.title.trim(),
    "Inserisci un titolo di massimo 250 caratteri.",
  );
  ensureCalendar(
    text(e.location, 500) &&
      text(e.description, 5000) &&
      typeof e.allDay === "boolean" &&
      (e.clientId === null || text(e.clientId, 250)),
  );
  for (const t of [e.start, e.end]) {
    const pattern = e.allDay
      ? /^(19|20|21)\d\d-\d\d-\d\d$/
      : /^(19|20|21)\d\d-\d\d-\d\dT\d\d:\d\d$/;
    ensureCalendar(
      typeof t === "string" && pattern.test(t),
      "Indica data e ora di inizio e fine valide.",
    );
    if (e.allDay) {
      const stamp = Date.parse(t + "T00:00Z");
      ensureCalendar(
        Number.isFinite(stamp) &&
          new Date(stamp).toISOString().slice(0, 10) === t,
        "Data non valida.",
      );
    } else instant(t);
  }
  ensureCalendar(e.end > e.start, "La fine deve essere successiva all’inizio.");
}
export function validateAgenda(data: Agenda, clients: Set<string>) {
  const { link, events, jobs } = data;
  if (link !== null)
    ensureCalendar(
      keys(link, "calendarId accountId active") &&
        typeof link.active === "boolean" &&
        text(link.accountId, 254) &&
        link.accountId.trim() &&
        typeof link.calendarId === "string" &&
        /^[a-zA-Z0-9._-]{1,250}@group\.calendar\.google\.com$/.test(
          link.calendarId,
        ),
    );
  const ids = new Map(events.map((e) => [e.id, e]));
  const pending = new Set(jobs.map((q) => q.id));
  ensureCalendar(ids.size === events.length && pending.size === jobs.length);
  for (const e of events) {
    ensureCalendar(
      keys(
        e,
        "title clientId start end allDay location description id revision clientName etag deleted",
      ),
    );
    validateInput(e);
    ensureCalendar(
      uuid(e.id) &&
        uuid(e.revision) &&
        typeof e.deleted === "boolean" &&
        text(e.clientName, 500),
    );
    ensureCalendar(
      e.clientId === null
        ? e.clientName === ""
        : clients.has(e.clientId) && e.clientName.trim(),
      "Cliente dell’appuntamento non valido.",
    );
    ensureCalendar(e.etag === null || (link && validEtag(e.etag)));
    ensureCalendar((e.etag && !e.deleted) || pending.has(e.id));
  }
  for (const q of jobs) {
    const e = ids.get(q.id);
    ensureCalendar(
      e &&
        keys(q, "id attempted error conflict attempts retryAt") &&
        text(q.error, 500) &&
        (q.attempted === null || (link && uuid(q.attempted))) &&
        (q.conflict === null ||
          (link &&
            q.error &&
            (q.conflict === "missing" || validEtag(q.conflict)))) &&
        Number.isSafeInteger(q.attempts) &&
        q.attempts >= 0 &&
        Number.isSafeInteger(q.retryAt) &&
        q.retryAt >= 0,
    );
    ensureCalendar(!e.deleted || e.etag || q.attempted);
  }
}
export function pendingJob(
  id: string,
  attempted: string | null = null,
): CalendarJob {
  return { id, attempted, error: "", conflict: null, attempts: 0, retryAt: 0 };
}
