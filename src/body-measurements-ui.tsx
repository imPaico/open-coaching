import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  Ruler,
  Trash2,
} from "lucide-react";
import {
  bodyPeriodEntries,
  latestBodyValue,
  type BodyPeriod,
} from "./body-measurements-view";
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
import {
  bodyFields,
  bodyGroups,
  parseBodyValues,
  validateBodyMeasurements,
  type BodyMeasurement,
  type BodyMetric,
} from "./body-measurements";
import { TrendChart, measurementDate } from "./trend-chart";
import { currentRomeDate } from "./program-calendar";
import type { Client } from "./intensity";
import type { Snapshot } from "./model";
import { request } from "./db-client";

type Draft = {
  id: string;
  date: string;
  values: Partial<Record<BodyMetric, string>>;
  editing: boolean;
};
const cmFormat = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 10 });
const cm = (value: number) => `${cmFormat.format(value)} cm`;

type BodyGroup = (typeof bodyGroups)[number];
const formGroups = [
  ...bodyGroups.filter((group) => group.fields.length === 2),
  ...bodyGroups.filter((group) => group.fields.length === 1),
];

const BodyChart = memo(function BodyChart({
  group,
  entries,
  compact = false,
}: {
  group: BodyGroup;
  entries: BodyMeasurement[];
  compact?: boolean;
}) {
  const fields = group.fields.filter((field) =>
    entries.some((entry) => entry.values[field.key] !== undefined),
  );
  const lines = fields.map((field) => ({
    key: field.key,
    label: field.side,
    color: field.side === "Sinistra" ? "#3868ad" : "#137960",
    dash: field.side === "Sinistra" ? "7 4" : undefined,
  }));
  // bodyPeriodEntries already orders the measurements newest first.
  const points = entries
    .map((entry) => ({
      time: Date.parse(`${entry.date}T00:00:00Z`),
      ...entry.values,
    }))
    .reverse();
  return (
    <TrendChart
      compact={compact}
      points={points}
      lines={lines}
      unit="cm"
      format={cm}
    />
  );
});

export function BodyMeasurements({
  client,
  onData,
  onDirty,
}: {
  client: Client;
  onData: (data: Snapshot) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<BodyMeasurement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const addButton = useRef<HTMLButtonElement | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<BodyGroup | null>(null);
  const [period, setPeriod] = useState<BodyPeriod>("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const historyId = useId();
  const cardButtons = useRef(new Map<string, HTMLButtonElement>());
  const overviewScroll = useRef({ x: 0, y: 0 });
  const detailHeading = useRef<HTMLHeadingElement | null>(null);
  const dirty = !!draft || !!deleting || busy;
  const history = useMemo(
    () =>
      [...(client.bodyMeasurements ?? [])].sort((a, b) =>
        b.date.localeCompare(a.date),
      ),
    [client.bodyMeasurements],
  );
  const overview = useMemo(
    () =>
      bodyGroups.map((group) => ({
        group,
        entries: bodyPeriodEntries(
          history,
          group.fields.map((field) => field.key),
          "all",
        ),
      })),
    [history],
  );
  const detailEntries = selectedGroup
    ? bodyPeriodEntries(
        history,
        selectedGroup.fields.map((field) => field.key),
        period,
      )
    : [];
  function showDetail(group: BodyGroup) {
    overviewScroll.current = { x: window.scrollX, y: window.scrollY };
    setSelectedGroup(group);
    setPeriod("all");
    setNotice("");
    requestAnimationFrame(() => {
      detailHeading.current?.focus({ preventScroll: true });
      detailHeading.current?.scrollIntoView({ block: "start" });
    });
  }
  function showOverview() {
    const name = selectedGroup!.name;
    setSelectedGroup(null);
    requestAnimationFrame(() => {
      (cardButtons.current.get(name) ?? addButton.current)?.focus({
        preventScroll: true,
      });
      window.scrollTo(overviewScroll.current.x, overviewScroll.current.y);
    });
  }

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

  function close() {
    if (inFlight.current) return;
    setDraft(null);
    setDeleting(null);
    setError("");
  }
  function open(entry: BodyMeasurement | null, button: HTMLButtonElement) {
    trigger.current = button;
    setError("");
    setNotice("");
    setDraft({
      id: entry?.id ?? crypto.randomUUID(),
      date: entry?.date ?? currentRomeDate(),
      editing: !!entry,
      values: entry
        ? Object.fromEntries(
            Object.entries(entry.values).map(([key, value]) => [
              key,
              String(value).replace(".", ","),
            ]),
          )
        : {},
    });
  }
  async function save() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      let data: Snapshot;
      if (draft) {
        const measurement = {
          id: draft.id,
          date: draft.date,
          values: parseBodyValues(draft.values),
        };
        validateBodyMeasurements([measurement]);
        data = await request("saveBodyMeasurement", {
          clientId: client.id,
          measurement,
          editing: draft.editing,
        });
      } else if (deleting) {
        data = await request("deleteBodyMeasurement", {
          clientId: client.id,
          id: deleting.id,
        });
      } else return;
      onData(data);
      setNotice(deleting ? "Rilevazione eliminata." : "Rilevazione salvata.");
      setDraft(null);
      setDeleting(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      className="body-measurements"
      aria-labelledby="body-measurements-title"
    >
      {!selectedGroup && (
        <h2 id="body-measurements-title" className="sr-only">
          Misurazioni
        </h2>
      )}
      {(selectedGroup || history.length > 0) && (
        <header className="body-page-heading">
          {!selectedGroup && <h2>Circonferenze</h2>}
          {selectedGroup && (
            <div>
              <Button variant="ghost" onClick={showOverview}>
                <ArrowLeft aria-hidden="true" />
                Misurazioni
              </Button>
              <h2
                id="body-measurements-title"
                ref={detailHeading}
                tabIndex={-1}
              >
                {selectedGroup.name}
              </h2>
            </div>
          )}
          <Button
            ref={addButton}
            onClick={(event) => open(null, event.currentTarget)}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            Nuova rilevazione
          </Button>
        </header>
      )}
      {notice && <p role="status">{notice}</p>}
      {!selectedGroup && history.length === 0 ? (
        <ClientEmptyState
          icon={Ruler}
          title="Aggiungi le prime misurazioni"
          description="Registra le circonferenze per seguirne l’andamento nel tempo."
        >
          <Button
            ref={addButton}
            onClick={(event) => open(null, event.currentTarget)}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            Nuova rilevazione
          </Button>
        </ClientEmptyState>
      ) : selectedGroup ? (
        <>
          <div
            className="body-periods"
            role="group"
            aria-label="Periodo del grafico"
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
          {detailEntries.length ? (
            <>
              <figure
                className="body-detail-figure"
                aria-label={`Andamento ${selectedGroup.name}`}
              >
                <BodyChart group={selectedGroup} entries={detailEntries} />
              </figure>
              <section
                className="body-history body-zone-history"
                aria-label={`Storico ${selectedGroup.name}`}
              >
                <h3>Storico {selectedGroup.name.toLocaleLowerCase("it-IT")}</h3>
                <ol>
                  {detailEntries.map((entry) => (
                    <li key={entry.id}>
                      <div className="body-history-heading">
                        <h4>
                          <time dateTime={entry.date}>
                            {measurementDate(entry.date)}
                          </time>
                        </h4>
                        <Button
                          variant="outline"
                          size="icon"
                          title="Modifica rilevazione"
                          aria-label={`Modifica rilevazione del ${measurementDate(entry.date)}`}
                          onClick={(event) => open(entry, event.currentTarget)}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                      </div>
                      <dl>
                        {selectedGroup.fields
                          .filter(
                            (field) => entry.values[field.key] !== undefined,
                          )
                          .map((field) => (
                            <div key={field.key}>
                              <dt>{field.label}</dt>
                              <dd>{cm(entry.values[field.key]!)}</dd>
                            </div>
                          ))}
                      </dl>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          ) : (
            <p className="body-period-empty">Nessun dato nel periodo</p>
          )}
        </>
      ) : (
        <>
          <div className="body-charts">
            {overview.map(({ group, entries }) => {
              if (!entries.length) return null;
              return (
                <figure
                  className="body-chart-card"
                  key={group.name}
                  aria-label={group.name}
                >
                  <figcaption>
                    <h3>{group.name}</h3>
                    <ChevronRight aria-hidden="true" />
                  </figcaption>
                  <dl className="body-latest-values">
                    {group.fields.map((field) => {
                      const latest = latestBodyValue(entries, field.key);
                      if (!latest) return null;
                      return (
                        <div key={field.key}>
                          <dt>
                            {group.fields.length === 2 ? (
                              <>
                                <span
                                  className={`body-series-mark ${field.side === "Sinistra" ? "is-left" : ""}`}
                                  aria-hidden="true"
                                />
                                {field.side}
                              </>
                            ) : (
                              "Ultima rilevazione"
                            )}
                          </dt>
                          <dd>
                            <strong>{cm(latest.value)}</strong>
                            <time dateTime={latest.date}>
                              {measurementDate(latest.date)}
                            </time>
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                  <BodyChart group={group} entries={entries} compact />
                  <button
                    type="button"
                    className="body-card-open"
                    aria-label={`Apri dettaglio ${group.name}`}
                    ref={(node) => {
                      if (node) cardButtons.current.set(group.name, node);
                      else cardButtons.current.delete(group.name);
                    }}
                    onClick={() => showDetail(group)}
                  />
                </figure>
              );
            })}
          </div>
          {!!history.length && (
            <section
              className="body-history"
              aria-labelledby="body-history-title"
            >
              <h3 id="body-history-title">Storico rilevazioni</h3>
              <ol>
                {history.map((entry, index) => (
                  <li key={entry.id}>
                    <div className="body-history-heading">
                      <Button
                        variant="ghost"
                        className="body-history-toggle"
                        aria-expanded={expanded.has(entry.id)}
                        aria-controls={`${historyId}-${index}`}
                        aria-label={`Rilevazione del ${measurementDate(entry.date)}`}
                        onClick={() =>
                          setExpanded((current) => {
                            const next = new Set(current);
                            if (next.has(entry.id)) next.delete(entry.id);
                            else next.add(entry.id);
                            return next;
                          })
                        }
                      >
                        {expanded.has(entry.id) ? (
                          <ChevronDown aria-hidden="true" />
                        ) : (
                          <ChevronRight aria-hidden="true" />
                        )}
                        <time dateTime={entry.date}>
                          {measurementDate(entry.date)}
                        </time>
                      </Button>
                      <div className="body-actions">
                        <Button
                          variant="outline"
                          size="icon"
                          title="Modifica rilevazione"
                          aria-label={`Modifica rilevazione del ${measurementDate(entry.date)}`}
                          onClick={(event) => open(entry, event.currentTarget)}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          title="Elimina rilevazione"
                          aria-label={`Elimina rilevazione del ${measurementDate(entry.date)}`}
                          onClick={(event) => {
                            trigger.current = event.currentTarget;
                            setError("");
                            setNotice("");
                            setDeleting(entry);
                          }}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                    <div
                      id={`${historyId}-${index}`}
                      hidden={!expanded.has(entry.id)}
                    >
                      <dl>
                        {bodyFields
                          .filter(
                            (field) => entry.values[field.key] !== undefined,
                          )
                          .map((field) => (
                            <div key={field.key}>
                              <dt>{field.label}</dt>
                              <dd>{cm(entry.values[field.key]!)}</dd>
                            </div>
                          ))}
                      </dl>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}
      <Dialog
        open={!!draft || !!deleting}
        onOpenChange={(value) => {
          if (!value) close();
        }}
      >
        <DialogContent
          className="body-measurement-dialog"
          showCloseButton={!busy}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (trigger.current?.isConnected
              ? trigger.current
              : addButton.current
            )?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {deleting
                ? "Elimina rilevazione"
                : draft?.editing
                  ? "Modifica rilevazione"
                  : "Nuova rilevazione"}
            </DialogTitle>
            <DialogDescription>
              {deleting
                ? `Eliminare la rilevazione del ${measurementDate(deleting.date)} e tutte le sue misure?`
                : "Lascia vuote le misure non rilevate."}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {draft && (
              <>
                <label className="body-measurement-date">
                  Data rilevazione
                  <Input
                    disabled={busy}
                    type="date"
                    required
                    min="0001-01-01"
                    max="9999-12-31"
                    value={draft.date}
                    onChange={(event) =>
                      setDraft({ ...draft, date: event.target.value })
                    }
                  />
                </label>
                <div className="body-fields-scroll">
                  <fieldset
                    disabled={busy}
                    className="body-fields"
                    aria-label="Circonferenze in centimetri"
                  >
                    <div className="body-field-head" aria-hidden="true">
                      <span>Circonferenza · cm</span>
                      <span>Destra</span>
                      <span>Sinistra</span>
                    </div>
                    {formGroups.map((group) => (
                      <div
                        key={group.name}
                        className={`body-field-group ${group.fields.length === 1 ? "body-field-single" : ""}`}
                      >
                        <span aria-hidden="true">
                          {group.fields[0].label.replace(/ destro$/, "")}
                        </span>
                        {group.fields.map((field) => (
                          <Input
                            key={field.key}
                            aria-label={`${field.label} (cm)`}
                            inputMode="decimal"
                            type="text"
                            value={draft.values[field.key] ?? ""}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                values: {
                                  ...draft.values,
                                  [field.key]: event.target.value,
                                },
                              })
                            }
                          />
                        ))}
                      </div>
                    ))}
                  </fieldset>
                </div>
              </>
            )}
            <div className="body-form-footer">
              {error && <p role="alert">{error}</p>}
              <DialogFooter className="body-dialog-actions">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={close}
                >
                  Annulla
                </Button>
                <Button
                  type="submit"
                  variant={deleting ? "destructive" : "default"}
                  disabled={busy}
                >
                  {busy ? "Salvataggio…" : deleting ? "Elimina" : "Salva"}
                </Button>
              </DialogFooter>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
