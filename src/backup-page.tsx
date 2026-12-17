import { Download, Upload, History, DatabaseBackup } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useState } from "react";
import { request } from "./db-client";
import type { RestorePreview, Snapshot } from "./model";
type Props = {
  busy: boolean;
  setBusy: (value: boolean) => void;
  restore: RestorePreview | null;
  setRestore: (value: RestorePreview | null) => void;
  onRestored: (snapshot: Snapshot) => void;
  setNotice: (text: string) => void;
  setError: (text: string) => void;
};
function download(bytes: Uint8Array, previous: boolean) {
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const url = URL.createObjectURL(
    new Blob([bytes as Uint8Array<ArrayBuffer>], {
      type: "application/vnd.sqlite3",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `open-coaching-${previous ? "precedente-" : ""}${day}.sqlite3`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Operazione non riuscita. Riprova.";
export default function BackupPage({
  busy,
  setBusy,
  restore,
  setRestore,
  onRestored,
  setNotice,
  setError,
}: Props) {
  const [confirm, setConfirm] = useState(false);
  async function backup(previous = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      download(
        await request(previous ? "exportPrevious" : "export", undefined),
        previous,
      );
      setNotice(
        "Backup pronto per il download. Conserva il file in un luogo sicuro.",
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function inspect(file?: File) {
    if (!file) return;
    setRestore(null);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (file.size > 64 * 1024 * 1024)
        throw new Error("Il backup supera il limite di 64 MB.");
      setRestore(
        await request(
          "inspectBackup",
          new Uint8Array(await file.arrayBuffer()),
        ),
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function replace() {
    if (!restore) return;
    setBusy(true);
    setError("");
    try {
      const { restoreWithCalendar } = await import("./calendar-sync");
      onRestored(await restoreWithCalendar(restore.token));
      setConfirm(false);
      setNotice(
        "Ripristino completato. Puoi scaricare la copia precedente qui sotto.",
      );
    } catch (e) {
      setError(errorText(e));
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="page-heading">
        <div>
          <h1>Backup</h1>
          <p>Conserva una copia del tuo archivio.</p>
        </div>
      </header>
      <div className="backup-content">
        <section>
          <h2>
            <DatabaseBackup aria-hidden="true" />
            Esporta il database
          </h2>
          <p>
            Salva clienti, programmi, misurazioni, abbonamenti, esercizi e
            impostazioni in un unico file SQLite.
          </p>
          <Button disabled={busy} onClick={() => void backup()}>
            <Download data-icon="inline-start" />
            Esporta backup
          </Button>
        </section>
        <section>
          <h2>
            <Upload aria-hidden="true" />
            Ripristina da file
          </h2>
          <p>
            Il file viene verificato prima del ripristino. Dopo la conferma
            sostituirà tutti i dati correnti. Sono accettati solo backup di Open
            Coaching.
          </p>
          <Field>
            <FieldLabel htmlFor="backup-file">
              <Upload aria-hidden="true" />
              Scegli un backup SQLite (massimo 64 MB)
            </FieldLabel>
            <Input
              id="backup-file"
              type="file"
              accept=".sqlite3,.sqlite,.db"
              disabled={busy}
              onChange={(e) => {
                void inspect(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </Field>
          {restore && (
            <div className="restore-preview">
              <strong>Backup verificato</strong>
              <p>
                {restore.exercises} esercizi · {restore.tags} tag ·{" "}
                {restore.folders} cartelle · {restore.programs} programmi
                {" · "}
                {restore.subscriptionPlans} piani ·{" "}
                {restore.clientSubscriptions} abbonamenti ·{" "}
                {restore.appointments} appuntamenti
              </p>
              <p>
                Dopo il ripristino, conferma il collegamento in Calendario per
                riprendere gli invii a Google.
              </p>
              {restore.intensityConversion && (
                <p>
                  Conversione al solo 1RM:{" "}
                  {restore.intensityConversion.clearedIntensities} prescrizioni
                  verranno svuotate e {restore.intensityConversion.removedRules}{" "}
                  regole eliminate. I collegamenti top set verranno rimossi.
                </p>
              )}
              {restore.excludedPrograms > 0 && (
                <p role="alert">
                  Questo backup contiene {restore.excludedPrograms} programmi
                  senza cliente: saranno esclusi al ripristino.
                </p>
              )}
              {restore.version === 1 && (
                <p>
                  Questo backup v1 non contiene programmi. Ripristinarlo
                  eliminerà tutti i programmi e le cartelle correnti.
                </p>
              )}
              <div className="backup-actions">
                <Button disabled={busy} onClick={() => setConfirm(true)}>
                  Ripristina backup
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => setRestore(null)}
                >
                  Annulla ripristino
                </Button>
              </div>
            </div>
          )}
        </section>
        <section>
          <h2>
            <History aria-hidden="true" />
            Backup precedente
          </h2>
          <p>
            L’archivio immediatamente precedente all’ultima migrazione o
            ripristino resta conservato su questo dispositivo.
          </p>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void backup(true)}
          >
            <Download data-icon="inline-start" />
            Scarica backup precedente
          </Button>
        </section>
        <p className="storage-warning">
          La cancellazione dei dati del sito o del profilo del browser può
          eliminare il database e la copia precedente. Esporta regolarmente un
          backup. I dati restano su questo dispositivo.
        </p>
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setError("");
            try {
              const ok = await navigator.storage.persist();
              setNotice(
                ok
                  ? "Il browser ha accordato la conservazione persistente dei dati. Continua a esportare backup."
                  : "Il browser non ha accordato la conservazione persistente. Continua a esportare backup.",
              );
            } catch {
              setError(
                "Il browser non consente di richiedere la conservazione persistente.",
              );
            }
          }}
        >
          Richiedi conservazione persistente
        </Button>
      </div>
      <Dialog
        open={confirm}
        onOpenChange={(next) => {
          if (!busy) setConfirm(next);
        }}
      >
        <DialogContent showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>Sostituire il database?</DialogTitle>
            <DialogDescription>
              Tutti i dati correnti saranno sostituiti con quelli del file
              verificato. Una copia del database attuale verrà conservata prima
              del ripristino.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Annulla
            </Button>
            <Button disabled={busy} onClick={() => void replace()}>
              {busy ? "Ripristino…" : "Conferma"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
