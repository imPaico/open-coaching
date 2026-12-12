import { ClientSubscriptions, useSubscriptionToday } from "./subscriptions-ui";
import { Tabs } from "radix-ui";
import { ClientTable } from "./client-table";
import { ClientProfileHeader } from "./client-profile-header";
import type { ClientTableView, ClientTablePosition } from "./client-table-view";
import { ClientDashboard, measurementDate } from "./client-dashboard";
import { BodyMeasurements } from "./body-measurements-ui";
import { clientLifts, isClientLift } from "./client-history";
import {
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type RefObject,
  type ReactNode,
} from "react";
import {
  CalendarDays,
  Plus,
  LayoutDashboard,
  CalendarRange,
  Ruler,
  CreditCard,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { request } from "./db-client";
import type { Client } from "./intensity";
import type { Snapshot } from "./model";
import { currentRomeDate } from "./program-calendar";
import { ClientWelcome } from "./client-welcome";
import type { Screen } from "./navigation";

export function Clients({
  view,
  onViewChange,
  position,
  data,
  onData,
  clientId,
  onOpen,
  onNavigate,
  onBack,
  children,
  tab,
  onTab,
  clientDirty,
  onClientDirty,
}: {
  view: ClientTableView;
  onViewChange: Dispatch<SetStateAction<ClientTableView>>;
  position: RefObject<ClientTablePosition>;
  data: Snapshot;
  onData: (s: Snapshot) => void;
  clientId?: string | null;
  onNavigate: (screen: Screen) => void;
  onOpen: (id: string) => void;
  onBack: () => void;
  children?: ReactNode;
  clientDirty: boolean;
  onClientDirty: (dirty: boolean) => void;
  tab: string;
  onTab: (tab: string) => void;
}) {
  const selected = data.clients?.find((c) => c.id === clientId);
  const [draft, setDraft] = useState<Client | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiveProfile, setArchiveProfile] = useState(false);
  const profileEdit = useRef<HTMLButtonElement>(null);
  const profileMenu = useRef<HTMLButtonElement>(null);
  const exercises = data.exercises;
  const total = data.clients?.length ?? 0;
  const empty = total === 0;
  function addClient() {
    setError("");
    setDraft({
      id: crypto.randomUUID(),
      name: "",
      email: "",
      archived: false,
      maxima: [],
      history: [],
    });
  }
  async function changeProfileArchive() {
    if (!selected || busy || clientDirty) return;
    setBusy(true);
    setError("");
    try {
      onData(
        await request("saveClient", {
          ...selected,
          archived: !selected.archived,
        }),
      );
      setArchiveProfile(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (!archiveProfile)
        requestAnimationFrame(() => profileMenu.current?.focus());
    }
  }
  async function save(c: Client, archiveConfirmed = false) {
    if (
      c.archived &&
      !data.clients?.find((client) => client.id === c.id)?.archived &&
      !archiveConfirmed
    ) {
      setConfirmArchive(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      onData(await request("saveClient", c));
      setDraft(null);
      setConfirmArchive(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {selected ? (
        <ClientProfileHeader
          client={selected}
          disabled={clientDirty || busy}
          onBack={() => {
            setError("");
            onBack();
          }}
          onEdit={() => {
            setError("");
            setDraft(structuredClone(selected));
          }}
          onArchive={() => {
            setError("");
            if (selected.archived) void changeProfileArchive();
            else setArchiveProfile(true);
          }}
          editRef={profileEdit}
          menuRef={profileMenu}
        />
      ) : (
        <header className="page-heading">
          <div>
            <h1>Clienti</h1>
            {!empty && <Today />}
          </div>
          {empty ? (
            <Today />
          ) : (
            <Button onClick={addClient}>
              <Plus data-icon="inline-start" />
              Aggiungi cliente
            </Button>
          )}
        </header>
      )}
      {error && !draft && !archiveProfile && <p role="alert">{error}</p>}
      {!selected && empty && (
        <ClientWelcome
          count={exercises.length}
          onAdd={addClient}
          onNavigate={onNavigate}
        />
      )}
      {!selected && !empty && (
        <ClientTable
          data={data}
          view={view}
          onViewChange={onViewChange}
          position={position}
          onOpen={onOpen}
          onData={onData}
          onEdit={(client) => {
            setError("");
            setDraft(structuredClone(client));
          }}
        />
      )}
      {selected && (
        <Tabs.Root value={tab} onValueChange={onTab} className="client-tabs">
          <Tabs.List aria-label="Sezioni cliente" className="client-tab-list">
            <Tabs.Trigger disabled={clientDirty || busy} value="dashboard">
              <LayoutDashboard size={16} aria-hidden="true" />
              Dashboard
            </Tabs.Trigger>
            <Tabs.Trigger disabled={clientDirty || busy} value="programs">
              <CalendarRange size={16} aria-hidden="true" />
              Programmi
            </Tabs.Trigger>
            <Tabs.Trigger disabled={clientDirty || busy} value="measurements">
              <Ruler size={16} aria-hidden="true" />
              Misurazioni
            </Tabs.Trigger>
            <Tabs.Trigger disabled={clientDirty || busy} value="subscription">
              <CreditCard size={16} aria-hidden="true" />
              Abbonamento
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="dashboard">
            <ClientDashboard
              key={selected.id}
              client={selected}
              onData={onData}
              onDirty={onClientDirty}
            />
          </Tabs.Content>
          <Tabs.Content value="subscription">
            <ClientSubscriptions
              key={selected.id}
              data={data}
              clientId={selected.id}
              onData={onData}
              onDirty={onClientDirty}
            />
          </Tabs.Content>
          <Tabs.Content value="programs">{children}</Tabs.Content>
          <Tabs.Content value="measurements">
            <BodyMeasurements
              key={selected.id}
              client={selected}
              onData={onData}
              onDirty={onClientDirty}
            />
          </Tabs.Content>
        </Tabs.Root>
      )}
      {archiveProfile && selected && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              setArchiveProfile(false);
              setError("");
            }
          }}
        >
          <DialogContent
            showCloseButton={!busy}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              profileMenu.current?.focus({ preventScroll: true });
            }}
          >
            <DialogHeader>
              <DialogTitle>Archivia {selected.name}?</DialogTitle>
              <DialogDescription>
                Il cliente rimane consultabile nel filtro Archiviati. Programmi
                e rilevazioni vengono conservati.
              </DialogDescription>
            </DialogHeader>
            {error && <p role="alert">{error}</p>}
            <DialogFooter>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setArchiveProfile(false);
                  setError("");
                }}
              >
                Annulla
              </Button>
              <Button
                disabled={busy}
                onClick={() => void changeProfileArchive()}
              >
                Archivia cliente
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {draft && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              if (confirmArchive) setConfirmArchive(false);
              else {
                setDraft(null);
                setError("");
              }
            }
          }}
        >
          <DialogContent
            className="calculator-dialog"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (selected) {
                profileEdit.current?.focus({ preventScroll: true });
                return;
              }
              const target = Array.from(
                document.querySelectorAll<HTMLButtonElement>(
                  "[data-client-actions]",
                ),
              ).find((button) => button.dataset.clientActions === draft.id);
              (
                target ??
                document.querySelector<HTMLElement>(
                  ".client-market-search input, #first-client",
                )
              )?.focus({ preventScroll: true });
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {confirmArchive
                  ? `Archivia ${draft.name}?`
                  : data.clients?.some((client) => client.id === draft.id)
                    ? "Profilo cliente"
                    : "Nuovo cliente"}
              </DialogTitle>
              <DialogDescription>
                {confirmArchive
                  ? "Il cliente rimane consultabile nel filtro Archiviati. Programmi e rilevazioni vengono conservati."
                  : "Inserisci i dati del cliente. Puoi aggiungere i massimali anche in seguito."}
              </DialogDescription>
            </DialogHeader>
            {confirmArchive ? (
              <>
                {error && <p role="alert">{error}</p>}
                <div className="client-form-actions">
                  <Button
                    autoFocus
                    variant="outline"
                    disabled={busy}
                    onClick={() => setConfirmArchive(false)}
                  >
                    Torna alla modifica
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => void save(draft, true)}
                  >
                    Archivia e salva
                  </Button>
                </div>
              </>
            ) : (
              <form
                className="calculator-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save(draft);
                }}
              >
                <label>
                  Nome
                  <Input
                    required
                    maxLength={150}
                    value={draft.name}
                    onChange={(e) =>
                      setDraft({ ...draft, name: e.target.value })
                    }
                  />
                </label>
                <label>
                  Email (facoltativa)
                  <Input
                    type="email"
                    value={draft.email}
                    onChange={(e) =>
                      setDraft({ ...draft, email: e.target.value })
                    }
                  />
                </label>
                <label className="inline-field">
                  <input
                    type="checkbox"
                    checked={draft.archived}
                    onChange={(e) =>
                      setDraft({ ...draft, archived: e.target.checked })
                    }
                  />
                  Archiviato
                </label>
                <section
                  aria-label="Massimali delle alzate principali"
                  className="fixed-maxima"
                >
                  <p>
                    Riferimenti di calcolo confermati. Gestisci Squat, Panca e
                    Stacco dalla dashboard.
                  </p>
                  {clientLifts.map((lift) => {
                    const max = draft.maxima.find(
                      (m) => m.exercise_id === lift.id,
                    );
                    return (
                      <p key={lift.id}>
                        <strong>{lift.name}</strong>:{" "}
                        {max
                          ? `${max.kg.toLocaleString("it-IT")} kg · ${measurementDate(max.date)} · passo ${max.step} kg`
                          : "Non registrato"}
                      </p>
                    );
                  })}
                  {selected && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={
                        busy ||
                        JSON.stringify(draft) !== JSON.stringify(selected)
                      }
                      onClick={() => {
                        setDraft(null);
                        onTab("dashboard");
                      }}
                    >
                      Vai alle rilevazioni
                    </Button>
                  )}
                </section>
                {draft.maxima.map(
                  (m, i) =>
                    !isClientLift(m.exercise_id) && (
                      <fieldset className="max-record" key={i}>
                        <legend>Massimale {i + 1}</legend>
                        <label>
                          Esercizio
                          <select
                            aria-label="Esercizio"
                            required
                            value={m.exercise_id}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                maxima: draft.maxima.map((x, j) =>
                                  j === i
                                    ? { ...x, exercise_id: e.target.value }
                                    : x,
                                ),
                              })
                            }
                          >
                            <option value="">Scegli esercizio</option>
                            {exercises
                              .filter((ex) => !isClientLift(ex.id))
                              .map((ex) => (
                                <option key={ex.id} value={ex.id}>
                                  {ex.name}
                                </option>
                              ))}
                          </select>
                        </label>
                        {(["kg", "step", "date"] as const).map((key) => (
                          <label key={key}>
                            {key === "kg"
                              ? "1RM (kg)"
                              : key === "step"
                                ? "Passo carico (kg)"
                                : "Data rilevazione"}
                            <Input
                              required
                              type={key === "date" ? "date" : "number"}
                              min={key === "date" ? undefined : "0.001"}
                              step="any"
                              value={m[key]}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  maxima: draft.maxima.map((x, j) =>
                                    j === i
                                      ? {
                                          ...x,
                                          [key]:
                                            key === "date"
                                              ? e.target.value
                                              : Number(e.target.value),
                                        }
                                      : x,
                                  ),
                                })
                              }
                            />
                          </label>
                        ))}
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              maxima: draft.maxima.filter((_, j) => j !== i),
                            })
                          }
                        >
                          Rimuovi massimale {i + 1}
                        </Button>
                      </fieldset>
                    ),
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      maxima: [
                        ...draft.maxima,
                        {
                          exercise_id: "",
                          kg: 100,
                          step: 2.5,
                          date: currentRomeDate(),
                        },
                      ],
                    })
                  }
                >
                  Aggiungi massimale
                </Button>
                {error && <p role="alert">{error}</p>}
                <div className="client-form-actions">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setDraft(null);
                      setError("");
                    }}
                  >
                    Annulla
                  </Button>
                  <Button disabled={busy}>Salva cliente</Button>
                </div>
              </form>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function Today() {
  const today = useSubscriptionToday();
  return (
    <time className="today" dateTime={today}>
      <CalendarDays size={16} aria-hidden="true" />
      <span>
        {new Intl.DateTimeFormat("it-IT", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(today + "T00:00:00Z"))}
      </span>
    </time>
  );
}
