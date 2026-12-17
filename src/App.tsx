import { SubscriptionCatalog } from "./subscriptions-ui";
import type { DemoOptions, DemoResult } from "./demo-data";
import { Clients } from "./clients";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Navigation, type Screen } from "./navigation";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  initialClientTableView,
  type ClientTablePosition,
} from "./client-table-view";
import { initialCatalogView } from "./catalog-view";
import { request } from "./db-client";
import type { Exercise, Snapshot, RestorePreview, Program } from "./model";

const ProgramLibrary = lazy(async () => ({
  default: (await import("./program-library")).ProgramLibrary,
}));
const ProgramEditor = lazy(async () => ({
  default: (await import("./program-editor")).ProgramEditor,
}));
const ExerciseCatalog = lazy(async () => ({
  default: (await import("./exercise-catalog")).ExerciseCatalog,
}));
const ExerciseEditor = lazy(async () => ({
  default: (await import("./exercise-editor")).ExerciseEditor,
}));
const SettingsPage = lazy(() => import("./settings-page"));
const CalendarPage = lazy(() => import("./calendar-page"));
const BackupPage = lazy(() => import("./backup-page"));

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Operazione non riuscita. Riprova.";
export default function App() {
  const [data, setData] = useState<Snapshot>();
  const [screen, setScreen] = useState<Screen>("Clienti");
  const [program, setProgram] = useState<Program | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const [clientDirty, setClientDirty] = useState(false);
  const [clientTab, setClientTab] = useState("dashboard");
  const [folderId, setFolderId] = useState<string | null>(null);
  const flushProgram = useRef<(() => Promise<void>) | null>(null);
  async function navigate(
    next: Screen,
    closeProgram = false,
    targetProgram?: Program,
  ) {
    if (busy) return;
    if (
      targetProgram &&
      (targetProgram.id === program?.id ||
        targetProgram.client_id !== program?.client_id)
    )
      return;
    if (clientDirty) {
      setError("Salva o annulla le modifiche del cliente prima di uscire.");
      return;
    }
    setBusy(true);
    try {
      await flushProgram.current?.();
      setError("");
      setNotice("");
      if (closeProgram || next !== "Clienti") setProgram(null);
      if (targetProgram) {
        setProgram(targetProgram);
        setFolderId(targetProgram.folder_id);
        setClientTab("programs");
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLButtonElement>(".program-switcher")
            ?.focus(),
        );
      }
      setScreen(next);
    } catch {
      setError(
        "Le modifiche al programma non sono state salvate. Riprova prima di uscire oppure scartale dall’editor.",
      );
      if (targetProgram)
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLButtonElement>(".program-switcher")
            ?.focus(),
        );
    } finally {
      setBusy(false);
    }
  }
  const [view, setView] = useState(initialCatalogView);
  const [clientView, setClientView] = useState(initialClientTableView);
  const clientTablePosition = useRef<ClientTablePosition>({
    top: 0,
    left: 0,
    clientId: null,
  });
  const [editor, setEditor] = useState<{ exercise?: Exercise } | null>(null);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [settingsSection, setSettingsSection] = useState("intensity");
  const [restore, setRestore] = useState<RestorePreview | null>(null);
  const [cache, setCache] = useState<"local" | "preparing" | "ready">(
    import.meta.env.PROD && "serviceWorker" in navigator
      ? "preparing"
      : "local",
  );
  const seeding = useRef(false);
  const seedHandler = useRef<(options: DemoOptions) => Promise<DemoResult>>(
    async () => {
      throw new Error("Archivio non pronto.");
    },
  );
  if (import.meta.env.DEV)
    seedHandler.current = async (options) => {
      if (
        !data ||
        busy ||
        seeding.current ||
        clientDirty ||
        editor ||
        restore ||
        screen === "Impostazioni" ||
        document.querySelector('[role="dialog"], [aria-invalid="true"]')
      )
        throw new Error(
          "Salva o annulla le modifiche aperte, chiudi i dialoghi e torna a Clienti prima di riprovare.",
        );
      seeding.current = true;
      setBusy(true);
      const wasInert = document.documentElement.inert;
      document.documentElement.inert = true;
      try {
        await flushProgram.current?.();
        const result = await request("seedDemoClient", options);
        setData(await request("snapshot", undefined));
        setNotice(
          result.status === "created"
            ? "Cliente Luca Demo aggiunto con 12 mesi di storico."
            : "Cliente demo già presente: dati conservati.",
        );
        return result;
      } finally {
        document.documentElement.inert = wasInert;
        seeding.current = false;
        setBusy(false);
      }
    };
  const demoReady = Boolean(data);
  useEffect(() => {
    if (!import.meta.env.DEV || !demoReady) return;
    let disposed = false;
    let disconnect: (() => void) | undefined;
    void import("./demo-bridge").then(({ connectDemo }) => {
      if (!disposed)
        disconnect = connectDemo((options) => seedHandler.current(options));
    });
    return () => {
      disposed = true;
      disconnect?.();
    };
  }, [demoReady]);
  useEffect(() => {
    void request("init", undefined)
      .then(setData)
      .catch((e) => setError(errorText(e)));
    if ("serviceWorker" in navigator && import.meta.env.PROD) {
      void navigator.serviceWorker.ready.then(() => setCache("ready"));
    }
    const cacheError = () => {
      setCache("local");
      setNotice(
        "La cache offline non è disponibile. Mantieni la connessione e riprova al prossimo avvio.",
      );
    };
    window.addEventListener("offline-cache-error", cacheError);
    return () => window.removeEventListener("offline-cache-error", cacheError);
  }, []);
  function onRestored(snapshot: Snapshot) {
    setData(snapshot);
    setProgram(null);
    setFolderId(null);
    setClientId(null);
    setClientTab("dashboard");
    setClientView(initialClientTableView);
    clientTablePosition.current = { top: 0, left: 0, clientId: null };
    setView((current) => ({ ...current, tagIds: [], page: 0 }));
    setRestore(null);
    setSettingsSection("intensity");
  }
  if (!data)
    return (
      <main className="startup">
        <img
          src={`${import.meta.env.BASE_URL}open-coaching.svg`}
          width="80"
          height="80"
          alt=""
        />
        <h1>Open Coaching</h1>
        {error ? (
          <>
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
            <Button onClick={() => location.reload()}>Riprova</Button>
          </>
        ) : (
          <p role="status">Apertura dell’archivio locale…</p>
        )}
      </main>
    );
  return (
    <div className="app-shell" data-editor={Boolean(program)}>
      <Navigation
        editing={Boolean(program)}
        screen={screen}
        busy={busy}
        cache={cache}
        onNavigate={(label) => void navigate(label, true)}
      />
      <main className="main-content">
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {(notice || data?.intensityConversion) && (
          <Alert role="status">
            <AlertDescription>
              {notice && <p>{notice}</p>}
              {data?.intensityConversion && (
                <p>
                  Conversione al solo 1RM completata:{" "}
                  {data.intensityConversion.clearedIntensities} prescrizioni
                  svuotate · {data.intensityConversion.removedRules} regole
                  eliminate. La copia precedente è recuperabile da Backup.
                </p>
              )}
            </AlertDescription>
          </Alert>
        )}
        <Suspense
          fallback={
            <p className="page-loading" role="status">
              Apertura sezione…
            </p>
          }
        >
          {screen === "Clienti" ? (
            program ? (
              <ProgramEditor
                key={program.id}
                program={program}
                data={data}
                classifications={data.classifications}
                exercises={data.exercises}
                flushRef={flushProgram}
                onExportBusy={setBusy}
                onBack={() => void navigate("Clienti", true)}
                navigationBusy={busy}
                onSwitch={(target) => void navigate("Clienti", false, target)}
                onDuplicated={(copy) => {
                  setData(
                    (current) =>
                      current && {
                        ...current,
                        programs: [...current.programs, copy],
                      },
                  );
                  setProgram(copy);
                  setFolderId(copy.folder_id);
                  setError("");
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLButtonElement>(".program-switcher")
                      ?.focus(),
                  );
                }}
                onDeleted={(snapshot) => {
                  setData(snapshot);
                  setProgram(null);
                  setClientTab("programs");
                  setError("");
                }}
                onClientSaved={(client) =>
                  setData(
                    (current) =>
                      current && {
                        ...current,
                        clients: current.clients?.map((c) =>
                          c.id === client.id ? client : c,
                        ),
                      },
                  )
                }
                onSaved={(saved) =>
                  setData(
                    (current) =>
                      current && {
                        ...current,
                        programs: current.programs.map((p) =>
                          p.id === saved.id ? saved : p,
                        ),
                      },
                  )
                }
              />
            ) : (
              <Clients
                onNavigate={(label) => void navigate(label, true)}
                view={clientView}
                onViewChange={setClientView}
                position={clientTablePosition}
                data={data}
                onData={setData}
                clientId={clientId}
                clientDirty={clientDirty}
                onClientDirty={setClientDirty}
                tab={clientTab}
                onTab={setClientTab}
                onOpen={(id) => {
                  setClientId(id);
                  setClientTab("dashboard");
                  setFolderId(null);
                }}
                onBack={() => {
                  setClientId(null);
                  setFolderId(null);
                }}
              >
                {clientId && data.clients?.some((c) => c.id === clientId) && (
                  <ProgramLibrary
                    key={clientId}
                    clientId={clientId}
                    data={data}
                    onData={setData}
                    onOpen={setProgram}
                    folderId={folderId}
                    onFolder={setFolderId}
                  />
                )}
              </Clients>
            )
          ) : screen === "Calendario" ? (
            <CalendarPage clients={data.clients ?? []} />
          ) : screen === "Abbonamenti" ? (
            <SubscriptionCatalog
              data={data}
              onData={setData}
              onDirty={setClientDirty}
            />
          ) : screen === "Impostazioni" ? (
            <SettingsPage
              data={data}
              onData={setData}
              section={settingsSection}
              onSection={setSettingsSection}
            />
          ) : screen === "Esercizi" ? (
            <>
              <header className="page-heading">
                <div>
                  <h1>Esercizi</h1>
                  <p>Cerca e filtra per muscolo, movimento o attrezzatura.</p>
                </div>
                <Button id="add-exercise" onClick={() => setEditor({})}>
                  <Plus data-icon="inline-start" />
                  Aggiungi esercizio
                </Button>
              </header>
              <ExerciseCatalog
                classifications={data.classifications}
                exercises={data.exercises}
                tags={data.tags}
                view={view}
                onViewChange={setView}
                onEdit={(exercise) => setEditor({ exercise })}
              />
            </>
          ) : (
            <BackupPage
              busy={busy}
              setBusy={setBusy}
              restore={restore}
              setRestore={setRestore}
              onRestored={onRestored}
              setNotice={setNotice}
              setError={setError}
            />
          )}
        </Suspense>
      </main>
      <Suspense fallback={null}>
        {editor && (
          <ExerciseEditor
            exercise={editor.exercise}
            maximumReference={
              editor.exercise &&
              data.calculator?.maximumReferences?.[editor.exercise.id]
            }
            groups={data.classificationGroups}
            classifications={data.classifications}
            tags={data.tags}
            onClose={() => setEditor(null)}
            onSaved={async () => {
              setData(await request("snapshot", undefined));
              setEditor(null);
              setError("");
              setNotice("Dati salvati sul dispositivo.");
            }}
            onTagCreated={(tag) =>
              setData(
                (current) =>
                  current && {
                    ...current,
                    tags: current.tags.some((t) => t.id === tag.id)
                      ? current.tags
                      : [...current.tags, tag],
                  },
              )
            }
          />
        )}
      </Suspense>
    </div>
  );
}
