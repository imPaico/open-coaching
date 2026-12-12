import { SubscriptionLabel, useSubscriptionToday } from "./subscriptions-ui";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { DropdownMenu } from "radix-ui";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  CalendarClock,
  ClipboardList,
  UsersRound,
  MoreHorizontal,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { clientInitials } from "./client-profile-header";
import { clientLifts } from "./client-history";
import { RmChart, measurementDate } from "./client-dashboard";
import {
  buildClientRows,
  clientOverview,
  filterClientRows,
  type ClientTableView,
  type ClientTablePosition,
  type ClientSort,
  type ClientLiftSummary,
} from "./client-table-view";
import { request } from "./db-client";
import type { Client } from "./intensity";
import type { Snapshot } from "./model";

const kilograms = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 3 });
const kg = (n: number) => `${kilograms.format(n)} kg`;
const date = (value: string | null) => (value ? measurementDate(value) : "—");
function LiftValue({
  summary,
  label,
}: {
  summary: ClientLiftSummary;
  label: string;
}) {
  const { latest, previous, delta } = summary;
  if (!latest) return <span aria-label={`${label}: non registrato`}>—</span>;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className="client-lift-value"
          aria-label={`Dettagli ${label}: ${kg(latest.kg)}`}
        >
          <span>{kg(latest.kg)}</span>
          {delta !== null && (
            <span
              className={`client-delta ${delta < 0 ? "client-delta-down" : delta === 0 ? "client-delta-flat" : ""}`}
            >
              {delta > 0 ? "↗ +" : delta < 0 ? "↘ −" : ""}
              {kg(Math.abs(delta))}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="client-value-detail"
        aria-label={`Confronto ${label}`}
      >
        <strong>{label} · 1RM rilevato</strong>
        <p>
          Ultimo: {kg(latest.kg)} · {date(latest.date)}
        </p>
        <p>
          {previous
            ? `Precedente: ${kg(previous.kg)} · ${date(previous.date)}`
            : "Una sola rilevazione disponibile."}
        </p>
      </PopoverContent>
    </Popover>
  );
}
export function ClientTable({
  data,
  view,
  onViewChange,
  position,
  onOpen,
  onEdit,
  onData,
}: {
  data: Snapshot;
  view: ClientTableView;
  onViewChange: Dispatch<SetStateAction<ClientTableView>>;
  position: RefObject<ClientTablePosition>;
  onOpen: (id: string) => void;
  onEdit: (client: Client) => void;
  onData: (data: Snapshot) => void;
}) {
  const today = useSubscriptionToday();
  const allRows = useMemo(
    () =>
      buildClientRows(
        data.clients ?? [],
        data.programs,
        data.clientSubscriptions,
        today,
      ),
    [data.clients, data.programs, data.clientSubscriptions, today],
  );
  const totals = useMemo(
    () => clientOverview(allRows, today),
    [allRows, today],
  );
  const { status, search: query, sort: order, direction } = view;
  const rows = useMemo(
    () =>
      filterClientRows(allRows, {
        status,
        search: query,
        sort: order,
        direction,
      }),
    [allRows, status, query, order, direction],
  );
  const pages = Math.max(1, Math.ceil(rows.length / view.pageSize));
  const page = Math.min(view.page, pages - 1);
  const visible = rows.slice(page * view.pageSize, (page + 1) * view.pageSize);
  const lift = clientLifts.find((l) => l.id === view.lift) ?? clientLifts[0];
  const scroll = useRef<HTMLDivElement>(null),
    search = useRef<HTMLInputElement>(null);
  const [archive, setArchive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const archiveClient = data.clients?.find((c) => c.id === archive);
  useEffect(() => {
    if (view.page !== page) onViewChange((v) => ({ ...v, page }));
  }, [page, view.page, onViewChange]);
  useLayoutEffect(() => {
    const saved = { ...position.current };
    const frame = requestAnimationFrame(() => {
      if (saved.clientId) {
        const target = Array.from(
          scroll.current?.querySelectorAll<HTMLButtonElement>(
            "[data-client-open]",
          ) ?? [],
        ).find((button) => button.dataset.clientOpen === saved.clientId);
        (target ?? search.current)?.focus({ preventScroll: true });
      }
      if (scroll.current) scroll.current.scrollLeft = saved.left;
      window.scrollTo({ top: saved.top, behavior: "instant" });
    });
    const remember = () => {
      position.current.top = window.scrollY;
    };
    window.addEventListener("scroll", remember);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", remember);
    };
  }, [position]);
  function update(change: Partial<ClientTableView>) {
    onViewChange((v) => ({ ...v, ...change, page: 0 }));
    position.current.clientId = null;
  }
  function sort(key: ClientSort) {
    update({
      sort: key,
      direction: view.sort === key && view.direction === "asc" ? "desc" : "asc",
    });
  }
  function header(label: string, key: ClientSort) {
    const Icon =
      view.sort !== key
        ? ArrowUpDown
        : view.direction === "asc"
          ? ArrowUp
          : ArrowDown;
    return (
      <TableHead
        scope="col"
        aria-sort={
          view.sort === key
            ? view.direction === "asc"
              ? "ascending"
              : "descending"
            : undefined
        }
      >
        <Button
          variant="ghost"
          onClick={() => sort(key)}
          aria-label={`Ordina per ${label}`}
        >
          {label}
          <Icon size={14} aria-hidden="true" />
        </Button>
      </TableHead>
    );
  }
  async function changeArchive(client: Client) {
    setBusy(true);
    setError("");
    try {
      onData(
        await request("saveClient", { ...client, archived: !client.archived }),
      );
      setArchive(null);
      requestAnimationFrame(() =>
        search.current?.focus({ preventScroll: true }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="client-market" aria-label="Elenco clienti">
      <dl className="client-overview" aria-label="Riepilogo clienti">
        <div>
          <dt>
            <UsersRound aria-hidden="true" />
            Clienti attivi
          </dt>
          <dd>
            <strong>{totals.active}</strong>
            <span>
              {totals.archived}{" "}
              {totals.archived === 1 ? "archiviato" : "archiviati"}
            </span>
          </dd>
        </div>
        <div>
          <dt>
            <ClipboardList aria-hidden="true" />
            Programmi
          </dt>
          <dd>
            <strong>{totals.programs}</strong>
            <span>dei clienti attivi</span>
          </dd>
        </div>
        <div data-urgent={totals.expiring > 0}>
          <dt>
            <CalendarClock aria-hidden="true" />
            Abbonamenti in scadenza
          </dt>
          <dd>
            <strong>{totals.expiring}</strong>
            <span>entro 7 giorni</span>
          </dd>
        </div>
      </dl>
      <div className="client-market-toolbar">
        <label className="client-market-search">
          <span className="sr-only">Cerca cliente</span>
          <Search aria-hidden="true" size={17} />
          <Input
            ref={search}
            value={view.search}
            placeholder="Cerca per nome o email"
            onChange={(e) => update({ search: e.target.value })}
          />
        </label>
        <div className="client-market-filters">
          <label>
            Stato
            <Select
              value={view.status}
              onValueChange={(value) =>
                update({ status: value as ClientTableView["status"] })
              }
            >
              <SelectTrigger aria-label="Stato clienti">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Attivi</SelectItem>
                <SelectItem value="archived">Archiviati</SelectItem>
                <SelectItem value="all">Tutti</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label>
            Andamento
            <Select
              value={view.lift}
              onValueChange={(value) =>
                onViewChange((v) => ({ ...v, lift: value }))
              }
            >
              <SelectTrigger aria-label="Alzata del grafico">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {clientLifts.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        </div>
      </div>
      {error && !archiveClient && <p role="alert">{error}</p>}
      <Table
        className="client-market-table"
        aria-label="Lista clienti"
        containerProps={{
          ref: scroll,
          className: "client-market-scroll",
          onScroll: (e) => {
            position.current.left = e.currentTarget.scrollLeft;
          },
        }}
      >
        <TableHeader>
          <TableRow>
            {header("Cliente", "name")}
            {header("Squat", "squat")}
            {header("Panca", "bench")}
            {header("Stacco", "deadlift")}
            <TableHead scope="col">Andamento · {lift.name}</TableHead>
            {header("Rilevazioni", "rmDate")}
            {header("Programmi", "programs")}
            {header("Abbonamento", "subscription")}
            <TableHead scope="col">
              <span className="sr-only">Azioni</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((row) => (
            <TableRow key={row.client.id}>
              <TableCell>
                <div className="client-identity">
                  <span
                    className="client-initials"
                    data-tone={row.client.id.codePointAt(0)! % 4}
                    aria-hidden="true"
                  >
                    {clientInitials(row.client.name)}
                  </span>
                  <div>
                    <Button
                      variant="ghost"
                      className="client-market-name"
                      data-client-open={row.client.id}
                      aria-label={row.client.name}
                      onClick={() => {
                        position.current = {
                          top: window.scrollY,
                          left: scroll.current?.scrollLeft ?? 0,
                          clientId: row.client.id,
                        };
                        onOpen(row.client.id);
                      }}
                    >
                      {row.client.name}
                    </Button>
                    <span className="client-market-email">
                      {row.client.email || "Email non inserita"}
                    </span>
                    {row.client.archived && (
                      <span className="client-market-archived">Archiviato</span>
                    )}
                  </div>
                </div>
              </TableCell>
              {row.lifts.map((summary, i) => (
                <TableCell key={clientLifts[i].id}>
                  <LiftValue summary={summary} label={clientLifts[i].name} />
                </TableCell>
              ))}
              <TableCell>
                <div className="client-market-chart">
                  {row.lifts[clientLifts.indexOf(lift)].latest ? (
                    <RmChart
                      lift={lift}
                      entries={row.client.history ?? []}
                      compact
                    />
                  ) : (
                    <span aria-label={`${lift.name}: nessun 1RM rilevato`}>
                      —
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell className="client-market-dates">
                <span>
                  <span>RM</span> {date(row.rmDate)}
                </span>
                <span>
                  <span>Corpo</span> {date(row.bodyDate)}
                </span>
              </TableCell>
              <TableCell>{row.programs}</TableCell>
              <TableCell>
                <SubscriptionLabel period={row.subscription} today={today} />
              </TableCell>
              <TableCell>
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <Button
                      disabled={busy}
                      size="icon"
                      variant="ghost"
                      aria-label={`Azioni ${row.client.name}`}
                      data-client-actions={row.client.id}
                    >
                      <MoreHorizontal aria-hidden="true" />
                    </Button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className="client-market-menu"
                      align="end"
                      sideOffset={4}
                    >
                      <DropdownMenu.Item
                        onSelect={() => {
                          setError("");
                          onEdit(row.client);
                        }}
                      >
                        Modifica cliente
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        onSelect={() => {
                          setError("");
                          if (row.client.archived)
                            void changeArchive(row.client);
                          else setArchive(row.client.id);
                        }}
                      >
                        {row.client.archived
                          ? "Riattiva cliente"
                          : "Archivia cliente"}
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!rows.length && (
        <p className="client-market-empty" role="status">
          {!data.clients?.length
            ? "Aggiungi il primo cliente per creare un programma."
            : view.search.trim()
              ? "Nessun cliente corrisponde alla ricerca con i filtri selezionati."
              : view.status === "archived"
                ? "Nessun cliente archiviato."
                : "Nessun cliente attivo."}
        </p>
      )}
      <footer className="client-market-footer">
        <p role="status">
          {rows.length
            ? `${page * view.pageSize + 1}–${Math.min((page + 1) * view.pageSize, rows.length)} di ${rows.length}`
            : "0 clienti"}
        </p>
        <div>
          <span className="client-market-footnote">
            1RM reali · variazione dal test precedente
          </span>
          <Select
            value={String(view.pageSize)}
            onValueChange={(value) => update({ pageSize: Number(value) })}
          >
            <SelectTrigger aria-label="Righe per pagina">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[25, 50, 100].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon"
            aria-label="Pagina precedente"
            disabled={!page}
            onClick={() => onViewChange((v) => ({ ...v, page: page - 1 }))}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label="Pagina successiva"
            disabled={page + 1 >= pages}
            onClick={() => onViewChange((v) => ({ ...v, page: page + 1 }))}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      </footer>
      <p className="sr-only">
        La colonna Rilevazioni è ordinabile per la data dell’ultimo test RM.
      </p>
      {archiveClient && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              setArchive(null);
              setError("");
            }
          }}
        >
          <DialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const target = Array.from(
                scroll.current?.querySelectorAll<HTMLButtonElement>(
                  "[data-client-actions]",
                ) ?? [],
              ).find(
                (button) => button.dataset.clientActions === archiveClient.id,
              );
              (target ?? search.current)?.focus({ preventScroll: true });
            }}
          >
            <DialogHeader>
              <DialogTitle>Archivia {archiveClient.name}?</DialogTitle>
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
                  setArchive(null);
                  setError("");
                }}
              >
                Annulla
              </Button>
              <Button
                disabled={busy}
                onClick={() => void changeArchive(archiveClient)}
              >
                Archivia cliente
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
