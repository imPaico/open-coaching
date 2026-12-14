import { useState, useSyncExternalStore } from "react";
import {
  CalendarDays,
  HardDrive,
  Sheet,
  Copy,
  Link2,
  CircleCheck,
  WandSparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import {
  getWorkspace,
  subscribeWorkspace,
  configureGoogle,
  connectGoogle,
  disconnectGoogle,
  revokeGoogle,
  verifyGoogle,
  retrySheetCleanup,
} from "./google-workspace";

const prompt =
  "Aiutami a collegare Open Coaching a Google Calendar, Drive e Fogli. Usa la skill open-coaching-google-setup inclusa nel progetto. Guidami nella creazione delle credenziali Google Cloud, configura l'app mantenendo il mio archivio attuale e verifica tutti e tre i servizi.";
const services = [
  [
    "calendar",
    CalendarDays,
    "Google Calendar",
    "Legge i colori disponibili senza consultare gli appuntamenti.",
  ],
  [
    "drive",
    HardDrive,
    "Google Drive",
    "Controlla l’account collegato senza elencare i file.",
  ],
  [
    "sheets",
    Sheet,
    "Google Fogli",
    "Con la tua conferma crea, legge e cestina un foglio vuoto.",
  ],
] as const;

function CopyButton({ value, label }: { value: string; label: string }) {
  const [message, setMessage] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setMessage("Copiato");
          } catch {
            setMessage("Seleziona il testo e copialo manualmente.");
          }
        }}
      >
        <Copy aria-hidden />
        {label}
      </Button>
      <span role="status" className="text-sm text-primary">
        {message}
      </span>
    </div>
  );
}

export default function GoogleSettings() {
  const {
    clientId,
    connected,
    busy,
    results,
    account,
    pendingId,
    error,
    notice,
  } = useSyncExternalStore(subscribeWorkspace, getWorkspace);
  const [draft, setDraft] = useState(clientId);
  const canTestSheets =
    !pendingId && results.sheets?.status !== "Autorizzazione mancante";
  const changed = draft.trim() !== clientId;
  const disabled = !!busy;
  return (
    <section
      className="grid min-w-0 gap-5 wrap-anywhere"
      aria-labelledby="google-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="google-title" className="!m-0 !text-xl">
            Google Workspace
          </h2>
          <Badge className={connected ? "" : "bg-muted text-muted-foreground"}>
            {connected
              ? "Connesso"
              : clientId
                ? "Disconnesso"
                : "Non configurato"}
          </Badge>
          {account && <span className="text-sm">{account}</span>}
        </div>
        {connected && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={disabled}
              onClick={disconnectGoogle}
            >
              Disconnetti
            </Button>
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  disabled={disabled}
                  variant="ghost"
                  className="text-destructive"
                >
                  Revoca autorizzazioni
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Revocare le autorizzazioni Google?</DialogTitle>
                  <DialogDescription>
                    Google revocherà il consenso per questo progetto. Per
                    accedere di nuovo dovrai autorizzarlo. L’ID client rimarrà
                    salvato sul dispositivo.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">Annulla</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button variant="destructive" onClick={revokeGoogle}>
                      Conferma revoca
                    </Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Il collegamento è facoltativo e serve solo a verificare le API. I dati
        dei clienti restano sul dispositivo. Dopo il ricaricamento o alla
        scadenza dovrai riconnetterti.
      </p>
      <div className="grid min-w-0 gap-5 md:grid-cols-2">
        <div className="grid min-w-0 content-start gap-2">
          <Label htmlFor="google-client">ID client OAuth 2.0</Label>
          <Input
            id="google-client"
            placeholder="…apps.googleusercontent.com"
            autoComplete="off"
            spellCheck={false}
            className="min-h-10"
            value={draft}
            disabled={disabled || connected}
            onChange={(e) => setDraft(e.target.value)}
            aria-describedby="google-id-help"
          />
          <p id="google-id-help" className="text-sm text-muted-foreground">
            Usa solo l’ID pubblico del client web. Viene salvato in questo
            browser, fuori dal backup.
          </p>
        </div>
        <div className="grid min-w-0 content-start gap-2">
          <Label htmlFor="google-origin">Origine JavaScript autorizzata</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id="google-origin"
              className="min-h-10 min-w-40 flex-1 bg-muted"
              readOnly
              value={location.origin}
              onFocus={(e) => e.currentTarget.select()}
            />
            <CopyButton label="Copia origine" value={location.origin} />
          </div>
          <p className="text-sm text-muted-foreground">
            Aggiungi questo indirizzo alle origini del client web in Google
            Cloud.
          </p>
        </div>
      </div>
      <details className="rounded-xl border border-border bg-muted p-4 text-sm">
        <summary className="font-semibold text-primary">
          <WandSparkles aria-hidden className="mx-1 inline size-4" />{" "}
          Configurazione assistita con IA
        </summary>
        <div className="mt-3 grid gap-3">
          <p>
            Apri la cartella di Open Coaching con il tuo assistente IA e incolla
            il messaggio. La skill ti guiderà nella creazione del progetto
            Google Cloud e nell’attivazione delle tre API. Gestisci
            personalmente accesso e consenso. Non inviare password, token o
            segreti all’assistente.
          </p>
          <p className="rounded-lg border border-border bg-card p-3">
            {prompt}
          </p>
          <CopyButton label="Copia prompt" value={prompt} />
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        {!connected && (
          <>
            <Button
              disabled={disabled || !changed || !draft.trim()}
              variant={changed || !clientId ? "default" : "outline"}
              onClick={() => {
                if (configureGoogle(draft)) setDraft(draft.trim());
              }}
            >
              Salva configurazione
            </Button>
            <Button
              disabled={disabled || changed || !clientId}
              onClick={connectGoogle}
              variant={changed || !clientId ? "outline" : "default"}
            >
              <Link2 aria-hidden />
              Connetti Google
            </Button>
            {clientId && (
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    disabled={disabled}
                    variant="ghost"
                    className="text-destructive"
                  >
                    Rimuovi configurazione
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Rimuovere la configurazione?</DialogTitle>
                    <DialogDescription>
                      L’ID verrà dimenticato solo in questo browser. Le
                      autorizzazioni su Google resteranno valide.
                      {pendingId &&
                        " Copia prima il link del foglio da cestinare."}
                    </DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button variant="outline">Annulla</Button>
                    </DialogClose>
                    <DialogClose asChild>
                      <Button
                        variant="destructive"
                        onClick={() => {
                          if (configureGoogle("")) setDraft("");
                        }}
                      >
                        Conferma rimozione
                      </Button>
                    </DialogClose>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}
          </>
        )}
        {connected &&
          (canTestSheets ? (
            <Dialog>
              <DialogTrigger asChild>
                <Button disabled={disabled}>Verifica connessione</Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>Vuoi verificare anche Google Fogli?</DialogTitle>
                  <DialogDescription>
                    Verificheremo Calendar e Drive. Se includi Fogli, creeremo
                    un foglio vuoto nel tuo Drive, ne leggeremo l’ID e lo
                    sposteremo nel cestino. Il cestino non verrà svuotato.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button
                      variant="outline"
                      onClick={() => verifyGoogle(false)}
                    >
                      Solo Calendar e Drive
                    </Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button onClick={() => verifyGoogle(true)}>
                      Verifica con Fogli
                    </Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          ) : (
            <Button disabled={disabled} onClick={() => verifyGoogle(false)}>
              Verifica connessione
            </Button>
          ))}
        <span className="text-sm text-primary" role="status">
          {busy || notice}
        </span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-3" aria-live="polite">
        {services.map(([key, Icon, title, description]) => {
          const check = results[key];
          const status =
            check?.status ?? (clientId ? "Da connettere" : "Non configurato");
          return (
            <article
              aria-label={title}
              key={key}
              className="grid content-start justify-items-start gap-3 rounded-xl border border-border p-4"
            >
              <h3 className="!m-0 flex items-center gap-2 !text-base">
                <Icon className="size-5 text-primary" aria-hidden />
                {title}
              </h3>
              <Badge
                className={
                  status === "Errore" || status === "Autorizzazione mancante"
                    ? "bg-destructive/5 text-destructive"
                    : !check
                      ? "bg-muted text-muted-foreground"
                      : ""
                }
              >
                {status === "Verificato" && (
                  <CircleCheck className="mr-1 size-4" aria-hidden />
                )}
                {status}
              </Badge>
              <p className="text-sm text-muted-foreground">
                {check?.detail ||
                  (status === "Autorizzazione mancante"
                    ? "Disconnetti e riconnetti l’account concedendo il permesso richiesto."
                    : description)}
              </p>
              {key === "sheets" && pendingId && !busy && (
                <>
                  <p className="text-sm">
                    Pulizia da completare.{" "}
                    <a
                      className="text-primary underline"
                      target="_blank"
                      rel="noreferrer"
                      href={
                        "https://docs.google.com/spreadsheets/d/" +
                        pendingId +
                        "/edit"
                      }
                    >
                      Apri il foglio di prova
                    </a>{" "}
                    prima di ricaricare la pagina.
                  </p>
                  <Button
                    disabled={
                      !connected || status === "Autorizzazione mancante"
                    }
                    variant="outline"
                    onClick={retrySheetCleanup}
                  >
                    Riprova pulizia
                  </Button>
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
