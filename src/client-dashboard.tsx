import { memo, useEffect, useId, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Dumbbell,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClientEmptyState } from "@/components/client-empty-state";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { clientLifts, liftRecords, type Measurement } from "./client-history";
import { rmRows, type RmChange, type RmPreview, type RmRow } from "./client-rm";
import type { Client } from "./intensity";
import type { Snapshot } from "./model";
import { request } from "./db-client";
import { TrendChart, measurementDate, chartDate } from "./trend-chart";
import { currentRomeDate } from "./program-calendar";
import { periodStart, type MeasurementPeriod } from "./measurement-period";
const kgFormat = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 3 });
const weight = (kg: number | null) =>
  kg === null ? "Non registrato" : `${kgFormat.format(kg)} kg`;
export { measurementDate };
const today = currentRomeDate;
const kind = (row: RmRow) =>
  row.kg === null
    ? "Non registrato"
    : row.kind === "measured"
      ? "Rilevato"
      : "Stimato";
type TableDraft = {
  exerciseId: string;
  values: string[];
  initial: RmRow[];
  date: string;
  step: string;
  reference: string;
};
type EntryDraft = {
  id: string;
  exerciseId: string;
  reps: string;
  kg: string;
  date: string;
  step: string;
  editing: boolean;
};
type Lift = (typeof clientLifts)[number];
export const RmChart = memo(function RmChart({
  lift,
  entries,
  compact = false,
}: {
  lift: Lift;
  entries: Measurement[];
  compact?: boolean;
}) {
  const series = entries
    .filter((m) => m.exercise_id === lift.id && m.reps === 1)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((m) => ({ time: Date.parse(`${m.date}T00:00:00Z`), kg: m.kg }));
  return (
    <>
      {series.length < 2 ? (
        <span className="text-muted-foreground">Una rilevazione</span>
      ) : (
        <TrendChart
          compact={compact}
          points={series}
          lines={[{ key: "kg", label: lift.name, color: lift.color }]}
          unit="kg"
          format={weight}
        />
      )}
      <ul className="sr-only" aria-label={`Rilevazioni 1RM ${lift.name}`}>
        {series.map((point) => (
          <li key={point.time}>
            {chartDate(point.time)}: {weight(point.kg)}
          </li>
        ))}
      </ul>
    </>
  );
});

export function ClientDashboard({
  client,
  onData,
  onDirty,
}: {
  client: Client;
  onData: (data: Snapshot) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [selectedLift, setSelectedLift] = useState<
    (typeof clientLifts)[number] | null
  >(null);
  const [period, setPeriod] = useState<MeasurementPeriod>("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const historyId = useId();
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const overviewScroll = useRef({ x: 0, y: 0 });
  const heading = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [table, setTable] = useState<TableDraft | null>(null);
  const [entry, setEntry] = useState<EntryDraft | null>(null);
  const [deleting, setDeleting] = useState<Measurement | null>(null);
  const [preview, setPreview] = useState<RmPreview | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const focusTarget = useRef<HTMLButtonElement | null>(null);
  const inFlight = useRef(false);
  const dirty = !!(table || entry || deleting || busy);
  const history = client.history ?? [];
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  function restoreFocus() {
    if (focusTarget.current?.isConnected) focusTarget.current.focus();
    else addButton.current?.focus();
  }
  function reset() {
    if (inFlight.current) return;
    setTable(null);
    setEntry(null);
    setDeleting(null);
    setPreview(null);
    setError("");
    requestAnimationFrame(restoreFocus);
  }
  async function commit(value: RmPreview) {
    const data = await request("confirmClientRm", { token: value.token });
    onData(data);
    setTable(null);
    setEntry(null);
    setDeleting(null);
    setPreview(null);
    setError("");
    setNotice("Rilevazioni e dati di calcolo salvati.");
    requestAnimationFrame(restoreFocus);
  }
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function prepare(input: RmChange) {
    await run(async () => {
      const value = await request("prepareClientRm", input);
      if (value.needsConfirmation || value.deleting) setPreview(value);
      else await commit(value);
    });
  }
  function changedRows(draft: TableDraft) {
    return draft.values
      .map((value, i) => ({ value, reps: i + 1 }))
      .filter(({ value, reps }) =>
        value.trim() !== ""
          ? Number(value) !== draft.initial[reps - 1].kg
          : draft.initial[reps - 1].kg !== null,
      );
  }
  function saveTable() {
    if (!table) return;
    const changes = changedRows(table);
    if (
      changes.some(
        (c) =>
          !c.value.trim() ||
          !Number.isFinite(Number(c.value)) ||
          Number(c.value) <= 0,
      )
    ) {
      setError("Inserisci pesi positivi nei campi modificati.");
      return;
    }
    if (
      changes.length > 1 &&
      !changes.some((c) => String(c.reps) === table.reference)
    ) {
      setError("Scegli la rilevazione manuale di riferimento.");
      return;
    }
    const upserts = changes.map((c) => ({
      editing: false,
      measurement: {
        id: crypto.randomUUID(),
        exercise_id: table.exerciseId,
        reps: c.reps,
        kg: Number(c.value),
        date: table.date,
        step: Number(table.step),
      },
    }));
    void prepare({
      clientId: client.id,
      exerciseId: table.exerciseId,
      step: Number(table.step),
      upserts,
      deleteIds: [],
      referenceId: upserts.find(
        (u) => String(u.measurement.reps) === table.reference,
      )?.measurement.id,
    });
  }
  function saveEntry() {
    if (!entry) return;
    void prepare({
      clientId: client.id,
      exerciseId: entry.exerciseId,
      step: Number(entry.step),
      upserts: [
        {
          editing: entry.editing,
          measurement: {
            id: entry.id,
            exercise_id: entry.exerciseId,
            reps: Number(entry.reps),
            kg: Number(entry.kg),
            date: entry.date,
            step: Number(entry.step),
          },
        },
      ],
      deleteIds: [],
    });
  }
  function remove(m: Measurement) {
    setDeleting(m);
    void prepare({
      clientId: client.id,
      exerciseId: m.exercise_id,
      upserts: [],
      deleteIds: [m.id],
      step: client.rmCalculations?.[m.exercise_id]?.step ?? m.step,
    });
  }
  function rowsFor(exerciseId: string): { rows: RmRow[]; error?: string } {
    try {
      return { rows: rmRows(client, exerciseId) };
    } catch (e) {
      return {
        rows: Array.from({ length: 8 }, (_, i) => ({
          reps: i + 1,
          kg:
            i === 0
              ? (client.maxima.find((m) => m.exercise_id === exerciseId)?.kg ??
                null)
              : null,
          kind:
            i === 0 &&
            history.find(
              (m) => m.id === client.rmCalculations?.[exerciseId]?.referenceId,
            )?.reps === 1
              ? "measured"
              : "estimated",
        })),
        error: (e as Error).message,
      };
    }
  }
  function showDetail(lift: Lift) {
    overviewScroll.current = { x: window.scrollX, y: window.scrollY };
    setSelectedLift(lift);
    setPeriod("all");
    setNotice("");
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
    });
  }
  function showOverview() {
    const id = selectedLift!.id;
    setSelectedLift(null);
    requestAnimationFrame(() => {
      (cards.current.get(id) ?? addButton.current)?.focus({
        preventScroll: true,
      });
      window.scrollTo(overviewScroll.current.x, overviewScroll.current.y);
    });
  }
  function openEntry(m: Measurement | null, button: HTMLButtonElement) {
    focusTarget.current = button;
    setError("");
    setNotice("");
    setEntry(
      m
        ? {
            id: m.id,
            exerciseId: m.exercise_id,
            reps: String(m.reps),
            kg: String(m.kg),
            date: m.date,
            step: String(m.step),
            editing: true,
          }
        : {
            id: crypto.randomUUID(),
            exerciseId: selectedLift?.id ?? clientLifts[0].id,
            reps: "1",
            kg: "",
            date: today(),
            step: String(
              client.rmCalculations?.[selectedLift?.id ?? clientLifts[0].id]
                ?.step ?? 2.5,
            ),
            editing: false,
          },
    );
  }
  const end = today();
  const start = period === "all" ? null : periodStart(end, period);
  const detailHistory = history.filter(
    (m) =>
      m.exercise_id === selectedLift?.id &&
      (start === null || (m.date >= start && m.date <= end)),
  );
  function renderHistory(entries: Measurement[], collapsible: boolean) {
    const sorted = [...entries].sort(
      (a, b) => b.date.localeCompare(a.date) || (b.order ?? 0) - (a.order ?? 0),
    );
    if (!sorted.length) return null;
    const days = new Map<string, Measurement[]>();
    for (const entry of sorted) {
      const day = days.get(entry.date);
      if (day) day.push(entry);
      else days.set(entry.date, [entry]);
    }
    return (
      <section
        className="body-history rm-history"
        aria-label="Storico delle rilevazioni"
      >
        <h3>Storico rilevazioni</h3>
        <ol>
          {Array.from(days, ([date, day]) => {
            const open = !collapsible || expanded.has(date);
            return (
              <li key={date}>
                {collapsible ? (
                  <Button
                    variant="ghost"
                    className="body-history-toggle"
                    aria-expanded={open}
                    aria-controls={`${historyId}-${date}`}
                    onClick={() =>
                      setExpanded((previous) => {
                        const next = new Set(previous);
                        if (next.has(date)) next.delete(date);
                        else next.add(date);
                        return next;
                      })
                    }
                  >
                    {open ? (
                      <ChevronDown aria-hidden="true" />
                    ) : (
                      <ChevronRight aria-hidden="true" />
                    )}
                    <time dateTime={date}>{measurementDate(date)}</time>
                  </Button>
                ) : (
                  <h4>
                    <time dateTime={date}>{measurementDate(date)}</time>
                  </h4>
                )}
                <div id={`${historyId}-${date}`} hidden={!open}>
                  {day.map((m) => {
                    const name = clientLifts.find(
                      (l) => l.id === m.exercise_id,
                    )!.name;
                    const label = `${name} ${m.reps}RM del ${measurementDate(m.date)}`;
                    return (
                      <div className="rm-history-record" key={m.id}>
                        <div>
                          <strong>
                            {name} · {m.reps}RM · {weight(m.kg)}
                          </strong>
                          <p>Passo carico: {weight(m.step)}</p>
                        </div>
                        <div className="body-actions">
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={dirty}
                            aria-label={`Modifica ${label}`}
                            onClick={(e) => openEntry(m, e.currentTarget)}
                          >
                            <Pencil aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={dirty}
                            aria-label={`Elimina ${label}`}
                            onClick={(e) => {
                              focusTarget.current = e.currentTarget;
                              setNotice("");
                              remove(m);
                            }}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    );
  }
  return (
    <div className="client-dashboard">
      {!selectedLift && <h2 className="sr-only">Dashboard</h2>}
      {(selectedLift || history.length > 0) && (
        <header className="body-page-heading">
          {!selectedLift && <h2>Massimali</h2>}
          {selectedLift && (
            <div>
              <Button variant="ghost" disabled={dirty} onClick={showOverview}>
                <ArrowLeft aria-hidden="true" />
                Dashboard
              </Button>
              <h2 ref={heading} tabIndex={-1}>
                {selectedLift.name}
              </h2>
            </div>
          )}
          <Button
            ref={addButton}
            disabled={dirty}
            onClick={(e) => openEntry(null, e.currentTarget)}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            Nuova rilevazione
          </Button>
        </header>
      )}
      {!selectedLift && history.length === 0 ? (
        <ClientEmptyState
          icon={Dumbbell}
          title="Inizia a seguire i progressi"
          description="Registra il primo massimale di squat, panca o stacco."
        >
          <Button
            ref={addButton}
            disabled={dirty}
            onClick={(e) => openEntry(null, e.currentTarget)}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            Nuova rilevazione
          </Button>
        </ClientEmptyState>
      ) : !selectedLift ? (
        <>
          <div className="body-charts">
            {clientLifts.map((lift) => {
              const { latest } = liftRecords(history, lift.id);
              return (
                <figure
                  className="body-chart-card"
                  key={lift.id}
                  aria-label={`Andamento 1RM ${lift.name}`}
                >
                  <figcaption>
                    <h3>{lift.name}</h3>
                    <ChevronRight aria-hidden="true" />
                  </figcaption>
                  <dl className="body-latest-values">
                    <div>
                      <dt>Ultimo 1RM rilevato</dt>
                      <dd>
                        <strong>{weight(latest?.kg ?? null)}</strong>
                        {latest && (
                          <time dateTime={latest.date}>
                            {measurementDate(latest.date)}
                          </time>
                        )}
                      </dd>
                    </div>
                  </dl>
                  {latest && <RmChart lift={lift} entries={history} compact />}
                  <button
                    className="body-card-open"
                    aria-label={`Apri dettaglio ${lift.name}`}
                    disabled={dirty}
                    ref={(node) => {
                      if (node) cards.current.set(lift.id, node);
                      else cards.current.delete(lift.id);
                    }}
                    onClick={() => showDetail(lift)}
                  />
                </figure>
              );
            })}
          </div>
          {renderHistory(history, true)}
        </>
      ) : (
        <>
          <div
            className="body-periods"
            role="group"
            aria-label="Periodo del grafico e dello storico"
          >
            {([1, 3, 6, "all"] as const).map((value) => (
              <Button
                key={value}
                variant={period === value ? "default" : "outline"}
                aria-pressed={period === value}
                onClick={() => setPeriod(value)}
              >
                {value === "all" ? "Tutto" : `${value}M`}
              </Button>
            ))}
          </div>
          {detailHistory.some((m) => m.reps === 1) ? (
            <figure
              className="body-detail-figure"
              aria-label={`Andamento 1RM ${selectedLift.name}`}
            >
              <figcaption className="sr-only">
                Andamento 1RM rilevato · kg
              </figcaption>
              <RmChart lift={selectedLift} entries={detailHistory} />
            </figure>
          ) : (
            <p className="body-period-empty">Nessun 1RM rilevato nel periodo</p>
          )}
          <div className="rm-detail-layout">
            <div className="rm-detail-table">
              {[selectedLift].map((lift) => {
                const { best, latest } = liftRecords(history, lift.id),
                  view = rowsFor(lift.id),
                  edit = table?.exerciseId === lift.id;
                return (
                  <article
                    key={lift.id}
                    aria-label={lift.name}
                    className="rm-table-card"
                  >
                    <header className="rm-card-header">
                      <div className="rm-title">
                        <h3>Massimali 1–8RM</h3>
                        {edit ? (
                          <span>Modifica</span>
                        ) : (
                          <Button
                            variant="outline"
                            size="icon"
                            aria-label="Modifica"
                            title={`Modifica ${lift.name}`}
                            disabled={dirty}
                            onClick={(e) => {
                              focusTarget.current = e.currentTarget;
                              setError("");
                              setNotice("");
                              setTable({
                                exerciseId: lift.id,
                                values: view.rows.map((r) =>
                                  r.kg === null ? "" : String(r.kg),
                                ),
                                initial: view.rows,
                                date: today(),
                                step: String(
                                  client.rmCalculations?.[lift.id]?.step ?? 2.5,
                                ),
                                reference: "",
                              });
                            }}
                          >
                            <Pencil aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                      <p>
                        Record 1RM rilevato{" "}
                        <strong>{weight(best?.kg ?? null)}</strong>
                        {best && ` · ${measurementDate(best.date)}`}
                      </p>
                      <p>
                        Ultimo 1RM rilevato{" "}
                        <strong>{weight(latest?.kg ?? null)}</strong>
                        {latest && ` · ${measurementDate(latest.date)}`}
                      </p>
                    </header>
                    <p className="rm-caption">
                      Riferimento di calcolo:{" "}
                      {(() => {
                        const reference = history.find(
                          (m) =>
                            m.id ===
                            client.rmCalculations?.[lift.id]?.referenceId,
                        );
                        return reference
                          ? `${reference.reps}RM · ${weight(reference.kg)} · ${measurementDate(reference.date)}`
                          : "Non registrato";
                      })()}
                    </p>
                    {view.error && (
                      <p className="rm-error" role="alert">
                        {view.error} Correggi la tabella nelle Impostazioni, poi
                        salva questa tabella.
                      </p>
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveTable();
                      }}
                    >
                      <table className="rm-values">
                        <caption className="sr-only">
                          {lift.name}: massimali da 1 a 8 ripetizioni
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Ripetizioni</th>
                            <th scope="col">Carico</th>
                          </tr>
                        </thead>
                        <tbody>
                          {view.rows.map((row, i) => {
                            const changed =
                              edit &&
                              table.values[i] !== "" &&
                              Number(table.values[i]) !== row.kg;
                            return (
                              <tr
                                key={row.reps}
                                className={
                                  row.kind === "measured" ? "rm-measured" : ""
                                }
                              >
                                <th scope="row">
                                  {row.reps}RM
                                  {(changed || row.kg !== null) && (
                                    <small>
                                      {changed ? "Da salvare" : kind(row)}
                                    </small>
                                  )}
                                </th>
                                <td>
                                  {edit ? (
                                    <Input
                                      aria-label={`${lift.name} ${row.reps}RM (kg)`}
                                      type="number"
                                      min="0.001"
                                      step="any"
                                      disabled={busy || !!preview}
                                      value={table.values[i]}
                                      onChange={(e) =>
                                        setTable({
                                          ...table,
                                          values: table.values.map((v, j) =>
                                            j === i ? e.target.value : v,
                                          ),
                                        })
                                      }
                                    />
                                  ) : row.kg === null ? (
                                    "-"
                                  ) : (
                                    weight(row.kg)
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {edit && (
                        <fieldset
                          className="rm-edit-fields"
                          disabled={busy || !!preview}
                        >
                          <label>
                            Data rilevazioni
                            <Input
                              type="date"
                              min="0001-01-01"
                              max="9999-12-31"
                              required
                              value={table.date}
                              onChange={(e) =>
                                setTable({ ...table, date: e.target.value })
                              }
                            />
                          </label>
                          <label>
                            Passo carico (kg)
                            <Input
                              type="number"
                              min="0.001"
                              step="any"
                              required
                              value={table.step}
                              onChange={(e) =>
                                setTable({ ...table, step: e.target.value })
                              }
                            />
                          </label>
                          {changedRows(table).length > 1 && (
                            <label>
                              Rilevazione di riferimento
                              <select
                                required
                                value={table.reference}
                                onChange={(e) =>
                                  setTable({
                                    ...table,
                                    reference: e.target.value,
                                  })
                                }
                              >
                                <option value="">Scegli RM</option>
                                {changedRows(table).map((c) => (
                                  <option key={c.reps} value={c.reps}>
                                    {c.reps}RM · {c.value} kg
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          <p className="rm-caption">
                            Le modifiche restano in bozza fino al salvataggio.
                          </p>
                          <div className="rm-actions">
                            <Button
                              type="button"
                              variant="outline"
                              onClick={reset}
                            >
                              Annulla
                            </Button>
                            <Button type="submit">Salva</Button>
                          </div>
                        </fieldset>
                      )}
                    </form>
                  </article>
                );
              })}
              <p className="rm-caption">
                Rilevato: inserito manualmente. Stimato: ricavato dalla
                rilevazione manuale più recente, con tabella RPE 10 e passo di
                carico confermati.
              </p>
            </div>
            {renderHistory(detailHistory, false)}
          </div>
        </>
      )}
      {error && !preview && !entry && <p role="alert">{error}</p>}
      {deleting && !preview && !busy && (
        <Button variant="outline" onClick={reset}>
          Annulla eliminazione
        </Button>
      )}
      {notice && <p role="status">{notice}</p>}
      {entry && !preview && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) reset();
          }}
        >
          <DialogContent
            className="body-measurement-dialog rm-measurement-dialog"
            showCloseButton={!busy}
            onEscapeKeyDown={(e) => {
              if (busy) e.preventDefault();
            }}
            onInteractOutside={(e) => {
              if (busy) e.preventDefault();
            }}
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            <DialogHeader>
              <DialogTitle>
                {entry.editing ? "Modifica rilevazione" : "Nuova rilevazione"}
              </DialogTitle>
              <DialogDescription className="sr-only">
                Registra un massimale reale e verifica gli eventuali
                aggiornamenti delle stime prima di confermare.
              </DialogDescription>
            </DialogHeader>
            <form
              className="rm-entry-form"
              onSubmit={(e) => {
                e.preventDefault();
                saveEntry();
              }}
            >
              <label className="body-measurement-date">
                Data rilevazione
                <Input
                  type="date"
                  min="0001-01-01"
                  max="9999-12-31"
                  required
                  disabled={busy}
                  value={entry.date}
                  onChange={(e) => setEntry({ ...entry, date: e.target.value })}
                />
              </label>
              <div className="body-fields-scroll">
                <fieldset className="rm-entry-fields" disabled={busy}>
                  <label>
                    Alzata
                    <select
                      disabled={entry.editing}
                      value={entry.exerciseId}
                      onChange={(e) =>
                        setEntry({ ...entry, exerciseId: e.target.value })
                      }
                    >
                      {clientLifts.map((lift) => (
                        <option key={lift.id} value={lift.id}>
                          {lift.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Ripetizioni
                    <select
                      value={entry.reps}
                      onChange={(e) =>
                        setEntry({ ...entry, reps: e.target.value })
                      }
                    >
                      {Array.from({ length: 8 }, (_, i) => (
                        <option key={i} value={i + 1}>
                          {i + 1}RM
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Massimale (kg)
                    <Input
                      type="number"
                      min="0.001"
                      step="any"
                      required
                      value={entry.kg}
                      onChange={(e) =>
                        setEntry({ ...entry, kg: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Passo carico (kg)
                    <Input
                      type="number"
                      min="0.001"
                      step="any"
                      required
                      value={entry.step}
                      onChange={(e) =>
                        setEntry({ ...entry, step: e.target.value })
                      }
                    />
                  </label>
                </fieldset>
              </div>
              <div className="body-form-footer">
                {error && <p role="alert">{error}</p>}
                <DialogFooter className="body-dialog-actions">
                  <Button
                    variant="outline"
                    type="button"
                    disabled={busy}
                    onClick={reset}
                  >
                    Annulla
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? "Salvataggio…" : "Salva"}
                  </Button>
                </DialogFooter>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {preview && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              setPreview(null);
              setError("");
              if (deleting) setDeleting(null);
            }
          }}
        >
          <DialogContent
            className="rm-confirm"
            showCloseButton={!busy}
            onEscapeKeyDown={(e) => {
              if (busy) e.preventDefault();
            }}
            onInteractOutside={(e) => {
              if (busy) e.preventDefault();
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (table)
                document
                  .querySelector<HTMLInputElement>(".rm-edit-fields input")
                  ?.focus();
              else if (entry)
                document
                  .querySelector<HTMLInputElement>(".rm-entry-form input")
                  ?.focus();
              else restoreFocus();
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {preview.deleting
                  ? "Elimina rilevazione e aggiorna dati"
                  : "Conferma aggiornamento RM"}
              </DialogTitle>
              <DialogDescription>
                {clientLifts.find((l) => l.id === preview.exerciseId)?.name}.
                Verifica le variazioni prima di salvare. Il record 1RM rilevato
                resta distinto dalle stime; i programmi esistenti non vengono
                aggiornati automaticamente.
              </DialogDescription>
            </DialogHeader>
            <p>
              Riferimento manuale:{" "}
              {preview.reference
                ? `${preview.reference.reps}RM · ${weight(preview.reference.kg)} · ${measurementDate(preview.reference.date)}`
                : "Nessuno: le stime non saranno disponibili."}
            </p>
            <div className="rm-confirm-table">
              <table>
                <thead>
                  <tr>
                    <th>RM</th>
                    <th>Prima</th>
                    <th>Dopo</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.before.map((row, i) => {
                    const after = preview.after[i],
                      changed = row.kg !== after.kg || row.kind !== after.kind;
                    return (
                      <tr
                        key={row.reps}
                        className={changed ? "rm-changed" : ""}
                      >
                        <th scope="row">{row.reps}RM</th>
                        <td>
                          {row.kg === null ? "-" : weight(row.kg)}
                          {row.kg !== null && <small>{kind(row)}</small>}
                        </td>
                        <td>
                          {after.kg === null ? "-" : weight(after.kg)}
                          {after.kg !== null && (
                            <small>
                              {kind(after)}
                              {row.kg !== null &&
                              after.kg !== null &&
                              after.kg !== row.kg
                                ? after.kg > row.kg
                                  ? " · Aumento"
                                  : " · Diminuzione"
                                : ""}
                            </small>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {error && <p role="alert">{error}</p>}
            <DialogFooter>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setPreview(null);
                  setError("");
                  if (deleting) setDeleting(null);
                }}
              >
                Torna alla modifica
              </Button>
              <Button
                disabled={busy}
                onClick={() => void run(() => commit(preview))}
              >
                {busy
                  ? "Salvataggio…"
                  : preview.deleting
                    ? "Conferma eliminazione"
                    : "Conferma e salva"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
