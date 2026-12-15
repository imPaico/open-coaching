import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Folder,
  Expand,
  ArrowLeft,
  Sheet,
  LoaderCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { request } from "./db-client";
import {
  connectGoogle,
  getWorkspace,
  programAccess,
  subscribeWorkspace,
  verificationInfo,
  sheetUrl,
  verifyGoogle,
} from "./google-workspace";
import { calculateAsync } from "./intensity-client";
import type { Calculation, Client } from "./intensity";
import type { Program } from "./model";
import { exportRows } from "./program-sheet";
import {
  formats,
  googleLayout,
  type Layout,
  type Week,
} from "./google-program-layout";
import {
  destination,
  directory,
  ensureFile,
  inviteEditor,
  shared,
  type Destination,
  type DriveItem,
} from "./google-program-drive";
import { inspectSheet, recoverSheet, syncSheet } from "./google-program-sync";
import "./google-program.css";

const message = (e: unknown) =>
  e instanceof Error ? e.message : "Operazione non riuscita. Riprova.";
const layouts = Object.keys(formats) as Layout[];
type Props = {
  client: Client;
  program: Program;
  existing?: string;
  onClose: () => void;
  onRestoreFocus: () => void;
};

const shortLabels = new Map([
  ["Carico suggerito", "Suggerito"],
  ["Carico eseguito", "Eseguito"],
  ["Kg suggeriti", "Kg previsti"],
  ["Kg eseguiti", "Kg fatti"],
  ["Ripetizioni", "Rep"],
]);
function Preview({ week, mini = false }: { week: Week; mini?: boolean }) {
  const table = useRef<HTMLTableElement>(null);
  const width = week.widths.reduce((sum, n) => sum + n, 0);
  const sample = mini ? week.lines.slice(0, 16) : week.lines;
  return (
    <div
      className={mini ? "gs-mini" : "gs-paper"}
      aria-hidden={mini || undefined}
    >
      <table ref={table} style={{ width: mini ? "100%" : width }}>
        <colgroup>
          {week.widths.map((w, i) => (
            <col key={i} style={{ width: (w * 100) / width + "%" }} />
          ))}
        </colgroup>
        <tbody>
          {sample.map((l, y) => (
            <tr key={y} style={mini ? undefined : { height: l.height }}>
              {l.cells.length === 0 && (
                <td colSpan={week.widths.length} className="gs-spacer" />
              )}
              {l.cells.map((c, x) => (
                <td
                  key={x}
                  className={"gs-" + c.style}
                  colSpan={c.span}
                  style={{ color: c.color }}
                >
                  {c.link !== undefined && !mini ? (
                    <button
                      type="button"
                      onClick={() =>
                        table.current?.rows[c.link!]?.scrollIntoView({
                          block: "nearest",
                        })
                      }
                    >
                      {c.value}
                    </button>
                  ) : mini && c.style === "label" ? (
                    (shortLabels.get(String(c.value)) ?? c.value)
                  ) : (
                    c.value
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OpenLink({ file }: { file: DriveItem }) {
  return (
    <Button variant="outline" asChild>
      <a target="_blank" rel="noopener noreferrer" href={sheetUrl(file.id)}>
        Apri Google Foglio <ExternalLink aria-hidden="true" />
      </a>
    </Button>
  );
}

export default function GoogleProgramDialog({
  client,
  program,
  existing,
  onClose,
  onRestoreFocus,
}: Props) {
  const workspace = useSyncExternalStore(subscribeWorkspace, getWorkspace);
  const account = programAccess();
  const [snapshot, setSnapshot] = useState<Program>();
  const [calculations, setCalculations] = useState<Record<string, Calculation>>(
    {},
  );
  const [location, setLocation] = useState<{
    account: string;
    target: Destination;
    locked: number;
  }>();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [format, setFormat] = useState<Layout>("C");
  const [zoom, setZoom] = useState<Layout>();
  const [week, setWeek] = useState(0);
  const [invite, setInvite] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<{
    account: string;
    item: DriveItem;
  }>();
  const [notice, setNotice] = useState("");
  const [retryInvite, setRetryInvite] = useState(false);
  const [wasUpdate, setWasUpdate] = useState(false);
  const target = location?.account === account ? location?.target : undefined;
  const file = target?.file;
  const locked = target && location?.locked;
  const input = { id: program.id, clientId: client.id };
  const action = file ? "Aggiorna" : "Genera";
  const enlarged = useRef<HTMLButtonElement>(null);
  const magnifiers = useRef<Partial<Record<Layout, HTMLButtonElement | null>>>(
    {},
  );
  const returnTo = useRef<Layout | undefined>(undefined);
  useEffect(() => {
    if (zoom) enlarged.current?.focus();
    else if (returnTo.current) magnifiers.current[returnTo.current]?.focus();
  }, [zoom]);
  useEffect(() => {
    if (completed) return;
    let active = true;
    const abort = new AbortController();
    setLoading(true);
    setError("");
    setLocation(undefined);
    setConfirm(false);
    setInvite(false);
    async function prepare() {
      const saved = await request("getProgram", input);
      const results = await calculateAsync(saved, abort.signal);
      if (!active) return;
      setSnapshot(saved);
      setCalculations(results);
      if (!account) return;
      const dest = destination(await directory(account, client.id), program.id);
      if (!active) return;
      if (existing && existing !== dest.file?.id)
        throw new Error(
          "Il foglio non è più disponibile. Controlla il cestino di Drive e riapri la finestra.",
        );
      const info = dest.file
        ? await inspectSheet(account, dest.file)
        : undefined;
      if (!active) return;
      if (info?.previous) {
        setFormat(info.previous.format);
        const old = info.previous.results;
        setCounts((current) => ({
          ...Object.fromEntries([...old].map(([id, r]) => [id, r.block.count])),
          ...current,
        }));
      }
      setLocation({ account, target: dest, locked: info?.locked ?? 0 });
    }
    void prepare()
      .catch((e) => {
        if (active) setError(message(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      abort.abort();
    };
  }, [account, client.id, program.id, retry, completed]);
  const missing = useMemo(
    () =>
      snapshot
        ? exportRows(snapshot).filter(({ row }) => row.sets === null)
        : [],
    [snapshot],
  );
  const valid = missing.every(
    ({ row }) =>
      Number.isInteger(counts[row.id]) &&
      counts[row.id] >= 1 &&
      counts[row.id] <= 100,
  );
  const preview = useMemo(() => {
    if (!snapshot) return;
    const sample = Object.fromEntries(
      missing.map(({ row }) => [
        row.id,
        counts[row.id] >= 1 &&
        counts[row.id] <= 100 &&
        Number.isInteger(counts[row.id])
          ? counts[row.id]
          : 1,
      ]),
    );
    try {
      return {
        plans: layouts.map((f) =>
          googleLayout(snapshot, client.name, f, sample, calculations),
        ),
      };
    } catch (e) {
      return { error: message(e) };
    }
  }, [snapshot, counts, calculations, client.name, missing]);
  const plans = preview?.plans;
  const zoomPlan = plans?.find((p) => p.format === zoom);
  const email = client.email.trim();
  const ready =
    !!account && !!target && !!plans && valid && !loading && !busy && !locked;
  async function sendInvitation(account: string, item: DriveItem) {
    setBusy("Invio invito…");
    setError("");
    try {
      setNotice(await inviteEditor(account, item, client));
      setRetryInvite(false);
    } catch (e) {
      setError("Invito non confermato. " + message(e));
      setRetryInvite(true);
    } finally {
      setBusy("");
    }
  }
  async function publish() {
    if (!ready || !snapshot || !account || !target) return;
    if (invite && !confirm) {
      setConfirm(true);
      return;
    }
    setConfirm(false);
    setError("");
    setBusy("Controllo del programma…");
    try {
      const saved = await request("getProgram", input);
      if (saved.updated_at !== snapshot.updated_at)
        throw new Error(
          "Il programma è cambiato. Ricarica le anteprime prima di confermare.",
        );
      const plan = googleLayout(
        saved,
        client.name,
        format,
        counts,
        calculations,
      );
      setBusy(file ? "Aggiornamento del foglio…" : "Creazione su Drive…");
      const item = await ensureFile(account, client, saved, target);
      await syncSheet(account, item, plan);
      setWasUpdate(!!file);
      setCompleted({ account, item });
      if (invite) await sendInvitation(account, item);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }
  async function recover() {
    if (!file || !account) return;
    setBusy("Ripristino delle celle…");
    try {
      await recoverSheet(account, file);
      setRetry((n) => n + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }
  function back() {
    if (zoom) setZoom(undefined);
    else if (confirm) setConfirm(false);
    else onClose();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) back();
      }}
    >
      <DialogContent
        className="gs-dialog"
        showCloseButton={!busy}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onRestoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {zoom
              ? "Anteprima · " + formats[zoom][0]
              : completed
                ? wasUpdate
                  ? "Foglio aggiornato"
                  : "Foglio generato"
                : confirm
                  ? "Conferma invito come editor"
                  : (file || existing ? "Aggiorna" : "Genera") +
                    " Google Foglio"}
          </DialogTitle>
          <DialogDescription>
            {client.name} · {program.name} ·{" "}
            {program.weeks.length === 1
              ? "1 settimana"
              : program.weeks.length + " settimane"}
          </DialogDescription>
        </DialogHeader>
        <div className="gs-body">
          {zoom && zoomPlan ? (
            <>
              <div className="gs-weeks">
                {zoomPlan.weeks.map((w, i) => (
                  <Button
                    key={w.id}
                    variant={i === week ? "secondary" : "ghost"}
                    aria-pressed={i === week}
                    onClick={() => setWeek(i)}
                  >
                    {w.title}
                  </Button>
                ))}
              </div>
              <Preview week={zoomPlan.weeks[week]} />
            </>
          ) : completed ? (
            <div className="gs-success">
              <CheckCircle2 aria-hidden="true" size={40} />
              <strong>{program.name}</strong>
              <span>
                {notice ||
                  (wasUpdate
                    ? "Link ed eseguito conservati."
                    : "Il foglio è disponibile su Google Drive.")}
              </span>
              <OpenLink file={completed.item} />
              {retryInvite && account !== completed.account && (
                <div className="gs-connection">
                  Riconnettiti con l’account che ha generato il foglio per
                  riprovare l’invito. {verificationInfo}
                  {!workspace.connected && (
                    <Button
                      variant="outline"
                      disabled={!!workspace.busy}
                      onClick={() => void connectGoogle()}
                    >
                      Connetti Google
                    </Button>
                  )}
                  {workspace.error && (
                    <span role="alert">{workspace.error}</span>
                  )}
                </div>
              )}
            </div>
          ) : confirm ? (
            <div className="gs-confirm">
              <p>
                Condividi solo il foglio <strong>{program.name}</strong> con{" "}
                <strong>
                  {client.name} ({email})
                </strong>{" "}
                come <strong>Editor</strong>?
              </p>
              <p>
                Google invierà una notifica al nuovo editor. Il cliente potrà
                compilare le celle azzurre.
              </p>
            </div>
          ) : (
            <>
              {plans && (
                <fieldset className="gs-formats" disabled={!!busy}>
                  <legend>Scegli il formato</legend>
                  <div className="gs-options">
                    {plans.map((plan) => {
                      const f = plan.format;
                      const sample = plan.weeks.findIndex(
                        (w) => w.blocks.length,
                      );
                      return (
                        <div
                          key={f}
                          className={
                            "gs-option" + (format === f ? " selected" : "")
                          }
                        >
                          <input
                            type="radio"
                            name="google-format"
                            aria-label={formats[f][0]}
                            checked={format === f}
                            onChange={() => setFormat(f)}
                          />
                          <Preview
                            week={plan.weeks[Math.max(0, sample)]}
                            mini
                          />
                          <div className="gs-caption">
                            <span className="gs-radio">
                              {format === f && (
                                <Check
                                  size={14}
                                  strokeWidth={3}
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                            <span>
                              <strong>{formats[f][0]}</strong>
                              <small>{formats[f][1]}</small>
                            </span>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={"Ingrandisci " + formats[f][0]}
                              ref={(element) => {
                                magnifiers.current[f] = element;
                              }}
                              onClick={() => {
                                returnTo.current = f;
                                setWeek(Math.max(0, sample));
                                setZoom(f);
                              }}
                            >
                              <Expand aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="gs-hint">
                    Le celle azzurre sono compilabili. I carichi suggeriti
                    restano fissi.
                    {file
                      ? " L’aggiornamento mantiene il link e i risultati."
                      : ""}
                  </p>
                </fieldset>
              )}
              {missing.length > 0 && (
                <div className="gs-counts">
                  <strong>Completa le serie mancanti (1–100)</strong>
                  {missing.map(({ row, context }) => (
                    <label key={row.id}>
                      <span>
                        {context} · {row.exercise_name || "Esercizio"}
                      </span>
                      <Input
                        type="number"
                        min={1}
                        max={100}
                        step={1}
                        required
                        disabled={!!busy}
                        value={counts[row.id] ?? ""}
                        onChange={(e) =>
                          setCounts({
                            ...counts,
                            [row.id]: e.currentTarget.valueAsNumber || 0,
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
              <div className="gs-details">
                <div>
                  <strong>
                    <Folder size={17} aria-hidden="true" /> Salva in Google
                    Drive
                  </strong>
                  <span>
                    {[
                      "Il mio Drive",
                      target?.root?.name ?? "Open Coaching",
                      target?.folder?.name ?? client.name,
                    ].join("　›　")}
                  </span>
                  {workspace.account && <small>{workspace.account}</small>}
                  {target && shared(target) && (
                    <p role="alert">
                      Cartella condivisa. Chi ha accesso alla cartella può
                      accedere anche al foglio.
                    </p>
                  )}
                  {file && <OpenLink file={file} />}
                </div>
                <div>
                  <strong>
                    <Sheet size={17} aria-hidden="true" /> Condivisione
                  </strong>
                  <label>
                    <input
                      type="checkbox"
                      checked={invite}
                      disabled={!email || !!busy}
                      onChange={(e) => setInvite(e.target.checked)}
                    />
                    Invita {client.name} come editor
                  </label>
                  <small>
                    {email ||
                      "Aggiungi l’email nell’anagrafica cliente per invitarlo."}
                  </small>
                </div>
              </div>
              {!account && (
                <div className="gs-connection">
                  {!workspace.clientId
                    ? "Per generare il foglio configura Google Workspace in Impostazioni → Integrazioni."
                    : workspace.busy ||
                      (workspace.connected
                        ? "Verifica Drive e Fogli in Impostazioni → Integrazioni."
                        : verificationInfo)}
                  {workspace.error && (
                    <span role="alert">{workspace.error}</span>
                  )}
                  {!!workspace.clientId && !workspace.busy && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        void (workspace.connected
                          ? verifyGoogle()
                          : connectGoogle())
                      }
                    >
                      {workspace.connected
                        ? "Riprova verifica"
                        : "Connetti Google"}
                    </Button>
                  )}
                </div>
              )}
              {!!locked && (
                <div className="gs-connection" role="alert">
                  Un aggiornamento è in corso o è stato interrotto. Dopo due
                  minuti puoi sbloccare le celle.
                  <Button
                    variant="outline"
                    disabled={!!busy}
                    onClick={() => void recover()}
                  >
                    Ripristina celle
                  </Button>
                </div>
              )}
            </>
          )}
          {(error || preview?.error) && (
            <div className="gs-error" role="alert">
              {error || preview?.error}
              {!completed && (
                <Button
                  variant="outline"
                  disabled={!!busy || loading}
                  onClick={() => setRetry((n) => n + 1)}
                >
                  Ricarica anteprime
                </Button>
              )}
            </div>
          )}
          {(busy || loading) && (
            <p role="status" className="gs-loading">
              <LoaderCircle className="animate-spin" size={16} />
              {busy || "Preparazione anteprime…"}
            </p>
          )}
        </div>
        <DialogFooter>
          {zoom ? (
            <>
              <Button ref={enlarged} variant="outline" onClick={back}>
                <ArrowLeft />
                Indietro
              </Button>
              <Button
                onClick={() => {
                  setFormat(zoom);
                  setZoom(undefined);
                }}
              >
                Scegli {formats[zoom][0]}
              </Button>
            </>
          ) : completed ? (
            <>
              <Button variant="outline" disabled={!!busy} onClick={onClose}>
                Chiudi
              </Button>
              {retryInvite && (
                <Button
                  disabled={!!busy || account !== completed.account}
                  onClick={() =>
                    void sendInvitation(completed.account, completed.item)
                  }
                >
                  Riprova invito
                </Button>
              )}
            </>
          ) : (
            <>
              <Button variant="outline" disabled={!!busy} onClick={back}>
                {confirm ? "Indietro" : "Annulla"}
              </Button>
              <Button disabled={!ready} onClick={() => void publish()}>
                <Sheet aria-hidden="true" />
                {confirm
                  ? "Conferma e invita"
                  : action + (invite ? " e invita" : " foglio")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
