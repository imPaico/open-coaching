import { useCallback, useEffect, useRef, useState } from "react";
import type { Program } from "./model";
import { request } from "./db-client";
import {
  newHistory,
  recordHistory,
  stepHistory,
  type HistoryContext,
} from "./program-history";

export function useProgramSave(
  initial: Program,
  onSaved: (program: Program) => void,
) {
  const [draft, setDraft] = useState(initial);
  const [status, setStatus] = useState<"saved" | "saving" | "error">("saved");
  const [error, setError] = useState("");
  const state = useRef({
    draft: initial,
    lastSaved: initial,
    revision: 0,
    savedRevision: 0,
    pending: undefined as Promise<void> | undefined,
  });
  const history = useRef(newHistory());
  const callback = useRef(onSaved);
  callback.current = onSaved;
  const apply = useCallback((next: Program) => {
    state.current.draft = next;
    state.current.revision++;
    setDraft(next);
    setStatus("saving");
    setError("");
  }, []);
  const change = useCallback(
    (
      update: (current: Program) => Program,
      context: HistoryContext,
      key?: string,
      composing = false,
    ) => {
      const next = update(state.current.draft);
      if (
        recordHistory(
          history.current,
          state.current.draft,
          next,
          context,
          key,
          Date.now(),
          composing,
        )
      )
        apply(next);
    },
    [apply],
  );
  const endGroup = useCallback(() => {
    history.current.group = undefined;
  }, []);
  const travel = (direction: "undo" | "redo") => {
    const result = stepHistory(history.current, direction);
    if (result) apply(result.program);
    return result;
  };
  const flush = useCallback((): Promise<void> => {
    const current = state.current;
    if (current.pending) return current.pending;
    if (current.revision === current.savedRevision) return Promise.resolve();
    setStatus("saving");
    setError("");
    current.pending = (async () => {
      while (current.revision !== current.savedRevision) {
        const revision = current.revision;
        const saved = await request("saveProgram", current.draft);
        current.savedRevision = revision;
        current.lastSaved = saved;
        callback.current(saved);
      }
      setStatus("saved");
    })()
      .catch((e: unknown) => {
        setStatus("error");
        setError(
          e instanceof Error ? e.message : "Salvataggio non riuscito. Riprova.",
        );
        throw e;
      })
      .finally(() => {
        current.pending = undefined;
      });
    return current.pending;
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      void flush().catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [draft, flush]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (state.current.revision !== state.current.savedRevision) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const discard = () => {
    if (state.current.pending) return;
    history.current = newHistory();
    state.current.draft = state.current.lastSaved;
    state.current.revision = state.current.savedRevision;
    setDraft(state.current.draft);
    setError("");
    setStatus("saved");
  };
  return {
    draft,
    change,
    flush,
    status,
    error,
    discard,
    endGroup,
    undo: () => travel("undo"),
    redo: () => travel("redo"),
    canUndo: history.current.past.length > 0,
    canRedo: history.current.future.length > 0,
  };
}
