import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock3,
  CloudCheck,
  CloudOff,
  Cloud,
  TriangleAlert,
  LockKeyhole,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { calendarDate, weekdays } from "./program-calendar";
import {
  datesForMonth,
  datesForWeek,
  monthShift,
  overlapsDay,
  positionDay,
  titleOf,
  type Appointment,
  type CalendarJob,
} from "./appointments";
import {
  subscribeCalendar,
  getCalendar,
  loadCalendar,
  changeCalendar,
  linkCalendar,
  message,
} from "./calendar-sync";
import {
  calendarAccess,
  connectGoogle,
  verificationInfo,
  subscribeWorkspace,
  getWorkspace,
} from "./google-workspace";
import { useSubscriptionToday } from "./subscriptions-ui";
import { AppointmentDialog, type Editor } from "./appointment-dialog";
import type { Client } from "./intensity";
import "./calendar.css";

const format = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(day + "T00:00Z").toLocaleDateString("it-IT", {
    timeZone: "UTC",
    ...opts,
  });
const dayLabel = (day: string) => format(day, { dateStyle: "full" });
const hours = Array.from(
  { length: 24 },
  (_, i) => String(i).padStart(2, "0") + ":00",
);
const icons = {
  Errore: TriangleAlert,
  "In attesa": Clock3,
  "Accesso richiesto": LockKeyhole,
  Sincronizzato: CloudCheck,
};
function hoursLabel(e: Appointment, day: string) {
  if (e.allDay) return "Tutto il giorno";
  return (
    (e.start.startsWith(day) ? e.start.slice(11) : "00:00") +
    "–" +
    (e.end.startsWith(day) ? e.end.slice(11) : "24:00")
  );
}

export default function CalendarPage({ clients }: { clients: Client[] }) {
  const today = useSubscriptionToday();
  const [day, setDay] = useState(today);
  const [week, setWeek] = useState(false);
  const [editor, edit] = useState<Editor>();
  const [confirm, ask] = useState<
    "link" | { event: Appointment; job: CalendarJob }
  >();
  const [error, setError] = useState("");
  const trigger = useRef<HTMLElement | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const state = useSyncExternalStore(subscribeCalendar, getCalendar);
  const google = useSyncExternalStore(subscribeWorkspace, getWorkspace);
  const { agenda, online, linking, syncing } = state;
  useEffect(() => {
    void loadCalendar();
  }, []);
  useEffect(() => {
    if (grid.current) grid.current.scrollTop = week ? 7 * 60 : 0;
  }, [week, !!agenda]);
  const access = calendarAccess();
  const link = agenda?.link;
  const mismatch = !!(
    link &&
    google.accountId &&
    link.accountId !== google.accountId
  );
  const linked = !!(access && link?.active && !mismatch);
  const days = week ? datesForWeek(day) : datesForMonth(day);
  const period = week
    ? format(days[0], {
        day: "numeric",
        month: "short",
        ...(days[0].slice(0, 4) !== days[6].slice(0, 4)
          ? { year: "numeric" }
          : {}),
      }) +
      " – " +
      format(days[6], { day: "numeric", month: "short", year: "numeric" })
    : format(day, { month: "long", year: "numeric" });
  const events = (agenda?.events.filter((e) => !e.deleted) ?? []).sort((a, b) =>
    a.start.localeCompare(b.start),
  );
  const jobs = new Map(agenda?.jobs.map((q) => [q.id, q]));
  function status(e: Appointment): keyof typeof icons {
    const job = jobs.get(e.id);
    if (!job) return "Sincronizzato";
    if (job.error) return "Errore";
    return link?.active && !linked ? "Accesso richiesto" : "In attesa";
  }
  function open(next: Editor) {
    trigger.current = document.activeElement as HTMLElement;
    edit(next);
  }
  function create(date: string, time = "09:00", allDay = false) {
    open({ start: date + "T" + time, allDay });
  }
  function close(date?: string) {
    edit(undefined);
    if (date) setDay(date);
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected) trigger.current.focus();
      else document.getElementById("new-event")?.focus();
    });
  }
  function shift(by: number) {
    setDay(week ? calendarDate(day, by * 7) : monthShift(day, by));
  }
  function chip(e: Appointment, date: string, style?: CSSProperties) {
    const label = status(e),
      Icon = icons[label];
    const title = titleOf(e),
      time = hoursLabel(e, date);
    const full = time + " · " + title + " · " + label;
    return (
      <button
        key={e.id}
        className="agenda-event"
        data-kind={
          label === "Errore"
            ? "error"
            : e.allDay
              ? "day"
              : e.clientId
                ? "client"
                : "personal"
        }
        style={style}
        onClick={() => open({ event: e, start: e.start, allDay: e.allDay })}
        title={full}
        aria-label={full}
      >
        <Icon size={13} aria-hidden />
        {!e.allDay && (
          <strong>{style?.width === "100%" ? time : time.slice(0, 5)}</strong>
        )}
        <span>{title}</span>
      </button>
    );
  }
  function cell(date: string) {
    return (
      <div
        key={date}
        className="agenda-cell"
        data-today={date === today}
        data-muted={!week && day.slice(0, 7) !== date.slice(0, 7)}
      >
        <button
          className="agenda-hit"
          aria-label={
            (week ? "Tutto il giorno, " : "Nuovo evento, ") + dayLabel(date)
          }
          onClick={() => create(date, "09:00", week)}
        />
        {!week && (
          <span
            className="agenda-number"
            aria-current={date === today ? "date" : undefined}
          >
            {Number(date.slice(8))}
          </span>
        )}
        {events
          .filter((e) => (!week || e.allDay) && overlapsDay(e, date))
          .map((e) => chip(e, date))}
      </div>
    );
  }
  async function retry(event: Appointment, job: CalendarJob) {
    setError("");
    ask(undefined);
    try {
      await changeCalendar("retryCalendarSync", {
        id: event.id,
        revision: event.revision,
        confirm: job.conflict,
      });
    } catch (e) {
      setError(message(e));
    }
  }
  const connection = !online
    ? "Offline"
    : mismatch
      ? "Account diverso. Accedi con l’account del calendario."
      : google.busy ||
        (!google.connected
          ? link
            ? "Accesso richiesto"
            : "Google non connesso"
          : !access
            ? "Verifica i permessi di Drive e Calendar"
            : linked
              ? "Google Calendar collegato"
              : link
                ? "Collegamento da confermare"
                : "Google connesso");
  const CloudIcon = !online ? CloudOff : linked ? CloudCheck : Cloud;
  return (
    <section className="agenda">
      <header className="page-heading">
        <div>
          <h1>Calendario</h1>
          <p>Appuntamenti e sessioni individuali · Ora italiana</p>
        </div>
        <Button id="new-event" disabled={!agenda} onClick={() => create(day)}>
          <Plus data-icon="inline-start" />
          Nuovo evento
        </Button>
      </header>
      <div className="agenda-status">
        <div role="status">
          <CloudIcon size={19} aria-hidden />
          <strong>{connection}</strong>
          {google.account && <span>{google.account}</span>}
          <span>
            {jobs.size} in attesa{syncing ? " · Invio in corso…" : ""}
          </span>
        </div>
        {google.clientId && !google.connected && (
          <Button
            variant="outline"
            disabled={!online || !!google.busy}
            aria-describedby="google-verification"
            onClick={() => void connectGoogle()}
          >
            Connetti Google
          </Button>
        )}
        {google.clientId && !google.connected && (
          <p id="google-verification" className="basis-full">
            {verificationInfo}
          </p>
        )}
        {access && !mismatch && !linked && (
          <Button
            variant="outline"
            disabled={!online || !agenda || linking || !!google.busy}
            onClick={() => ask("link")}
          >
            {link ? "Conferma collegamento" : "Collega calendario"}
          </Button>
        )}
      </div>
      {(state.error || error || google.error) && (
        <p role="alert" className="text-destructive mb-3">
          {error || state.error || google.error}{" "}
          {state.error && (
            <Button variant="outline" onClick={() => void loadCalendar()}>
              Riprova
            </Button>
          )}
        </p>
      )}
      {agenda?.jobs
        .filter((q) => q.error)
        .map((q) => {
          const event = agenda.events.find((e) => e.id === q.id)!;
          return (
            <div key={q.id} className="agenda-issue">
              <div>
                <strong>
                  {event.deleted ? "Eliminazione · " : ""}
                  {titleOf(event)}
                </strong>{" "}
                · {q.error}
                {q.retryAt > 0 ? " Nuovo tentativo automatico." : ""}
              </div>
              <Button
                variant="outline"
                disabled={!linked || syncing === q.id}
                onClick={() =>
                  q.conflict ? ask({ event, job: q }) : void retry(event, q)
                }
              >
                {q.conflict ? "Risolvi conflitto" : "Riprova"}
              </Button>
            </div>
          );
        })}
      {agenda && (
        <div className="agenda-board">
          <div className="agenda-toolbar">
            <div>
              <Button variant="outline" onClick={() => setDay(today)}>
                Oggi
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={week ? "Settimana precedente" : "Mese precedente"}
                onClick={() => shift(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={week ? "Settimana successiva" : "Mese successivo"}
                onClick={() => shift(1)}
              >
                <ChevronRight />
              </Button>
              <h2 aria-live="polite">{period}</h2>
            </div>
            <div className="agenda-switch">
              {["Mese", "Settimana"].map((label, i) => (
                <Button
                  key={label}
                  aria-pressed={week === !!i}
                  variant={week === !!i ? "default" : "ghost"}
                  onClick={() => setWeek(!!i)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
          <div
            className="agenda-scroll"
            data-week={week}
            ref={grid}
            role="region"
            aria-label={week ? "Vista settimana" : "Vista mese"}
            tabIndex={0}
          >
            <div className="agenda-grid">
              <div className="agenda-head">
                {week && <span />}
                {weekdays.map((name, i) => (
                  <div key={name}>
                    {name.slice(0, 3)}
                    {week && (
                      <span
                        className="agenda-number"
                        aria-current={days[i] === today ? "date" : undefined}
                      >
                        {Number(days[i].slice(8))}
                      </span>
                    )}
                  </div>
                ))}
                {week && (
                  <>
                    <span>Tutto il giorno</span>
                    {days.map(cell)}
                  </>
                )}
              </div>
              {week ? (
                <>
                  <div className="agenda-hours">
                    {hours.map((h) => (
                      <span key={h}>{h}</span>
                    ))}
                  </div>
                  {days.map((date) => (
                    <div
                      key={date}
                      className="agenda-track"
                      data-today={date === today}
                    >
                      {hours.map((h) => (
                        <button
                          key={h}
                          aria-label={dayLabel(date) + ", " + h}
                          onClick={() => create(date, h)}
                        />
                      ))}
                      <div className="agenda-blocks">
                        {positionDay(events, date).map(
                          ({ event, start, end, column, columns }) =>
                            chip(event, date, {
                              top: start,
                              height: Math.max(end - start - 1, 19),
                              left: (100 * column) / columns + "%",
                              width: 100 / columns + "%",
                            }),
                        )}
                      </div>
                    </div>
                  ))}
                </>
              ) : (
                days.map(cell)
              )}
            </div>
          </div>
        </div>
      )}
      {editor && (
        <AppointmentDialog
          editor={editor}
          clients={clients}
          close={close}
          status={editor.event ? status(editor.event) : undefined}
        />
      )}
      {confirm && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) ask(undefined);
          }}
        >
          <DialogContent>
            <DialogTitle>
              {confirm === "link"
                ? link
                  ? "Riprendere gli invii?"
                  : "Collegare Google Calendar?"
                : "Confermare la modifica su Google?"}
            </DialogTitle>
            <DialogDescription>
              {confirm === "link" ? (
                <>
                  {link ? "Verrà riattivato" : "Verrà creato"} il calendario
                  Open Coaching per {google.account}. Le operazioni in attesa (
                  {jobs.size}) e quelle future verranno inviate automaticamente.
                  Sono inclusi titolo, eventuale nome del cliente, orari, luogo
                  e descrizione. Nessun invito.
                </>
              ) : (
                <>
                  {titleOf(confirm.event)}.{" "}
                  {confirm.event.deleted
                    ? "L’evento modificato su Google verrà eliminato."
                    : confirm.job.conflict === "missing"
                      ? "L’evento verrà ricreato su Google."
                      : "La versione locale sostituirà le modifiche fatte su Google."}
                </>
              )}
            </DialogDescription>
            <DialogFooter>
              <Button variant="outline" onClick={() => ask(undefined)}>
                Annulla
              </Button>
              <Button
                onClick={() => {
                  if (confirm === "link") {
                    ask(undefined);
                    void linkCalendar();
                  } else void retry(confirm.event, confirm.job);
                }}
              >
                {confirm === "link"
                  ? "Conferma collegamento"
                  : confirm.event.deleted
                    ? "Elimina su Google"
                    : confirm.job.conflict === "missing"
                      ? "Ricrea su Google"
                      : "Sovrascrivi su Google"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
