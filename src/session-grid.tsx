import { ExecutionCells } from "./execution-cells";
import { executionCount } from "./program-execution";
import { clientLifts } from "./client-history";
import { IntensityResult } from "./calculator-ui";
import { IntensityHelp } from "./intensity-help";
import {
  resolveMaximumId,
  canReference,
  relativePercent,
  relativeLoad,
  loadStep,
  type Calculation,
  type CalculationSnapshot,
} from "./intensity";
import { useReferenceFocus } from "./use-reference-focus";
import {
  cloneElement,
  useId,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type ClipboardEvent,
  type ReactElement,
  type ComponentProps,
} from "react";
import { ContextMenu, Popover as PopoverPrimitive } from "radix-ui";
import {
  Plus,
  GripVertical,
  Link2,
  X,
  Check,
  ArrowUp,
  ArrowDown,
  BetweenHorizontalStart,
  BetweenHorizontalEnd,
  MoveRight,
  Trash2,
  Rows3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent } from "@/components/ui/popover";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableFooter,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { RowClassification } from "./classification-ui";
import type {
  Classification,
  Exercise,
  ProgramRow,
  ProgramSession,
} from "./model";
import {
  cellText,
  hasPrescription,
  classifyRow,
  columns,
  columnLabels,
  newRow,
  type RowLocation,
  type RowDropTarget,
  encodeCells,
  pasteCells,
  fillCells,
  withoutLoadReference,
} from "./programs";

type Cell = { row: number; col: number };
function ExerciseAutocomplete({
  exercises,
  onSelect,
  children,
}: {
  exercises: Exercise[];
  onSelect: (exercise: Exercise) => void;
  children: ReactElement<ComponentProps<"textarea">>;
}) {
  const [open, setOpen] = useState(false),
    [active, setActive] = useState(-1);
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const query = String(children.props.value ?? "").trim();
  const matches = query
    ? exercises.filter((e) =>
        e.name.toLocaleLowerCase("en").includes(query.toLocaleLowerCase("en")),
      )
    : [];
  const visible = matches.slice(0, 50);
  const expanded = open && !!query;
  useEffect(() => setActive(-1), [query]);
  useEffect(() => {
    results.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  function select(exercise: Exercise) {
    onSelect(exercise);
    input.current?.focus();
    setOpen(false);
    setActive(-1);
  }
  return (
    <Popover open={expanded} onOpenChange={setOpen}>
      <PopoverPrimitive.Anchor asChild>
        {cloneElement(children, {
          ref: input,
          "aria-autocomplete": "list",
          "aria-haspopup": "listbox",
          "aria-controls": expanded ? id : undefined,
          "aria-activedescendant":
            expanded && visible[active] ? `${id}-${active}` : undefined,
          onChange: (event) => {
            children.props.onChange?.(event);
            setActive(-1);
            setOpen(!!event.currentTarget.value.trim());
          },
          onPaste: (event) => {
            setOpen(false);
            children.props.onPaste?.(event);
          },
          onKeyDown: (event) => {
            if (event.nativeEvent.isComposing) return;
            const modified =
              event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
            if (expanded && !modified) {
              if (
                visible.length &&
                ["ArrowDown", "ArrowUp"].includes(event.key)
              ) {
                event.preventDefault();
                event.stopPropagation();
                setActive((current) =>
                  event.key === "ArrowDown"
                    ? Math.min(current + 1, visible.length - 1)
                    : current < 0
                      ? visible.length - 1
                      : Math.max(0, current - 1),
                );
                return;
              }
              if (event.key === "Enter" && visible[active]) {
                event.preventDefault();
                event.stopPropagation();
                select(visible[active]);
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
                return;
              }
            }
            if (modified || event.key === "Tab" || event.key === "Enter")
              setOpen(false);
            children.props.onKeyDown?.(event);
          },
        })}
      </PopoverPrimitive.Anchor>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="exercise-picker"
        role="region"
        aria-label="Completamento esercizio"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={() => input.current?.focus()}
      >
        <div
          ref={results}
          id={id}
          role="listbox"
          aria-label="Suggerimenti esercizio"
          className="exercise-picker-results"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const next = Math.max(
                0,
                Math.min(
                  visible.length - 1,
                  active + (event.key === "ArrowDown" ? 1 : -1),
                ),
              );
              (results.current?.children[next] as HTMLElement)?.focus();
            }
          }}
        >
          {visible.map((exercise, index) => (
            <Button
              key={exercise.id}
              id={`${id}-${index}`}
              variant="ghost"
              role="option"
              aria-selected={active === index}
              tabIndex={index === Math.max(0, active) ? 0 : -1}
              onFocus={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(exercise)}
            >
              {exercise.name}
            </Button>
          ))}
        </div>
        <p className="muted" aria-live="polite" aria-atomic="true">
          {!matches.length
            ? "Nessun risultato. Puoi mantenere il testo libero."
            : matches.length > 50
              ? "Primi 50 risultati. Affina la ricerca."
              : `${matches.length} esercizi · Frecce e Invio per scegliere`}
        </p>
      </PopoverContent>
    </Popover>
  );
}
function RowContextMenu({
  children,
  index,
  last,
  disabled,
  canTransfer,
  onSelect,
  onMove,
  onTransfer,
  onDelete,
  onInsert,
}: {
  children: ReactElement;
  index: number;
  last: boolean;
  disabled: boolean;
  canTransfer: boolean;
  onSelect: (extend?: boolean) => void;
  onMove: (offset: number) => void;
  onTransfer: () => void;
  onDelete: (column: number) => void;
  onInsert: (offset: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLSpanElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const column = useRef(0);
  const acted = useRef(false);
  useEffect(() => {
    if (!open) return;
    const closeForRangeSelection = (event: KeyboardEvent) => {
      if (event.key === "Shift") setOpen(false);
    };
    document.addEventListener("keydown", closeForRangeSelection);
    return () =>
      document.removeEventListener("keydown", closeForRangeSelection);
  }, [open]);
  const selectShortcut = /Mac|iPhone|iPad/.test(navigator.platform)
    ? "⌘A"
    : "Ctrl+A";
  function remember(target: EventTarget | null) {
    const element = target instanceof Element ? target : null;
    const active = document.activeElement;
    origin.current =
      element?.closest<HTMLElement>("textarea, button") ??
      (active instanceof HTMLElement && trigger.current?.contains(active)
        ? active
        : null) ??
      trigger.current?.querySelector<HTMLElement>(".row-drag-handle") ??
      null;
    column.current = Number(origin.current?.dataset.col ?? 0);
    acted.current = false;
  }
  function openAt(element: HTMLElement) {
    if (disabled || open) return;
    remember(element);
    const rect = element.getBoundingClientRect();
    // Radix's trigger owns the virtual anchor; keyboard activation uses the same path.
    trigger.current?.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: Math.max(8, Math.min(innerWidth - 8, rect.left + 12)),
        clientY: Math.max(8, Math.min(innerHeight - 8, rect.top + 12)),
      }),
    );
  }
  function perform(action: () => void) {
    acted.current = true;
    setOpen(false);
    requestAnimationFrame(() => action());
  }
  return (
    <ContextMenu.Root
      modal={false}
      open={open && !disabled}
      onOpenChange={setOpen}
    >
      <ContextMenu.Trigger
        asChild
        ref={trigger}
        disabled={disabled}
        style={{ WebkitTouchCallout: "default" }}
        onPointerDownCapture={(event) => {
          if (
            event.pointerType !== "mouse" &&
            !(event.target as HTMLElement).closest(
              ".row-drag-handle, [data-classification-menu]",
            )
          )
            event.stopPropagation();
        }}
        onPointerDown={(event) => remember(event.target)}
        onMouseDownCapture={(event) => {
          // Touch release can synthesize a mouse down after the long-press menu
          // opens. Keep focus in the menu instead of dismissing it via the handle.
          if (open && (event.target as Element).closest(".row-drag-handle"))
            event.preventDefault();
        }}
        onContextMenuCapture={(event) => {
          const target = event.target;
          const pointer = event.nativeEvent as PointerEvent;
          if (
            target instanceof HTMLTextAreaElement &&
            (target.selectionStart !== target.selectionEnd ||
              (pointer.pointerType && pointer.pointerType !== "mouse"))
          )
            event.stopPropagation();
        }}
        onContextMenu={(event) => {
          if (disabled) {
            event.preventDefault();
            return;
          }
          // A synthetic keyboard event targets the row, whose focused control was remembered above.
          if (event.target !== event.currentTarget || !origin.current)
            remember(event.target);
        }}
        onKeyDown={(event) => {
          if (
            (event.shiftKey && event.key === "F10") ||
            event.key === "ContextMenu"
          ) {
            event.preventDefault();
            event.stopPropagation();
            openAt(event.target as HTMLElement);
          }
        }}
        onClick={(event) => {
          if (disabled) return;
          const element = event.target as HTMLElement;
          const handle = element.closest<HTMLElement>(".row-drag-handle");
          if (
            !element.closest(".row-handle") ||
            element.closest(".row-insert-before")
          )
            return;
          if (event.shiftKey) {
            acted.current = true;
            setOpen(false);
            onSelect(true);
          } else if (!open) {
            onSelect();
            if (handle) openAt(handle);
          }
        }}
      >
        {children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal
        container={trigger.current?.closest("main") ?? undefined}
      >
        <ContextMenu.Content
          className="row-context-menu row-actions-menu"
          aria-label={`Azioni riga ${index + 1}`}
          collisionPadding={8}
          side="bottom"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!acted.current && origin.current?.isConnected)
              origin.current.focus();
          }}
          onInteractOutside={() => {
            acted.current = true;
          }}
        >
          <ContextMenu.Item
            textValue="Seleziona riga"
            aria-description={`Dalla cella: ${selectShortcut} seleziona l’intera riga`}
            onSelect={() => perform(onSelect)}
          >
            <Rows3 size={16} aria-hidden="true" />
            Seleziona riga
            <kbd aria-hidden="true">{selectShortcut}</kbd>
          </ContextMenu.Item>
          <ContextMenu.Separator />
          <ContextMenu.Item onSelect={() => perform(() => onInsert(0))}>
            <BetweenHorizontalStart size={16} aria-hidden="true" />
            Inserisci riga sopra
          </ContextMenu.Item>
          <ContextMenu.Item onSelect={() => perform(() => onInsert(1))}>
            <BetweenHorizontalEnd size={16} aria-hidden="true" />
            Inserisci riga sotto
          </ContextMenu.Item>
          <ContextMenu.Separator />
          <ContextMenu.Item
            disabled={index === 0}
            onSelect={() => perform(() => onMove(-1))}
          >
            <ArrowUp size={16} aria-hidden="true" />
            Sposta su
          </ContextMenu.Item>
          <ContextMenu.Item
            disabled={last}
            onSelect={() => perform(() => onMove(1))}
          >
            <ArrowDown size={16} aria-hidden="true" />
            Sposta giù
          </ContextMenu.Item>
          <ContextMenu.Item
            disabled={!canTransfer}
            onSelect={() => perform(onTransfer)}
          >
            <MoveRight size={16} aria-hidden="true" />
            Sposta in altra sessione…
          </ContextMenu.Item>
          <ContextMenu.Separator />
          <ContextMenu.Item
            className="destructive"
            textValue="Elimina riga"
            aria-description={`Dalla cella: ${selectShortcut}, poi Backspace`}
            onSelect={() => perform(() => onDelete(column.current))}
          >
            <Trash2 size={16} aria-hidden="true" />
            Elimina riga
            <kbd
              aria-hidden="true"
              title={`Dalla cella: ${selectShortcut}, poi Backspace`}
            >
              {selectShortcut} → ⌫
            </kbd>
          </ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

export function SessionGrid({
  session,
  dateLabel,
  calculations,
  hasClient,
  classifications,
  groups,
  programTags,
  exercises,
  onChange,
  draggedRowId,
  highlightedClass,
  dropTarget,
  moveVersion,
  onRowDragStart,
  onMoveRow,
  canTransfer,
  onTransfer,
  calculationSnapshot,
  onMaximum,
  onReferencePicking,
  referenceMaximumId,
  onReferenceMaximumChange,
}: {
  session: ProgramSession;
  calculationSnapshot?: CalculationSnapshot;
  referenceMaximumId: string | null;
  onReferenceMaximumChange: (id: string | null) => void;
  onMaximum: (id: string, trigger: HTMLButtonElement) => void;
  onReferencePicking: (active: boolean) => void;
  dateLabel?: string;
  calculations?: Record<string, Calculation>;
  hasClient: boolean;
  classifications: Classification[];
  groups?: import("./model").ClassificationGroup[];
  programTags?: import("./model").ProgramTag[];
  exercises: Exercise[];
  onChange: (rows: ProgramRow[]) => void;
  highlightedClass?: string | null;
  draggedRowId: string | null;
  dropTarget: RowDropTarget | null;
  moveVersion: number;
  onRowDragStart: (event: DragEvent<HTMLElement>, source: RowLocation) => void;
  onMoveRow: (source: RowLocation, target: RowDropTarget) => void;
  canTransfer: boolean;
  onTransfer: (source: RowLocation) => void;
}) {
  const maxSets = Math.max(1, ...session.rows.map(executionCount));
  classifications = classifications.map((c) => ({
    ...c,
    active:
      c.active && (!groups || groups.some((g) => g.id === c.group && g.active)),
  }));
  const [range, setRange] = useState<{ anchor: Cell; end: Cell } | null>(null),
    [error, setError] = useState("");
  const table = useRef<HTMLTableElement>(null),
    dragging = useRef(false),
    navigating = useRef(false),
    selectAll = useRef(false);
  const grid = useRef<HTMLDivElement>(null);
  const [classifyingId, setClassifyingId] = useState<string | null>(null);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const picking = session.rows.find((row) => row.id === pickingId);
  const percent = picking ? relativePercent(picking.intensity) : undefined;
  const candidates =
    picking && percent !== undefined
      ? session.rows.filter(
          (row) =>
            calculations?.[row.id]?.kg !== undefined &&
            !calculations[row.id].error &&
            canReference(session.rows, picking.id, row.id),
        )
      : [];
  const formatKg = (kg: number) =>
    `${kg.toLocaleString("it-IT", { maximumFractionDigits: 2 })} kg`;
  const maximumLabel = (row: ProgramRow, result: Calculation) => {
    const id = result.maximumId ?? resolveMaximumId(row, calculationSnapshot);
    const name =
      clientLifts.find((l) => l.id === id)?.name ??
      exercises.find((e) => e.id === id)?.name;
    return [
      name,
      result.base === undefined ? "1RM mancante" : formatKg(result.base),
      row.calculation?.maximum_id ? "Manuale" : "Automatico",
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const referenceLabel = (row: ProgramRow) => {
    if (row.calculation?.reference_maximum_id)
      return `Da massimale ${clientLifts.find((lift) => lift.id === row.calculation?.reference_maximum_id)?.name ?? "di riferimento"}`;
    const index = session.rows.findIndex(
      (item) => item.id === row.calculation?.reference_row_id,
    );
    return index < 0
      ? "Scegli il peso di riferimento"
      : `Da ${session.rows[index].exercise_name || "Esercizio senza nome"} · riga ${index + 1}`;
  };
  const maximumCandidates =
    calculationSnapshot?.maxima.filter((max) =>
      clientLifts.some((lift) => lift.id === max.exercise_id),
    ) ?? [];
  const selectedMaximum = maximumCandidates.find(
    (max) => max.exercise_id === referenceMaximumId,
  );
  const selectedSource = referenceMaximumId
    ? undefined
    : candidates.find((row) => row.id === previewId);
  const sourceKg =
    selectedMaximum?.kg ??
    (selectedSource ? calculations?.[selectedSource.id]?.kg : undefined);
  let previewKg: number | undefined;
  let previewError = "";
  if (sourceKg !== undefined && picking && percent !== undefined) {
    try {
      previewKg = relativeLoad(
        sourceKg,
        percent,
        loadStep(picking, calculationSnapshot),
      );
    } catch (error) {
      previewError = (error as Error).message;
    }
  }
  const beginPicking = (id: string) => {
    dragging.current = false;
    setRange(null);
    setPreviewId(null);
    setPickingId(id);
    onReferencePicking(true);
    requestAnimationFrame(() =>
      focusCell({
        row: session.rows.findIndex((row) => row.id === id),
        col: 4,
      }),
    );
  };
  const closePicking = () => {
    setPickingId(null);
    setPreviewId(null);
    onReferencePicking(false);
    if (pickingId)
      requestAnimationFrame(() =>
        focusCell({
          row: session.rows.findIndex((row) => row.id === pickingId),
          col: 4,
        }),
      );
  };
  useReferenceFocus(grid, !!picking, closePicking);
  const chooseReference = () => {
    if (
      !picking ||
      previewKg === undefined ||
      (!selectedSource && !selectedMaximum)
    )
      return;
    onChange(
      session.rows.map((row) =>
        row.id === picking.id
          ? {
              ...row,
              calculation: {
                ...withoutLoadReference(row).calculation,
                ...(selectedMaximum
                  ? { reference_maximum_id: selectedMaximum.exercise_id }
                  : { reference_row_id: selectedSource!.id }),
              },
            }
          : row,
      ),
    );
    closePicking();
  };
  useEffect(() => {
    const active = document.activeElement;
    const cell =
      active instanceof HTMLElement &&
      active.hasAttribute("data-col") &&
      table.current?.contains(active)
        ? { row: Number(active.dataset.row), col: Number(active.dataset.col) }
        : null;
    setRange(cell ? { anchor: cell, end: cell } : null);
    selectAll.current = false;
    setError("");
  }, [moveVersion]);
  useEffect(() => {
    const stop = () => {
      dragging.current = false;
    };
    const deselectOutside = (event: PointerEvent) => {
      const grid = table.current;
      if (
        !grid ||
        grid.closest("[data-reference-picking]") ||
        !(event.target instanceof Node) ||
        grid.contains(event.target)
      )
        return;
      setRange(null);
      selectAll.current = false;
      dragging.current = false;
      const active = document.activeElement;
      if (active instanceof HTMLElement && grid.contains(active)) active.blur();
    };
    window.addEventListener("pointerup", stop);
    document.addEventListener("pointerdown", deselectOutside, true);
    return () => {
      window.removeEventListener("pointerup", stop);
      document.removeEventListener("pointerdown", deselectOutside, true);
    };
  }, []);
  const top = range ? Math.min(range.anchor.row, range.end.row) : -1,
    bottom = range ? Math.max(range.anchor.row, range.end.row) : -1;
  const left = range ? Math.min(range.anchor.col, range.end.col) : -1,
    right = range ? Math.max(range.anchor.col, range.end.col) : -1;
  const multi = top !== bottom || left !== right;
  const selected = (r: number, c: number) =>
    r >= top && r <= bottom && c >= left && c <= right;
  const focusCell = (cell: Cell) => {
    const focus = () => {
      const input = table.current?.querySelector<HTMLElement>(
        `[data-row="${cell.row}"][data-col="${cell.col}"]`,
      );
      if (!input) return false;
      navigating.current = true;
      input.focus();
      navigating.current = false;
      return true;
    };
    if (!focus()) requestAnimationFrame(focus);
  };
  const insertRow = (index: number, col?: number) => {
    if (picking || draggedRowId) return;
    dragging.current = false;
    selectAll.current = false;
    setError("");
    const row = newRow();
    const cell = { row: index, col: col ?? 0 };
    setRange({ anchor: cell, end: cell });
    setClassifyingId(col === undefined ? row.id : null);
    onChange([
      ...session.rows.slice(0, index),
      row,
      ...session.rows.slice(index),
    ]);
    // Insertion shifts existing indices: focus after React has placed the new row.
    if (col !== undefined) requestAnimationFrame(() => focusCell(cell));
  };
  const updateCell = (index: number, col: number, value: string) => {
    try {
      if (col === 4) {
        onChange(
          session.rows.map((row, i) =>
            i === index ? { ...row, intensity: value } : row,
          ),
        );
        setError("");
        return;
      }
      onChange(
        pasteCells(
          session.rows,
          index,
          col,
          encodeCells([[value]]),
          classifications,
          exercises,
        ),
      );
      setError("");
    } catch (error) {
      setError((error as Error).message);
    }
  };
  const deleteRows = (first: number, last: number, col: number) => {
    const rows = session.rows.filter(
      (_, index) => index < first || index > last,
    );
    setRange(null);
    setError("");
    onChange(rows);
    requestAnimationFrame(() => {
      if (rows.length) {
        const next = { row: Math.min(first, rows.length - 1), col };
        setRange({ anchor: next, end: next });
        focusCell(next);
      } else
        grid.current
          ?.querySelector<HTMLButtonElement>(".row-insert-end")
          ?.focus();
    });
  };
  const clearCells = () => {
    onChange(
      session.rows.map((item, r) => {
        const next = { ...item };
        columns.forEach((column, c) => {
          if (!selected(r, c)) return;
          if (column === "sets" || column === "reps") next[column] = null;
          else next[column] = "";
          if (
            (column === "classification_name" || column === "exercise_name") &&
            next.calculation
          ) {
            next.calculation = { ...next.calculation };
            delete next.calculation.maximum_id;
          }
          if (column === "classification_name") {
            next.classification_id = null;
            next.classification_group = null;
            next.classification_color = null;
            next.classification_group_name = null;
            next.role_tag = null;
          }
          if (column === "exercise_name") next.exercise_id = null;
          if (column === "intensity" && next.calculation) {
            next.calculation = { ...next.calculation };
            delete next.calculation.reference_row_id;
            delete next.calculation.reference_maximum_id;
          }
        });
        return next;
      }),
    );
    setError("");
  };
  const copyCells = (event: ClipboardEvent<HTMLTableElement>, cut = false) => {
    selectAll.current = false;
    if (!range || draggedRowId || picking) return;
    const target = event.target;
    if (
      !(target instanceof HTMLElement) ||
      !target.hasAttribute("data-col") ||
      !table.current?.contains(target)
    )
      return;
    if (
      !multi &&
      target instanceof HTMLTextAreaElement &&
      target.selectionEnd > target.selectionStart
    )
      return;
    const cells = session.rows
      .slice(top, bottom + 1)
      .map((row) =>
        columns.slice(left, right + 1).map((key) => String(row[key] ?? "")),
      );
    try {
      event.clipboardData.setData("text/plain", encodeCells(cells));
      event.preventDefault();
      if (cut) clearCells();
    } catch {
      event.preventDefault();
      setError("Impossibile copiare. Nessuna cella è stata modificata.");
    }
  };
  return (
    <div
      ref={grid}
      data-reference-picking={pickingId ?? undefined}
      className="session-grid"
      data-empty={!session.rows.length || undefined}
      onPointerDownCapture={() => {
        selectAll.current = false;
      }}
      onBlurCapture={() => {
        selectAll.current = false;
      }}
      onInputCapture={() => {
        selectAll.current = false;
      }}
      onKeyDownCapture={(event) => {
        if (
          !["Control", "Meta", "Shift"].includes(event.key) &&
          !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a")
        )
          selectAll.current = false;
      }}
    >
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Table
        ref={table}
        className="sheet-table"
        style={{
          width: `calc(${1312 + maxSets * 240}px + var(--exercise-column-width))`,
        }}
        containerProps={{
          tabIndex: 0,
          role: "region",
          "aria-label": `Griglia ${session.name}${dateLabel ? ` · ${dateLabel}` : ""}`,
          ...{ "data-drop-session": session.id },
        }}
        onCopy={(event) => copyCells(event)}
        onCut={(event) => copyCells(event, true)}
      >
        <caption className="sr-only">
          Esercizi di {session.name}. Shift e frecce per selezionare un
          intervallo, Tab per avanzare, Invio per scendere. Clic sulla maniglia
          per aprire le azioni della riga, anche con Invio o Spazio; trascinala
          per spostare la riga. Shift + clic su un’altra maniglia seleziona
          tutte le righe tra le due. Ctrl o Command + A dalla cella seleziona la
          riga, Backspace elimina la riga selezionata. Clic destro o Shift + F10
          apre lo stesso menu; su touch tocca la maniglia. Usa il più sul bordo
          della riga per inserirne una sopra, oppure le azioni Inserisci riga
          sopra e Inserisci riga sotto nel menu.
        </caption>
        <colgroup>
          <col style={{ width: 42 }} />
          <col style={{ width: 170 }} />
          <col style={{ width: "var(--exercise-column-width)" }} />
          <col style={{ width: 80 }} />
          <col style={{ width: 80 }} />
          <col style={{ width: 260 }} />
          <col style={{ width: 220 }} />
        </colgroup>
        <colgroup>
          <col style={{ width: 100 }} />
          <col style={{ width: 120 }} />
          {Array.from({ length: maxSets * 3 }, (_, index) => (
            <col key={index} style={{ width: 80 }} />
          ))}
          <col style={{ width: 240 }} />
        </colgroup>
        <TableHeader>
          <TableRow className="sheet-section-headings">
            <TableHead colSpan={7} scope="colgroup">
              <span className="sheet-section-label">Prescrizione</span>
            </TableHead>
            <TableHead
              colSpan={maxSets * 3 + 3}
              scope="colgroup"
              className="execution-cell execution-start"
            >
              <span className="sheet-section-label">Eseguito</span>
            </TableHead>
          </TableRow>
          <TableRow>
            <TableHead className="row-handle" rowSpan={2} scope="col">
              <span className="sr-only">Selezione e spostamento riga</span>
            </TableHead>
            {columnLabels.map((label, index) => (
              <TableHead
                key={label}
                rowSpan={2}
                scope="col"
                className={index === 1 ? "exercise-column" : undefined}
              >
                {label}
              </TableHead>
            ))}
            <TableHead
              className="execution-cell execution-start execution-estimate"
              rowSpan={2}
              scope="col"
            >
              e1RM
            </TableHead>
            <TableHead
              className="execution-cell execution-count-column"
              rowSpan={2}
              scope="col"
            >
              N. serie
            </TableHead>
            {Array.from({ length: maxSets }, (_, index) => (
              <TableHead
                key={index}
                colSpan={3}
                scope="colgroup"
                className="execution-cell execution-set-start execution-series-heading"
                data-execution-alternate={index % 2 === 1 || undefined}
              >
                Serie {index + 1}
              </TableHead>
            ))}
            <TableHead
              className="execution-cell execution-comment"
              rowSpan={2}
              scope="col"
            >
              Commento coach
            </TableHead>
          </TableRow>
          <TableRow className="execution-field-headings">
            {Array.from({ length: maxSets }, (_, index) =>
              ["kg", "reps", "RPE"].map((label, field) => (
                <TableHead
                  className={`execution-cell ${field === 0 ? "execution-set-start" : ""}`}
                  key={`${index}:${label}`}
                  scope="col"
                  data-execution-alternate={index % 2 === 1 || undefined}
                >
                  {label}
                </TableHead>
              )),
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {session.rows.map((row, ri) => (
            <RowContextMenu
              key={row.id}
              index={ri}
              last={ri === session.rows.length - 1}
              disabled={!!draggedRowId || !!picking}
              canTransfer={canTransfer}
              onSelect={(extend = false) => {
                const anchor = {
                  row:
                    extend &&
                    range &&
                    left === 0 &&
                    right === columns.length - 1
                      ? range.anchor.row
                      : ri,
                  col: 0,
                };
                selectAll.current = false;
                dragging.current = false;
                setRange({ anchor, end: { row: ri, col: columns.length - 1 } });
                focusCell({ row: ri, col: 1 });
              }}
              onMove={(offset) => {
                setRange(null);
                onMoveRow(
                  { sessionId: session.id, rowId: row.id },
                  {
                    sessionId: session.id,
                    beforeRowId:
                      offset < 0
                        ? session.rows[ri - 1].id
                        : (session.rows[ri + 2]?.id ?? null),
                  },
                );
              }}
              onTransfer={() =>
                onTransfer({ sessionId: session.id, rowId: row.id })
              }
              onDelete={(col) => deleteRows(ri, ri, col)}
              onInsert={(offset) => insertRow(ri + offset)}
            >
              <TableRow
                data-program-row={row.id}
                data-analysis-match={
                  highlightedClass === row.classification_id &&
                  hasPrescription(row)
                    ? true
                    : undefined
                }
                data-dragging={draggedRowId === row.id}
                data-drop-before={
                  dropTarget?.sessionId === session.id &&
                  dropTarget.beforeRowId === row.id
                }
              >
                <TableHead scope="row" className="row-handle">
                  <span className="sr-only">Riga {ri + 1}</span>
                  <button
                    type="button"
                    className="row-insert-before"
                    aria-label={`Inserisci riga prima della riga ${ri + 1}`}
                    title="Inserisci riga qui"
                    disabled={!!picking || !!draggedRowId}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      insertRow(ri);
                    }}
                  >
                    <span>
                      <Plus size={14} aria-hidden="true" />
                    </span>
                  </button>
                  <button
                    type="button"
                    className="row-drag-handle"
                    draggable
                    title={`Azioni riga ${ri + 1} · Clic o Invio per il menu, Shift + clic per selezionare un intervallo, trascina per spostare`}
                    aria-label={`Azioni riga ${ri + 1}`}
                    aria-haspopup="menu"
                    onDragStart={(event) =>
                      onRowDragStart(event, {
                        sessionId: session.id,
                        rowId: row.id,
                      })
                    }
                  >
                    <GripVertical size={16} aria-hidden="true" />
                  </button>
                </TableHead>
                {columns.map((key, ci) => {
                  const calculation = calculations?.[row.id];
                  const formatUnrecognized =
                    ci === 4 &&
                    !!row.intensity.trim() &&
                    !!calculation &&
                    !calculation.match &&
                    !calculation.relative &&
                    !calculation.error;
                  const formatHintId = `intensity-format-${row.id}`;
                  const input = (
                    <textarea
                      data-reference-allowed={
                        pickingId === row.id && ci === 4 ? true : undefined
                      }
                      aria-label={`${columnLabels[ci]}, riga ${ri + 1}`}
                      aria-invalid={formatUnrecognized || undefined}
                      aria-describedby={
                        formatUnrecognized ? formatHintId : undefined
                      }
                      data-history-field={`row:${row.id}:${key}`}
                      data-row={ri}
                      data-col={ci}
                      rows={cellText(row, ci).includes("\n") ? 2 : 1}
                      maxLength={
                        ci === 1
                          ? 150
                          : ci === 0
                            ? 100
                            : ci === 2 || ci === 3
                              ? 16
                              : 5000
                      }
                      inputMode={ci === 2 || ci === 3 ? "numeric" : "text"}
                      value={cellText(row, ci)}
                      onFocus={(event) => {
                        // On narrow screens the execution columns cover the pinned exercise.
                        if (
                          ci === 1 &&
                          window.matchMedia("(max-width: 700px)").matches
                        )
                          event.currentTarget
                            .closest('[data-slot="table-container"]')
                            ?.scrollTo({ left: 0 });
                        event.currentTarget.scrollIntoView({
                          block: "nearest",
                          inline: "nearest",
                        });
                        if (!navigating.current)
                          setRange({
                            anchor: { row: ri, col: ci },
                            end: { row: ri, col: ci },
                          });
                      }}
                      onChange={(e) => {
                        updateCell(ri, ci, e.target.value);
                        if (
                          ci === 4 &&
                          !pickingId &&
                          !row.calculation?.reference_row_id &&
                          !row.calculation?.reference_maximum_id &&
                          relativePercent(e.target.value) !== undefined &&
                          !(e.nativeEvent as InputEvent).isComposing
                        )
                          beginPicking(row.id);
                      }}
                      onCompositionEnd={(e) => {
                        if (
                          ci === 4 &&
                          !pickingId &&
                          !row.calculation?.reference_row_id &&
                          !row.calculation?.reference_maximum_id &&
                          relativePercent(e.currentTarget.value) !== undefined
                        )
                          beginPicking(row.id);
                      }}
                      onBlur={() => {
                        if (
                          ci === 4 &&
                          pickingId !== row.id &&
                          relativePercent(row.intensity) === undefined &&
                          row.calculation &&
                          ("reference_row_id" in row.calculation ||
                            "reference_maximum_id" in row.calculation)
                        )
                          onChange(
                            session.rows.map((item) =>
                              item.id === row.id
                                ? withoutLoadReference(item)
                                : item,
                            ),
                          );
                      }}
                      onPaste={(e) => {
                        selectAll.current = false;
                        const text = e.clipboardData.getData("text/plain");
                        if (ci === 4 && !/[\t\r\n]/.test(text)) {
                          e.preventDefault();
                          const input = e.currentTarget;
                          const value =
                            input.value.slice(0, input.selectionStart) +
                            text +
                            input.value.slice(input.selectionEnd);
                          if (value.length > 5000) {
                            setError(
                              "Testo troppo lungo (massimo 5000 caratteri).",
                            );
                            return;
                          }
                          onChange(
                            session.rows.map((item) =>
                              item.id === row.id
                                ? {
                                    ...withoutLoadReference(item),
                                    intensity: value,
                                  }
                                : item,
                            ),
                          );
                          if (
                            !pickingId &&
                            relativePercent(value) !== undefined
                          )
                            beginPicking(row.id);
                          return;
                        }
                        if (picking) {
                          e.preventDefault();
                          return;
                        }
                        if (!/[\t\r\n]/.test(text)) return;
                        e.preventDefault();
                        try {
                          const rows = pasteCells(
                            session.rows,
                            ri,
                            ci,
                            text,
                            classifications,
                            exercises,
                          );
                          onChange(rows);
                          setError("");
                        } catch (err) {
                          setError((err as Error).message);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (picking) {
                          e.stopPropagation();
                          if (e.key === "Enter") {
                            e.preventDefault();
                          }
                          return;
                        }
                        if (draggedRowId) {
                          e.preventDefault();
                          return;
                        }
                        const command = e.ctrlKey || e.metaKey;
                        const key = e.key.toLowerCase();
                        if (
                          command &&
                          !e.altKey &&
                          !e.shiftKey &&
                          key === "a"
                        ) {
                          e.preventDefault();
                          if (selectAll.current) {
                            setRange({
                              anchor: { row: 0, col: 0 },
                              end: {
                                row: session.rows.length - 1,
                                col: columns.length - 1,
                              },
                            });
                          } else {
                            setRange({
                              anchor: { row: ri, col: 0 },
                              end: { row: ri, col: columns.length - 1 },
                            });
                            selectAll.current = true;
                          }
                          return;
                        }
                        if (
                          e.ctrlKey &&
                          !e.metaKey &&
                          !e.altKey &&
                          !e.shiftKey &&
                          (key === "d" || key === "r")
                        ) {
                          e.preventDefault();
                          try {
                            onChange(
                              fillCells(
                                session.rows,
                                range
                                  ? { top, bottom, left, right }
                                  : {
                                      top: ri,
                                      bottom: ri,
                                      left: ci,
                                      right: ci,
                                    },
                                key === "d" ? "down" : "right",
                                classifications,
                                exercises,
                              ),
                            );
                            setError("");
                          } catch (error) {
                            setError((error as Error).message);
                          }
                          return;
                        }
                        if (e.key === "Escape") {
                          setRange({
                            anchor: { row: ri, col: ci },
                            end: { row: ri, col: ci },
                          });
                          return;
                        }
                        if (
                          e.key === "Backspace" &&
                          !command &&
                          !e.altKey &&
                          !e.shiftKey &&
                          top >= 0 &&
                          left === 0 &&
                          right === columns.length - 1
                        ) {
                          e.preventDefault();
                          deleteRows(top, bottom, ci);
                          return;
                        }
                        if (
                          (multi || ci === 0) &&
                          (e.key === "Backspace" || e.key === "Delete")
                        ) {
                          e.preventDefault();
                          clearCells();
                          return;
                        }
                        if (
                          e.shiftKey &&
                          [
                            "ArrowUp",
                            "ArrowDown",
                            "ArrowLeft",
                            "ArrowRight",
                          ].includes(e.key)
                        ) {
                          e.preventDefault();
                          const cell = {
                            row: Math.max(
                              0,
                              Math.min(
                                session.rows.length - 1,
                                ri +
                                  (e.key === "ArrowUp"
                                    ? -1
                                    : e.key === "ArrowDown"
                                      ? 1
                                      : 0),
                              ),
                            ),
                            col: Math.max(
                              0,
                              Math.min(
                                columns.length - 1,
                                ci +
                                  (e.key === "ArrowLeft"
                                    ? -1
                                    : e.key === "ArrowRight"
                                      ? 1
                                      : 0),
                              ),
                            ),
                          };
                          setRange({
                            anchor: range?.anchor ?? { row: ri, col: ci },
                            end: cell,
                          });
                          focusCell(cell);
                          return;
                        }
                        if (
                          e.key !== "Tab" &&
                          !(e.key === "Enter" && !e.shiftKey)
                        )
                          return;
                        if (
                          e.key === "Tab" &&
                          !e.shiftKey &&
                          ci === columns.length - 1
                        ) {
                          setRange(null);
                          return;
                        }
                        let row = ri,
                          col = ci;
                        if (e.key === "Enter") row++;
                        else {
                          col += e.shiftKey ? -1 : 1;
                          if (col >= columns.length) {
                            col = 0;
                            row++;
                          }
                          if (col < 0) {
                            col = columns.length - 1;
                            row--;
                          }
                        }
                        if (row < 0) return;
                        e.preventDefault();
                        if (row >= session.rows.length) {
                          insertRow(row, col);
                          return;
                        }
                        const cell = { row, col };
                        setRange({ anchor: cell, end: cell });
                        focusCell(cell);
                      }}
                    />
                  );
                  return (
                    <TableCell
                      key={key}
                      data-reference-context={
                        picking && ci === 1 ? true : undefined
                      }
                      className={
                        ci === 0
                          ? "classification-cell"
                          : ci === 1
                            ? "exercise-column"
                            : undefined
                      }
                      data-format-invalid={formatUnrecognized || undefined}
                      data-selected={selected(ri, ci)}
                      onPointerDown={(e) => {
                        if (picking) return;
                        if (
                          e.button !== 0 ||
                          (e.target as HTMLElement).closest("button")
                        )
                          return;
                        dragging.current = e.button === 0;
                        if (e.shiftKey && range) {
                          e.preventDefault();
                          setRange({
                            anchor: range.anchor,
                            end: { row: ri, col: ci },
                          });
                          focusCell({ row: ri, col: ci });
                        } else
                          setRange({
                            anchor: { row: ri, col: ci },
                            end: { row: ri, col: ci },
                          });
                      }}
                      onPointerEnter={(e) => {
                        if (picking) return;
                        if (dragging.current && e.buttons === 1) {
                          setRange(
                            (current) =>
                              current && {
                                ...current,
                                end: { row: ri, col: ci },
                              },
                          );
                          focusCell({ row: ri, col: ci });
                        }
                      }}
                    >
                      <div className="sheet-cell">
                        {ci === 0 ? (
                          <RowClassification
                            disabled={!!draggedRowId}
                            open={classifyingId === row.id ? true : undefined}
                            onOpenChange={(open) => {
                              if (!open && classifyingId === row.id)
                                setClassifyingId(null);
                            }}
                            row={row}
                            tags={programTags}
                            groups={groups}
                            onTag={(tag) =>
                              onChange(
                                session.rows.map((item, index) =>
                                  index === ri
                                    ? { ...item, role_tag: tag }
                                    : item,
                                ),
                              )
                            }
                            classifications={classifications}
                            value={row.classification_id}
                            displayName={row.classification_name}
                            label={`Classificazione, riga ${ri + 1}`}
                            triggerProps={{
                              ...{
                                "data-row": ri,
                                "data-col": ci,
                                "data-history-field": `row:${row.id}:${key}`,
                              },
                              onFocus: input.props.onFocus,
                              onPointerDown: (event) => {
                                if (event.shiftKey && range) {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  setRange({
                                    anchor: range.anchor,
                                    end: { row: ri, col: ci },
                                  });
                                  focusCell({ row: ri, col: ci });
                                }
                              },
                              onKeyDown: input.props.onKeyDown,
                              onPaste: (event) => {
                                event.preventDefault();
                                try {
                                  onChange(
                                    pasteCells(
                                      session.rows,
                                      ri,
                                      ci,
                                      event.clipboardData.getData("text/plain"),
                                      classifications,
                                      exercises,
                                    ),
                                  );
                                  setError("");
                                } catch (error) {
                                  setError((error as Error).message);
                                }
                              },
                            }}
                            onChange={(classification) => {
                              onChange(
                                session.rows.map((item, i) =>
                                  i === ri
                                    ? classifyRow(
                                        item,
                                        classification,
                                        exercises,
                                      )
                                    : item,
                                ),
                              );
                              setError("");
                            }}
                          />
                        ) : ci === 1 ? (
                          <ExerciseAutocomplete
                            exercises={
                              row.classification_id
                                ? exercises.filter(
                                    (e) =>
                                      e.classification_id ===
                                      row.classification_id,
                                  )
                                : exercises
                            }
                            onSelect={(exercise) =>
                              onChange(
                                session.rows.map((item, i) =>
                                  i === ri
                                    ? {
                                        ...(item.classification_id
                                          ? item
                                          : classifyRow(
                                              item,
                                              classifications.find(
                                                (c) =>
                                                  c.id ===
                                                    exercise.classification_id &&
                                                  c.active,
                                              ) ?? null,
                                              exercises,
                                            )),
                                        ...(item.calculation
                                          ? {
                                              calculation: {
                                                ...item.calculation,
                                                maximum_id: undefined,
                                                exercise_id: null,
                                              },
                                            }
                                          : {}),
                                        exercise_id: exercise.id,
                                        exercise_name: exercise.name,
                                      }
                                    : item,
                                ),
                              )
                            }
                          >
                            {input}
                          </ExerciseAutocomplete>
                        ) : ci === 4 ? (
                          <Popover open={pickingId === row.id}>
                            <div
                              className="intensity-input"
                              data-reference-target={
                                pickingId === row.id || undefined
                              }
                            >
                              <PopoverPrimitive.Anchor asChild>
                                {input}
                              </PopoverPrimitive.Anchor>
                              {picking &&
                              candidates.some((item) => item.id === row.id) ? (
                                <button
                                  type="button"
                                  className="reference-candidate"
                                  data-reference-allowed
                                  aria-label={`Usa ${formatKg(calculation!.kg!)} da ${row.exercise_name || "Esercizio senza nome"}, riga ${ri + 1}`}
                                  aria-pressed={
                                    !referenceMaximumId && previewId === row.id
                                  }
                                  onClick={() => {
                                    onReferenceMaximumChange(null);
                                    setPreviewId(row.id);
                                    requestAnimationFrame(() =>
                                      grid.current
                                        ?.querySelector(
                                          "textarea[data-reference-allowed]",
                                        )
                                        ?.scrollIntoView({
                                          block: "nearest",
                                          inline: "nearest",
                                        }),
                                    );
                                  }}
                                >
                                  <span>{formatKg(calculation!.kg!)}</span>
                                  <span className="reference-candidate-context">
                                    {row.exercise_name ||
                                      "Esercizio senza nome"}{" "}
                                    · riga {ri + 1}
                                  </span>
                                </button>
                              ) : pickingId !== row.id ? (
                                <IntensityResult
                                  row={row}
                                  result={calculation}
                                  maximumName={
                                    calculation?.maximumId
                                      ? exercises.find(
                                          (e) => e.id === calculation.maximumId,
                                        )?.name
                                      : undefined
                                  }
                                  hasClient={hasClient}
                                />
                              ) : null}
                              {!picking &&
                                relativePercent(row.intensity) !==
                                  undefined && (
                                  <button
                                    type="button"
                                    className="intensity-reference-trigger"
                                    aria-label={`${row.calculation?.reference_row_id || row.calculation?.reference_maximum_id ? "Cambia" : "Scegli"} riferimento, riga ${ri + 1}`}
                                    title={referenceLabel(row)}
                                    aria-description={referenceLabel(row)}
                                    onClick={() => beginPicking(row.id)}
                                  >
                                    <Link2 size={16} aria-hidden="true" />
                                  </button>
                                )}
                              {!picking && calculation?.requiresMaximum && (
                                <button
                                  type="button"
                                  className="intensity-reference-trigger"
                                  data-manual={!!row.calculation?.maximum_id}
                                  aria-label={`Associa massimale, riga ${ri + 1}`}
                                  title={maximumLabel(row, calculation)}
                                  aria-description={maximumLabel(
                                    row,
                                    calculation,
                                  )}
                                  onClick={(event) =>
                                    onMaximum(row.id, event.currentTarget)
                                  }
                                >
                                  <Link2 size={16} aria-hidden="true" />
                                </button>
                              )}
                              <IntensityHelp
                                row={ri + 1}
                                formatUnrecognized={formatUnrecognized}
                              />
                              {formatUnrecognized && (
                                <span className="sr-only" id={formatHintId}>
                                  Formato non riconosciuto. Apri la lampadina
                                  per i suggerimenti. Il testo resta salvabile.
                                </span>
                              )}
                            </div>
                            {pickingId === row.id && (
                              <PopoverPrimitive.Portal container={grid.current}>
                                <PopoverPrimitive.Content
                                  className="row-context-menu reference-picker-status"
                                  aria-label="Peso di riferimento"
                                  align="start"
                                  side="bottom"
                                  sideOffset={8}
                                  collisionPadding={12}
                                  onOpenAutoFocus={(event) =>
                                    event.preventDefault()
                                  }
                                  onCloseAutoFocus={(event) =>
                                    event.preventDefault()
                                  }
                                  onInteractOutside={(event) =>
                                    event.preventDefault()
                                  }
                                  data-reference-readable
                                >
                                  <span className="sr-only" role="status">
                                    {percent === undefined
                                      ? "Completa la percentuale oppure annulla la scelta."
                                      : !Object.keys(calculations ?? {}).length
                                        ? "Calcolo dei pesi disponibili…"
                                        : !candidates.length &&
                                            !maximumCandidates.length
                                          ? "Nessun peso selezionabile in questa sessione"
                                          : selectedMaximum
                                            ? `Da massimale ${clientLifts.find((lift) => lift.id === selectedMaximum.exercise_id)?.name}`
                                            : selectedSource
                                              ? `Da ${selectedSource.exercise_name || "Esercizio senza nome"} · riga ${session.rows.indexOf(selectedSource) + 1}`
                                              : "Scegli il peso di riferimento"}
                                  </span>
                                  <span
                                    className="reference-preview"
                                    role="status"
                                    aria-label="Anteprima peso"
                                  >
                                    {previewKg === undefined
                                      ? previewError || "—"
                                      : formatKg(previewKg)}
                                  </span>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="reference-action reference-cancel"
                                    aria-label="Annulla riferimento"
                                    data-reference-allowed
                                    onClick={closePicking}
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
                                    onClick={chooseReference}
                                  >
                                    <Check aria-hidden="true" />
                                  </Button>
                                </PopoverPrimitive.Content>
                              </PopoverPrimitive.Portal>
                            )}
                          </Popover>
                        ) : (
                          input
                        )}
                      </div>
                    </TableCell>
                  );
                })}
                <ExecutionCells
                  row={row}
                  chart={calculationSnapshot?.config.chart}
                  index={ri}
                  maxSets={maxSets}
                  disabled={!!picking || !!draggedRowId}
                  onFocus={() => {
                    setRange(null);
                    selectAll.current = false;
                  }}
                  onError={setError}
                  onChange={(execution) =>
                    onChange(
                      session.rows.map((item) =>
                        item.id === row.id ? { ...item, execution } : item,
                      ),
                    )
                  }
                />
              </TableRow>
            </RowContextMenu>
          ))}
        </TableBody>
        <TableFooter
          className="sheet-add-row"
          data-empty={!session.rows.length || undefined}
        >
          <TableRow
            data-drop-before={
              dropTarget?.sessionId === session.id &&
              dropTarget.beforeRowId === null
            }
          >
            <TableCell colSpan={columns.length + 4 + maxSets * 3} />
          </TableRow>
        </TableFooter>
      </Table>
      <button
        type="button"
        className="row-insert-before row-insert-end"
        aria-label="Aggiungi riga"
        title="Aggiungi riga"
        disabled={!!picking || !!draggedRowId}
        onClick={() => insertRow(session.rows.length)}
      >
        <span>
          <Plus size={14} aria-hidden="true" />
        </span>
      </button>
    </div>
  );
}
