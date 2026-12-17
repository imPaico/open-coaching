import { authorize, revoke, scopes } from "./google-identity";

export const verificationInfo =
  "Alla connessione verifichiamo Calendar, Drive e Fogli. Per la prova creiamo, leggiamo e cestiniamo un foglio vuoto in Drive.";
const verifying = "Verifica dei servizi Google in corso…";
const storageKey = "open-coaching.google.client-id";
const drive = "https://www.googleapis.com/drive/v3/";
const sheets = "https://sheets.googleapis.com/v4/spreadsheets";
const expired = "Sessione scaduta. Riconnettiti a Google.";
const storageError =
  "Consenti il salvataggio dei dati del sito nel browser e riprova.";
const missing = "Autorizzazione mancante";
type Service = "drive" | "calendar" | "sheets";
type Result = {
  status: "Autorizzato" | "Verificato" | "Errore" | typeof missing;
  detail?: string;
};
type State = {
  clientId: string;
  connected: boolean;
  account?: string;
  accountId?: string;
  results: Partial<Record<Service, Result>>;
  busy: string;
  error: string;
  notice: string;
  pendingId?: string;
  pendingAccountId?: string;
};

// The view can unmount while a popup or cleanup is in progress. Keep one
// in-memory session per tab, without publishing any bearer token to React.
let state: State = {
  clientId: "",
  connected: false,
  results: {},
  busy: "",
  error: "",
  notice: "",
};
try {
  const saved = localStorage.getItem(storageKey);
  if (saved && validClientId(saved)) state.clientId = saved;
} catch {
  state.error = storageError;
}
let token = "";
let expiresAt = 0;
let verifiedSheetId: string | undefined;
let expiryTimer: number | undefined;
const listeners = new Set<() => void>();
export const getWorkspace = () => state;
export function subscribeWorkspace(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function update(change: Partial<State>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}
function result(service: Service, value: Result) {
  update({ results: { ...state.results, [service]: value } });
}

function validClientId(value: string) {
  return /^[0-9]+(?:-[a-zA-Z0-9_-]+)?\.apps\.googleusercontent\.com$/.test(
    value,
  );
}
export function configureGoogle(value: string) {
  if (state.busy || state.connected) return false;
  const clientId = value.trim();
  if (value && !validClientId(clientId)) {
    update({
      error:
        "Inserisci l’ID client web completo, con suffisso .apps.googleusercontent.com.",
      notice: "",
    });
    return false;
  }
  try {
    if (clientId) localStorage.setItem(storageKey, clientId);
    else localStorage.removeItem(storageKey);
  } catch {
    update({ error: storageError, notice: "" });
    return false;
  }
  update({
    clientId,
    error: "",
    ...(clientId !== state.clientId && {
      pendingId: undefined,
      pendingAccountId: undefined,
    }),
    notice: clientId
      ? "Configurazione salvata su questo browser."
      : "Configurazione rimossa da questo browser.",
  });
  return true;
}

function endSession(error = "", notice = "") {
  clearTimeout(expiryTimer);
  token = "";
  expiresAt = 0;
  verifiedSheetId = undefined;
  update({
    connected: false,
    results: {},
    account: undefined,
    accountId: undefined,
    error,
    notice,
  });
}
export function disconnectGoogle() {
  if (!state.busy)
    endSession("", "Sessione chiusa. Le autorizzazioni Google restano valide.");
}
function expire() {
  endSession(expired);
}
async function run(busy: string, operation: () => Promise<void>) {
  if (state.busy) return;
  if (!navigator.onLine) {
    update({
      error: "Sei offline. Riconnettiti a Internet e riprova.",
      notice: "",
    });
    return;
  }
  update({ busy, notice: "", error: "" });
  try {
    await operation();
  } catch (e) {
    update({ error: message(e) });
  } finally {
    update({ busy: "" });
  }
}
function message(e: unknown) {
  return e instanceof Error ? e.message : "Operazione non riuscita. Riprova.";
}
export function connectGoogle() {
  if (state.connected || !state.clientId) return;
  return run("Accesso a Google in corso…", async () => {
    const response = await authorize(state.clientId);
    const granted = new Set(response.scope.split(/\s+/));
    const permission = (scope: string): Result => ({
      status: granted.has(scope) ? "Autorizzato" : missing,
    });
    token = response.access_token;
    const duration = Number(response.expires_in) * 1000;
    expiresAt = Date.now() + duration;
    expiryTimer = window.setTimeout(expire, duration);
    update({
      connected: true,
      busy: verifying,
      results: {
        calendar: permission(scopes.calendar),
        drive: permission(scopes.drive),
        sheets: permission(scopes.drive),
      },
    });
    await verifyServices();
  });
}
export function revokeGoogle() {
  if (!state.connected) return;
  return run("Revoca in corso…", async () => {
    await revoke(token);
    endSession("", "Autorizzazioni revocate su Google.");
  });
}

export class GoogleError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export function calendarAccess() {
  return state.connected &&
    state.accountId &&
    state.results.calendar?.status !== missing
    ? state.accountId
    : undefined;
}
export function calendarApi<T>(
  accountId: string,
  path: string,
  method = "GET",
  data?: object,
  etag?: string,
): Promise<T> {
  if (!accountId || calendarAccess() !== accountId || !navigator.onLine)
    throw new GoogleError(0, "Controlla la rete e l’account collegato.");
  return api<T>(
    "https://www.googleapis.com/calendar/v3/calendars" + path,
    method,
    data,
    etag,
  );
}
async function api<T>(
  url: string,
  method = "GET",
  data?: object,
  etag?: string,
): Promise<T> {
  if (!token || Date.now() >= expiresAt) {
    expire();
    throw new GoogleError(401, expired);
  }
  const session = token;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: "Bearer " + session,
        ...(etag ? { "If-Match": etag } : {}),
        ...(data ? { "Content-Type": "application/json" } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch {
    throw new GoogleError(
      0,
      "Google non raggiungibile. Controlla la rete e riprova.",
    );
  }
  if (response.status === 401) {
    if (session === token) expire();
    throw new GoogleError(401, expired);
  }
  if (response.status === 403) {
    const reason = (await response.json().catch(() => null))?.error?.errors?.[0]
      ?.reason;
    if (
      ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded"].includes(
        reason,
      )
    )
      throw new GoogleError(
        429,
        "Limite di richieste raggiunto. Attendi prima di riprovare.",
      );
    throw new GoogleError(
      403,
      "Accesso negato. Verifica che l’API sia abilitata nel progetto e controlla i permessi.",
    );
  }
  if (response.status === 204) return undefined as T;
  if (response.status === 429)
    throw new GoogleError(
      429,
      "Limite di richieste raggiunto. Attendi prima di riprovare.",
    );
  if (!response.ok)
    throw new GoogleError(
      response.status,
      "Richiesta a Google non riuscita (HTTP " +
        response.status +
        "). Riprova.",
    );
  try {
    return await response.json();
  } catch {
    throw new GoogleError(0, "Risposta di Google incompleta. Riprova.");
  }
}

async function verifyDrive() {
  const { user } = await api<{
    user?: {
      emailAddress?: string;
      displayName?: string;
      permissionId?: string;
    };
  }>(drive + "about?fields=user(emailAddress,displayName,permissionId)");
  if (!user?.permissionId && !user?.emailAddress)
    throw new Error("Account non disponibile. Riconnettiti.");
  if (state.connected)
    update({
      account: user.emailAddress || user.displayName,
      accountId: user.permissionId || user.emailAddress,
    });
}
async function verifyCalendar() {
  const colors = await api<{ kind: string }>(
    "https://www.googleapis.com/calendar/v3/colors",
  );
  if (colors.kind !== "calendar#colors")
    throw new Error("Risposta di Calendar non valida. Riprova.");
}
async function trashSheet(id: string) {
  const file = await api<{ trashed: boolean }>(
    drive + "files/" + id + "?fields=trashed",
    "PATCH",
    { trashed: true },
  );
  if (!file.trashed) throw new Error("Spostamento nel cestino non confermato.");
  update({ pendingId: undefined, pendingAccountId: undefined });
}
async function verifySheets() {
  const accountId = state.accountId;
  if (!accountId || (state.pendingId && state.pendingAccountId !== accountId))
    throw new Error(
      "Riconnettiti con l’account che ha creato il foglio di prova.",
    );
  // A previous connection may have ended between creation and cleanup.
  let id = state.pendingId;
  if (!id) {
    const file = await api<{ spreadsheetId: string }>(
      sheets + "?fields=spreadsheetId",
      "POST",
      {
        properties: {
          title: "Open Coaching · Prova " + new Date().toISOString(),
        },
      },
    );
    id = file.spreadsheetId;
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id))
      throw new Error("ID del foglio assente. Controlla Drive.");
    verifiedSheetId = undefined;
    update({ pendingId: id, pendingAccountId: accountId });
  }
  try {
    const file = await api<{ spreadsheetId: string }>(
      sheets + "/" + id + "?fields=spreadsheetId",
    );
    if (file.spreadsheetId !== id)
      throw new Error("Lettura del foglio non confermata.");
    if (state.connected) verifiedSheetId = id;
  } finally {
    // Cleanup is required even if reading the spreadsheet failed.
    await trashSheet(id);
  }
}
async function check(service: Service, verify: () => Promise<void>) {
  const status = state.results[service]?.status;
  if (!state.connected || status === missing || status === "Verificato") return;
  try {
    await verify();
    if (state.connected) result(service, { status: "Verificato" });
  } catch (e) {
    if (state.connected)
      result(service, { status: "Errore", detail: message(e) });
  }
}
async function verifyServices(recovering = false) {
  const driveWasVerified = state.results.drive?.status === "Verificato";
  await Promise.all([
    check("calendar", verifyCalendar),
    check("drive", verifyDrive),
  ]);
  if (!state.connected || state.results.sheets?.status === missing) return;
  if (state.results.drive?.status !== "Verificato") {
    result("sheets", {
      status: "Errore",
      detail:
        "Prova sospesa finché Drive non è disponibile per cestinare il foglio.",
    });
    return;
  }
  if (!recovering || !driveWasVerified || state.pendingId)
    await check("sheets", verifySheets);
}

export function verifyGoogle() {
  if (state.connected) return run(verifying, verifyServices);
}

// Retry failed reads on network recovery. Never repeat an uncertain POST
// automatically when Google may have created a file without returning its ID.
window.addEventListener("online", () => {
  const { drive, calendar } = state.results;
  if (
    state.connected &&
    (drive?.status === "Errore" ||
      calendar?.status === "Errore" ||
      state.pendingId)
  )
    void run(verifying, () => verifyServices(true));
});

export function retrySheetCleanup() {
  const id = state.pendingId;
  if (
    !state.connected ||
    !id ||
    !state.accountId ||
    state.accountId !== state.pendingAccountId
  )
    return;
  return run("Spostamento nel cestino…", async () => {
    await trashSheet(id);
    if (state.connected)
      result("sheets", {
        status: verifiedSheetId === id ? "Verificato" : "Autorizzato",
      });
    update({ notice: "Foglio di prova spostato nel cestino." });
  });
}

export const sheetUrl = (id: string) =>
  "https://docs.google.com/spreadsheets/d/" + encodeURIComponent(id) + "/edit";
export function programAccess() {
  return state.connected &&
    state.results.drive?.status === "Verificato" &&
    state.results.sheets?.status === "Verificato"
    ? state.accountId
    : undefined;
}

export async function programApi<T>(
  account: string,
  service: "drive" | "sheets",
  path: string,
  method = "GET",
  body?: object,
) {
  function guard() {
    if (!account || programAccess() !== account || !navigator.onLine)
      throw new GoogleError(
        0,
        "Verifica la connessione e l’account Google collegato.",
      );
  }
  guard();
  const response = await api<T>(
    (service === "drive" ? drive + "files" : sheets) + path,
    method,
    body,
  );
  guard();
  return response;
}
