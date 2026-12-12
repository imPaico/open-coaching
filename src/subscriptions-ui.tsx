import { useEffect, useRef, useState } from "react";
import { CreditCard, MoreHorizontal, Plus } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { ClientEmptyState } from "@/components/client-empty-state";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { request } from "./db-client";
import type { Snapshot } from "./model";
import { calendarDate, currentRomeDate } from "./program-calendar";
import {
  euro,
  formatSubscriptionDate as date,
  parseEuro,
  subscriptionEnd,
  subscriptionStatus,
  selectedSubscription,
  type SubscriptionPlan,
  type ClientSubscription,
} from "./subscriptions";
import "./subscriptions.css";

export function useSubscriptionToday() {
  const [today, setToday] = useState(currentRomeDate);
  useEffect(() => {
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      setToday(currentRomeDate());
      // The date in Rome changes on a whole minute, including DST transition days.
      timer = window.setTimeout(update, 60_000 - (Date.now() % 60_000) + 10);
    }
    update();
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return today;
}
function useDraftGuard(dirty: boolean, onDirty: (value: boolean) => void) {
  useEffect(() => {
    onDirty(dirty);
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    if (dirty) window.addEventListener("beforeunload", guard);
    return () => {
      onDirty(false);
      window.removeEventListener("beforeunload", guard);
    };
  }, [dirty, onDirty]);
}
export function SubscriptionLabel({
  period,
  today,
}: {
  period?: ClientSubscription;
  today: string;
}) {
  if (!period) return <span>Nessun abbonamento</span>;
  const state = subscriptionStatus(period, today);
  return (
    <span className={`subscription-status subscription-${state.tone}`}>
      <span>{date(period.endDate)}</span>
      <small>{state.text}</small>
    </span>
  );
}
type Props = {
  data: Snapshot;
  onData: (s: Snapshot) => void;
  onDirty: (dirty: boolean) => void;
};
export function SubscriptionCatalog({ data, onData, onDirty }: Props) {
  const plans = data.subscriptionPlans ?? [];
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<SubscriptionPlan | null>(null);
  const [price, setPrice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const origin = useRef<HTMLElement | null>(null);
  useDraftGuard(!!draft || busy, onDirty);
  const edit = (p: SubscriptionPlan) => {
    origin.current =
      document.getElementById(`plan-action-${p.id}`) ??
      (document.activeElement as HTMLElement);
    setError("");
    setPrice((p.priceCents / 100).toFixed(2));
    setDraft({ ...p });
  };
  const save = async (p: SubscriptionPlan) => {
    setBusy(true);
    setError("");
    try {
      onData(await request("saveSubscriptionPlan", p));
      setDraft(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const create = () =>
    edit({
      id: crypto.randomUUID(),
      name: "",
      durationDays: 30,
      priceCents: 0,
      archived: false,
    });
  return (
    <section className="subscriptions-page">
      <header className="page-heading">
        <div>
          <h1>Abbonamenti</h1>
          <p>I piani di personal training da associare ai clienti.</p>
        </div>
        {plans.length > 0 && (
          <Button onClick={create}>
            <Plus data-icon="inline-start" aria-hidden="true" />
            Nuovo abbonamento
          </Button>
        )}
      </header>
      {error && !draft && <p role="alert">{error}</p>}
      {plans.length === 0 ? (
        <ClientEmptyState
          icon={CreditCard}
          title="Nessun abbonamento"
          description="Crea un piano con durata e prezzo, poi associalo ai tuoi clienti."
        >
          <Button onClick={create}>
            <Plus data-icon="inline-start" aria-hidden="true" />
            Nuovo abbonamento
          </Button>
        </ClientEmptyState>
      ) : (
        <>
          <Input
            className="subscription-search"
            aria-label="Cerca abbonamenti"
            placeholder="Cerca abbonamenti…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Table aria-label="Tipi di abbonamento">
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Durata</TableHead>
                <TableHead>Prezzo</TableHead>
                <TableHead>Stato</TableHead>
                <TableHead>
                  <span className="sr-only">Azioni</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans
                .filter((p) =>
                  p.name
                    .toLocaleLowerCase("it")
                    .includes(search.trim().toLocaleLowerCase("it")),
                )
                .sort((a, b) => a.name.localeCompare(b.name, "it"))
                .map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{p.name}</TableCell>
                    <TableCell>{p.durationDays} giorni</TableCell>
                    <TableCell>{euro(p.priceCents)}</TableCell>
                    <TableCell>
                      {p.archived ? "Archiviato" : "Attivo"}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu.Root>
                        <DropdownMenu.Trigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={busy}
                            id={`plan-action-${p.id}`}
                            aria-label={`Azioni ${p.name}`}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                          <DropdownMenu.Content
                            className="subscription-menu"
                            align="end"
                          >
                            <DropdownMenu.Item onSelect={() => edit(p)}>
                              Modifica
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              onSelect={() =>
                                void save({ ...p, archived: !p.archived })
                              }
                            >
                              {p.archived ? "Riattiva" : "Archivia"}
                            </DropdownMenu.Item>
                          </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Root>
                    </TableCell>
                  </TableRow>
                ))}
              {!plans.some((p) =>
                p.name
                  .toLocaleLowerCase("it")
                  .includes(search.trim().toLocaleLowerCase("it")),
              ) && (
                <TableRow>
                  <TableCell colSpan={5}>Nessun abbonamento trovato.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </>
      )}
      {draft && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setDraft(null);
          }}
        >
          <DialogContent
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              origin.current?.focus();
            }}
            showCloseButton={!busy}
          >
            <DialogHeader>
              <DialogTitle>
                {plans.some((p) => p.id === draft.id)
                  ? "Modifica abbonamento"
                  : "Nuovo abbonamento"}
              </DialogTitle>
              <DialogDescription>
                Le modifiche al piano valgono per le nuove assegnazioni.
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  void save({ ...draft, priceCents: parseEuro(price) });
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              <fieldset disabled={busy} className="subscription-fields">
                <Field>
                  <FieldLabel htmlFor="plan-name">Nome</FieldLabel>
                  <Input
                    id="plan-name"
                    required
                    maxLength={200}
                    value={draft.name}
                    onChange={(e) =>
                      setDraft({ ...draft, name: e.target.value })
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="plan-duration">
                    Durata in giorni
                  </FieldLabel>
                  <Input
                    id="plan-duration"
                    required
                    type="number"
                    min={1}
                    max={3652059}
                    step={1}
                    value={draft.durationDays || ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        durationDays: Number(e.target.value),
                      })
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="plan-price">Prezzo in euro</FieldLabel>
                  <Input
                    id="plan-price"
                    required
                    inputMode="decimal"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </Field>
              </fieldset>
              {error && <p role="alert">{error}</p>}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setDraft(null)}
                >
                  Annulla
                </Button>
                <Button disabled={busy} type="submit">
                  {busy ? "Salvataggio…" : "Salva"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
export function ClientSubscriptions({
  data,
  onData,
  onDirty,
  clientId,
}: Props & { clientId: string }) {
  const today = useSubscriptionToday();
  const periods = (data.clientSubscriptions ?? [])
    .filter((p) => p.clientId === clientId)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const current = periods.find(
    (p) => p.startDate <= today && p.endDate >= today,
  );
  const plans = (data.subscriptionPlans ?? []).filter((p) => !p.archived);
  const [draft, setDraft] = useState<ClientSubscription | null>(null),
    [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ClientSubscription | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  useDraftGuard(!!draft || !!deleting || busy, onDirty);
  function open(period?: ClientSubscription) {
    origin.current = document.activeElement as HTMLElement;
    setError("");
    setEditing(!!period);
    const latest = periods[0];
    let start = today;
    try {
      if (latest && latest.endDate >= today)
        start = calendarDate(latest.endDate, 1);
    } catch {
      /* validation reports unsupported dates when saving */
    }
    const plan = plans.find((p) => p.id === latest?.planId) ?? plans[0];
    const next = period
      ? { ...period }
      : {
          id: crypto.randomUUID(),
          clientId,
          planId: plan?.id ?? "",
          planName: plan?.name ?? "",
          durationDays: plan?.durationDays ?? 30,
          startDate: start,
          endDate: start,
          priceCents: plan?.priceCents ?? 0,
          paid: false,
        };
    if (!period) {
      try {
        next.endDate = subscriptionEnd(start, next.durationDays);
      } catch (e) {
        setError((e as Error).message);
      }
    }
    setPrice((next.priceCents / 100).toFixed(2));
    setDraft(next);
  }
  const restoreFocus = (e: Event) => {
    e.preventDefault();
    if (origin.current?.isConnected) origin.current.focus();
    else document.getElementById("subscription-action")?.focus();
  };
  async function save() {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      onData(
        await request("saveClientSubscription", {
          period: { ...draft, priceCents: parseEuro(price) },
          editing,
        }),
      );
      setDraft(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function changeStart(startDate: string) {
    if (!draft) return;
    let endDate = draft.endDate;
    if (!editing) {
      try {
        endDate = subscriptionEnd(startDate, draft.durationDays);
      } catch {
        /* retain the draft until the date is complete */
      }
    }
    setDraft({ ...draft, startDate, endDate });
  }
  const actions = (p: ClientSubscription) => (
    <div className="subscription-actions">
      <Button variant="outline" onClick={() => open(p)}>
        Modifica
        <span className="sr-only">
          {" "}
          {p.planName} del {date(p.startDate)}
        </span>
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          origin.current = document.activeElement as HTMLElement;
          setError("");
          setDeleting(p);
        }}
      >
        Elimina
        <span className="sr-only">
          {" "}
          {p.planName} del {date(p.startDate)}
        </span>
      </Button>
    </div>
  );
  const history = (items: ClientSubscription[], title: string) =>
    items.length > 0 && (
      <section>
        <h3>{title}</h3>
        <Table aria-label={title}>
          <TableHeader>
            <TableRow>
              <TableHead>Piano</TableHead>
              <TableHead>Periodo</TableHead>
              <TableHead>Prezzo</TableHead>
              <TableHead>Pagamento</TableHead>
              <TableHead>
                <span className="sr-only">Azioni</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((p) => (
              <TableRow key={p.id}>
                <TableCell>{p.planName}</TableCell>
                <TableCell>
                  {date(p.startDate)} – {date(p.endDate)}
                </TableCell>
                <TableCell>{euro(p.priceCents)}</TableCell>
                <TableCell>{p.paid ? "Pagato" : "Da pagare"}</TableCell>
                <TableCell>{actions(p)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    );
  return (
    <section className="subscriptions-page" aria-label="Abbonamento cliente">
      {periods.length === 0 ? (
        <ClientEmptyState
          icon={CreditCard}
          title="Nessun abbonamento"
          description={
            plans.length
              ? "Associa un piano e scegli la data di partenza."
              : "Crea prima un piano nella sezione Abbonamenti."
          }
        >
          <Button
            id="subscription-action"
            disabled={!plans.length}
            onClick={() => open()}
          >
            Associa abbonamento
          </Button>
        </ClientEmptyState>
      ) : (
        <>
          <header className="subscription-heading">
            <h2>Abbonamento</h2>
            <Button
              id="subscription-action"
              disabled={!plans.length}
              onClick={() => open()}
            >
              Rinnova
            </Button>
          </header>
          {current ? (
            <div className="subscription-summary">
              <div>
                <h3>{current.planName}</h3>
                <SubscriptionLabel period={current} today={today} />
              </div>
              <dl>
                <div>
                  <dt>Partenza</dt>
                  <dd>{date(current.startDate)}</dd>
                </div>
                <div>
                  <dt>Prezzo concordato</dt>
                  <dd>{euro(current.priceCents)}</dd>
                </div>
                <div>
                  <dt>Pagamento</dt>
                  <dd>{current.paid ? "Pagato" : "Da pagare"}</dd>
                </div>
              </dl>
              {actions(current)}
            </div>
          ) : (
            <p>
              Nessun abbonamento attivo oggi.{" "}
              {selectedSubscription(periods, clientId, today) &&
                subscriptionStatus(
                  selectedSubscription(periods, clientId, today)!,
                  today,
                ).text}
              .
            </p>
          )}
          {!plans.length && (
            <p>
              Per rinnovare, crea o riattiva un piano nella sezione Abbonamenti.
            </p>
          )}
          {history(
            periods.filter((p) => p.startDate > today).reverse(),
            "Abbonamenti programmati",
          )}
          {history(
            periods.filter((p) => p.endDate < today),
            "Storico abbonamenti",
          )}
        </>
      )}
      {draft && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setDraft(null);
          }}
        >
          <DialogContent
            className="subscription-dialog"
            showCloseButton={!busy}
            onCloseAutoFocus={restoreFocus}
          >
            <DialogHeader>
              <DialogTitle>
                {editing
                  ? "Modifica abbonamento cliente"
                  : "Associa abbonamento"}
              </DialogTitle>
              <DialogDescription>
                {editing
                  ? "Puoi prorogare la scadenza senza cambiare il piano o il prezzo."
                  : "Scegli un piano e personalizza il periodo e il prezzo."}
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <fieldset disabled={busy} className="subscription-fields">
                <Field>
                  <FieldLabel htmlFor="subscription-plan">Piano</FieldLabel>
                  {editing ? (
                    <p>
                      {draft.planName} · {draft.durationDays} giorni
                    </p>
                  ) : (
                    <Select
                      value={draft.planId}
                      onValueChange={(id) => {
                        const p = plans.find((p) => p.id === id)!;
                        let endDate = draft.endDate;
                        try {
                          endDate = subscriptionEnd(
                            draft.startDate,
                            p.durationDays,
                          );
                        } catch {}
                        setDraft({
                          ...draft,
                          planId: p.id,
                          planName: p.name,
                          durationDays: p.durationDays,
                          priceCents: p.priceCents,
                          endDate,
                        });
                        setPrice((p.priceCents / 100).toFixed(2));
                      }}
                    >
                      <SelectTrigger id="subscription-plan">
                        <SelectValue placeholder="Scegli un piano" />
                      </SelectTrigger>
                      <SelectContent container={document.body}>
                        {plans.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name} · {p.durationDays} giorni ·{" "}
                            {euro(p.priceCents)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </Field>
                <div className="subscription-date-fields">
                  <Field>
                    <FieldLabel htmlFor="subscription-start">
                      Data di partenza
                    </FieldLabel>
                    <Input
                      id="subscription-start"
                      required
                      type="date"
                      min="0001-01-01"
                      max="9999-12-31"
                      value={draft.startDate}
                      onChange={(e) => changeStart(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="subscription-end">
                      Data di scadenza
                    </FieldLabel>
                    <Input
                      id="subscription-end"
                      required
                      type="date"
                      min={draft.startDate || "0001-01-01"}
                      max="9999-12-31"
                      value={draft.endDate}
                      onChange={(e) =>
                        setDraft({ ...draft, endDate: e.target.value })
                      }
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel htmlFor="subscription-price">
                    Prezzo concordato in euro
                  </FieldLabel>
                  <Input
                    id="subscription-price"
                    required
                    inputMode="decimal"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="subscription-paid">Pagamento</FieldLabel>
                  <Select
                    value={draft.paid ? "paid" : "unpaid"}
                    onValueChange={(v) =>
                      setDraft({ ...draft, paid: v === "paid" })
                    }
                  >
                    <SelectTrigger id="subscription-paid">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent container={document.body}>
                      <SelectItem value="unpaid">Da pagare</SelectItem>
                      <SelectItem value="paid">Pagato</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </fieldset>
              {error && <p role="alert">{error}</p>}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setDraft(null)}
                >
                  Annulla
                </Button>
                <Button type="submit" disabled={busy || !draft.planId}>
                  {busy ? "Salvataggio…" : "Salva"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {deleting && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setDeleting(null);
          }}
        >
          <DialogContent
            showCloseButton={!busy}
            onCloseAutoFocus={restoreFocus}
          >
            <DialogHeader>
              <DialogTitle>Elimina abbonamento?</DialogTitle>
              <DialogDescription>
                {deleting.planName}: {date(deleting.startDate)} –{" "}
                {date(deleting.endDate)}. Il periodo verrà rimosso dallo
                storico.
              </DialogDescription>
            </DialogHeader>
            {error && <p role="alert">{error}</p>}
            <DialogFooter>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setDeleting(null)}
              >
                Annulla
              </Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError("");
                  try {
                    onData(
                      await request("deleteClientSubscription", {
                        id: deleting.id,
                        clientId,
                      }),
                    );
                    setDeleting(null);
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Elimina
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
