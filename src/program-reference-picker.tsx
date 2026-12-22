import { useMemo, useState, type RefObject } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clientLifts } from "./client-lifts";
import {
  dependentRows,
  relativePercent,
  relativeLoad,
  loadStep,
  type Calculation,
} from "./intensity";
import type { Program, ProgramRow } from "./model";
import { weekdays } from "./program-calendar";
import { useReferenceFocus } from "./use-reference-focus";

type Selection =
  { reference_row_id: string } | { reference_maximum_id: string };
type Entry = {
  row: ProgramRow;
  weekId: string;
  sessionId: string;
  label: string;
};
const kg = (value: number) =>
  value.toLocaleString("it-IT", { maximumFractionDigits: 2 }) + " kg";

export function useProgramReferencePicker(
  editor: RefObject<HTMLDivElement | null>,
  draft: Program,
  calculations: Record<string, Calculation>,
  onFinish: (target: Entry, selection?: Selection) => void,
) {
  const [targetId, setTargetId] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>();
  const index = useMemo(() => {
    const entries = new Map<string, Entry>();
    for (const week of draft.weeks)
      for (const session of week.sessions) {
        const day =
          session.day_index == null
            ? session.name
            : weekdays[session.day_index];
        session.rows.forEach((row, i) =>
          entries.set(row.id, {
            row,
            weekId: week.id,
            sessionId: session.id,
            label: `${week.name} · ${day} · ${row.exercise_name || "Esercizio senza nome"} · riga ${i + 1}`,
          }),
        );
      }
    return entries;
  }, [draft.weeks]);
  const target = targetId ? index.get(targetId) : undefined;
  const percent = target && relativePercent(target.row.intensity);
  const candidates = useMemo(() => {
    const ids = new Set<string>();
    if (!targetId || percent === undefined) return ids;
    const blocked = dependentRows(
      Array.from(index.values(), (entry) => entry.row),
      targetId,
    );
    for (const id of index.keys()) {
      const result = calculations[id];
      if (!blocked.has(id) && result?.kg !== undefined && !result.error)
        ids.add(id);
    }
    return ids;
  }, [index, calculations, targetId, percent]);

  const maximumId =
    selection && "reference_maximum_id" in selection
      ? selection.reference_maximum_id
      : null;
  const sourceId =
    selection && "reference_row_id" in selection
      ? selection.reference_row_id
      : null;
  const source =
    sourceId && candidates.has(sourceId) ? index.get(sourceId) : undefined;
  const maximum = draft.calculation?.maxima.find(
    (max) => max.exercise_id === maximumId,
  );
  const sourceKg = source ? calculations[source.row.id]?.kg : maximum?.kg;
  const label =
    source?.label ?? clientLifts.find((lift) => lift.id === maximumId)?.name;
  let previewKg: number | undefined;
  let error = "";
  if (sourceKg !== undefined && target && percent !== undefined) {
    try {
      previewKg = relativeLoad(
        sourceKg,
        percent,
        loadStep(target.row, draft.calculation),
      );
    } catch (e) {
      error = (e as Error).message;
    }
  }
  function finish(confirm = false) {
    if (!target || (confirm && previewKg === undefined)) return;
    setTargetId(null);
    setSelection(undefined);
    onFinish(target, confirm ? selection : undefined);
  }
  useReferenceFocus(editor, !!target, () => finish());
  function select(value: Selection) {
    setSelection(value);
    requestAnimationFrame(() =>
      editor.current
        ?.querySelector("textarea[data-reference-allowed]")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
  }
  const hasMaximum = draft.calculation?.maxima.some((max) =>
    clientLifts.some((l) => l.id === max.exercise_id),
  );
  const preview = target && (
    <>
      <div className="reference-details">
        {label && sourceKg !== undefined ? (
          <span className="reference-source">
            {label} · {kg(sourceKg)}
          </span>
        ) : (
          <span className="sr-only" role="status">
            {percent === undefined
              ? "Completa la percentuale oppure annulla la scelta."
              : !Object.keys(calculations).length
                ? "Calcolo dei pesi disponibili…"
                : !candidates.size && !hasMaximum
                  ? "Nessun peso selezionabile in questo programma"
                  : "Scegli il peso di riferimento"}
          </span>
        )}
        <span
          className="reference-preview"
          role="status"
          aria-label="Anteprima peso"
        >
          {previewKg === undefined ? error || "—" : kg(previewKg)}
        </span>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="reference-action reference-cancel"
        aria-label="Annulla riferimento"
        data-reference-allowed
        onClick={() => finish()}
      >
        <X aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="reference-action reference-confirm"
        aria-label="Conferma riferimento"
        data-reference-allowed
        disabled={previewKg === undefined}
        onClick={() => finish(true)}
      >
        <Check aria-hidden="true" />
      </Button>
    </>
  );
  return {
    target,
    sourceId,
    maximumId,
    candidates,
    preview,
    select,
    begin: setTargetId,
    labelFor: (id?: string | null) => (id ? index.get(id)?.label : undefined),
  };
}
export type ReferencePicker = ReturnType<typeof useProgramReferencePicker>;
