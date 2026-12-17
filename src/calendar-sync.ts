import { request } from "./db-client";
import {
  calendarAccess,
  GoogleError,
  getWorkspace,
  subscribeWorkspace,
} from "./google-workspace";
import { Conflict, connectCalendar, syncEvent } from "./calendar-google";
import type {
  Agenda,
  CalendarRequests,
  CalendarResult,
  CalendarJob,
  CalendarLink,
} from "./appointments";

type State = {
  agenda?: Agenda;
  online: boolean;
  error: string;
  linking: boolean;
  syncing?: string;
};
let state: State = { online: navigator.onLine, error: "", linking: false };
const listeners = new Set<() => void>();
export const getCalendar = () => state;
export function subscribeCalendar(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function publish(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}
export const message = (e: unknown) =>
  e instanceof Error ? e.message : "Errore del calendario. Riprova.";
let paused = false;
let running: Promise<void> | undefined;
let timer: number | undefined;
async function dispatch<K extends keyof CalendarRequests>(
  action: K,
  input: CalendarRequests[K]["input"],
) {
  const agenda = await request(action, input);
  publish({ agenda, error: "" });
  return agenda;
}
export async function changeCalendar<
  K extends "saveAppointment" | "deleteAppointment" | "retryCalendarSync",
>(action: K, input: CalendarRequests[K]["input"]) {
  await dispatch(action, input);
  wake();
}
export async function loadCalendar() {
  try {
    await dispatch("calendar", undefined);
    wake();
  } catch (e) {
    publish({ error: message(e) });
  }
}
export async function linkCalendar() {
  const account = calendarAccess();
  if (!account || !state.agenda || paused || state.linking) return;
  publish({ linking: true, error: "" });
  try {
    const link = await connectCalendar(account, state.agenda.link);
    await dispatch("linkCalendar", link);
  } catch (e) {
    publish({ error: message(e) });
  } finally {
    publish({ linking: false });
    wake();
  }
}

function ready(link: CalendarLink) {
  return (
    !paused &&
    state.online &&
    !getWorkspace().busy &&
    link.active &&
    link.accountId === calendarAccess()
  );
}
async function processJob(link: CalendarLink, job: CalendarJob) {
  const event = state.agenda!.events.find((e) => e.id === job.id)!;
  const version = { id: event.id, revision: event.revision };
  publish({ syncing: event.id });
  await dispatch("startCalendarSync", {
    ...version,
    accountId: link.accountId,
    calendarId: link.calendarId,
  });
  if (!ready(link)) return;
  let result: CalendarResult;
  try {
    result = { ...version, ok: true, etag: await syncEvent(link, event) };
  } catch (e) {
    const temporary =
      e instanceof GoogleError &&
      (e.status === 0 ||
        e.status === 429 ||
        e.status >= 500 ||
        e.status === 408);
    const delay = Math.min(300000, 2000 * 2 ** Math.min(job.attempts, 8));
    result = {
      ...version,
      ok: false,
      error: e instanceof GoogleError && e.status === 401 ? "" : message(e),
      conflict: e instanceof Conflict ? e.observed : null,
      retryAt: temporary ? Date.now() + delay : 0,
    };
  }
  await dispatch("finishCalendarSync", result);
}
// One runner per tab. Local writes stay available during network requests.
// Worker responses arrive in commit order, including edits made mid-flight.
async function drain() {
  if (!state.agenda) await dispatch("calendar", undefined);
  while (state.agenda?.link && ready(state.agenda.link)) {
    const pending = state.agenda.jobs
      .filter((q) => !q.conflict && (!q.error || q.retryAt > 0))
      .sort((a, b) => a.retryAt - b.retryAt);
    const next = pending[0];
    if (!next) return;
    const wait = next.retryAt - Date.now();
    if (wait > 0) {
      timer = window.setTimeout(wake, Math.min(wait, 300000));
      return;
    }
    await processJob(state.agenda.link, next);
  }
}
function wake() {
  if (
    running ||
    paused ||
    !calendarAccess() ||
    !state.online ||
    getWorkspace().busy
  )
    return;
  window.clearTimeout(timer);
  running = drain()
    .catch((e) => {
      publish({ error: message(e) });
      timer = window.setTimeout(wake, 10000);
    })
    .finally(() => {
      running = undefined;
      publish({ syncing: undefined });
    });
}
subscribeWorkspace(wake);
window.addEventListener("online", () => {
  publish({ online: true });
  wake();
});
window.addEventListener("offline", () => publish({ online: false }));

export async function restoreWithCalendar(token: string) {
  if (state.linking)
    throw new Error("Attendi il completamento del collegamento a Google.");
  paused = true;
  try {
    await running;
    const snapshot = await request("restore", token);
    publish({ agenda: undefined, error: "" });
    return snapshot;
  } finally {
    paused = false;
    wake();
  }
}
