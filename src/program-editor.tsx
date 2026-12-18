import type { E1rmViewState } from "./program-e1rm-view";
import { MaximumDialog } from "./maximum-dialog";
import type { Client } from "./intensity";
import { withMaximum } from "./program-maximum";
import { weekdays, dayLabel } from "./program-calendar";
import { useCalculations } from "./calculator-ui";
import { request } from "./db-client";
import type { Snapshot } from "./model";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type RefObject,
} from "react";
import {
  ArrowLeft,
  ChartColumn,
  Plus,
  Check,
  LoaderCircle,
  CircleAlert,
  CircleHelp,
  Undo2,
  Redo2,
  ChevronDown,
  Settings,
  GripVertical,
} from "lucide-react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { DropdownMenu, Tabs } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import type { Classification, Exercise, Program, ProgramWeek } from "./model";
import {
  newWeek,
  newSession,
  copyWeek,
  copySession,
  copyProgram,
  reordered,
  moveProgramRow,
  moveProgramWeek,
  moveProgramSession,
  reconcileLoadReferences,
  type SessionDropTarget,
  type RowLocation,
  type RowDropTarget,
} from "./programs";
import { useProgramSave } from "./use-program-save";
import type { HistoryContext } from "./program-history";
import { Actions, Action, ConfirmDelete } from "./program-ui";
import { SessionGrid } from "./session-grid";
import { WeekTabs } from "./week-tabs";
import { ProgramFileAction } from "./program-export-ui";
import { ProgramReferenceMaxima } from "./program-reference-maxima";

// Render the client’s options only while Radix mounts the dropdown content.
function ProgramOptions({
  data,
  draft,
  onSwitch,
  navigationBusy,
}: {
  data: Snapshot;
  draft: Program;
  onSwitch: (program: Program) => void;
  navigationBusy: boolean;
}) {
  const folderNames = new Map(
    data.folders
      .filter((folder) => folder.client_id === draft.client_id)
      .map((folder) => [folder.id, folder.name]),
  );
  return (
    <DropdownMenu.RadioGroup
      value={draft.id}
      onValueChange={(id) => {
        const target = data.programs.find(
          (p) => p.id === id && p.client_id === draft.client_id,
        );
        if (target && target.id !== draft.id) onSwitch(target);
      }}
    >
      {data.programs
        .filter((p) => p.client_id === draft.client_id)
        .map((p) => (
          <DropdownMenu.RadioItem
            key={p.id}
            value={p.id}
            disabled={navigationBusy}
          >
            <span className="program-switcher-check">
              <DropdownMenu.ItemIndicator>
                <Check size={16} aria-hidden="true" />
              </DropdownMenu.ItemIndicator>
            </span>
            <span className="program-switcher-label">
              <span>{p.id === draft.id ? draft.name : p.name}</span>
              <small>
                {(p.folder_id && folderNames.get(p.folder_id)) || "Programmi"}
              </small>
            </span>
          </DropdownMenu.RadioItem>
        ))}
    </DropdownMenu.RadioGroup>
  );
}

const ProgramAnalysisPanel = lazy(() => import("./program-analysis-panel"));
type EditorProps = {
  onExportBusy: (busy: boolean) => void;
  program: Program;
  data: Snapshot;
  exercises: Exercise[];
  classifications: Classification[];
  onSaved: (program: Program) => void;
  onClientSaved: (client: Client) => void;
  onBack: () => void;
  onSwitch: (program: Program) => void;
  navigationBusy: boolean;
  onDuplicated: (program: Program) => void;
  onDeleted: (data: Snapshot) => void;
  flushRef: RefObject<(() => Promise<void>) | null>;
};

const initialPanel = { open: false, width: 480, tab: "volume" };
export function ProgramEditor(props: EditorProps) {
  const [panel, setPanel] = useState(initialPanel);
  return (
    <BlockEditor
      key={props.program.id}
      {...props}
      panel={panel}
      updatePanel={(changes) => setPanel((prev) => ({ ...prev, ...changes }))}
    />
  );
}

function BlockEditor({
  program,
  data,
  exercises,
  classifications,
  onSaved,
  onClientSaved,
  onBack,
  onSwitch,
  navigationBusy,
  onDuplicated,
  onDeleted,
  flushRef,
  onExportBusy,
  panel,
  updatePanel,
}: EditorProps & {
  panel: typeof initialPanel;
  updatePanel: (changes: Partial<typeof initialPanel>) => void;
}) {
  const {
    draft,
    acceptMaximum,
    change: saveChange,
    flush,
    status,
    error,
    discard,
    endGroup,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useProgramSave(program, onSaved);
  const { calculations, pending: calculating } = useCalculations(draft);
  const [weekId, setWeekId] = useState(program.weeks[0].id);
  const pendingCopyFocus = useRef<string | null>(null);
  const pendingHistoryFocus = useRef<HistoryContext | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [openMenu, setOpenMenu] = useState<"programs" | "settings" | null>(
    null,
  );
  const switcher = useRef<HTMLButtonElement>(null);
  const renaming = useRef(false);
  const [deletingProgram, setDeletingProgram] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  async function programAction(action: "duplicate" | "delete") {
    if (actionBusy || navigationBusy) return;
    setActionBusy(true);
    onExportBusy(true);
    setActionError("");
    try {
      await flush();
      if (action === "delete") {
        onDeleted(
          await request("deleteProgram", {
            id: draft.id,
            clientId: draft.client_id!,
          }),
        );
      } else {
        const saved = await request("getProgram", {
          id: draft.id,
          clientId: draft.client_id!,
        });
        onDuplicated(await request("saveProgram", copyProgram(saved)));
      }
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Operazione non riuscita.",
      );
      if (action === "duplicate")
        requestAnimationFrame(() =>
          editor.current
            ?.querySelector<HTMLButtonElement>(
              '[aria-label="Impostazioni blocco"]',
            )
            ?.focus(),
        );
    } finally {
      setActionBusy(false);
      onExportBusy(false);
    }
  }
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{
    title: string;
    description: string;
    action: () => void;
    focusWeekId?: string;
    focusDay?: number;
    focusSessionId?: string;
  } | null>(null);
  const [rename, setRename] = useState<ProgramWeek | null>(null),
    [name, setName] = useState(""),
    [discarding, setDiscarding] = useState(false);
  const [placingSession, setPlacingSession] = useState<{
    id: string;
    duplicate: boolean;
  } | null>(null);
  const [targetDay, setTargetDay] = useState(0);
  const week = draft.weeks.find((w) => w.id === weekId) ?? draft.weeks[0];
  const weekIndex = draft.weeks.findIndex((w) => w.id === week.id);
  const calendar = !!draft.start_date;
  const labelDay = (day: number) => dayLabel(draft.start_date!, weekIndex, day);
  const saveLabel =
    status === "saved"
      ? "Salvato sul dispositivo"
      : status === "saving"
        ? "Salvataggio…"
        : "Modifiche non salvate";
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [sessionDrag, setSessionDrag] = useState<{
    id: string;
    target: SessionDropTarget | null;
  } | null>(null);
  const [weekDragging, setWeekDragging] = useState(false);
  const editor = useRef<HTMLDivElement>(null);
  const analysisTrigger = useRef<HTMLButtonElement>(null);
  const [workspace, setWorkspace] = useState<number>();
  const [e1rm, setE1rm] = useState<E1rmViewState>({});
  const [detail, setDetail] = useState<{ id: string | null; weekId: string }>();
  useLayoutEffect(() => {
    if (!panel.open) return;
    const element = editor.current!;
    setWorkspace(element.clientWidth);
    const observer = new ResizeObserver(([entry]) =>
      setWorkspace(entry.contentRect.width),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [panel.open]);
  const overlay = (workspace ?? 0) < 1100;
  const maxWidth = Math.floor((workspace ?? 0) * 0.45);
  const panelWidth = Math.min(maxWidth, panel.width);
  function closePanel() {
    updatePanel({ open: false });
    requestAnimationFrame(() => analysisTrigger.current?.focus());
  }
  function visitWeek(
    id: string,
    rowId?: string,
    field: "sets" | "execution:0:weight" = "sets",
  ) {
    setWeekId(id);
    if (overlay) updatePanel({ open: false });
    requestAnimationFrame(() => {
      if (!rowId) {
        if (overlay) focusWeekTab(id);
        editor.current
          ?.querySelector(".week-panel")
          ?.scrollIntoView({ block: "start" });
        return;
      }
      const input = editor.current?.querySelector<HTMLElement>(
        `[data-history-field="row:${CSS.escape(rowId)}:${field}"]`,
      );
      if (!input) return;
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "center", inline: "center" });
      input.closest("tr")?.animate(
        [
          { outline: "2px solid var(--primary)", outlineOffset: "-2px" },
          { outline: "2px solid transparent", outlineOffset: "-2px" },
        ],
        1500,
      );
    });
  }
  const weekBar = useRef<HTMLDivElement>(null);
  const [rowDrag, setRowDrag] = useState<{
    source: RowLocation;
    target: RowDropTarget | null;
  } | null>(null);
  const [moveVersion, setMoveVersion] = useState(0);
  const [maximumTarget, setMaximumTarget] = useState<{
    rowId: string;
    trigger: HTMLButtonElement;
  } | null>(null);
  const targetRow =
    maximumTarget &&
    week.sessions
      .flatMap((s) => s.rows)
      .find((r) => r.id === maximumTarget.rowId);
  const client = data.clients?.find((c) => c.id === draft.client_id);
  const [movingRow, setMovingRow] = useState<RowLocation | null>(null);
  const [destinationId, setDestinationId] = useState("");
  const [referenceSessionId, setReferenceSessionId] = useState<string | null>(
    null,
  );
  const [referenceMaximumId, setReferenceMaximumId] = useState<string | null>(
    null,
  );
  const typing = useRef<{ field: string; composing: boolean } | null>(null);
  const composing = useRef(false);
  const compositionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  function change(
    update: (current: Program) => Program,
    targetWeekId = week.id,
  ) {
    const input = typing.current;
    typing.current = null;
    const active = document.activeElement as HTMLElement | null;
    saveChange(
      update,
      {
        weekId: targetWeekId,
        field:
          targetWeekId === week.id
            ? (input?.field ?? active?.dataset.historyField)
            : undefined,
      },
      input?.field,
      input?.composing,
    );
  }
  function historyStep(direction: "undo" | "redo") {
    if (rowDrag || sessionDrag || weekDragging || referenceSessionId) return;
    const result = direction === "undo" ? undo() : redo();
    if (!result) return;
    pendingHistoryFocus.current = result.context;
    typing.current = null;
    setMoveVersion((version) => version + 1);
    setEditingSessionId(null);
    setSelectedSessionId(null);
    setWeekId(
      result.program.weeks.find((w) => w.id === result.context.weekId)?.id ??
        result.program.weeks[0].id,
    );
  }
  // Restore focus with the history render, before the next user interaction.
  useLayoutEffect(() => {
    const context = pendingHistoryFocus.current;
    if (!context) return;
    pendingHistoryFocus.current = null;
    if (document.querySelector('[role="menu"], [role="dialog"]')) return;
    const field =
      context.field &&
      editor.current?.querySelector<HTMLElement>(
        `[data-history-field="${CSS.escape(context.field)}"]`,
      );
    if (field) {
      field.focus();
      return;
    }
    const target = context.field ? draft.weeks[0].id : week.id;
    if (target !== week.id) setWeekId(target);
    focusWeekTab(target);
  }, [draft, week.id]);
  function ownsShortcut(target: EventTarget | null) {
    return (
      target instanceof HTMLElement &&
      editor.current?.contains(target) &&
      (!target.matches("input, textarea, select, [contenteditable]") ||
        !!target.dataset.historyField)
    );
  }
  useEffect(() => {
    const node = editor.current;
    const beforeInput = (event: Event) => {
      const input = event as InputEvent;
      if (
        !ownsShortcut(input.target) ||
        !["historyUndo", "historyRedo"].includes(input.inputType)
      )
        return;
      input.preventDefault();
      historyStep(input.inputType === "historyUndo" ? "undo" : "redo");
    };
    node?.addEventListener("beforeinput", beforeInput);
    return () => node?.removeEventListener("beforeinput", beforeInput);
  });
  useEffect(() => () => clearTimeout(compositionTimer.current), []);
  useLayoutEffect(() => {
    endGroup();
    setRowDrag(null);
    setMovingRow(null);
    setSessionDrag(null);
    setSelectedSessionId(null);
    if (pendingCopyFocus.current === week.id) {
      pendingCopyFocus.current = null;
      focusWeekTab(week.id);
    }
  }, [week.id]);
  useEffect(() => {
    const clearSelection = (event: Event) => {
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        target.closest('[role="dialog"], [data-radix-popper-content-wrapper]')
      )
        return;
      const session = target.closest<HTMLElement>("[data-calendar-session]");
      if (
        session?.dataset.calendarSession !== selectedSessionId ||
        (target !== session && !target.closest(".session-heading"))
      )
        setSelectedSessionId(null);
    };
    document.addEventListener("pointerdown", clearSelection, true);
    document.addEventListener("focusin", clearSelection);
    return () => {
      document.removeEventListener("pointerdown", clearSelection, true);
      document.removeEventListener("focusin", clearSelection);
    };
  }, [selectedSessionId]);
  function selectSession(id: string) {
    editor.current
      ?.querySelector<HTMLElement>(
        `[data-calendar-session="${CSS.escape(id)}"]`,
      )
      ?.focus();
    setSelectedSessionId(id);
    setMoveVersion((value) => value + 1);
  }
  function sessionTargetAt(x: number, y: number): SessionDropTarget | null {
    const slot = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-session-slot]");
    if (!slot || !editor.current?.contains(slot)) return null;
    if (calendar) return { day: Number(slot.dataset.sessionSlot) };
    const id = slot.dataset.calendarSession;
    if (!id) return null;
    const index = week.sessions.findIndex((session) => session.id === id);
    const bounds = slot.getBoundingClientRect();
    return {
      beforeId:
        y < bounds.top + bounds.height / 2
          ? id
          : (week.sessions[index + 1]?.id ?? null),
    };
  }
  function showSessionTarget(target: SessionDropTarget | null) {
    setSessionDrag((current) =>
      !current || JSON.stringify(current.target) === JSON.stringify(target)
        ? current
        : { ...current, target },
    );
  }
  function moveSession(id: string, target: SessionDropTarget) {
    if (moveProgramSession(week, id, target) === week) return;
    updateWeek((current) => moveProgramSession(current, id, target));
    requestAnimationFrame(() => selectSession(id));
  }
  function deleteSession(id: string) {
    const session = week.sessions.find((s) => s.id === id);
    if (!session) return;
    setDeleting({
      title: `Eliminare ${session.name}?`,
      focusDay: calendar ? session.day_index! : undefined,
      focusSessionId: id,
      description: "Verranno eliminate tutte le righe della sessione.",
      action: () => {
        updateWeek((w) => ({
          ...w,
          sessions: w.sessions.filter((s) => s.id !== id),
        }));
        setSelectedSessionId(null);
      },
    });
  }

  function dropTargetAt(x: number, y: number): RowDropTarget | null {
    const element = document.elementFromPoint(x, y);
    const grid = element?.closest<HTMLElement>("[data-drop-session]");
    if (!grid || !editor.current?.contains(grid)) return null;
    const row = element?.closest<HTMLElement>("[data-program-row]");
    let beforeRowId: string | null = null;
    if (row) {
      const bounds = row.getBoundingClientRect();
      beforeRowId =
        y < bounds.top + bounds.height / 2
          ? row.dataset.programRow!
          : ((row.nextElementSibling as HTMLElement | null)?.dataset
              .programRow ?? null);
    } else if (element?.closest("thead")) {
      beforeRowId =
        grid.querySelector<HTMLElement>("[data-program-row]")?.dataset
          .programRow ?? null;
    }
    return { sessionId: grid.dataset.dropSession!, beforeRowId };
  }
  function showDropTarget(target: RowDropTarget | null) {
    setRowDrag((current) =>
      !current ||
      (current.target?.sessionId === target?.sessionId &&
        current.target?.beforeRowId === target?.beforeRowId)
        ? current
        : { ...current, target },
    );
  }
  useEffect(() => {
    if (!rowDrag && !sessionDrag) return;
    let pointer: { x: number; y: number } | null = null;
    let frame = 0,
      previous = performance.now();
    const over = (event: globalThis.DragEvent) => {
      event.preventDefault();
      pointer = { x: event.clientX, y: event.clientY };
      const target = sessionDrag
        ? sessionTargetAt(pointer.x, pointer.y)
        : dropTargetAt(pointer.x, pointer.y);
      if (event.dataTransfer)
        event.dataTransfer.dropEffect = target ? "move" : "none";
      if (sessionDrag) showSessionTarget(target as SessionDropTarget | null);
      else showDropTarget(target as RowDropTarget | null);
    };
    const leave = (event: globalThis.DragEvent) => {
      if (
        !event.relatedTarget &&
        (event.clientX <= 0 ||
          event.clientY <= 0 ||
          event.clientX >= innerWidth ||
          event.clientY >= innerHeight)
      ) {
        pointer = null;
        showDropTarget(null);
        showSessionTarget(null);
      }
    };
    const cancel = () => {
      setRowDrag(null);
      setSessionDrag(null);
    };
    const drop = (event: globalThis.DragEvent) => {
      event.preventDefault();
      cancel();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    const scroll = (now: number) => {
      const elapsed = Math.min(now - previous, 32);
      previous = now;
      const bounds = editor.current?.getBoundingClientRect();
      const bottom =
        weekBar.current?.getBoundingClientRect().top ?? innerHeight;
      if (
        pointer &&
        bounds &&
        pointer.x >= bounds.left &&
        pointer.x <= bounds.right &&
        pointer.y > 0 &&
        pointer.y < bottom
      ) {
        const direction = pointer.y < 48 ? -1 : pointer.y > bottom - 48 ? 1 : 0;
        if (direction) {
          window.scrollBy(0, direction * elapsed * 0.6);
          if (sessionDrag)
            showSessionTarget(sessionTargetAt(pointer.x, pointer.y));
          else showDropTarget(dropTargetAt(pointer.x, pointer.y));
        }
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragend", cancel);
    window.addEventListener("drop", drop);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", cancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragend", cancel);
      window.removeEventListener("drop", drop);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", cancel);
    };
  }, [rowDrag?.source.rowId, sessionDrag?.id, week.id]);

  function startRowDrag(event: DragEvent<HTMLElement>, source: RowLocation) {
    setSelectedSessionId(null);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-open-coaching-row", source.rowId);
    const row = event.currentTarget.closest("tr");
    if (row) event.dataTransfer.setDragImage(row, 20, 20);
    setRowDrag({ source, target: null });
  }
  function moveRow(source: RowLocation, target: RowDropTarget) {
    if (moveProgramRow(week, source, target) === week) return;
    updateWeek((current) => moveProgramRow(current, source, target));
    setMoveVersion((value) => value + 1);
    requestAnimationFrame(() => {
      // A newly opened menu or dialog owns focus, even if the move just rendered.
      if (document.querySelector('[role="menu"], [role="dialog"]')) return;
      editor.current
        ?.querySelector<HTMLTextAreaElement>(
          `[data-program-row="${CSS.escape(source.rowId)}"] textarea`,
        )
        ?.focus();
    });
  }

  useLayoutEffect(() => {
    flushRef.current = flush;
    return () => {
      flushRef.current = null;
    };
  }, [flush, flushRef]);
  const updateWeek = (update: (value: ProgramWeek) => ProgramWeek) =>
    change((p) => ({
      ...p,
      weeks: p.weeks.map((w) => (w.id === week.id ? update(w) : w)),
    }));
  function renameWeek(target: ProgramWeek) {
    setRename(target);
    setName(target.name);
  }
  function focusWeekTab(id: string) {
    const target =
      editor.current?.querySelector<HTMLElement>(
        `[data-week-id="${CSS.escape(id)}"]`,
      ) ??
      editor.current?.querySelector<HTMLElement>(
        '[role="tab"][data-state="active"]',
      );
    target?.focus();
  }
  function deleteWeek(target: ProgramWeek) {
    if (draft.weeks.length === 1) return;
    setDeleting({
      focusWeekId: target.id,
      title: `Eliminare ${target.name}?`,
      description:
        "Verranno eliminate tutte le sessioni e le righe di questa settimana.",
      action: () =>
        change(
          (p) => ({ ...p, weeks: p.weeks.filter((w) => w.id !== target.id) }),
          target.id,
        ),
    });
  }
  function moveWeek(id: string, beforeId: string | null) {
    change((p) => {
      const weeks = moveProgramWeek(p.weeks, id, beforeId);
      return weeks === p.weeks ? p : { ...p, weeks };
    }, id);
    requestAnimationFrame(() => {
      if (!document.querySelector('[role="menu"], [role="dialog"]'))
        focusWeekTab(id);
    });
  }
  function addWeek() {
    const next = newWeek(`Settimana ${draft.weeks.length + 1}`, calendar);
    change((p) => ({ ...p, weeks: [...p.weeks, next] }));
    setWeekId(next.id);
  }
  function duplicateWeek(target: ProgramWeek) {
    const copy = copyWeek(target);
    copy.name = `${target.name} (copia)`.slice(0, 150);
    change((p) => {
      const index = p.weeks.findIndex((w) => w.id === target.id);
      return {
        ...p,
        weeks: [
          ...p.weeks.slice(0, index + 1),
          copy,
          ...p.weeks.slice(index + 1),
        ],
      };
    }, target.id);
    pendingCopyFocus.current = copy.id;
    setWeekId(copy.id);
  }
  return (
    <div
      ref={editor}
      className="program-editor"
      onBlurCapture={endGroup}
      onPointerDownCapture={endGroup}
      onCompositionStartCapture={(event) => {
        if (!ownsShortcut(event.target)) return;
        endGroup();
        clearTimeout(compositionTimer.current);
        composing.current = true;
      }}
      onCompositionEndCapture={() => {
        compositionTimer.current = setTimeout(() => {
          composing.current = false;
          endGroup();
        }, 0);
      }}
      onInputCapture={(event) => {
        const target = event.target as HTMLElement;
        if (!target.dataset.historyField || !editor.current?.contains(target))
          return;
        const input = event.nativeEvent as InputEvent;
        const grouped =
          composing.current ||
          [
            "insertText",
            "insertCompositionText",
            "deleteContentBackward",
            "deleteContentForward",
          ].includes(input.inputType);
        typing.current = grouped
          ? { field: target.dataset.historyField, composing: composing.current }
          : null;
      }}
      onKeyDownCapture={(event) => {
        if (referenceSessionId) return;
        if (!ownsShortcut(event.target) || event.nativeEvent.isComposing)
          return;
        if (
          selectedSessionId &&
          event.target instanceof HTMLElement &&
          (event.target.matches("[data-calendar-session]") ||
            event.target.closest(".session-select-handle"))
        ) {
          if (["Backspace", "Delete"].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            deleteSession(selectedSessionId);
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            setSelectedSessionId(null);
            return;
          }
          if (event.altKey && ["ArrowUp", "ArrowDown"].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            const offset = event.key === "ArrowUp" ? -1 : 1;
            const index = week.sessions.findIndex(
              (s) => s.id === selectedSessionId,
            );
            const source = week.sessions[index];
            if (calendar)
              moveSession(selectedSessionId, {
                day: source.day_index! + offset,
              });
            else if (
              index + offset >= 0 &&
              index + offset < week.sessions.length
            )
              moveSession(selectedSessionId, {
                beforeId:
                  offset < 0
                    ? week.sessions[index - 1].id
                    : (week.sessions[index + 2]?.id ?? null),
              });
            return;
          }
        }
        const key = event.key.toLowerCase();
        const modifier = (event.metaKey || event.ctrlKey) && !event.altKey;
        if (
          modifier &&
          (key === "z" || (!event.shiftKey && ["y", "s"].includes(key)))
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (rowDrag || sessionDrag || weekDragging) return;
          endGroup();
          if (key === "s") void flush().catch(() => {});
          else historyStep(key === "y" || event.shiftKey ? "redo" : "undo");
          return;
        }
        if ((rowDrag || sessionDrag || weekDragging) && modifier) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (
          [
            "Tab",
            "Enter",
            "Escape",
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
            "Home",
            "End",
            "PageUp",
            "PageDown",
          ].includes(event.key) ||
          modifier
        )
          endGroup();
      }}
      onDrop={(event) => {
        if (sessionDrag) {
          event.preventDefault();
          const target = sessionTargetAt(event.clientX, event.clientY);
          if (target) moveSession(sessionDrag.id, target);
          setSessionDrag(null);
          return;
        }
        if (!rowDrag) return;
        event.preventDefault();
        const target = dropTargetAt(event.clientX, event.clientY);
        if (target) moveRow(rowDrag.source, target);
        setRowDrag(null);
      }}
    >
      <h1 className="sr-only" data-reference-readable>
        {draft.name}
      </h1>
      <header className="program-heading">
        <div className="program-title">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Torna alla cartella"
            title="Torna alla cartella"
            disabled={navigationBusy}
            onClick={onBack}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          {editingName ? (
            <Input
              aria-label="Titolo programma"
              autoFocus
              data-history-field="program-name"
              maxLength={150}
              value={draft.name}
              onChange={(e) => change((p) => ({ ...p, name: e.target.value }))}
              onKeyDown={(event) => {
                if (
                  !event.nativeEvent.isComposing &&
                  ["Enter", "Escape"].includes(event.key) &&
                  draft.name.trim()
                ) {
                  event.preventDefault();
                  setEditingName(false);
                  requestAnimationFrame(() => switcher.current?.focus());
                }
              }}
              onBlur={() => {
                if (draft.name.trim()) setEditingName(false);
              }}
            />
          ) : (
            <DropdownMenu.Root
              modal={false}
              open={openMenu === "programs"}
              onOpenChange={(open) => setOpenMenu(open ? "programs" : null)}
            >
              <DropdownMenu.Trigger asChild>
                <Button
                  ref={switcher}
                  variant="ghost"
                  className="program-switcher"
                  aria-label="Titolo programma"
                  aria-description="Apri il menu per cambiare blocco"
                  title={`${draft.name} · Cambia programma`}
                  disabled={navigationBusy}
                >
                  <span>{draft.name}</span>
                  <ChevronDown aria-hidden="true" />
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal
                container={editor.current?.closest("main") ?? undefined}
              >
                <DropdownMenu.Content
                  className="program-switcher-menu"
                  aria-label="Programmi del cliente"
                  align="start"
                  sideOffset={4}
                  collisionPadding={8}
                >
                  <ProgramOptions
                    data={data}
                    draft={draft}
                    onSwitch={onSwitch}
                    navigationBusy={navigationBusy}
                  />
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
        </div>
        <ProgramReferenceMaxima
          calculation={draft.calculation}
          picking={!!referenceSessionId}
          selectedId={referenceMaximumId}
          onSelect={(id) => {
            setReferenceMaximumId(id);
            requestAnimationFrame(() =>
              editor.current
                ?.querySelector("textarea[data-reference-allowed]")
                ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
            );
          }}
        />
        <div className="program-history-actions">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Annulla modifica"
            title="Annulla (⌘Z / Ctrl+Z)"
            disabled={!canUndo || !!rowDrag || !!sessionDrag}
            onClick={() => historyStep("undo")}
          >
            <Undo2 aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Ripristina modifica"
            title="Ripristina (⌘⇧Z / Ctrl+Y)"
            disabled={!canRedo || !!rowDrag || !!sessionDrag}
            onClick={() => historyStep("redo")}
          >
            <Redo2 aria-hidden="true" />
          </Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Guida della griglia"
                title="Guida della griglia"
              >
                <CircleHelp aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              aria-label="Guida della griglia"
              className="editor-help-popover"
              tabIndex={0}
            >
              <p>
                Classificazione → Esercizio → Sets → Reps → Intensità → Note.
                Sets e Reps accettano interi positivi o celle vuote. Intensità è
                testo libero, ad esempio 75%, 100 kg o RPE 8.
              </p>
              <p>
                La classificazione filtra gli esercizi. Invio o Spazio apre la
                scelta; Nessuna classificazione riapre tutto il catalogo.
                Cambiarla rimuove un esercizio incompatibile e conserva la
                prescrizione. Le opzioni si gestiscono in Esercizi.
              </p>
              <p>
                Incolla secondo le sei colonne: un valore non valido annulla
                tutto il blocco. Il vecchio ordine Esercizio/Schema/RPE/Note non
                viene convertito.
              </p>
              <p>
                Tab / Shift + Tab: avanti / indietro · Invio: scendi nei campi
                di testo · Shift + Invio: vai a capo · Shift + frecce: seleziona
                · Escape: riduci la selezione.
              </p>
              <p>
                ⌘ su Mac, Ctrl su Windows/Linux: Z annulla; Shift + Z o Y
                ripristina; X/C/V taglia, copia e incolla; S salva subito.
              </p>
              <p>
                ⌘A / Ctrl+A: seleziona la riga; premi di nuovo per tutta la
                sessione. Ctrl+D riempie in basso; Ctrl+R a destra, anche su
                Mac.
              </p>
              <p>
                Clic o tap sulla maniglia apre le azioni della riga, anche con
                Invio, Spazio, clic destro o Shift + F10. Trascinala per
                spostare la riga. Shift + clic su un’altra maniglia seleziona
                tutte le righe tra le due. Usa Seleziona riga nel menu oppure ⌘A
                / Ctrl+A dalla cella, poi Backspace per eliminarla; Annulla la
                ripristina. La cronologia termina alla chiusura dell’editor.
              </p>
              <p>
                Clic sull’intestazione o sulla maniglia seleziona la tabella
                della sessione. Trascina l’intestazione per spostarla; Alt + ↑/↓
                la sposta da tastiera. Backspace o Delete apre l’eliminazione,
                Escape deseleziona. Su touch usa Sposta giorno dal menu della
                sessione.
              </p>
              <p>
                Trascina i tab per riordinare le settimane. Clic destro o Shift
                + F10 sul tab apre rinomina, duplicazione, spostamento ed
                eliminazione; su touch tieni premuto il tab.
              </p>
            </PopoverContent>
          </Popover>
          <Button
            ref={analysisTrigger}
            className="analysis-toggle"
            variant={panel.open ? "default" : "secondary"}
            aria-label="Analisi blocco"
            title="Analisi blocco"
            aria-expanded={panel.open}
            onClick={() => updatePanel({ open: !panel.open })}
          >
            <ChartColumn aria-hidden="true" />
            <span>Analisi blocco</span>
          </Button>
        </div>
        <div className="save-status" data-status={status}>
          <ProgramFileAction
            program={draft}
            flush={flush}
            onBusy={onExportBusy}
          />
          <span className="sr-only" role="status">
            {saveLabel}
          </span>
          {status !== "saved" && (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Stato salvataggio"
                  title={saveLabel}
                >
                  {status === "saving" ? (
                    <LoaderCircle
                      className="motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <CircleAlert aria-hidden="true" />
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent
                aria-label="Stato salvataggio"
                className="editor-help-popover"
              >
                {saveLabel}
              </PopoverContent>
            </Popover>
          )}
          <DropdownMenu.Root
            modal={false}
            open={openMenu === "settings"}
            onOpenChange={(open) => setOpenMenu(open ? "settings" : null)}
          >
            <DropdownMenu.Trigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Impostazioni blocco"
                title="Impostazioni blocco"
                disabled={navigationBusy}
              >
                <Settings aria-hidden="true" />
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal
              container={editor.current?.closest("main") ?? undefined}
            >
              <DropdownMenu.Content
                className="program-switcher-menu"
                aria-label="Impostazioni blocco"
                align="end"
                sideOffset={4}
                collisionPadding={8}
                onCloseAutoFocus={(event) => {
                  if (renaming.current) {
                    event.preventDefault();
                    renaming.current = false;
                    setEditingName(true);
                  }
                }}
              >
                <DropdownMenu.Item
                  onSelect={() => void programAction("duplicate")}
                >
                  Duplica blocco
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className="destructive"
                  onSelect={() => {
                    setActionError("");
                    setDeletingProgram(true);
                  }}
                >
                  Elimina blocco
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => {
                    renaming.current = true;
                  }}
                >
                  Rinomina blocco
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </header>
      {maximumTarget && targetRow && client && (
        <MaximumDialog
          program={draft}
          row={targetRow}
          exercises={exercises}
          client={client}
          flush={flush}
          onClose={() => {
            setMaximumTarget(null);
            requestAnimationFrame(() => {
              if (maximumTarget.trigger.isConnected)
                maximumTarget.trigger.focus();
              else
                editor.current
                  ?.querySelector<HTMLElement>(
                    `[data-history-field="row:${CSS.escape(targetRow.id)}:intensity"]`,
                  )
                  ?.focus();
            });
          }}
          onApply={(id) =>
            saveChange(
              (p) => ({
                ...p,
                weeks: p.weeks.map((w) =>
                  w.id !== week.id
                    ? w
                    : {
                        ...w,
                        sessions: w.sessions.map((s) => ({
                          ...s,
                          rows: s.rows.map((r) =>
                            r.id === targetRow.id ? withMaximum(r, id) : r,
                          ),
                        })),
                      },
                ),
              }),
              { weekId: week.id, field: "row:" + targetRow.id + ":intensity" },
            )
          }
          onCommit={(saved, updated) => {
            acceptMaximum(saved, {
              weekId: week.id,
              field: "row:" + targetRow.id + ":intensity",
            });
            onSaved(saved);
            onClientSaved(updated);
          }}
        />
      )}
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            {error}
            <div className="backup-actions">
              <Button
                variant="outline"
                onClick={() => void flush().catch(() => {})}
              >
                Riprova salvataggio
              </Button>
              <Button variant="ghost" onClick={() => setDiscarding(true)}>
                Scarta modifiche non salvate
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      {actionError && !deletingProgram && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}
      {deletingProgram && (
        <ConfirmDelete
          title={`Eliminare “${draft.name}”?`}
          description="Verranno eliminati il blocco, tutte le settimane e le relative sessioni. I file già scaricati resteranno invariati."
          busy={actionBusy}
          error={actionError}
          onClose={() => {
            if (!actionBusy) setDeletingProgram(false);
          }}
          onConfirm={() => void programAction("delete")}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editor.current
              ?.querySelector<HTMLButtonElement>(
                '[aria-label="Impostazioni blocco"]',
              )
              ?.focus();
          }}
        />
      )}
      <Tabs.Root
        value={week.id}
        onValueChange={setWeekId}
        className="program-sheets"
        style={
          {
            "--analysis-width":
              panel.open && !overlay ? panelWidth + "px" : undefined,
          } as React.CSSProperties
        }
      >
        <div className="week-content">
          <Tabs.Content value={week.id} className="week-panel">
            {(calendar
              ? weekdays.map((_, day) => ({
                  session: week.sessions.find((s) => s.day_index === day),
                  day,
                }))
              : week.sessions.map((session) => ({ session, day: -1 }))
            ).map(({ session, day }, index) => {
              if (!session)
                return (
                  <Button
                    key={`day-${day}`}
                    variant="outline"
                    className="program-day-button"
                    data-day={day}
                    data-session-slot={day}
                    data-session-drop={
                      (sessionDrag?.target &&
                        "day" in sessionDrag.target &&
                        sessionDrag.target.day === day) ||
                      undefined
                    }
                    onClick={() => {
                      const next = {
                        ...newSession(`Sessione ${day + 1}`),
                        day_index: day,
                      };
                      updateWeek((w) =>
                        w.sessions.some((s) => s.day_index === day)
                          ? w
                          : {
                              ...w,
                              sessions: [...w.sessions, next].sort(
                                (a, b) => a.day_index! - b.day_index!,
                              ),
                            },
                      );
                      requestAnimationFrame(() =>
                        editor.current
                          ?.querySelector<HTMLTextAreaElement>(
                            `[data-calendar-session="${next.id}"] textarea`,
                          )
                          ?.focus(),
                      );
                    }}
                  >
                    <Plus aria-hidden="true" />
                    {labelDay(day)}
                  </Button>
                );
              return (
                <section
                  key={session.id}
                  className="program-session"
                  data-calendar-session={session.id}
                  data-session-slot={day}
                  data-session-selected={
                    selectedSessionId === session.id || undefined
                  }
                  data-session-dragging={
                    sessionDrag?.id === session.id || undefined
                  }
                  data-session-drop={
                    (sessionDrag?.target &&
                      ("day" in sessionDrag.target
                        ? sessionDrag.target.day === day
                        : sessionDrag.target.beforeId === session.id)) ||
                    undefined
                  }
                  data-session-drop-end={
                    (sessionDrag?.target &&
                      "beforeId" in sessionDrag.target &&
                      sessionDrag.target.beforeId === null &&
                      index === week.sessions.length - 1) ||
                    undefined
                  }
                  tabIndex={-1}
                  onClick={(event) => {
                    if (event.target === event.currentTarget)
                      selectSession(session.id);
                  }}
                  aria-label={
                    calendar
                      ? `${labelDay(day)} · ${session.name}`
                      : `Sessione ${session.name}`
                  }
                >
                  <header
                    className="session-heading"
                    draggable={editingSessionId !== session.id}
                    onClick={(event) => {
                      if (
                        !(event.target as HTMLElement).closest("button, input")
                      )
                        selectSession(session.id);
                    }}
                    onDragStart={(event) => {
                      if (
                        (event.target as HTMLElement).closest(
                          "input, [data-session-title]",
                        )
                      ) {
                        event.preventDefault();
                        return;
                      }
                      selectSession(session.id);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData(
                        "application/x-open-coaching-session",
                        session.id,
                      );
                      const section = event.currentTarget.closest("section");
                      if (section)
                        event.dataTransfer.setDragImage(section, 20, 20);
                      setSessionDrag({ id: session.id, target: null });
                    }}
                  >
                    <Button
                      variant="ghost"
                      size="icon"
                      className="session-select-handle"
                      aria-label={`Seleziona sessione ${session.name}`}
                      aria-pressed={selectedSessionId === session.id}
                      title="Seleziona o trascina la sessione"
                      onClick={() => selectSession(session.id)}
                    >
                      <GripVertical aria-hidden="true" />
                    </Button>
                    {editingSessionId === session.id || !session.name.trim() ? (
                      <Input
                        className="session-name-input"
                        data-history-field={`session:${session.id}`}
                        aria-label={`Nome sessione ${index + 1}`}
                        autoFocus
                        maxLength={150}
                        value={session.name}
                        onBlur={() => setEditingSessionId(null)}
                        onKeyDown={(event) => {
                          if (
                            !event.nativeEvent.isComposing &&
                            event.key === "Enter"
                          ) {
                            event.preventDefault();
                            if (session.name.trim()) {
                              setEditingSessionId(null);
                              requestAnimationFrame(() =>
                                editor.current
                                  ?.querySelector<HTMLButtonElement>(
                                    `[data-session-title="${CSS.escape(session.id)}"]`,
                                  )
                                  ?.focus(),
                              );
                            }
                          }
                        }}
                        onChange={(e) =>
                          updateWeek((w) => ({
                            ...w,
                            sessions: w.sessions.map((s) =>
                              s.id === session.id
                                ? { ...s, name: e.target.value }
                                : s,
                            ),
                          }))
                        }
                      />
                    ) : (
                      <h2 className="session-title">
                        <button
                          type="button"
                          data-session-title={session.id}
                          data-history-field={`session:${session.id}`}
                          aria-label={`Rinomina sessione ${index + 1}: ${session.name}`}
                          title={session.name}
                          onClick={() => setEditingSessionId(session.id)}
                        >
                          {calendar && session.name === weekdays[day]
                            ? labelDay(day)
                            : session.name}
                        </button>
                      </h2>
                    )}
                    {calendar &&
                      (session.name !== weekdays[day] ||
                        editingSessionId === session.id) && (
                        <span className="session-calendar-date">
                          {labelDay(day)}
                        </span>
                      )}
                    <span className="session-count">
                      {session.rows.length}{" "}
                      {session.rows.length === 1 ? "esercizio" : "esercizi"}
                    </span>
                    <Actions label={`Azioni sessione ${session.name}`}>
                      {calendar ? (
                        <>
                          <Action
                            disabled={week.sessions.length >= 7}
                            onClick={() => {
                              setTargetDay(
                                weekdays.findIndex(
                                  (_, i) =>
                                    !week.sessions.some(
                                      (s) => s.day_index === i,
                                    ),
                                ),
                              );
                              setPlacingSession({
                                id: session.id,
                                duplicate: true,
                              });
                            }}
                          >
                            Duplica sessione
                          </Action>
                          <Action
                            onClick={() => {
                              setTargetDay((day + 1) % 7);
                              setPlacingSession({
                                id: session.id,
                                duplicate: false,
                              });
                            }}
                          >
                            Sposta giorno
                          </Action>
                        </>
                      ) : (
                        <>
                          <Action
                            onClick={() =>
                              updateWeek((w) => {
                                const copy = copySession(session);
                                copy.name = `${session.name} (copia)`.slice(
                                  0,
                                  150,
                                );
                                return {
                                  ...w,
                                  sessions: [
                                    ...w.sessions.slice(0, index + 1),
                                    copy,
                                    ...w.sessions.slice(index + 1),
                                  ],
                                };
                              })
                            }
                          >
                            Duplica sessione
                          </Action>
                          <Action
                            disabled={index === 0}
                            onClick={() =>
                              updateWeek((w) => ({
                                ...w,
                                sessions: reordered(w.sessions, index, -1),
                              }))
                            }
                          >
                            Sposta sessione su
                          </Action>
                          <Action
                            disabled={index === week.sessions.length - 1}
                            onClick={() =>
                              updateWeek((w) => ({
                                ...w,
                                sessions: reordered(w.sessions, index, 1),
                              }))
                            }
                          >
                            Sposta sessione giù
                          </Action>
                        </>
                      )}
                      <Action onClick={() => deleteSession(session.id)}>
                        Elimina sessione
                      </Action>
                    </Actions>
                  </header>
                  <SessionGrid
                    session={session}
                    highlightedClass={
                      panel.open &&
                      panel.tab === "volume" &&
                      draft.weeks.some((w) => w.id === detail?.weekId)
                        ? detail?.id
                        : undefined
                    }
                    onMaximum={(rowId, trigger) => {
                      endGroup();
                      typing.current = null;
                      setMaximumTarget({ rowId, trigger });
                    }}
                    calculationSnapshot={draft.calculation}
                    referenceMaximumId={
                      referenceSessionId === session.id
                        ? referenceMaximumId
                        : null
                    }
                    onReferenceMaximumChange={setReferenceMaximumId}
                    onReferencePicking={(active) => {
                      endGroup();
                      typing.current = null;
                      setReferenceMaximumId(null);
                      setReferenceSessionId(active ? session.id : null);
                    }}
                    dateLabel={calendar ? labelDay(day) : undefined}
                    calculations={calculations}
                    hasClient={!!draft.client_id}
                    exercises={exercises}
                    classifications={classifications}
                    groups={data.classificationGroups}
                    programTags={data.programTags}
                    draggedRowId={rowDrag?.source.rowId ?? null}
                    dropTarget={rowDrag?.target ?? null}
                    moveVersion={moveVersion}
                    onRowDragStart={startRowDrag}
                    onMoveRow={moveRow}
                    canTransfer={week.sessions.length > 1}
                    onTransfer={(source) => {
                      setDestinationId(
                        week.sessions.find((s) => s.id !== source.sessionId)
                          ?.id ?? "",
                      );
                      setMovingRow(source);
                    }}
                    onChange={(rows) =>
                      updateWeek((w) => ({
                        ...w,
                        sessions: w.sessions.map((s) =>
                          s.id === session.id
                            ? { ...s, rows: reconcileLoadReferences(rows) }
                            : s,
                        ),
                      }))
                    }
                  />
                </section>
              );
            })}
            {!calendar && (
              <Button
                variant="outline"
                onClick={() =>
                  updateWeek((w) => ({
                    ...w,
                    sessions: [
                      ...w.sessions,
                      newSession(`Sessione ${w.sessions.length + 1}`),
                    ],
                  }))
                }
              >
                <Plus data-icon="inline-start" />
                Aggiungi sessione
              </Button>
            )}
          </Tabs.Content>
        </div>
        <WeekTabs
          weeks={draft.weeks}
          activeId={week.id}
          barRef={weekBar}
          rowDragging={!!rowDrag || !!sessionDrag}
          onDraggingChange={setWeekDragging}
          onMove={moveWeek}
          onRename={renameWeek}
          onDuplicate={duplicateWeek}
          onDelete={deleteWeek}
          onAdd={addWeek}
        />
        {panel.open && workspace !== undefined && (
          <Suspense fallback={<p role="status">Apertura analisi…</p>}>
            <ProgramAnalysisPanel
              draft={draft}
              calculations={calculating ? undefined : calculations}
              data={data}
              weekId={week.id}
              detail={detail}
              onDetail={setDetail}
              e1rm={e1rm}
              onE1rm={setE1rm}
              tab={panel.tab}
              onTab={(tab) => updatePanel({ tab })}
              onVisit={visitWeek}
              overlay={overlay}
              width={panelWidth}
              maxWidth={maxWidth}
              onResize={(width) => updatePanel({ width })}
              onClose={closePanel}
            />
          </Suspense>
        )}
      </Tabs.Root>
      {placingSession && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setPlacingSession(null);
          }}
        >
          <DialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              editor.current
                ?.querySelector<HTMLButtonElement>(
                  `[data-session-title="${placingSession.id}"]`,
                )
                ?.focus();
            }}
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                updateWeek((w) => {
                  if (!placingSession.duplicate)
                    return moveProgramSession(w, placingSession.id, {
                      day: targetDay,
                    });
                  const source = w.sessions.find(
                    (s) => s.id === placingSession.id,
                  );
                  if (!source || targetDay === source.day_index) return w;
                  const occupied = w.sessions.find(
                    (s) => s.day_index === targetDay,
                  );
                  if (placingSession.duplicate && occupied) return w;
                  const sessions = [
                    ...w.sessions,
                    {
                      ...copySession(source),
                      name: `${source.name} (copia)`.slice(0, 150),
                      day_index: targetDay,
                    },
                  ];
                  return {
                    ...w,
                    sessions: sessions.sort(
                      (a, b) => a.day_index! - b.day_index!,
                    ),
                  };
                });
                setPlacingSession(null);
              }}
            >
              <DialogHeader>
                <DialogTitle>
                  {placingSession.duplicate
                    ? "Duplica sessione"
                    : "Sposta giorno"}
                </DialogTitle>
                <DialogDescription>
                  {placingSession.duplicate
                    ? "Scegli un giorno libero per la copia."
                    : "Se il giorno è occupato, le due sessioni si scambiano di posto."}
                </DialogDescription>
              </DialogHeader>
              <Field className="program-dialog-fields">
                <FieldLabel htmlFor="session-day">
                  Giorno di destinazione
                </FieldLabel>
                <select
                  id="session-day"
                  value={targetDay}
                  onChange={(e) => setTargetDay(Number(e.target.value))}
                >
                  {weekdays.map((_, day) => {
                    const occupied = week.sessions.find(
                      (s) => s.day_index === day,
                    );
                    return occupied?.id === placingSession.id ||
                      (placingSession.duplicate && occupied) ? null : (
                      <option key={day} value={day}>
                        {labelDay(day)}
                        {occupied ? " · Scambia" : ""}
                      </option>
                    );
                  })}
                </select>
              </Field>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPlacingSession(null)}
                >
                  Annulla
                </Button>
                <Button>
                  {placingSession.duplicate ? "Duplica" : "Sposta"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {movingRow && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setMovingRow(null);
          }}
        >
          <DialogContent
            onCloseAutoFocus={(event) => {
              if (document.activeElement instanceof HTMLTextAreaElement)
                event.preventDefault();
            }}
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                moveRow(movingRow, {
                  sessionId: destinationId,
                  beforeRowId: null,
                });
                setMovingRow(null);
              }}
            >
              <DialogHeader>
                <DialogTitle>Sposta in altra sessione</DialogTitle>
                <DialogDescription>
                  La riga verrà aggiunta in fondo alla sessione scelta.
                </DialogDescription>
              </DialogHeader>
              <Field className="program-dialog-fields">
                <FieldLabel htmlFor="row-destination">
                  Sessione di destinazione
                </FieldLabel>
                <select
                  id="row-destination"
                  value={destinationId}
                  onChange={(event) => setDestinationId(event.target.value)}
                >
                  {week.sessions.map(
                    (session, index) =>
                      session.id !== movingRow.sessionId && (
                        <option key={session.id} value={session.id}>
                          {index + 1} · {session.name}
                        </option>
                      ),
                  )}
                </select>
              </Field>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMovingRow(null)}
                >
                  Annulla
                </Button>
                <Button disabled={!destinationId}>Sposta riga</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {deleting && (
        <ConfirmDelete
          onCloseAutoFocus={
            deleting.focusDay !== undefined
              ? (event) => {
                  event.preventDefault();
                  const day = deleting.focusDay;
                  const sessionId = deleting.focusSessionId;
                  const target =
                    editor.current?.querySelector<HTMLButtonElement>(
                      `[data-day="${day}"]`,
                    ) ??
                    editor.current?.querySelector<HTMLButtonElement>(
                      `[data-session-title="${sessionId}"]`,
                    );
                  target?.focus();
                }
              : deleting.focusWeekId
                ? (event) => {
                    event.preventDefault();
                    focusWeekTab(deleting.focusWeekId!);
                  }
                : deleting.focusSessionId
                  ? (event) => {
                      event.preventDefault();
                      (
                        editor.current?.querySelector<HTMLElement>(
                          `[data-calendar-session="${deleting.focusSessionId}"]`,
                        ) ??
                        editor.current?.querySelector<HTMLElement>(
                          "[data-calendar-session]",
                        ) ??
                        editor.current?.querySelector<HTMLElement>(
                          '[role="tab"][aria-selected="true"]',
                        )
                      )?.focus();
                    }
                  : undefined
          }
          title={deleting.title}
          description={deleting.description}
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            deleting.action();
            setDeleting(null);
          }}
        />
      )}
      {rename && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setRename(null);
          }}
        >
          <DialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              focusWeekTab(rename.id);
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                change(
                  (p) => ({
                    ...p,
                    weeks: p.weeks.map((w) =>
                      w.id === rename.id ? { ...w, name: name.trim() } : w,
                    ),
                  }),
                  rename.id,
                );
                setRename(null);
              }}
            >
              <DialogHeader>
                <DialogTitle>Rinomina settimana</DialogTitle>
                <DialogDescription>
                  Il nome viene mostrato nel tab del programma.
                </DialogDescription>
              </DialogHeader>
              <Field className="program-dialog-fields">
                <FieldLabel htmlFor="week-name">Nome settimana</FieldLabel>
                <Input
                  id="week-name"
                  autoFocus
                  maxLength={150}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRename(null)}
                >
                  Annulla
                </Button>
                <Button disabled={!name.trim()}>Salva nome</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {discarding && (
        <Dialog open onOpenChange={setDiscarding}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Scartare le modifiche non salvate?</DialogTitle>
              <DialogDescription>
                Il programma tornerà all’ultimo salvataggio riuscito.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDiscarding(false)}>
                Continua a modificare
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  discard();
                  setDiscarding(false);
                }}
              >
                Scarta modifiche
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
