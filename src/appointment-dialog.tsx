import { useState, type FormEvent } from "react";
import { Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Field, FieldGroup, FieldLabel, FieldSet } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { Client } from "./intensity";
import { calendarDate } from "./program-calendar";
import {
  defaultEnd,
  titleOf,
  validateInput,
  type Appointment,
} from "./appointments";
import { changeCalendar, message } from "./calendar-sync";

export type Editor = { event?: Appointment; start: string; allDay: boolean };

export function AppointmentDialog({
  editor,
  clients,
  status,
  close,
}: {
  editor: Editor;
  clients: Client[];
  status?: string;
  close: (day?: string) => void;
}) {
  const { event, start } = editor;
  const [title, setTitle] = useState(event?.title ?? "");
  const [location, setLocation] = useState(event?.location ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [client, setClient] = useState(event?.clientId ?? null);
  const [query, search] = useState("");
  const [allDay, setAllDay] = useState(editor.allDay);
  const [from, setFrom] = useState(start.slice(0, 10));
  const [time, setTime] = useState(start.slice(11) || "09:00");
  const until = event?.end ?? defaultEnd(start);
  const [to, setTo] = useState(
    event?.allDay
      ? calendarDate(event.end, -1)
      : editor.allDay
        ? from
        : until.slice(0, 10),
  );
  const [finish, setFinish] = useState(until.slice(11) || "10:00");
  const [custom, setCustom] = useState(!!event);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  function shift(date: string, hour: string) {
    setFrom(date);
    setTime(hour);
    if (custom) return;
    const end = defaultEnd(date + "T" + hour);
    setTo(allDay ? date : end.slice(0, 10));
    setFinish(end.slice(11));
  }
  const previous = event
    ? { id: event.id, revision: event.revision }
    : undefined;
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (deleting && previous)
        await changeCalendar("deleteAppointment", previous);
      else {
        if (query.trim() && !client)
          throw new Error("Seleziona un cliente o svuota la ricerca.");
        const draft = {
          title,
          location,
          description,
          clientId: client,
          allDay,
          start: allDay ? from : from + "T" + time,
          end: allDay && to ? calendarDate(to, 1) : to + "T" + finish,
        };
        validateInput(draft);
        await changeCalendar("saveAppointment", { event: draft, previous });
      }
      close(deleting ? undefined : from);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  const matches = clients
    .filter((c) =>
      c.name
        .toLocaleLowerCase("it")
        .includes(query.trim().toLocaleLowerCase("it")),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "it"));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="appointment-dialog sm:max-w-xl">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {deleting
                ? "Eliminare l’evento?"
                : event
                  ? "Modifica evento"
                  : "Nuovo evento"}
            </DialogTitle>
            <DialogDescription>
              {deleting && event
                ? titleOf(event) +
                  " verrà eliminato anche dal calendario Google collegato."
                : ["Ora italiana (Europe/Rome)", status]
                    .filter(Boolean)
                    .join(" · ")}
            </DialogDescription>
          </DialogHeader>
          {!deleting && (
            <FieldSet disabled={busy} className="min-w-0">
              <FieldGroup className="gap-3">
                <Field>
                  <FieldLabel htmlFor="event-title">Titolo</FieldLabel>
                  <Input
                    id="event-title"
                    required
                    maxLength={250}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </Field>
                {client ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-1">
                    <span>{clients.find((c) => c.id === client)?.name}</span>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Rimuovi cliente"
                      onClick={() => setClient(null)}
                    >
                      <X data-icon="inline-start" />
                    </Button>
                  </div>
                ) : (
                  <Field>
                    <FieldLabel htmlFor="event-client">
                      Cliente (facoltativo)
                    </FieldLabel>
                    <Input
                      id="event-client"
                      type="search"
                      placeholder="Cerca per nome"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    {query.trim() && (
                      <div className="mt-1 grid max-h-32 overflow-auto rounded-lg border p-1">
                        {matches.length ? (
                          matches.map((c) => (
                            <Button
                              type="button"
                              variant="ghost"
                              className="justify-start whitespace-normal"
                              key={c.id}
                              onClick={() => {
                                setClient(c.id);
                                search("");
                              }}
                            >
                              {c.name}
                              {c.archived ? " (archiviato)" : ""}
                            </Button>
                          ))
                        ) : (
                          <p>Nessun cliente trovato</p>
                        )}
                      </div>
                    )}
                  </Field>
                )}
                <label className="day-toggle">
                  <input
                    type="checkbox"
                    checked={allDay}
                    onChange={(e) => {
                      setAllDay(e.target.checked);
                      if (!custom)
                        setTo(
                          e.target.checked
                            ? from
                            : defaultEnd(from + "T" + time).slice(0, 10),
                        );
                    }}
                  />
                  Tutto il giorno
                </label>
                <DateTimePicker
                  dateLabel="Data di inizio"
                  timeLabel="Ora di inizio"
                  allDay={allDay}
                  date={from}
                  time={time}
                  disabled={busy}
                  onDateChange={(date) => shift(date, time)}
                  onTimeChange={(hour) => shift(from, hour)}
                />
                <DateTimePicker
                  dateLabel={allDay ? "Data di fine (inclusa)" : "Data di fine"}
                  timeLabel="Ora di fine"
                  allDay={allDay}
                  date={to}
                  time={finish}
                  disabled={busy}
                  onDateChange={(date) => {
                    setCustom(true);
                    setTo(date);
                  }}
                  onTimeChange={(hour) => {
                    setCustom(true);
                    setFinish(hour);
                  }}
                />
                <Field>
                  <FieldLabel htmlFor="event-location">Luogo</FieldLabel>
                  <Input
                    id="event-location"
                    value={location}
                    maxLength={500}
                    onChange={(e) => setLocation(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="event-description">
                    Descrizione
                  </FieldLabel>
                  <Textarea
                    id="event-description"
                    rows={3}
                    maxLength={5000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </Field>
              </FieldGroup>
            </FieldSet>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            {event && !deleting && (
              <Button
                type="button"
                disabled={busy}
                className="sm:mr-auto text-destructive"
                variant="ghost"
                onClick={() => {
                  setDeleting(true);
                  setError("");
                }}
              >
                <Trash2 data-icon="inline-start" />
                Elimina
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => (deleting ? setDeleting(false) : close())}
            >
              Annulla
            </Button>
            <Button
              type="submit"
              disabled={busy}
              variant={deleting ? "destructive" : "default"}
            >
              {deleting ? "Conferma eliminazione" : "Salva evento"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
