import { useEffect, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { request } from "./db-client";
import { calculateAsync } from "./intensity-client";
import { exportRows } from "./program-sheet";
import type { Program } from "./model";

type Props = {
  program: Program;
  flush: () => Promise<void>;
  onBusy: (busy: boolean) => void;
};
const message = (error: unknown) =>
  error instanceof Error ? error.message : "Operazione non riuscita. Riprova.";

export function ProgramFileAction(props: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={trigger}
        variant="outline"
        size="icon"
        aria-label="Scarica foglio (.xlsx)"
        title="Scarica foglio (.xlsx)"
        onClick={() => setOpen(true)}
      >
        <Download aria-hidden="true" />
      </Button>
      {open && (
        <FileDialog
          {...props}
          onClose={() => setOpen(false)}
          onRestoreFocus={() => trigger.current?.focus()}
        />
      )}
    </>
  );
}

function FileDialog({
  program,
  flush,
  onBusy,
  onClose,
  onRestoreFocus,
}: Props & { onClose: () => void; onRestoreFocus: () => void }) {
  const [snapshot, setSnapshot] = useState<Program | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    onBusy(true);
    setBusy(true);
    setError("");
    void flush()
      .then(() =>
        request("getProgram", { id: program.id, clientId: program.client_id! }),
      )
      .then((saved) => {
        if (active) setSnapshot(saved);
      })
      .catch((e) => {
        if (active) setError(message(e));
      })
      .finally(() => {
        if (active) {
          setBusy(false);
          onBusy(false);
        }
      });
    return () => {
      active = false;
    };
  }, [program.id, program.client_id, flush, onBusy, retry]);
  const uncertain = useMemo(
    () =>
      snapshot
        ? exportRows(snapshot).filter(({ row }) => row.sets === null)
        : [],
    [snapshot],
  );
  const canDownload =
    snapshot &&
    !busy &&
    uncertain.every(
      ({ row }) =>
        Number.isInteger(counts[row.id]) &&
        counts[row.id] >= 1 &&
        counts[row.id] <= 100,
    );
  async function download() {
    if (!canDownload) return;
    setBusy(true);
    onBusy(true);
    setError("");
    setNotice("");
    try {
      await flush();
      const saved = await request("getProgram", {
        id: program.id,
        clientId: program.client_id!,
      });
      if (saved.updated_at !== snapshot!.updated_at) {
        setSnapshot(saved);
        setCounts({});
        throw new Error(
          "Il programma è cambiato. Controlla le serie e conferma nuovamente.",
        );
      }
      const [calculations, { buildProgramWorkbook, workbookFilename }] =
        await Promise.all([calculateAsync(saved), import("./program-xlsx")]);
      const bytes = await buildProgramWorkbook(saved, counts, calculations);
      const url = URL.createObjectURL(
        new Blob([bytes as Uint8Array<ArrayBuffer>], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = workbookFilename(saved.name);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("File pronto. Il download è stato avviato.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value && !busy) onClose();
      }}
    >
      <DialogContent
        className="xlsx-export-dialog"
        showCloseButton={!busy}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Scarica foglio (.xlsx)</DialogTitle>
          <DialogDescription>
            Ogni settimana ha il suo foglio, con le prescrizioni e i carichi
            suggeriti. I campi per le serie eseguite e il feedback sono vuoti.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {notice && <p role="status">{notice}</p>}
        {busy && <p role="status">Preparazione del foglio…</p>}
        <form
          id="program-file-form"
          onSubmit={(event) => {
            event.preventDefault();
            void download();
          }}
        >
          <FieldGroup>
            {uncertain.length > 0 && (
              <p>
                Indica le serie dove Sets è vuoto (da 1 a 100). Il programma
                salvato resta invariato.
              </p>
            )}
            {uncertain.map(({ row, context }) => (
              <Field key={row.id}>
                <FieldLabel htmlFor={`file-sets-${row.id}`}>
                  Serie — {row.exercise_name || "Esercizio senza nome"}
                </FieldLabel>
                <p id={`file-context-${row.id}`}>{context}</p>
                <Input
                  id={`file-sets-${row.id}`}
                  aria-describedby={`file-context-${row.id}`}
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  required
                  disabled={busy}
                  value={Number.isFinite(counts[row.id]) ? counts[row.id] : ""}
                  onChange={(event) =>
                    setCounts((current) => ({
                      ...current,
                      [row.id]: event.target.valueAsNumber,
                    }))
                  }
                />
              </Field>
            ))}
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Chiudi
          </Button>
          {!snapshot && error && (
            <Button disabled={busy} onClick={() => setRetry((n) => n + 1)}>
              Riprova
            </Button>
          )}
          <Button
            type="submit"
            form="program-file-form"
            disabled={!canDownload}
          >
            Scarica file
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
