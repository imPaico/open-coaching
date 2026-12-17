import { calendarApi, GoogleError } from "./google-workspace";
import {
  eventPayload,
  validEtag,
  zone,
  type Appointment,
  type CalendarLink,
} from "./appointments";

type RemoteEvent = {
  id: string;
  etag: string;
  status?: string;
  summary?: string;
  location?: string;
  description?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  extendedProperties?: {
    private?: { openCoachingId?: string; openCoachingRevision?: string };
  };
};
export class Conflict extends Error {
  observed: string;
  constructor(observed: string) {
    super(
      observed === "missing"
        ? "Evento rimosso su Google. Vuoi ricrearlo?"
        : "Modifica rilevata su Google. Conferma prima di sovrascriverla.",
    );
    this.observed = observed;
  }
}
const calendarPath = (id: string) => "/" + encodeURIComponent(id);
export async function connectCalendar(
  accountId: string,
  link: CalendarLink | null,
) {
  if (link && link.accountId !== accountId)
    throw new Error("Riconnettiti con l’account associato al calendario.");
  const result = link
    ? await calendarApi<{ id: string }>(
        accountId,
        calendarPath(link.calendarId),
      )
    : await calendarApi<{ id: string }>(accountId, "", "POST", {
        summary: "Open Coaching",
        timeZone: zone,
      });
  if (!result.id || (link && result.id !== link.calendarId))
    throw new Error("Calendario non disponibile. Verifica l’account.");
  return { calendarId: result.id, accountId, active: true };
}
const absent = (e: unknown) =>
  e instanceof GoogleError && (e.status === 404 || e.status === 410);
function matches(remote: RemoteEvent, event: Appointment) {
  const desired = eventPayload(event);
  return (
    remote.extendedProperties?.private?.openCoachingRevision ===
      event.revision &&
    remote.summary === desired.summary &&
    (remote.location ?? "") === desired.location &&
    (remote.description ?? "") === desired.description &&
    (["start", "end"] as const).every((k) =>
      event.allDay
        ? remote[k]?.date === desired[k].date
        : Date.parse(remote[k]?.dateTime ?? "") ===
          Date.parse(desired[k].dateTime!),
    )
  );
}
export async function syncEvent(
  link: CalendarLink,
  event: Appointment,
): Promise<string | null> {
  const id = event.id.replaceAll("-", "");
  const collection = calendarPath(link.calendarId) + "/events";
  const path = collection + "/" + id;
  const send = (path: string, method = "GET", body?: object, etag?: string) =>
    calendarApi<RemoteEvent>(
      link.accountId,
      method === "GET" ? path : path + "?sendUpdates=none",
      method,
      body,
      etag,
    );
  function verified(remote: RemoteEvent) {
    if (remote.id !== id || !validEtag(remote.etag))
      throw new GoogleError(0, "Risposta di Calendar incompleta.");
    return remote.etag;
  }
  async function reconcile() {
    let remote: RemoteEvent | undefined;
    try {
      remote = await send(path);
    } catch (error) {
      if (!absent(error)) throw error;
    }
    if (!remote || remote.status === "cancelled") {
      // Distinguish a missing event from an inaccessible calendar.
      await connectCalendar(link.accountId, link);
      if (event.deleted) return null;
      throw new Conflict("missing");
    }
    const etag = verified(remote);
    if (remote.extendedProperties?.private?.openCoachingId !== event.id)
      throw new Error(
        "Evento Google non riconosciuto. Verifica il calendario prima di riprovare.",
      );
    if (!event.deleted && matches(remote, event)) return etag;
    throw new Conflict(etag);
  }
  try {
    if (event.deleted) {
      if (!event.etag) return await reconcile();
      await send(path, "DELETE", undefined, event.etag);
      return null;
    }
    const payload = eventPayload(event);
    if (!event.etag)
      return verified(await send(collection, "POST", { id, ...payload }));
    // Explicitly clear the opposite representation when toggling all-day.
    const clear = event.allDay
      ? { dateTime: null, timeZone: null }
      : { date: null };
    return verified(
      await send(
        path,
        "PATCH",
        {
          ...payload,
          start: { ...clear, ...payload.start },
          end: { ...clear, ...payload.end },
        },
        event.etag,
      ),
    );
  } catch (e) {
    if (
      e instanceof GoogleError &&
      ([409, 412].includes(e.status) || (event.etag && absent(e)))
    )
      return reconcile();
    throw e;
  }
}
