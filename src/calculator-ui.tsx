import { useEffect, useMemo, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { calculateAsync } from "./intensity-client";
import { clientLifts } from "./client-lifts";
import {
  resolveMaximumId,
  programFingerprint,
  type Calculation,
} from "./intensity";
import type { Program, ProgramRow } from "./model";

export function useCalculations(program: Program, enabled = true) {
  const key = useMemo(
    () => (enabled ? programFingerprint(program) : ""),
    [program, enabled],
  );
  const [value, setValue] = useState<{
    key: string;
    data: Record<string, Calculation>;
  }>({ key: "", data: {} });

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void calculateAsync(program, controller.signal)
        .then((data) => setValue({ key, data }))
        .catch((e) => {
          if (!controller.signal.aborted) {
            const data: Record<string, Calculation> = {};
            for (const w of program.weeks)
              for (const s of w.sessions)
                for (const r of s.rows)
                  data[r.id] = {
                    text: (e as Error).message,
                    error: (e as Error).message,
                  };
            setValue({ key, data });
          }
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);
  return {
    calculations: value.key === key ? value.data : {},
    pending: enabled && value.key !== key,
  };
}
export function IntensityResult({
  row,
  result,
  hasClient,
  maximumName,
}: {
  maximumName?: string;
  row: ProgramRow;
  result?: Calculation;
  hasClient: boolean;
}) {
  const reference = resolveMaximumId(row);
  const formatKg = (kg: number) =>
    kg.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  const weight = result?.error
    ? ""
    : result?.suggestedRange
      ? `${formatKg(result.suggestedRange.low)}–${formatKg(result.suggestedRange.high)} kg`
      : result?.kg !== undefined
        ? `${formatKg(result.kg)} kg`
        : result?.low !== undefined && result.high !== undefined
          ? `${formatKg(result.low)}–${formatKg(result.high)} kg`
          : "";
  const notice =
    result?.error === "Dato mancante: max1rm"
      ? !hasClient
        ? "Seleziona cliente"
        : !reference
          ? "Collega esercizio"
          : "1RM mancante"
      : result?.relative && result.error
        ? result.error
        : result?.error
          ? "Calcolo non disponibile"
          : "";
  const outside = !!weight && !!result?.outside;
  const maximumId = result?.maximumId ?? result?.relative?.maximumId;
  const source =
    clientLifts.find((lift) => lift.id === maximumId)?.name ??
    maximumName ??
    (maximumId === row.exercise_id && row.exercise_name
      ? row.exercise_name
      : "specifico");
  const label = [
    weight ? `Carico suggerito: ${weight}.` : notice,
    weight && maximumId && result?.base !== undefined
      ? `Calcolato sul massimale ${source} di ${result.base.toLocaleString("it-IT")} kg.`
      : "",
    outside ? "Stima fuori intervallo." : "",
    result?.error ? result.text : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <span
      className="intensity-result"
      role="group"
      data-has-weight={!!weight}
      aria-label={label || undefined}
      aria-busy={!result && !!row.intensity.trim()}
      title={label || undefined}
    >
      {weight ? (
        <>
          <span className="intensity-weight">{weight}</span>
          {outside && (
            <TriangleAlert
              size={16}
              className="intensity-range-warning"
              aria-hidden="true"
            />
          )}
        </>
      ) : (
        notice || null
      )}
    </span>
  );
}
