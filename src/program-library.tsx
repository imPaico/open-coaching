import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  programAccess,
  subscribeWorkspace,
  sheetUrl,
} from "./google-workspace";
import { directory, type Directory } from "./google-program-drive";
import {
  Folder as FolderIcon,
  FileSpreadsheet,
  Plus,
  ChevronRight,
  Search,
  ArrowUpRight,
  RefreshCw,
  Sheet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ClientEmptyState } from "@/components/client-empty-state";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import type { Folder, Program, Snapshot } from "./model";
import { newProgram, copyProgram, descendants } from "./programs";
import { request } from "./db-client";
import { Actions, Action, ConfirmDelete } from "./program-ui";

const GoogleProgramDialog = lazy(() => import("./google-program-dialog"));

type Item =
  { kind: "folder"; value: Folder } | { kind: "program"; value: Program };
type Edit = {
  action: "createFolder" | "createProgram" | "rename" | "move";
  item?: Item;
};
export function ProgramLibrary({
  data: allData,
  clientId,
  onData,
  onOpen,
  folderId,
  onFolder,
}: {
  data: Snapshot;
  clientId: string;
  onData: (data: Snapshot) => void;
  onOpen: (program: Program) => void;
  folderId: string | null;
  onFolder: (id: string | null) => void;
}) {
  const data = useMemo(() => {
    const folders = allData.folders.filter((f) => f.client_id === clientId);
    return {
      folders,
      foldersById: new Map(folders.map((f) => [f.id, f])),
      programs: allData.programs.filter((p) => p.client_id === clientId),
    };
  }, [allData.folders, allData.programs, clientId]);
  const [search, setSearch] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Edit | null>(null),
    [deleting, setDeleting] = useState<Item | null>(null);
  const [refreshing, setRefreshing] = useState<Program | null>(null);
  const [exporting, setExporting] = useState<Program | null>(null);
  const account = useSyncExternalStore(subscribeWorkspace, programAccess);
  const [drive, setDrive] = useState<{
    account: string;
    client: string;
    dir: Directory;
  }>();
  const [revision, setRevision] = useState(0);
  const client = allData.clients?.find((c) => c.id === clientId);
  const active =
    drive && drive.account === account && drive.client === clientId
      ? drive.dir
      : undefined;
  const hasPrograms = data.programs.length > 0;
  useEffect(() => {
    let current = true;
    if (!account || !hasPrograms) {
      setDrive(undefined);
      return;
    }
    directory(account, clientId)
      .then((dir) => {
        if (current) setDrive({ account, client: clientId, dir });
      })
      .catch(() => {
        // The dialog repeats discovery and offers recovery before any write.
        if (current) setDrive(undefined);
      });
    return () => {
      current = false;
    };
  }, [account, clientId, hasPrograms, revision]);
  const [notice, setNotice] = useState("");
  const refreshCancel = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState(""),
    [destination, setDestination] = useState(""),
    [newOpen, setNewOpen] = useState(false);
  const editTrigger = useRef<HTMLElement | null>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const emptyLibrary = data.programs.length === 0 && data.folders.length === 0;
  const searching = !emptyLibrary && search.length > 0;
  const currentFolder = folderId ? data.foldersById.get(folderId) : undefined;
  const currentId = currentFolder?.id ?? null;
  const path: Folder[] = [];
  let ancestor = currentFolder;
  while (ancestor) {
    path.unshift(ancestor);
    ancestor = ancestor.parent_id
      ? data.foldersById.get(ancestor.parent_id)
      : undefined;
  }
  const items = useMemo(() => {
    const query = search.toLocaleLowerCase("it");
    return [
      ...data.folders
        .filter((f) => f.parent_id === currentId)
        .map((value) => ({ kind: "folder" as const, value })),
      ...data.programs
        .filter((p) => p.folder_id === currentId)
        .map((value) => ({ kind: "program" as const, value })),
    ]
      .filter((item) => item.value.name.toLocaleLowerCase("it").includes(query))
      .sort((a, b) =>
        a.kind === b.kind
          ? a.value.name.localeCompare(b.value.name, "it", { numeric: true })
          : a.kind === "folder"
            ? -1
            : 1,
      );
  }, [data, currentId, search]);
  const openEdit = (value: Edit) => {
    editTrigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setEdit(value);
    setError("");
    setName(value.item?.value.name ?? "");
    setDestination(
      value.item
        ? ((value.item.kind === "folder"
            ? value.item.value.parent_id
            : value.item.value.folder_id) ?? "")
        : (currentId ?? ""),
    );
    setNewOpen(false);
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operazione non riuscita.");
    } finally {
      setBusy(false);
    }
  };
  const refresh = async () => onData(await request("snapshot", undefined));
  async function submit() {
    if (!edit) return;
    await run(async () => {
      if (edit.action === "createFolder")
        onData(
          await request("saveFolder", {
            id: crypto.randomUUID(),
            client_id: clientId,
            name,
            parent_id: currentId,
            updated_at: new Date().toISOString(),
          }),
        );
      else if (edit.action === "createProgram") {
        const program = await request(
          "saveProgram",
          newProgram(name.trim(), currentId, clientId),
        );
        await refresh();
        setEdit(null);
        onOpen(program);
        return;
      } else if (edit.item?.kind === "folder")
        onData(
          await request("saveFolder", {
            ...edit.item.value,
            name: edit.action === "rename" ? name : edit.item.value.name,
            parent_id:
              edit.action === "move"
                ? destination || null
                : edit.item.value.parent_id,
          }),
        );
      else if (edit.item?.kind === "program") {
        await request("saveProgram", {
          ...edit.item.value,
          name: edit.action === "rename" ? name : edit.item.value.name,
          folder_id:
            edit.action === "move"
              ? destination || null
              : edit.item.value.folder_id,
        });
        await refresh();
      }
      setEdit(null);
    });
  }
  const excluded =
    edit?.item?.kind === "folder"
      ? descendants(data.folders, edit.item.value.id)
      : new Set<string>();
  function folderPath(folder: Folder) {
    const names = [folder.name];
    let parent = folder.parent_id;
    while (parent) {
      const f = data.foldersById.get(parent);
      if (!f) break;
      names.unshift(f.name);
      parent = f.parent_id;
    }
    return names.join(" / ");
  }
  const deletedIds =
    deleting?.kind === "folder"
      ? descendants(data.folders, deleting.value.id)
      : new Set<string>();
  return (
    <>
      <h2 className="sr-only">Programmi</h2>
      {!emptyLibrary && (
        <header className="body-page-heading">
          <Popover open={newOpen} onOpenChange={setNewOpen}>
            <PopoverTrigger asChild>
              <Button ref={newButton} disabled={busy}>
                <Plus data-icon="inline-start" />
                Nuovo
              </Button>
            </PopoverTrigger>
            <PopoverContent className="program-actions">
              <Button
                variant="ghost"
                onClick={() => openEdit({ action: "createFolder" })}
              >
                <FolderIcon data-icon="inline-start" />
                Cartella
              </Button>
              <Button
                variant="ghost"
                onClick={() => openEdit({ action: "createProgram" })}
              >
                <FileSpreadsheet data-icon="inline-start" />
                Programma
              </Button>
            </PopoverContent>
          </Popover>
        </header>
      )}
      {notice && (
        <p role="status" className="[overflow-wrap:anywhere]">
          {notice}
        </p>
      )}
      {error && !edit && !deleting && !refreshing && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {!emptyLibrary && (
        <>
          <nav className="program-breadcrumb" aria-label="Percorso cartelle">
            <Button
              variant="ghost"
              onClick={() => {
                onFolder(null);
                setSearch("");
              }}
            >
              Tutti i programmi
            </Button>
            {path.map((folder) => (
              <span key={folder.id}>
                <ChevronRight aria-hidden="true" />
                <Button
                  variant="ghost"
                  aria-current={folder.id === currentId ? "page" : undefined}
                  onClick={() => {
                    onFolder(folder.id);
                    setSearch("");
                  }}
                >
                  {folder.name}
                </Button>
              </span>
            ))}
          </nav>
          <div className="library-toolbar">
            <Field className="catalog-search">
              <FieldLabel htmlFor="program-search" className="sr-only">
                Cerca nella cartella
              </FieldLabel>
              <div className="catalog-search-input">
                <Search aria-hidden="true" />
                <Input
                  id="program-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cerca cartelle e programmi…"
                />
              </div>
            </Field>
            <span className="muted">{items.length} elementi</span>
          </div>
        </>
      )}
      {items.length ? (
        <Table
          className="data-table library-table"
          containerProps={{
            className: "data-table-frame",
            tabIndex: 0,
            role: "region",
            "aria-label": "Cartelle e programmi",
          }}
        >
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Ultima modifica</TableHead>
              <TableHead>Google Fogli</TableHead>
              <TableHead>
                <span className="sr-only">Azioni</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow
                key={`${item.kind}:${item.value.id}`}
                data-program-id={
                  item.kind === "program" ? item.value.id : undefined
                }
              >
                <TableCell>
                  <Button
                    variant="ghost"
                    className="library-name"
                    disabled={busy}
                    onClick={() => {
                      if (item.kind === "folder") {
                        onFolder(item.value.id);
                        setSearch("");
                      } else
                        void run(async () =>
                          onOpen(
                            await request("getProgram", {
                              id: item.value.id,
                              clientId,
                            }),
                          ),
                        );
                    }}
                  >
                    {item.kind === "folder" ? (
                      <FolderIcon data-icon="inline-start" />
                    ) : (
                      <FileSpreadsheet data-icon="inline-start" />
                    )}
                    <span>{item.value.name}</span>
                  </Button>
                </TableCell>
                <TableCell>
                  {item.kind === "folder" ? "Cartella" : "Programma"}
                </TableCell>
                <TableCell>
                  {new Intl.DateTimeFormat("it", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(item.value.updated_at))}
                </TableCell>
                <TableCell>
                  {item.kind === "program" && client && (
                    <div className="library-google">
                      {active?.programs.get(item.value.id) && (
                        <Button asChild size="sm" variant="secondary">
                          <a
                            href={sheetUrl(
                              active.programs.get(item.value.id)!.id,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Apri <ArrowUpRight aria-hidden="true" />
                          </a>
                        </Button>
                      )}
                      <Button
                        variant={
                          active?.programs.has(item.value.id)
                            ? "outline"
                            : "secondary"
                        }
                        size="sm"
                        disabled={busy}
                        data-google-action=""
                        onClick={() => setExporting(item.value)}
                      >
                        {active?.programs.has(item.value.id) ? (
                          <>
                            <RefreshCw aria-hidden="true" />
                            Aggiorna
                          </>
                        ) : (
                          <>
                            <Sheet aria-hidden="true" />
                            Genera foglio
                            <Plus className="ml-auto" aria-hidden="true" />
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <Actions
                    label={`Azioni ${item.value.name}`}
                    onCloseAutoFocus={(event) => {
                      if (refreshing?.id === item.value.id)
                        event.preventDefault();
                    }}
                  >
                    <Action
                      disabled={busy}
                      onClick={() => openEdit({ action: "rename", item })}
                    >
                      Rinomina
                    </Action>
                    <Action
                      disabled={busy}
                      onClick={() => openEdit({ action: "move", item })}
                    >
                      Sposta
                    </Action>
                    {item.kind === "program" && (
                      <Action
                        disabled={busy}
                        onClick={() => {
                          setError("");
                          setNotice("");
                          requestAnimationFrame(() =>
                            setRefreshing(item.value),
                          );
                        }}
                      >
                        Aggiorna dati di calcolo
                      </Action>
                    )}
                    {item.kind === "program" && (
                      <Action
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await request(
                              "saveProgram",
                              copyProgram(item.value),
                            );
                            await refresh();
                          })
                        }
                      >
                        Duplica
                      </Action>
                    )}
                    <Action
                      disabled={busy}
                      onClick={() => {
                        setError("");
                        setDeleting(item);
                      }}
                    >
                      Elimina
                    </Action>
                  </Actions>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <ClientEmptyState
          icon={
            searching ? Search : currentFolder ? FolderIcon : FileSpreadsheet
          }
          title={
            searching
              ? "Nessun risultato"
              : currentFolder
                ? "Questa cartella è vuota"
                : "Crea il primo programma"
          }
          description={
            searching
              ? "Prova un altro nome."
              : currentFolder
                ? "Crea un programma in questa cartella per organizzare il lavoro del cliente."
                : "Organizza settimane, sessioni ed esercizi per questo cliente."
          }
        >
          {!searching && (
            <Button
              disabled={busy}
              onClick={() => openEdit({ action: "createProgram" })}
            >
              <Plus data-icon="inline-start" />
              Crea programma
            </Button>
          )}
          {emptyLibrary && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => openEdit({ action: "createFolder" })}
            >
              Crea cartella
            </Button>
          )}
        </ClientEmptyState>
      )}
      {exporting && client && (
        <Suspense fallback={<p role="status">Apertura anteprime…</p>}>
          <GoogleProgramDialog
            client={client}
            program={exporting}
            existing={active?.programs.get(exporting.id)?.id}
            onClose={() => {
              setExporting(null);
              setRevision((n) => n + 1);
            }}
            onRestoreFocus={() => {
              document
                .querySelector<HTMLButtonElement>(
                  `[data-program-id="${CSS.escape(exporting.id)}"] [data-google-action]`,
                )
                ?.focus({ preventScroll: true });
            }}
          />
        </Suspense>
      )}
      {refreshing && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              setRefreshing(null);
              setError("");
            }
          }}
        >
          <DialogContent
            showCloseButton={!busy}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              refreshCancel.current?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              (
                document.querySelector<HTMLButtonElement>(
                  `[data-program-id="${CSS.escape(refreshing.id)}"] button[aria-haspopup="dialog"]`,
                ) ?? document.querySelector<HTMLInputElement>("#program-search")
              )?.focus({ preventScroll: true });
            }}
          >
            <DialogHeader className="pr-6">
              <DialogTitle>Aggiorna dati di calcolo</DialogTitle>
              <DialogDescription className="[overflow-wrap:anywhere]">
                Il programma “{refreshing.name}” userà i massimali del cliente,
                le associazioni degli esercizi e le regole attuali. Gli altri
                programmi e i file già scaricati non cambiano.
              </DialogDescription>
            </DialogHeader>
            {error && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                ref={refreshCancel}
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setRefreshing(null);
                  setError("");
                }}
              >
                Annulla
              </Button>
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    onData(
                      await request("refreshClientPrograms", {
                        clientId,
                        programIds: [refreshing.id],
                      }),
                    );
                    setNotice(
                      `Dati di calcolo aggiornati per “${refreshing.name}”.`,
                    );
                    setRefreshing(null);
                  })
                }
              >
                {busy ? "Aggiornamento…" : "Aggiorna programma"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {edit && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setEdit(null);
          }}
        >
          <DialogContent
            showCloseButton={!busy}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              (editTrigger.current?.isConnected
                ? editTrigger.current
                : newButton.current
              )?.focus();
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <DialogHeader>
                <DialogTitle>
                  {edit.action === "createFolder"
                    ? "Nuova cartella"
                    : edit.action === "createProgram"
                      ? "Nuovo programma"
                      : edit.action === "move"
                        ? "Sposta elemento"
                        : "Rinomina elemento"}
                </DialogTitle>
                <DialogDescription>
                  {edit.action === "move"
                    ? "Scegli la cartella di destinazione."
                    : "Scegli un nome per ritrovarlo nella libreria."}
                </DialogDescription>
              </DialogHeader>
              <FieldGroup className="program-dialog-fields">
                <Field>
                  <FieldLabel htmlFor="library-name">
                    {edit.action === "move"
                      ? "Cartella di destinazione"
                      : "Nome"}
                  </FieldLabel>
                  {edit.action === "move" ? (
                    <select
                      id="library-name"
                      value={destination}
                      disabled={busy}
                      onChange={(e) => setDestination(e.target.value)}
                    >
                      <option value="">Tutti i programmi</option>
                      {data.folders
                        .filter((f) => !excluded.has(f.id))
                        .map((f) => ({ id: f.id, label: folderPath(f) }))
                        .sort((a, b) => a.label.localeCompare(b.label))
                        .map(({ id, label }) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <Input
                      id="library-name"
                      autoFocus
                      required
                      maxLength={150}
                      value={name}
                      disabled={busy}
                      onChange={(e) => setName(e.target.value)}
                    />
                  )}
                </Field>
              </FieldGroup>
              {error && (
                <Alert variant="destructive" role="alert">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setEdit(null)}
                >
                  Annulla
                </Button>
                <Button
                  type="submit"
                  disabled={busy || (edit.action !== "move" && !name.trim())}
                >
                  {busy
                    ? "Salvataggio…"
                    : edit.action === "move"
                      ? "Sposta"
                      : "Salva"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {deleting && (
        <ConfirmDelete
          title={`Eliminare “${deleting.value.name}”?`}
          description={
            deleting.kind === "folder"
              ? `Verranno eliminati anche ${deletedIds.size - 1} sottocartelle e ${data.programs.filter((p) => p.folder_id && deletedIds.has(p.folder_id)).length} programmi contenuti. L’operazione non può essere annullata.`
              : "Il programma e tutte le sue settimane saranno eliminati. L’operazione non può essere annullata."
          }
          busy={busy}
          error={error}
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            void run(async () => {
              onData(
                deleting.kind === "folder"
                  ? await request("deleteFolder", {
                      id: deleting.value.id,
                      clientId,
                    })
                  : await request("deleteProgram", {
                      id: deleting.value.id,
                      clientId,
                    }),
              );
              setDeleting(null);
            })
          }
        />
      )}
    </>
  );
}
