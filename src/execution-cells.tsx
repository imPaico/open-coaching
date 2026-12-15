import { useEffect, useState } from "react";
import { Plus, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TableCell } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import type { ProgramRow } from "./model";
import type { Calculator } from "./intensity";
import {
  initialExecution,
  emptyExecutionSet,
  executionFields,
  executionNumber,
  executionEstimatedMax,
  type ExecutionField,
  type Execution,
} from "./program-execution";

const labels = { weight: "kg", reps: "reps", rpe: "RPE" };
function ExecutionInput({
  value,
  field,
  label,
  historyField,
  disabled,
  onChange,
  onError,
}: {
  value: number | null;
  field: ExecutionField;
  label: string;
  historyField: string;
  disabled: boolean;
  onChange: (value: number | null) => void;
  onError: (message: string) => void;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setText((current) => {
      try {
        if (executionNumber(current, field) === value) return current;
      } catch {
        /* Restore the saved value on external changes. */
      }
      return value === null ? "" : String(value);
    });
    setInvalid(false);
  }, [value, field]);
  return (
    <input
      type="text"
      inputMode={field === "reps" ? "numeric" : "decimal"}
      aria-label={label}
      data-history-field={historyField}
      disabled={disabled}
      value={text}
      aria-invalid={invalid || undefined}
      onChange={(event) => {
        setText(event.target.value);
        try {
          const next = executionNumber(event.target.value, field);
          setInvalid(false);
          onError("");
          onChange(next);
        } catch (error) {
          setInvalid(true);
          onError((error as Error).message);
        }
      }}
      onBlur={() => {
        if (invalid) setText(value === null ? "" : String(value));
        setInvalid(false);
      }}
    />
  );
}
export function ExecutionCells({
  row,
  index,
  maxSets,
  chart,
  disabled,
  onChange,
  onFocus,
  onError,
}: {
  row: ProgramRow;
  index: number;
  maxSets: number;
  chart: Calculator["chart"] | undefined;
  disabled: boolean;
  onChange: (execution: Execution) => void;
  onFocus: () => void;
  onError: (message: string) => void;
}) {
  const current = initialExecution(row);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const count = current.sets.length;
  const estimatedMax = executionEstimatedMax(row, chart);
  const remove = () => {
    onChange({
      ...current,
      countManual: true,
      sets: current.sets.slice(0, -1),
    });
    setConfirmRemove(false);
  };
  const events = {
    onFocusCapture: (event: React.FocusEvent<HTMLTableCellElement>) => {
      if (!event.currentTarget.contains(event.target)) return;
      onFocus();
      // Scrolling a sticky control on pointer focus can move it before pointerup.
      if (event.target.matches("button:not(:focus-visible)")) return;
      event.target.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    onCopy: (e: React.ClipboardEvent) => e.stopPropagation(),
    onCut: (e: React.ClipboardEvent) => e.stopPropagation(),
    onContextMenu: (e: React.MouseEvent) => e.stopPropagation(),
  };
  return (
    <>
      <TableCell
        className="execution-cell execution-start execution-estimate"
        aria-label={`e1RM, riga ${index + 1}`}
        title="Massimale stimato da kg, reps e RPE della prima serie, con la tabella del programma. — se incompleta o fuori tabella."
        {...events}
      >
        {estimatedMax === null
          ? "—"
          : `${estimatedMax.toLocaleString("it-IT", { maximumFractionDigits: 1 })} kg`}
      </TableCell>
      <TableCell className="execution-cell execution-count-column" {...events}>
        <div className="execution-count">
          <Button
            variant="ghost"
            size="icon"
            className="execution-count-button"
            data-action="remove"
            aria-label={`Rimuovi ultima serie eseguita, riga ${index + 1}`}
            disabled={disabled || count <= 1}
            onClick={() =>
              executionFields.some(
                (key) => current.sets[count - 1][key] !== null,
              )
                ? setConfirmRemove(true)
                : remove()
            }
          >
            <span className="classification-indicator" aria-hidden="true">
              <Minus />
            </span>
          </Button>
          <span aria-label={`${count} serie eseguite`}>{count}</span>
          <Button
            variant="ghost"
            size="icon"
            className="execution-count-button"
            data-action="add"
            aria-label={`Aggiungi serie eseguita, riga ${index + 1}`}
            disabled={disabled || count >= 100}
            onClick={() =>
              onChange({
                ...current,
                countManual: true,
                sets: [...current.sets, emptyExecutionSet()],
              })
            }
          >
            <span className="classification-indicator" aria-hidden="true">
              <Plus />
            </span>
          </Button>
        </div>
        {!row.execution && (row.sets ?? 0) > 100 && (
          <span className="execution-limit">Massimo 100 serie eseguite</span>
        )}
        <Dialog open={confirmRemove} onOpenChange={setConfirmRemove}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Rimuovere la serie {count}?</DialogTitle>
              <DialogDescription>
                I risultati di questa serie saranno rimossi. Puoi recuperarli
                con Annulla modifica.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmRemove(false)}>
                Annulla
              </Button>
              <Button variant="destructive" onClick={remove}>
                Rimuovi serie
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </TableCell>
      {Array.from({ length: maxSets }, (_, setIndex) =>
        executionFields.map((field) => (
          <TableCell
            key={`${setIndex}:${field}`}
            className={`execution-cell ${field === "weight" ? "execution-set-start" : ""}`}
            data-execution-alternate={setIndex % 2 === 1 || undefined}
            {...events}
          >
            {setIndex < count && (
              <ExecutionInput
                field={field}
                value={current.sets[setIndex][field]}
                disabled={disabled}
                label={`Eseguito, serie ${setIndex + 1}, ${labels[field]}, riga ${index + 1}`}
                historyField={`row:${row.id}:execution:${setIndex}:${field}`}
                onError={onError}
                onChange={(value) =>
                  onChange({
                    ...current,
                    sets: current.sets.map((set, i) =>
                      i === setIndex
                        ? {
                            ...set,
                            [field]: value,
                            manual: { ...set.manual, [field]: true },
                          }
                        : set,
                    ),
                  })
                }
              />
            )}
          </TableCell>
        )),
      )}
      <TableCell className="execution-cell execution-comment" {...events}>
        <textarea
          rows={1}
          maxLength={5000}
          aria-label={`Commento coach, riga ${index + 1}`}
          data-history-field={`row:${row.id}:execution:comment`}
          disabled={disabled}
          value={current.comment}
          onChange={(event) =>
            onChange({ ...current, comment: event.target.value })
          }
        />
      </TableCell>
    </>
  );
}
