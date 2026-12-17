import {
  ensureCalendar,
  pendingJob,
  validateInput,
  validEtag,
  type Agenda,
  type CalendarRequests,
  type Appointment,
} from "./appointments.ts";
import type { Request } from "./model.ts";

type Mutation = Extract<
  Request,
  { action: Exclude<keyof CalendarRequests, "calendar"> }
>;

// The worker owns IDs, client snapshots and remote metadata. The caller can
// only edit the appointment fields, against a specific local revision.
export function changeAgenda(
  data: Agenda,
  r: Mutation,
  lookup: (id: string) => string | undefined,
): Agenda {
  const { events, jobs, link } = data;
  if (r.action === "linkCalendar") {
    ensureCalendar(
      r.input.active &&
        (!link ||
          (link.accountId === r.input.accountId &&
            link.calendarId === r.input.calendarId)),
      "Il calendario è associato a un altro account o archivio.",
    );
    return { ...data, link: r.input };
  }
  const version = r.action === "saveAppointment" ? r.input.previous : r.input;
  const event = events.find((e) => e.id === version?.id);
  const job = jobs.find((q) => q.id === version?.id);
  function replace(next?: Appointment, pending?: typeof job): Agenda {
    return {
      link,
      events: events.filter((e) => e !== event).concat(next ?? []),
      jobs: jobs.filter((q) => q !== job).concat(pending ?? []),
    };
  }
  const stale = "L’appuntamento è cambiato. Riaprilo e riprova.";
  const current = event && event.revision === version?.revision;
  if (r.action === "saveAppointment") {
    ensureCalendar(!version || (current && !event.deleted), stale);
    const input = r.input.event;
    validateInput(input);
    const clientName = input.clientId === null ? "" : lookup(input.clientId);
    ensureCalendar(clientName !== undefined, "Cliente non disponibile.");
    const id = event?.id ?? crypto.randomUUID();
    return replace(
      {
        ...input,
        title: input.title.trim(),
        clientName,
        id,
        revision: crypto.randomUUID(),
        etag: event?.etag ?? null,
        deleted: false,
      },
      job?.conflict ? job : pendingJob(id, job?.attempted),
    );
  }
  ensureCalendar(event, stale);
  if (r.action === "deleteAppointment") {
    ensureCalendar(current && !event.deleted, stale);
    if (!event.etag && !job?.attempted) return replace();
    return replace(
      { ...event, deleted: true, revision: crypto.randomUUID() },
      job?.conflict ? job : pendingJob(event.id, job?.attempted),
    );
  }
  ensureCalendar(job && link?.active, stale);
  if (r.action === "finishCalendarSync") {
    const result = r.input;
    ensureCalendar(result.revision === job.attempted, stale);
    // A local edit may have arrived while the HTTP request was in flight.
    // Preserve it and advance only the remote precondition.
    if (result.ok) {
      if (event.deleted && result.etag === null) return replace();
      ensureCalendar(validEtag(result.etag));
      return replace(
        { ...event, etag: result.etag },
        current ? undefined : pendingJob(event.id, job.attempted),
      );
    }
    if (!current) return data;
    return replace(event, {
      ...job,
      error: result.error,
      attempts: job.attempts + 1,
      retryAt: result.retryAt,
      conflict: result.conflict,
    });
  }
  ensureCalendar(current, stale);
  if (r.action === "startCalendarSync") {
    ensureCalendar(
      !job.conflict &&
        link.accountId === r.input.accountId &&
        link.calendarId === r.input.calendarId,
    );
    return replace(event, { ...job, attempted: event.revision });
  }
  ensureCalendar(job.conflict === r.input.confirm, stale);
  if (job.conflict === "missing") {
    if (event.deleted) return replace();
    // Google retains tombstones, so a confirmed recreation needs a new ID.
    const id = crypto.randomUUID();
    return replace(
      { ...event, id, etag: null, revision: crypto.randomUUID() },
      pendingJob(id),
    );
  }
  return replace(
    job.conflict
      ? { ...event, etag: job.conflict, revision: crypto.randomUUID() }
      : event,
    pendingJob(event.id, job.attempted),
  );
}
