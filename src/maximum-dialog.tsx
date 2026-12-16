import { useState, useId, useMemo, useRef, useEffect } from "react";
import { Command } from "cmdk";
import { Check, ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { clientLifts, isClientLift } from "./client-lifts";
import { request } from "./db-client";
import { currentRomeDate } from "./program-calendar";
import { type MaximumPreview, withMaximum } from "./program-maximum";
import { RmComparison, weight } from "./rm-comparison";
import { resolveMaximumId, type Client, type MaxRecord } from "./intensity";
import { useCalculations } from "./calculator-ui";
import type { Exercise, Program, ProgramRow } from "./model";

const normalize = (s: string) => s.toLowerCase().replace(/[\s-]/g, "");
const labelFor = (e: Exercise) =>
  clientLifts.find((l) => l.id === e.id)?.name ?? e.name;
const dateLabel = (date: string) => date.split("-").reverse().join("/");

function ExercisePicker({
  options,
  value,
  onSelect,
  label,
  disabled,
}: {
  options: { id: string; name: string; kg?: number }[];
  value: string;
  onSelect: (id: string) => void;
  label: string;
  disabled: boolean;
}) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find((e) => e.id === value);
  const visible = options.filter((e) =>
    normalize(e.name).includes(normalize(query)),
  );
  const text = (e: (typeof options)[number]) =>
    e.kg === undefined ? e.name : e.name + " · " + weight(e.kg);
  return (
    <Field>
      <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
      <Popover
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          setQuery("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            id={inputId}
            disabled={disabled || !options.length}
            className="w-full justify-between"
          >
            <span className="truncate">
              {selected
                ? text(selected)
                : options.length
                  ? "Cerca esercizio…"
                  : "Nessun altro massimale registrato"}
            </span>
            <ChevronDown aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="maximum-options" align="start">
          <Command shouldFilter={false} label={label}>
            <Command.Input
              placeholder="Cerca esercizio…"
              value={query}
              onValueChange={setQuery}
            />
            <Command.List>
              <Command.Empty>Nessun esercizio trovato</Command.Empty>
              {visible.map((e) => (
                <Command.Item
                  key={e.id}
                  value={e.id}
                  onSelect={() => {
                    onSelect(e.id);
                    setOpen(false);
                    setQuery("");
                  }}
                >
                  {text(e)}
                  {e.id === value && <Check size={16} aria-hidden="true" />}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </PopoverContent>
      </Popover>
    </Field>
  );
}

export function MaximumDialog({
  program,
  row,
  exercises,
  client,
  flush,
  onClose,
  onApply,
  onCommit,
}: {
  program: Program;
  row: ProgramRow;
  exercises: Exercise[];
  client: Client;
  flush: () => Promise<void>;
  onClose: () => void;
  onApply: (id?: string) => void;
  onCommit: (program: Program, client: Client) => void;
}) {
  const snapshot = program.calculation;
  const maxima = snapshot?.maxima ?? [];
  const [manual, setManual] = useState(row.calculation?.maximum_id);
  const [adding, setAdding] = useState(false);
  const [exerciseId, setExercise] = useState(row.exercise_id ?? "");
  const defaultStep = (id: string) =>
    String(snapshot?.config.steps?.[id] ?? 2.5);
  const [step, setStep] = useState(() => defaultStep(exerciseId));
  const [kg, setKg] = useState("");
  const [date, setDate] = useState(currentRomeDate);
  const [preview, setPreview] = useState<MaximumPreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [adding, preview]);
  const available = useMemo(
    () =>
      exercises
        .map((e) => ({ id: e.id, name: labelFor(e) }))
        .sort((a, b) => a.name.localeCompare(b.name, "it")),
    [exercises],
  );
  const names = useMemo(
    () => new Map(available.map((e) => [e.id, e.name])),
    [available],
  );
  const other = maxima
    .filter((m) => !isClientLift(m.exercise_id))
    .map((m) => ({
      id: m.exercise_id,
      name: names.get(m.exercise_id) ?? m.exercise_id,
      kg: m.kg,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "it"));
  const selectedRow = withMaximum(row, manual);
  const effective = resolveMaximumId(selectedRow, snapshot);
  const active = maxima.find((m) => m.exercise_id === effective);
  const inProfile = client.maxima.find((m) => m.exercise_id === exerciseId);
  const included = maxima.find((m) => m.exercise_id === exerciseId);
  const programIds = new Set(maxima.map((m) => m.exercise_id));
  const profileOnly = client.maxima.filter(
    (m) => !programIds.has(m.exercise_id),
  );
  // Use the interruptible calculator on a single row without touching the editor draft.
  const sample = {
    ...program,
    weeks: [
      {
        ...program.weeks[0],
        sessions: [{ id: "preview", name: "", rows: [selectedRow] }],
      },
    ],
  };
  const result = useCalculations(sample).calculations[row.id];
  function pick(id: string) {
    setExercise(id);
    setStep(defaultStep(id));
    setKg("");
    setError("");
  }
  function back() {
    setError("");
    if (preview) setPreview(undefined);
    else if (adding) setAdding(false);
    else onClose();
  }
  async function save() {
    if (busy) return;
    if (included) {
      onApply(exerciseId);
      onClose();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await flush();
      const prepared =
        preview ??
        (await request("prepareProgramMaximum", {
          clientId: client.id,
          programId: program.id,
          rowId: row.id,
          exerciseId,
          ...(!inProfile
            ? { measurement: { kg: Number(kg), date, step: Number(step) } }
            : {}),
        }));
      if (!preview && prepared.changes) {
        setPreview(prepared);
        return;
      }
      const saved = await request("confirmProgramMaximum", {
        token: prepared.token,
      });
      onCommit(saved.program, saved.client);
      onClose();
    } catch (e) {
      setPreview(undefined);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const showProfile = (m: MaxRecord) =>
    weight(m.kg) + " · " + dateLabel(m.date);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) back();
      }}
    >
      <DialogContent
        className="maximum-dialog"
        showCloseButton={!busy}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle ref={heading} tabIndex={-1}>
            {preview
              ? "Conferma aggiornamento RM"
              : adding
                ? "Nuovo massimale"
                : "Massimale di riferimento"}
          </DialogTitle>
          <DialogDescription>
            {adding
              ? (names.get(exerciseId) ?? "Scegli esercizio") +
                " · " +
                client.name
              : [
                  row.exercise_name || "Esercizio senza nome",
                  row.sets && row.reps ? row.sets + " × " + row.reps : null,
                  row.intensity,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </DialogDescription>
        </DialogHeader>
        {!adding ? (
          <>
            <div className="maximum-lifts">
              {clientLifts.map((l) => {
                const max = maxima.find((m) => m.exercise_id === l.id);
                const chosen = effective === l.id;
                return (
                  <button
                    type="button"
                    key={l.id}
                    aria-pressed={chosen}
                    disabled={!max}
                    onClick={() => setManual(l.id)}
                  >
                    {chosen && max && <Check size={16} aria-hidden="true" />}
                    <span>{l.name}</span>
                    <strong>{max ? weight(max.kg) : "—"}</strong>
                    <small>
                      {max ? dateLabel(max.date) : "Non registrato"}
                    </small>
                  </button>
                );
              })}
            </div>
            <ExercisePicker
              label="Altro esercizio"
              options={other}
              value={effective ?? ""}
              onSelect={setManual}
              disabled={false}
            />
            {profileOnly.length > 0 && (
              <ExercisePicker
                label="Importa dal profilo"
                options={profileOnly.map((m) => ({
                  id: m.exercise_id,
                  name: names.get(m.exercise_id) ?? m.exercise_id,
                  kg: m.kg,
                }))}
                value=""
                onSelect={(id) => {
                  pick(id);
                  setAdding(true);
                }}
                disabled={false}
              />
            )}

            <Button
              type="button"
              variant="outline"
              onClick={() => {
                pick(row.exercise_id ?? "");
                setAdding(true);
              }}
            >
              <Plus data-icon="inline-start" />
              Registra nuovo massimale
            </Button>
            <div className="maximum-preview" aria-live="polite">
              <span>
                {manual ? "Manuale" : "Automatico"} ·{" "}
                {effective
                  ? (names.get(effective) ?? "Esercizio")
                  : "Nessun riferimento"}
              </span>
              <strong>
                <span className="sr-only">Carico suggerito </span>
                {!active ? "1RM mancante" : !result ? "Calcolo…" : result.text}
              </strong>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={!manual}
                onClick={() => setManual(undefined)}
              >
                Ripristina automatico
              </Button>
              <Button type="button" variant="outline" onClick={onClose}>
                Annulla
              </Button>
              <Button
                type="button"
                disabled={
                  manual === row.calculation?.maximum_id ||
                  (!!manual && !active)
                }
                onClick={() => {
                  onApply(manual);
                  onClose();
                }}
              >
                Applica
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            {preview?.changes ? (
              <RmComparison preview={preview.changes} />
            ) : (
              <form
                id="new-maximum"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save();
                }}
              >
                <FieldGroup>
                  <ExercisePicker
                    label="Esercizio"
                    options={available}
                    value={exerciseId}
                    onSelect={pick}
                    disabled={busy}
                  />
                  {included ? (
                    <p>Già nel programma · {showProfile(included)}</p>
                  ) : inProfile ? (
                    <p>
                      Usa il massimale già registrato nel profilo ·{" "}
                      {showProfile(inProfile)}
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-4">
                        <Field>
                          <FieldLabel htmlFor="maximum-weight">
                            Massimale 1RM (kg)
                          </FieldLabel>
                          <Input
                            id="maximum-weight"
                            required
                            type="number"
                            step="any"
                            min="0.001"
                            disabled={busy}
                            value={kg}
                            onChange={(e) => setKg(e.target.value)}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="maximum-step">
                            Passo di carico (kg)
                          </FieldLabel>
                          <Input
                            id="maximum-step"
                            required
                            type="number"
                            step="any"
                            min="0.001"
                            disabled={busy}
                            value={step}
                            onChange={(e) => setStep(e.target.value)}
                          />
                        </Field>
                      </div>
                      <Field>
                        <FieldLabel htmlFor="maximum-date">
                          Data rilevazione
                        </FieldLabel>
                        <Input
                          type="date"
                          id="maximum-date"
                          required
                          disabled={busy}
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                        />
                      </Field>
                      <p>
                        Il massimale sarà salvato nel profilo del cliente e
                        utilizzato in questo programma.
                      </p>
                    </>
                  )}
                </FieldGroup>
              </form>
            )}
            {error && <p role="alert">{error}</p>}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={back}
              >
                Annulla
              </Button>
              {preview ? (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  Conferma e associa
                </Button>
              ) : (
                <Button
                  type="submit"
                  form="new-maximum"
                  disabled={busy || !exerciseId}
                >
                  {inProfile || included ? "Usa e associa" : "Salva e associa"}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
