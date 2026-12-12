// Read historical SQLite records only. No account session, network or worker
// commands are backed by these types. Keep their shape for v3–13 backups.
import {
  emptyExecutionSet,
  executionFields,
  initialExecution,
} from "./program-execution.ts";
import { validateProgramCalendar } from "./program-calendar.ts";
import {
  exerciseReference,
  programFingerprint,
  validateProgramCalculation,
  type Performances,
} from "./intensity.ts";
import type { Program } from "./model";

type LegacyConfig = { clientId: string; apiKey: string; appId: string };
function validateLegacyConfig(value: LegacyConfig) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some(
      (key) => !["clientId", "apiKey", "appId"].includes(key),
    ) ||
    typeof value.clientId !== "string" ||
    !/^[a-zA-Z0-9._-]{1,300}$/.test(value.clientId) ||
    typeof value.apiKey !== "string" ||
    !/^[a-zA-Z0-9_-]{1,300}$/.test(value.apiKey) ||
    typeof value.appId !== "string" ||
    !/^\d{1,30}$/.test(value.appId)
  )
    throw new Error("Configurazione storica non valida.");
}
export type LegacySettings = {
  enabled?: boolean;
  accountId: string;
  email: string;
  folderId: string;
  folderName: string;
  config?: LegacyConfig;
};
type ExportManifest = {
  fingerprint: string;
  client_id: string | null;
  rows: { id: string; sets: number; exercise_id: string | null }[];
};
export type LegacyExport = {
  manifest?: ExportManifest;
  results?: { read_at: string; rows: Performances };
  id: string;
  programId: string;
  accountId: string;
  email: string;
  folderId: string;
  createdAt: string;
  fileId: string;
  stage: "creating" | "building" | "sharing" | "complete";
  mode: "email" | "link";
  recipient: string;
  program: Program | null;
  sets: Record<string, number>;
};
const validId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(value);
const emailValid = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export function validateLegacySettings(value: LegacySettings) {
  if (value?.config !== undefined) validateLegacyConfig(value.config);
  const configurationOnly =
    (value?.config || typeof value?.enabled === "boolean") &&
    value.accountId === "" &&
    value.email === "" &&
    value.folderId === "" &&
    value.folderName === "";
  if (
    !value ||
    (value.enabled !== undefined && typeof value.enabled !== "boolean") ||
    Object.keys(value).some(
      (key) =>
        ![
          "accountId",
          "email",
          "folderId",
          "folderName",
          "config",
          "enabled",
        ].includes(key),
    ) ||
    (!configurationOnly &&
      (!validId(value.accountId) || !emailValid(value.email))) ||
    !(value.folderId === "" || validId(value.folderId)) ||
    typeof value.folderName !== "string" ||
    value.folderName.length > 1000 ||
    Boolean(value.folderId) !== Boolean(value.folderName)
  )
    throw new Error("Impostazioni storiche non valide.");
}
export function validateLegacyExport(value: LegacyExport) {
  if (!value || typeof value !== "object")
    throw new Error("Riferimento storico non valido.");
  if (value.manifest) {
    const m = value.manifest;
    if (
      typeof m.fingerprint !== "string" ||
      m.fingerprint.length > 4_000_000 ||
      (m.client_id !== null && !validId(m.client_id)) ||
      !Array.isArray(m.rows) ||
      m.rows.length > 20000 ||
      new Set(m.rows.map((r) => r.id)).size !== m.rows.length ||
      m.rows.some(
        (r) =>
          !validId(r.id) ||
          !Number.isInteger(r.sets) ||
          r.sets < 1 ||
          r.sets > 100 ||
          (r.exercise_id !== null &&
            (typeof r.exercise_id !== "string" ||
              !r.exercise_id ||
              r.exercise_id.length > 100)),
      )
    )
      throw new Error("Mappa esportazione non valida.");
    const p: Program = JSON.parse(m.fingerprint);
    validateProgramCalculation(p, true);
    validateProgramCalendar(p);
    const rows = p.weeks.flatMap((w) => w.sessions.flatMap((s) => s.rows));
    const byId = new Map(rows.map((row) => [row.id, row]));
    if (
      byId.size !== rows.length ||
      (p.client_id ?? null) !== m.client_id ||
      m.rows.some((r) => {
        const source = byId.get(r.id);
        return (
          !source ||
          exerciseReference(source) !== r.exercise_id ||
          (source.sets !== null && source.sets !== r.sets)
        );
      })
    )
      throw new Error(
        "Mappa esportazione non corrispondente al programma o al cliente.",
      );
  }
  if (value.results) {
    if (
      !value.manifest ||
      !Number.isFinite(Date.parse(value.results.read_at)) ||
      !value.results.rows ||
      typeof value.results.rows !== "object" ||
      Array.isArray(value.results.rows)
    )
      throw new Error("Risultati non validi.");
    const manifest = new Map(value.manifest.rows.map((row) => [row.id, row]));
    for (const [id, sets] of Object.entries(value.results.rows)) {
      const row = manifest.get(id);
      if (!row || !Array.isArray(sets) || sets.length !== row.sets)
        throw new Error("Serie importate non valide.");
      for (const set of sets)
        if (
          !set ||
          ![set.weight, set.reps, set.rpe].every(
            (n) =>
              n === null ||
              (typeof n === "number" && Number.isFinite(n) && n > 0),
          ) ||
          (set.reps !== null && !Number.isSafeInteger(set.reps)) ||
          (set.rpe !== null && set.rpe > 10)
        )
          throw new Error("Valori importati non validi.");
    }
  }
  if (
    !value ||
    Object.keys(value).some(
      (key) =>
        ![
          "id",
          "programId",
          "accountId",
          "email",
          "folderId",
          "createdAt",
          "fileId",
          "stage",
          "mode",
          "recipient",
          "program",
          "sets",
          "manifest",
          "results",
        ].includes(key),
    ) ||
    !validId(value.id) ||
    !validId(value.programId) ||
    !validId(value.accountId) ||
    !emailValid(value.email) ||
    !validId(value.folderId) ||
    typeof value.createdAt !== "string" ||
    !Number.isFinite(Date.parse(value.createdAt)) ||
    !["creating", "building", "sharing", "complete"].includes(value.stage) ||
    !["email", "link"].includes(value.mode) ||
    !(value.mode === "email"
      ? emailValid(value.recipient)
      : value.recipient === "") ||
    !(
      (value.fileId === "" && value.stage === "creating") ||
      validId(value.fileId)
    ) ||
    !value.sets ||
    typeof value.sets !== "object" ||
    Array.isArray(value.sets) ||
    Object.entries(value.sets).some(
      ([key, count]) =>
        !validId(key) || !Number.isInteger(count) || count < 1 || count > 100,
    ) ||
    (value.stage !== "complete" &&
      (!value.program || value.program.id !== value.programId)) ||
    (value.stage === "complete" && value.program !== null)
  )
    throw new Error("Riferimento storico non valido.");
}

// Only old databases lacked execution_data. Select the most recent matching
// local record per program and never overwrite manual edits.
export function recoverLegacyExecution(
  programs: Program[],
  records: LegacyExport[],
): Program[] {
  const available = new Map<string, LegacyExport[]>();
  for (const item of records) {
    if (!item.results || !item.manifest || item.stage !== "complete") continue;
    const group = available.get(item.programId);
    if (group) group.push(item);
    else available.set(item.programId, [item]);
  }
  return programs.map((program) => {
    const group = available.get(program.id);
    if (!group) return program;
    const fingerprint = programFingerprint(program);
    let latest: LegacyExport | undefined;
    for (const item of group) {
      if (item.manifest?.fingerprint !== fingerprint) continue;
      if (
        !latest ||
        Date.parse(item.results!.read_at) > Date.parse(latest.results!.read_at)
      )
        latest = item;
    }
    return latest ? mergeExecution(program, latest) : program;
  });
}
function mergeExecution(program: Program, item: LegacyExport): Program {
  const counts = new Map(item.manifest!.rows.map(({ id, sets }) => [id, sets]));
  return {
    ...program,
    weeks: program.weeks.map((week) => ({
      ...week,
      sessions: week.sessions.map((session) => ({
        ...session,
        rows: session.rows.map((row) => {
          const imported = item.results!.rows[row.id];
          if (!imported || imported.length !== counts.get(row.id)) return row;
          const current = initialExecution(row);
          const count = current.countManual
            ? current.sets.length
            : Math.max(current.sets.length, imported.length);
          const sets = Array.from({ length: count }, (_, index) => {
            const set = current.sets[index] ?? emptyExecutionSet();
            const source = imported[index];
            if (!source) return set;
            return {
              ...set,
              ...Object.fromEntries(
                executionFields
                  .filter((key) => !set.manual[key])
                  .map((key) => [key, source[key]]),
              ),
            };
          });
          return { ...row, execution: { ...current, sets } };
        }),
      })),
    })),
  };
}
