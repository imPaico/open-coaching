import { prepareProgramMaximum } from "./program-maximum";
import appointmentSchema from "./migrations/014.sql?raw";
import {
  CalendarError,
  ensureCalendar,
  validateAgenda,
  type Agenda,
} from "./appointments";
import { changeAgenda } from "./agenda-store";
import subscriptionSchema from "./migrations/013.sql?raw";
import {
  validateSubscriptions,
  SubscriptionValidationError,
  type SubscriptionPlan,
  type ClientSubscription,
} from "./subscriptions";
import sqlite3InitModule, {
  type Database,
  type SAHPoolUtil,
  type Sqlite3Static,
} from "@sqlite.org/sqlite-wasm";
import sqliteWasm from "@sqlite.org/sqlite-wasm/sqlite3.wasm?url";
import {
  validateBodyMeasurements,
  saveBodyMeasurement,
  deleteBodyMeasurement,
} from "./body-measurements";
import initCore, {
  validate_exercise,
  validate_tag,
  validate_folder,
  validate_program,
} from "./wasm/training_core";
import coreWasm from "./wasm/training_core_bg.wasm?url";
import schema from "./migrations/001.sql?raw";
import programSchema from "./migrations/002.sql?raw";
import legacyExportSchema from "./migrations/003.sql?raw";
import calculationSchema from "./migrations/005.sql?raw";
import { initialMaximumReferences } from "./client-lifts";
import {
  upgradeClientHistory,
  isClientLift,
  validateClientHistory,
} from "./client-history";
import {
  prepareRmChange,
  upgradeClientRm,
  validateClientRm,
} from "./client-rm";
import executionSchema from "./migrations/012.sql?raw";
import { validateExecution } from "./program-execution";
import appearanceSchema from "./migrations/011.sql?raw";
import calendarSchema from "./migrations/010.sql?raw";
import { orderedSessions, validateProgramCalendar } from "./program-calendar";
import oneRmSchema from "./migrations/009.sql?raw";
import { convertIntensityAsync } from "./intensity-client";
import type { IntensityConversionReport } from "./intensity-migration";
import rmSchema from "./migrations/008.sql?raw";
import historySchema from "./migrations/007.sql?raw";
import clientSchema from "./migrations/006.sql?raw";
import { upgradeClientLibrary, validateClientLibrary } from "./client-library";
import {
  defaultCalculator,
  validateCalculator,
  validateClient,
  validateProgramCalculation,
  IntensityReferenceError,
  type Calculator,
  type Client,
} from "./intensity";
import classificationSchema from "./migrations/004.sql?raw";
import {
  ClassificationValidationError,
  initialClassifications,
  initialClassificationGroups,
  initialProgramTags,
  classificationColor,
  validateDefinition,
  validateProgramTag,
  validateRowAppearance,
  initialClassification,
  validateClassification,
  upgradeLegacyProgram,
} from "./classifications";
import {
  recoverLegacyExecution,
  validateLegacySettings,
  validateLegacyExport,
  type LegacySettings,
  type LegacyExport,
} from "./legacy-backup";
import { validateFolders, descendants } from "./programs";
import { catalog, catalogTags } from "./catalog";
import type {
  Classification,
  ClassificationGroup,
  ProgramTag,
  Exercise,
  ExerciseTag,
  Tag,
  Snapshot,
  Request,
  Folder,
  Program,
  ProgramWeek,
  ProgramSession,
  ProgramRow,
} from "./model";

const FILE = "/coaching.sqlite3";
const APP_ID = 1330597699;
const schemas = [
  schema,
  programSchema,
  legacyExportSchema,
  classificationSchema,
  calculationSchema,
  clientSchema,
  historySchema,
  rmSchema,
  oneRmSchema,
  calendarSchema,
  appearanceSchema,
  executionSchema,
  subscriptionSchema,
  appointmentSchema,
] as const;
const supportedVersion = (version: number) =>
  Number.isInteger(version) && version >= 1 && version <= schemas.length;
let db: Database;
let intensityConversion: IntensityConversionReport | undefined;
let pendingMaximum:
  | { token: string; before: string; program: Program; client: Client }
  | undefined;
function maximumState(data: Snapshot, programId: string, clientId: string) {
  return JSON.stringify([
    data.programs.find((p) => p.id === programId),
    data.clients?.find((c) => c.id === clientId),
    data.calculator,
  ]);
}
let pendingRm:
  | {
      token: string;
      clientId: string;
      before: string;
      calculator: string;
      next: Client;
    }
  | undefined;
let pool: SAHPoolUtil;
let startup: Promise<Snapshot> | undefined;
let candidate:
  | (Snapshot & {
      token: string;
      agenda: Agenda;
      legacySettings: LegacySettings | null;
      exports: LegacyExport[];
    })
  | undefined;
class UserError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
const invalid = () =>
  new UserError(
    "BACKUP_INVALID",
    "Il file non è un backup valido di open-coaching. I backup di Open Training Tracker non sono compatibili. I dati correnti non sono stati modificati.",
  );
const rows = <T>(
  sql: string,
  bind: (string | number | null)[] = [],
  source = db,
): T[] =>
  source.exec({
    sql,
    bind,
    rowMode: "object",
    returnValue: "resultRows",
  }) as T[];
const exec = (
  sql: string,
  bind: (string | number | null)[] = [],
  source = db,
) => {
  source.exec({ sql, bind });
};
function transaction<T>(fn: () => T): T {
  exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    exec("COMMIT");
    return result;
  } catch (e) {
    exec("ROLLBACK");
    throw e;
  }
}
function readExercises(source = db): Exercise[] {
  const links = rows<ExerciseTag & { exercise_id: string }>(
    "SELECT * FROM exercise_tags ORDER BY tag_id",
    [],
    source,
  );
  const grouped = new Map<string, ExerciseTag[]>();
  for (const { exercise_id, ...link } of links)
    appendChild(grouped, exercise_id, link);
  return rows<Omit<Exercise, "tags">>(
    "SELECT * FROM exercises ORDER BY name COLLATE NOCASE",
    [],
    source,
  ).map((e) => ({ ...e, tags: grouped.get(e.id) ?? [] }));
}
function readDefinitions<T extends ClassificationGroup>(
  table: "classification_groups" | "program_tags",
  source = db,
): T[] {
  return rows<Omit<T, "active"> & { active: number }>(
    `SELECT * FROM ${table} ORDER BY rowid`,
    [],
    source,
  ).map((c) => {
    if (c.active !== 0 && c.active !== 1) throw invalid();
    return { ...c, active: c.active === 1 } as T;
  });
}
function readClassifications(
  source: Database,
  groups: ClassificationGroup[],
  version = Number(source.selectValue("PRAGMA user_version")),
): Classification[] {
  const names = new Map(groups.map((group) => [group.id, group.name]));
  return rows<Omit<Classification, "active"> & { active: number }>(
    "SELECT * FROM classifications ORDER BY rowid",
    [],
    source,
  ).map((c) => {
    if (c.active !== 0 && c.active !== 1) throw invalid();
    return {
      ...c,
      color: version >= 11 ? c.color : classificationColor(c.id),
      group_name: names.get(c.group),
      active: c.active === 1,
    };
  });
}
function insertClassifications(classifications: Classification[]) {
  const appearance = Number(db.selectValue("PRAGMA user_version")) >= 11;
  for (const c of classifications) {
    exec(
      appearance
        ? 'INSERT INTO classifications(id,name,"group",active,color) VALUES(?,?,?,?,?)'
        : 'INSERT INTO classifications(id,name,"group",active) VALUES(?,?,?,?)',
      [
        c.id,
        c.name,
        c.group,
        Number(c.active),
        ...(appearance ? [c.color ?? classificationColor(c.id)] : []),
      ],
    );
  }
}
function insertDefinitions(data: Snapshot) {
  for (const g of data.classificationGroups ?? initialClassificationGroups)
    exec("INSERT INTO classification_groups(id,name,active) VALUES(?,?,?)", [
      g.id,
      g.name,
      Number(g.active),
    ]);
  for (const t of data.programTags ?? initialProgramTags)
    exec("INSERT INTO program_tags(id,name,number,active) VALUES(?,?,?,?)", [
      t.id,
      t.name,
      t.number,
      Number(t.active),
    ]);
}
function catalogIds() {
  return new Set(
    rows<{ id: string }>("SELECT id FROM exercises").map((r) => r.id),
  );
}

function readCalculator(
  source: Database,
  exerciseIds: Set<string>,
): Calculator {
  const configs = rows<{ id: number; data: string }>(
    "SELECT * FROM calculator_settings",
    [],
    source,
  );
  if (configs.length > 1 || configs.some((c) => c.id !== 1)) throw invalid();
  const config: Calculator = configs.length
    ? JSON.parse(configs[0].data)
    : defaultCalculator();
  // Only global settings get defaults. An empty map is a deliberate opt-out.
  if (config.maximumReferences === undefined)
    config.maximumReferences = initialMaximumReferences(exerciseIds);
  return config;
}

function validateMaximumReferences(config: Calculator, ids: Set<string>) {
  for (const [id, lift] of Object.entries(config.maximumReferences ?? {}))
    if (!ids.has(id) || !ids.has(lift)) throw invalid();
}

function writeCalculator(config: Calculator) {
  exec(
    "INSERT INTO calculator_settings(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
    [JSON.stringify(config)],
  );
}

function snapshot(source = db): Snapshot {
  const version = Number(source.selectValue("PRAGMA user_version"));
  const legacy = version < 4;
  const exercises = readExercises(source).map((e) =>
    legacy ? { ...e, classification_id: initialClassification(e) } : e,
  );
  const groups =
    version >= 11
      ? readDefinitions<ClassificationGroup>("classification_groups", source)
      : initialClassificationGroups;
  const modern = version >= 5;
  const clients = modern
    ? rows<{ id: string; data: string }>(
        "SELECT * FROM clients",
        [],
        source,
      ).map((record) => {
        const client = JSON.parse(record.data) as Client;
        if (client.id !== record.id) throw invalid();
        return client;
      })
    : [];
  const exerciseIds = new Set(exercises.map((e) => e.id));
  return {
    clients,
    ...readSubscriptions(source, version),
    classificationGroups: groups,
    programTags:
      version >= 11
        ? readDefinitions<ProgramTag>("program_tags", source)
        : initialProgramTags,
    calculator: modern
      ? readCalculator(source, exerciseIds)
      : {
          ...defaultCalculator(),
          maximumReferences: initialMaximumReferences(exerciseIds),
        },
    classifications: legacy
      ? initialClassifications
      : readClassifications(source, groups, version),
    exercises,
    folders:
      version === 1 ? [] : rows<Folder>("SELECT * FROM folders", [], source),
    programs:
      version === 1
        ? []
        : readPrograms(source).map((p) =>
            legacy ? upgradeLegacyProgram(p) : p,
          ),
    tags: rows<Tag>(
      "SELECT * FROM tags ORDER BY category,name COLLATE NOCASE",
      [],
      source,
    ),
  };
}
// Keep the SQL position order while assembling the tree in one pass per level.
// Filtering the entire row list for each session made autosave quadratic.
function appendChild<T>(groups: Map<string, T[]>, parent: string, value: T) {
  const children = groups.get(parent);
  if (children) children.push(value);
  else groups.set(parent, [value]);
}

type StoredRow = Omit<ProgramRow, "role_tag" | "execution" | "calculation"> & {
  session_id: string;
  position: number;
  execution_data?: string | null;
  calculation_data?: string | null;
  role_tag?: string | null;
};

function readPrograms(source = db, programId?: string): Program[] {
  const filtered = programId !== undefined;
  const bind = filtered ? [programId] : [];
  const entries = rows<StoredRow>(
    filtered
      ? `SELECT r.* FROM program_weeks w
          JOIN program_sessions s ON s.week_id=w.id
          JOIN program_rows r ON r.session_id=s.id
          WHERE w.program_id=? ORDER BY r.position`
      : "SELECT * FROM program_rows ORDER BY position",
    bind,
    source,
  );
  const bySession = new Map<string, ProgramRow[]>();
  for (const {
    session_id,
    position,
    calculation_data,
    execution_data,
    role_tag,
    ...row
  } of entries)
    appendChild(bySession, session_id, {
      ...row,
      ...(execution_data != null
        ? { execution: JSON.parse(execution_data) }
        : {}),
      ...(role_tag ? { role_tag: JSON.parse(role_tag) } : {}),
      ...(calculation_data
        ? { calculation: JSON.parse(calculation_data) }
        : {}),
    });

  const sessions = rows<
    Pick<ProgramSession, "id" | "name" | "day_index"> & { week_id: string }
  >(
    filtered
      ? `SELECT s.* FROM program_weeks w JOIN program_sessions s ON s.week_id=w.id
          WHERE w.program_id=? ORDER BY s.position`
      : "SELECT * FROM program_sessions ORDER BY position",
    bind,
    source,
  );
  const byWeek = new Map<string, ProgramSession[]>();
  for (const { week_id, id, name, day_index } of sessions)
    appendChild(byWeek, week_id, {
      id,
      name,
      ...(day_index != null ? { day_index } : {}),
      rows: bySession.get(id) ?? [],
    });

  const weeks = rows<Pick<ProgramWeek, "id" | "name"> & { program_id: string }>(
    filtered
      ? "SELECT * FROM program_weeks WHERE program_id=? ORDER BY position"
      : "SELECT * FROM program_weeks ORDER BY position",
    bind,
    source,
  );
  const byProgram = new Map<string, ProgramWeek[]>();
  for (const { program_id, id, name } of weeks)
    appendChild(byProgram, program_id, {
      id,
      name,
      sessions: byWeek.get(id) ?? [],
    });

  return rows<Omit<Program, "weeks"> & { calculation_data?: string | null }>(
    filtered ? "SELECT * FROM programs WHERE id=?" : "SELECT * FROM programs",
    bind,
    source,
  ).map(({ calculation_data, start_date, ...program }) => ({
    ...(start_date != null ? { start_date } : {}),
    ...program,
    ...(calculation_data ? { calculation: JSON.parse(calculation_data) } : {}),
    weeks: byProgram.get(program.id) ?? [],
  }));
}
function readSubscriptions(source: Database, version: number) {
  if (version < 13) return { subscriptionPlans: [], clientSubscriptions: [] };
  const subscriptionPlans = rows<{ id: string; data: string }>(
    "SELECT * FROM subscription_plans",
    [],
    source,
  ).map((r) => {
    const p = JSON.parse(r.data) as SubscriptionPlan;
    if (p.id !== r.id) throw invalid();
    return p;
  });
  const clientSubscriptions = rows<{
    id: string;
    client_id: string;
    plan_id: string;
    data: string;
  }>("SELECT * FROM client_subscriptions", [], source).map((r) => {
    const p = JSON.parse(r.data) as ClientSubscription;
    if (p.id !== r.id || p.clientId !== r.client_id || p.planId !== r.plan_id)
      throw invalid();
    return p;
  });
  return { subscriptionPlans, clientSubscriptions };
}
function writeSubscription(p: ClientSubscription) {
  exec(
    "INSERT INTO client_subscriptions(id,client_id,plan_id,data) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
    [p.id, p.clientId, p.planId, JSON.stringify(p)],
  );
}
function validDate(value: string) {
  if (
    typeof value !== "string" ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  )
    throw invalid();
}
function validateLibrary(
  data: Snapshot,
  legacy = false,
  legacyHistory = false,
  legacyRm = false,
  legacyIntensity = Number(db.selectValue("PRAGMA user_version")) < 9,
) {
  validateSubscriptions(
    data.subscriptionPlans ?? [],
    data.clientSubscriptions ?? [],
    (data.clients ?? []).map((c) => c.id),
  );
  if (!legacy) validateClientLibrary(data);
  validateCalculator(data.calculator ?? defaultCalculator(), legacyIntensity);
  const clientIds = new Set<string>();
  const exerciseIds = new Set(data.exercises.map((e) => e.id));
  if (data.calculator) validateMaximumReferences(data.calculator, exerciseIds);
  for (const client of data.clients ?? []) {
    validateClient(client);
    validateBodyMeasurements(client.bodyMeasurements);
    if (!legacyHistory) {
      if (legacyRm) validateClientHistory(client);
      else validateClientRm(client);
    }
    if (
      clientIds.has(client.id) ||
      client.maxima.some((m) => !exerciseIds.has(m.exercise_id))
    )
      throw invalid();
    clientIds.add(client.id);
  }
  const groups = data.classificationGroups ?? initialClassificationGroups;
  const programTags = data.programTags ?? initialProgramTags;
  for (const g of groups) validateDefinition(g);
  for (const t of programTags) validateProgramTag(t);
  for (const definitions of [groups, programTags]) {
    if (
      new Set(definitions.map((d) => d.id)).size !== definitions.length ||
      new Set(definitions.map((d) => d.name.trim().toLocaleLowerCase("it")))
        .size !== definitions.length
    )
      throw invalid();
  }
  if (new Set(programTags.map((t) => t.number)).size !== programTags.length)
    throw invalid();
  const groupIds = new Set(groups.map((g) => g.id));
  const tagIds = new Set(programTags.map((t) => t.id));
  for (const c of data.classifications)
    if (!groupIds.has(c.group)) throw invalid();
  const classificationIds = new Set(data.classifications.map((c) => c.id));
  for (const c of data.classifications) validateClassification(c);
  if (
    classificationIds.size !== data.classifications.length ||
    new Set(
      data.classifications.map((c) => c.name.trim().toLocaleLowerCase("it")),
    ).size !== data.classifications.length
  )
    throw invalid();
  for (const e of data.exercises)
    if (
      e.classification_id != null &&
      !classificationIds.has(e.classification_id)
    )
      throw invalid();
  validateFolders(data.folders);
  const folders = new Set(data.folders.map((f) => f.id));
  const ids = new Set<string>();
  const unique = (id: string) => {
    if (ids.has(id)) throw invalid();
    ids.add(id);
  };
  for (const folder of data.folders) {
    validate_folder(JSON.stringify(folder));
    validDate(folder.updated_at);
  }
  for (const program of data.programs) {
    validate_program(JSON.stringify(program));
    validateExecution(program);
    validateProgramCalendar(program);
    validateProgramCalculation(program, legacyIntensity);
    if (program.calculation)
      validateMaximumReferences(program.calculation.config, exerciseIds);
    if (program.client_id && !clientIds.has(program.client_id)) throw invalid();
    if (
      program.calculation?.maxima.some((m) => !exerciseIds.has(m.exercise_id))
    )
      throw invalid();
    validDate(program.updated_at);
    unique(program.id);
    if (program.folder_id !== null && !folders.has(program.folder_id))
      throw invalid();
    for (const week of program.weeks) {
      unique(week.id);
      for (const session of week.sessions) {
        unique(session.id);
        for (const row of session.rows) {
          unique(row.id);
          // Historical snapshots (including undo and copies) may differ from current definitions.
          validateRowAppearance(row);
          if (
            row.classification_group &&
            !groupIds.has(row.classification_group)
          )
            throw invalid();
          if (row.role_tag && !tagIds.has(row.role_tag.id)) throw invalid();
          if (
            row.calculation?.maximum_id &&
            !exerciseIds.has(row.calculation.maximum_id)
          )
            throw invalid();
          if (
            row.calculation?.exercise_id &&
            !exerciseIds.has(row.calculation.exercise_id)
          )
            throw invalid();
          if (
            row.calculation?.reference_maximum_id &&
            !exerciseIds.has(row.calculation.reference_maximum_id)
          )
            throw invalid();
          if (
            row.classification_id !== null &&
            !classificationIds.has(row.classification_id)
          )
            throw invalid();
          if (row.exercise_id !== null && !exerciseIds.has(row.exercise_id))
            throw invalid();
        }
      }
    }
  }
}
function writeExecution(program: Program) {
  for (const week of program.weeks)
    for (const session of week.sessions)
      for (const row of session.rows)
        if (row.execution)
          exec("UPDATE program_rows SET execution_data=? WHERE id=?", [
            JSON.stringify(row.execution),
            row.id,
          ]);
}
function insertProgram(program: Program) {
  exec(
    "INSERT INTO programs(id,name,folder_id,updated_at,client_id,calculation_data) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,folder_id=excluded.folder_id,updated_at=excluded.updated_at,client_id=excluded.client_id,calculation_data=excluded.calculation_data",
    [
      program.id,
      program.name,
      program.folder_id,
      program.updated_at,
      program.client_id ?? null,
      program.calculation ? JSON.stringify(program.calculation) : null,
    ],
  );
  const version = Number(db.selectValue("PRAGMA user_version"));
  const calendar = version >= 10;
  let groupNames: Map<string, string> | undefined;
  function groupName(id: string) {
    groupNames ??= new Map(
      readDefinitions<ClassificationGroup>("classification_groups").map((g) => [
        g.id,
        g.name,
      ]),
    );
    return groupNames.get(id) ?? id;
  }
  if (calendar)
    exec("UPDATE programs SET start_date=? WHERE id=?", [
      program.start_date ?? null,
      program.id,
    ]);
  exec("DELETE FROM program_weeks WHERE program_id=?", [program.id]);
  program.weeks.forEach((week, wi) => {
    exec(
      "INSERT INTO program_weeks(id,program_id,name,position) VALUES(?,?,?,?)",
      [week.id, program.id, week.name, wi],
    );
    orderedSessions(week).forEach((session, si) => {
      exec(
        "INSERT INTO program_sessions(id,week_id,name,position) VALUES(?,?,?,?)",
        [session.id, week.id, session.name, si],
      );
      if (calendar)
        exec("UPDATE program_sessions SET day_index=? WHERE id=?", [
          session.day_index ?? null,
          session.id,
        ]);
      session.rows.forEach((row, ri) => {
        exec(
          "INSERT INTO program_rows(id,session_id,position,exercise_id,exercise_name,classification_id,classification_name,classification_group,sets,reps,intensity,notes,calculation_data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
          [
            row.id,
            session.id,
            ri,
            row.exercise_id,
            row.exercise_name,
            row.classification_id,
            row.classification_name,
            row.classification_group,
            row.sets,
            row.reps,
            row.intensity,
            row.notes,
            row.calculation ? JSON.stringify(row.calculation) : null,
          ],
        );
        if (version >= 12)
          exec("UPDATE program_rows SET execution_data=? WHERE id=?", [
            row.execution ? JSON.stringify(row.execution) : null,
            row.id,
          ]);
        if (version >= 11)
          exec(
            "UPDATE program_rows SET classification_color=?,classification_group_name=?,role_tag=? WHERE id=?",
            [
              row.classification_id
                ? (row.classification_color ??
                  classificationColor(row.classification_id))
                : null,
              row.classification_group
                ? (row.classification_group_name ??
                  groupName(row.classification_group))
                : null,
              row.role_tag ? JSON.stringify(row.role_tag) : null,
              row.id,
            ],
          );
      });
    });
  });
}
function insertLibrary(data: Snapshot) {
  for (const c of data.clients ?? [])
    exec("INSERT INTO clients(id,data) VALUES(?,?)", [c.id, JSON.stringify(c)]);
  exec("INSERT INTO calculator_settings(id,data) VALUES(1,?)", [
    JSON.stringify(data.calculator ?? defaultCalculator()),
  ]);
  for (const p of data.subscriptionPlans ?? [])
    exec("INSERT INTO subscription_plans(id,data) VALUES(?,?)", [
      p.id,
      JSON.stringify(p),
    ]);
  for (const p of data.clientSubscriptions ?? []) writeSubscription(p);
  insertFoldersAndPrograms(data);
}
function insertFoldersAndPrograms(data: Snapshot) {
  // Insert all parents before assigning links, regardless of backup row order.
  for (const f of data.folders)
    exec(
      "INSERT INTO folders(id,name,parent_id,updated_at,client_id) VALUES(?,?,NULL,?,?)",
      [f.id, f.name, f.updated_at, f.client_id!],
    );
  for (const f of data.folders)
    if (f.parent_id)
      exec("UPDATE folders SET parent_id=? WHERE id=?", [f.parent_id, f.id]);
  for (const program of data.programs) insertProgram(program);
}
function associations(links: ExerciseTag[], known: ReadonlyMap<string, Tag>) {
  for (const link of links) {
    const tag = known.get(link.tag_id);
    if (
      !tag ||
      (tag.category === "muscle"
        ? !["primary", "secondary"].includes(link.role ?? "")
        : link.role !== null)
    )
      throw new UserError(
        "VAL_TAG",
        "Controlla i tag e il ruolo dei muscoli associati.",
      );
  }
}
function insertAssociations(e: Pick<Exercise, "id" | "tags">) {
  for (const link of e.tags)
    exec("INSERT INTO exercise_tags(exercise_id,tag_id,role) VALUES(?,?,?)", [
      e.id,
      link.tag_id,
      link.role,
    ]);
}
function insertCatalog(data: Pick<Snapshot, "exercises" | "tags">) {
  for (const t of data.tags)
    exec("INSERT INTO tags(id,name,category) VALUES(?,?,?)", [
      t.id,
      t.name,
      t.category,
    ]);
  for (const e of data.exercises) {
    exec(
      "INSERT INTO exercises(id,name,source_id,classification_id) VALUES(?,?,?,?)",
      [e.id, e.name, e.source_id, e.classification_id ?? null],
    );
    insertAssociations(e);
  }
}
function validateCatalog(data: Pick<Snapshot, "exercises" | "tags">) {
  for (const t of data.tags) validate_tag(JSON.stringify(t));
  const known = new Map(data.tags.map((t) => [t.id, t]));
  for (const e of data.exercises) {
    validate_exercise(JSON.stringify(e));
    associations(e.tags, known);
  }
  const sources = data.exercises
    .filter((e) => e.source_id !== null)
    .map((e) => e.source_id);
  if (
    new Set(data.exercises.map((e) => e.id)).size !== data.exercises.length ||
    new Set(data.exercises.map((e) => e.name.trim().toLocaleLowerCase("en-US")))
      .size !== data.exercises.length ||
    known.size !== data.tags.length ||
    new Set(
      data.tags.map(
        (t) => `${t.category}:${t.name.trim().toLocaleLowerCase("en-US")}`,
      ),
    ).size !== data.tags.length ||
    new Set(sources).size !== sources.length
  )
    throw invalid();
}
// A new archive has no historical data to convert. Use the same SQL as the
// upgrade path, then validate and seed the final schema in one transaction.
function createDatabase(): Snapshot {
  for (const sql of schemas) exec(sql);
  const initial = {
    tags: catalogTags,
    exercises: catalog.map((exercise) => ({
      ...exercise,
      classification_id: initialClassification(exercise),
    })),
  };
  validateCatalog(initial);
  insertClassifications(initialClassifications);
  insertCatalog(initial);
  // Resolve the initial references against the actual catalog on read.
  // Backups with a reduced catalog may omit either side of a default pair.
  writeCalculator(defaultCalculator());
  const data = snapshot();
  validateLibrary(data);
  if (rows("PRAGMA foreign_key_check").length) throw invalid();
  return data;
}

async function migrateDatabase() {
  await pool.importDb("/previous.sqlite3", pool.exportFile(FILE));
  if (db.selectValue("PRAGMA user_version") === 1)
    transaction(() => exec(programSchema));
  if (db.selectValue("PRAGMA user_version") === 2)
    transaction(() => exec(legacyExportSchema));
  if (db.selectValue("PRAGMA user_version") === 3)
    transaction(() => {
      const exercises = readExercises();
      exec(classificationSchema);
      insertClassifications(initialClassifications);
      for (const e of exercises)
        exec("UPDATE exercises SET classification_id=? WHERE id=?", [
          initialClassification(e),
          e.id,
        ]);
      for (const record of rows<{ id: string; data: string }>(
        "SELECT id,data FROM google_exports",
      )) {
        const item = JSON.parse(record.data) as LegacyExport;
        if (item.program) {
          item.program = upgradeLegacyProgram(item.program);
          exec("UPDATE google_exports SET data=? WHERE id=?", [
            JSON.stringify(item),
            record.id,
          ]);
        }
      }
    });
  if (db.selectValue("PRAGMA user_version") === 4)
    transaction(() => exec(calculationSchema));
  if (db.selectValue("PRAGMA user_version") === 5)
    transaction(() => {
      const old = snapshot();
      validateLibrary(old, true, true);
      const next = upgradeClientLibrary(old);
      validateLibrary(next, false, true);
      const ids = new Set(next.programs.map((p) => p.id));
      const exports = rows<{
        id: string;
        program_id: string;
        data: string;
      }>("SELECT * FROM google_exports").filter((e) => ids.has(e.program_id));
      exec(
        "DELETE FROM google_exports; DELETE FROM program_rows; DELETE FROM program_sessions; DELETE FROM program_weeks; DELETE FROM programs; UPDATE folders SET parent_id=NULL; DELETE FROM folders;",
      );
      exec(clientSchema);
      insertFoldersAndPrograms(next);
      for (const e of exports)
        exec("INSERT INTO google_exports(id,program_id,data) VALUES(?,?,?)", [
          e.id,
          e.program_id,
          e.data,
        ]);
      if (rows("PRAGMA foreign_key_check").length) throw invalid();
    });
  if (db.selectValue("PRAGMA user_version") === 6)
    transaction(() => {
      const old = snapshot();
      validateLibrary(old, false, true);
      const next = {
        ...old,
        clients: (old.clients ?? []).map(upgradeClientHistory),
      };
      validateLibrary(next, false, false, true);
      for (const client of next.clients)
        exec("UPDATE clients SET data=? WHERE id=?", [
          JSON.stringify(client),
          client.id,
        ]);
      exec(historySchema);
    });
  if (db.selectValue("PRAGMA user_version") === 7)
    transaction(() => {
      const old = snapshot();
      validateLibrary(old, false, false, true);
      const next = {
        ...old,
        clients: (old.clients ?? []).map((c) =>
          upgradeClientRm(c, old.calculator ?? defaultCalculator()),
        ),
      };
      validateLibrary(next);
      for (const client of next.clients)
        exec("UPDATE clients SET data=? WHERE id=?", [
          JSON.stringify(client),
          client.id,
        ]);
      exec(rmSchema);
    });
  if (db.selectValue("PRAGMA user_version") === 8) {
    const old = snapshot();
    validateLibrary(old);
    let conversion;
    try {
      conversion = await convertIntensityAsync({
        programs: old.programs,
        calculator: old.calculator,
      });
    } catch (error) {
      throw new UserError(
        "MIGRATION_INTENSITY",
        `Conversione 1RM non riuscita. Archivio conservato. ${(error as Error).message}`,
      );
    }
    const next = {
      ...old,
      programs: conversion.programs,
      calculator: conversion.calculator,
    };
    validateLibrary(next, false, false, false, false);
    transaction(() => {
      for (const program of next.programs) insertProgram(program);
      exec(
        "INSERT INTO calculator_settings(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
        [JSON.stringify(next.calculator ?? defaultCalculator())],
      );
      exec(oneRmSchema);
      if (rows("PRAGMA foreign_key_check").length) throw invalid();
    });
    intensityConversion = conversion.report;
  }
  if (db.selectValue("PRAGMA user_version") === 9)
    transaction(() => {
      exec(calendarSchema);
      validateLibrary(snapshot());
    });
  if (db.selectValue("PRAGMA user_version") === 10) {
    exec("PRAGMA foreign_keys=OFF");
    try {
      transaction(() => {
        exec(appearanceSchema);
        validateLibrary(snapshot());
        if (rows("PRAGMA foreign_key_check").length) throw invalid();
      });
    } finally {
      exec("PRAGMA foreign_keys=ON");
    }
  }
  if (db.selectValue("PRAGMA user_version") === 11)
    transaction(() => {
      exec(executionSchema);
      const exports = rows<{ data: string }>(
        "SELECT data FROM google_exports",
      ).map((r) => JSON.parse(r.data) as LegacyExport);
      for (const item of exports) validateLegacyExport(item);
      for (const program of recoverLegacyExecution(readPrograms(), exports))
        writeExecution(program);
      validateLibrary(snapshot());
    });
  if (db.selectValue("PRAGMA user_version") === 12)
    transaction(() => {
      exec(subscriptionSchema);
      validateLibrary(snapshot());
    });
  if (db.selectValue("PRAGMA user_version") === 13)
    transaction(() => exec(appointmentSchema));
}

async function loadDatabase(): Promise<Snapshot> {
  const version = Number(db.selectValue("PRAGMA user_version"));
  if (version === 0) return transaction(createDatabase);
  if (
    !supportedVersion(version) ||
    db.selectValue("PRAGMA application_id") !== APP_ID
  )
    throw new UserError(
      "DB_VERSION",
      "Questo database richiede una versione diversa di open-coaching.",
    );
  if (version < schemas.length) await migrateDatabase();
  return {
    ...snapshot(),
    ...(intensityConversion ? { intensityConversion } : {}),
  };
}

async function initialize(): Promise<Snapshot> {
  if (!navigator.locks || !navigator.storage?.getDirectory)
    throw new UserError(
      "DB_UNAVAILABLE",
      "La persistenza locale non è disponibile. Apri l’app in un browser desktop aggiornato, fuori dalla modalità privata, su HTTPS o localhost.",
    );
  return new Promise<Snapshot>((resolve, reject) => {
    // On reload Chromium can start the new worker before releasing the old lock.
    const signal = AbortSignal.timeout(1000);
    navigator.locks
      .request(
        "open-coaching-database",
        { signal },
        async () => {
          try {
            await initCore({ module_or_path: coreWasm });
            // The package omits Emscripten initialization options from its type declaration.
            const initializeSqlite = sqlite3InitModule as (options: {
              locateFile: () => string;
              print: () => void;
              printErr: () => void;
            }) => Promise<Sqlite3Static>;
            const sqlite = await initializeSqlite({
              locateFile: () => sqliteWasm,
              print: () => {},
              printErr: () => {},
            });
            pool = await sqlite.installOpfsSAHPoolVfs({
              initialCapacity: 8,
              directory: "/open-coaching",
            });
            db = new pool.OpfsSAHPoolDb(FILE);
            exec(
              "PRAGMA foreign_keys=ON; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF;",
            );
            resolve(await loadDatabase());
            await new Promise(() => {}); // Keep the Web Lock for the worker's lifetime.
          } catch (e) {
            reject(
              e instanceof UserError
                ? e
                : new UserError(
                    "DB_UNAVAILABLE",
                    "Impossibile aprire il database persistente. Verifica lo spazio disponibile e i permessi del browser.",
                  ),
            );
          }
        },
      )
      .catch((error) =>
        reject(
          signal.aborted
            ? new UserError(
                "DB_TAB_CONFLICT",
                "Il database è già aperto in un’altra scheda. Chiudila e ricarica questa pagina.",
              )
            : error,
        ),
      );
  });
}
async function inspect(bytes: Uint8Array) {
  candidate = undefined;
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength > 64 * 1024 * 1024 ||
    new TextDecoder().decode(bytes.slice(0, 16)) !== "SQLite format 3\0"
  )
    throw invalid();
  let temp: Database | undefined;
  try {
    await pool.importDb("/candidate.sqlite3", bytes);
    temp = new pool.OpfsSAHPoolDb("/candidate.sqlite3");
    temp.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
    const version = Number(temp.selectValue("PRAGMA user_version"));
    if (
      temp.selectValue("PRAGMA application_id") !== APP_ID ||
      !supportedVersion(version) ||
      temp.selectValue("PRAGMA quick_check") !== "ok"
    )
      throw invalid();
    const expected: Record<string, string[]> = {
      exercises: ["id", "name", "source_id"],
      tags: ["id", "name", "category"],
      exercise_tags: ["exercise_id", "tag_id", "role"],
    };
    if (version >= 2)
      Object.assign(expected, {
        folders: ["id", "name", "parent_id", "updated_at"],
        programs: ["id", "name", "folder_id", "updated_at"],
        program_weeks: ["id", "program_id", "name", "position"],
        program_sessions: ["id", "week_id", "name", "position"],
        program_rows: [
          "id",
          "session_id",
          "position",
          "exercise_id",
          "exercise_name",
          "scheme",
          "rpe",
          "notes",
        ],
      });
    if (version >= 3)
      Object.assign(expected, {
        google_settings: ["id", "data"],
        google_exports: ["id", "program_id", "data"],
      });
    if (version >= 4) {
      expected.classifications = ["id", "name", "group", "active"];
      expected.exercises.push("classification_id");
      expected.program_rows = [
        "id",
        "session_id",
        "position",
        "exercise_id",
        "exercise_name",
        "classification_id",
        "classification_name",
        "classification_group",
        "sets",
        "reps",
        "intensity",
        "notes",
      ];
    }
    if (version >= 5) {
      expected.clients = ["id", "data"];
      expected.calculator_settings = ["id", "data"];
      expected.programs.push("client_id", "calculation_data");
      expected.program_rows.push("calculation_data");
    }
    if (version >= 6) expected.folders.push("client_id");
    if (version >= 10) {
      expected.programs.push("start_date");
      expected.program_sessions.push("day_index");
    }
    if (version >= 11) {
      expected.classification_groups = ["id", "name", "active"];
      expected.program_tags = ["id", "name", "number", "active"];
      expected.classifications.push("color");
      expected.program_rows.push(
        "classification_color",
        "classification_group_name",
        "role_tag",
      );
    }
    if (version >= 12) expected.program_rows.push("execution_data");
    if (version >= 14) {
      expected.calendar_settings = ["id", "data"];
      expected.calendar_events = ["id", "client_id", "data"];
      expected.calendar_sync_queue = ["id", "data"];
    }
    if (version >= 13) {
      expected.subscription_plans = ["id", "data"];
      expected.client_subscriptions = ["id", "client_id", "plan_id", "data"];
    }
    const tables = rows<{ name: string; type: string }>(
      "SELECT name,type FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND type IN ('table','view','trigger')",
      [],
      temp,
    );
    if (
      tables.length !== Object.keys(expected).length ||
      tables.some((t) => t.type !== "table" || !Object.hasOwn(expected, t.name))
    )
      throw invalid();
    for (const [table, columns] of Object.entries(expected)) {
      if (
        JSON.stringify(
          rows<{ name: string }>(`PRAGMA table_info(${table})`, [], temp).map(
            (c) => c.name,
          ),
        ) !== JSON.stringify(columns)
      )
        throw invalid();
    }
    if (rows("PRAGMA foreign_key_check", [], temp).length) throw invalid();
    const data = snapshot(temp);
    validateCatalog(data);
    validateLibrary(data, version < 6, version < 7, version < 8, version < 9);
    if (version >= 2) {
      const weeks = data.programs.flatMap((p) => p.weeks),
        sessions = weeks.flatMap((w) => w.sessions),
        entries = sessions.flatMap((s) => s.rows);
      for (const [table, parent, count] of [
        ["program_weeks", "program_id", weeks.length],
        ["program_sessions", "week_id", sessions.length],
        ["program_rows", "session_id", entries.length],
      ] as const) {
        const records = rows<{ parent: string; position: number }>(
          `SELECT ${parent} AS parent,position FROM ${table} ORDER BY ${parent},position`,
          [],
          temp,
        );
        if (records.length !== count) throw invalid();
        let last: string | undefined,
          position = 0;
        for (const r of records) {
          if (r.parent !== last) {
            last = r.parent;
            position = 0;
          }
          if (r.position !== position++) throw invalid();
        }
      }
    }
    const eIds = new Set(data.exercises.map((e) => e.id)),
      tIds = new Set(data.tags.map((t) => t.id));
    const links = rows<ExerciseTag & { exercise_id: string }>(
      "SELECT * FROM exercise_tags",
      [],
      temp,
    );
    if (links.some((t) => !eIds.has(t.exercise_id) || !tIds.has(t.tag_id)))
      throw invalid();
    let legacySettings: LegacySettings | null = null;
    const exports: LegacyExport[] = [];
    if (version >= 3) {
      const settings = rows<{ id: number; data: string }>(
        "SELECT * FROM google_settings",
        [],
        temp,
      );
      if (settings.length > 1 || settings.some((s) => s.id !== 1))
        throw invalid();
      if (settings.length) {
        legacySettings = JSON.parse(settings[0].data);
        validateLegacySettings(legacySettings!);
      }
      const ids = new Set<string>();
      const programs = new Set(data.programs.map((program) => program.id));
      for (const record of rows<{
        id: string;
        program_id: string;
        data: string;
      }>("SELECT * FROM google_exports", [], temp)) {
        const item: LegacyExport = JSON.parse(record.data);
        validateLegacyExport(item);
        if (
          ids.has(item.id) ||
          item.id !== record.id ||
          item.programId !== record.program_id ||
          !programs.has(item.programId)
        )
          throw invalid();
        if (item.program) {
          if (version < 4) item.program = upgradeLegacyProgram(item.program);
          validate_program(JSON.stringify(item.program));
          validateExecution(item.program);
          validateProgramCalculation(item.program, true);
        }
        ids.add(item.id);
        exports.push(item);
      }
    }
    const converted = version < 6 ? upgradeClientLibrary(data) : data;
    if (version < 7)
      converted.clients = (converted.clients ?? []).map(upgradeClientHistory);
    if (version < 8)
      converted.clients = (converted.clients ?? []).map((c) =>
        upgradeClientRm(c, converted.calculator ?? defaultCalculator()),
      );
    if (version < 9) {
      const conversion = await convertIntensityAsync({
        programs: converted.programs,
        calculator: converted.calculator,
      });
      converted.programs = conversion.programs;
      converted.calculator = conversion.calculator;
      converted.intensityConversion = conversion.report;
    }
    if (version < 12)
      converted.programs = recoverLegacyExecution(converted.programs, exports);
    validateLibrary(converted, false, false, false, false);
    const retained = new Set(converted.programs.map((p) => p.id));
    const agenda: Agenda =
      version >= 14 ? readAgenda(temp) : { events: [], jobs: [], link: null };
    if (agenda.link) agenda.link.active = false;
    candidate = {
      ...converted,
      agenda,
      legacySettings,
      exports: exports.filter((e) => retained.has(e.programId)),
      token: crypto.randomUUID(),
    };
    return {
      token: candidate.token,
      appointments: agenda.events.filter((e) => !e.deleted).length,
      subscriptionPlans: candidate.subscriptionPlans?.length ?? 0,
      clientSubscriptions: candidate.clientSubscriptions?.length ?? 0,
      exercises: data.exercises.length,
      tags: data.tags.length,
      folders: candidate.folders.length,
      programs: candidate.programs.length,
      excludedPrograms: data.programs.length - candidate.programs.length,
      intensityConversion: converted.intensityConversion,
      version,
    };
  } catch {
    throw invalid();
  } finally {
    temp?.close();
    if (pool.getFileNames().includes("/candidate.sqlite3"))
      pool.unlink("/candidate.sqlite3");
  }
}
function clientIds(source: Database) {
  return new Set(
    rows<{ id: string }>("SELECT id FROM clients", [], source).map((c) => c.id),
  );
}
function readAgenda(source = db): Agenda {
  const settings = rows<{ id: number; data: string }>(
    "SELECT * FROM calendar_settings",
    [],
    source,
  );
  ensureCalendar(
    !settings.length || (settings.length === 1 && settings[0].id === 1),
  );
  const link = settings.length ? JSON.parse(settings[0].data) : null;
  ensureCalendar(!settings.length || link);
  const events = rows<{ id: string; client_id: string | null; data: string }>(
    "SELECT * FROM calendar_events",
    [],
    source,
  ).map((row) => {
    const event = JSON.parse(row.data);
    ensureCalendar(row.id === event.id && row.client_id === event.clientId);
    return event;
  });
  const jobs = rows<{ id: string; data: string }>(
    "SELECT * FROM calendar_sync_queue",
    [],
    source,
  ).map((row) => {
    const job = JSON.parse(row.data);
    ensureCalendar(row.id === job.id);
    return job;
  });
  const data = { events, jobs, link };
  validateAgenda(data, clientIds(source));
  return data;
}
function persistAgenda(agenda: Agenda, before?: Agenda) {
  if (agenda.link && before?.link !== agenda.link)
    exec(
      "INSERT INTO calendar_settings(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      [JSON.stringify(agenda.link)],
    );
  const events = new Map(agenda.events.map((e) => [e.id, e]));
  const jobs = new Map(agenda.jobs.map((q) => [q.id, q]));
  for (const old of before?.jobs ?? []) {
    if (!jobs.has(old.id))
      exec("DELETE FROM calendar_sync_queue WHERE id=?", [old.id]);
    else if (jobs.get(old.id) === old) jobs.delete(old.id);
  }
  for (const old of before?.events ?? []) {
    if (!events.has(old.id))
      exec("DELETE FROM calendar_events WHERE id=?", [old.id]);
    else if (events.get(old.id) === old) events.delete(old.id);
  }
  for (const e of events.values())
    exec(
      "INSERT INTO calendar_events(id,client_id,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,client_id=excluded.client_id",
      [e.id, e.clientId, JSON.stringify(e)],
    );
  for (const q of jobs.values())
    exec(
      "INSERT INTO calendar_sync_queue(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      [q.id, JSON.stringify(q)],
    );
}

async function handle(r: Request) {
  if (r.action === "init") return (startup ??= initialize());
  await (startup ??= initialize());
  switch (r.action) {
    case "calendar":
      return readAgenda();
    case "saveAppointment":
    case "deleteAppointment":
    case "linkCalendar":
    case "startCalendarSync":
    case "finishCalendarSync":
    case "retryCalendarSync":
      return transaction(() => {
        const before = readAgenda();
        const agenda = changeAgenda(before, r, (id) => {
          const client = rows<{ data: string }>(
            "SELECT data FROM clients WHERE id=?",
            [id],
          )[0];
          return client ? (JSON.parse(client.data) as Client).name : undefined;
        });
        validateAgenda(agenda, clientIds(db));
        persistAgenda(agenda, before);
        return agenda;
      });
    case "saveSubscriptionPlan": {
      const data = snapshot();
      const plan = {
        ...r.input,
        name:
          typeof r.input.name === "string" ? r.input.name.trim() : r.input.name,
      };
      const plans = [
        ...(data.subscriptionPlans ?? []).filter((p) => p.id !== plan.id),
        plan,
      ];
      validateSubscriptions(
        plans,
        data.clientSubscriptions ?? [],
        (data.clients ?? []).map((c) => c.id),
      );
      transaction(() =>
        exec(
          "INSERT INTO subscription_plans(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
          [plan.id, JSON.stringify(plan)],
        ),
      );
      return snapshot();
    }
    case "saveClientSubscription": {
      const data = snapshot(),
        p = r.input.period;
      const existing = data.clientSubscriptions?.find((v) => v.id === p.id);
      if (
        typeof r.input.editing !== "boolean" ||
        r.input.editing !== !!existing ||
        (existing &&
          (existing.clientId !== p.clientId ||
            existing.planId !== p.planId ||
            existing.planName !== p.planName ||
            existing.durationDays !== p.durationDays))
      )
        throw new SubscriptionValidationError(
          "Abbonamento non modificabile: ricarica i dati.",
        );
      const plan = data.subscriptionPlans?.find((v) => v.id === p.planId);
      if (
        !existing &&
        (!plan ||
          plan.archived ||
          p.planName !== plan.name ||
          p.durationDays !== plan.durationDays)
      )
        throw new SubscriptionValidationError(
          "Il piano è cambiato o è archiviato. Selezionalo nuovamente.",
        );
      validateSubscriptions(
        data.subscriptionPlans ?? [],
        [...(data.clientSubscriptions ?? []).filter((v) => v.id !== p.id), p],
        (data.clients ?? []).map((c) => c.id),
      );
      transaction(() => writeSubscription(p));
      return snapshot();
    }
    case "deleteClientSubscription": {
      const existing = snapshot().clientSubscriptions?.find(
        (p) => p.id === r.input.id && p.clientId === r.input.clientId,
      );
      if (!existing)
        throw new SubscriptionValidationError(
          "Abbonamento non trovato per questo cliente.",
        );
      transaction(() =>
        exec("DELETE FROM client_subscriptions WHERE id=? AND client_id=?", [
          r.input.id,
          r.input.clientId,
        ]),
      );
      return snapshot();
    }

    case "seedDemoClient": {
      if (!import.meta.env.DEV)
        throw new UserError("VAL_INPUT", "Richiesta non disponibile.");
      const { demoClientId, demoDate, createDemoData, demoCounts } =
        await import("./demo-data");
      demoDate(r.input);
      const data = snapshot();
      if (data.clients?.some((c) => c.id === demoClientId))
        return {
          status: "exists",
          clientId: demoClientId,
          counts: demoCounts(data),
        };
      const demo = createDemoData(data, r.input);
      if (
        demo.folders.some((f) =>
          data.folders.some((existing) => existing.id === f.id),
        )
      )
        throw new UserError(
          "VAL_INPUT",
          "Identificativi demo già occupati: nessun dato modificato.",
        );
      const next = {
        ...data,
        clients: [...(data.clients ?? []), demo.client],
        folders: [...data.folders, ...demo.folders],
        programs: [...data.programs, ...demo.programs],
      };
      validateLibrary(next);
      transaction(() => {
        exec("INSERT INTO clients(id,data) VALUES(?,?)", [
          demo.client.id,
          JSON.stringify(demo.client),
        ]);
        insertFoldersAndPrograms({
          ...data,
          folders: demo.folders,
          programs: demo.programs,
        });
      });
      return {
        status: "created",
        clientId: demoClientId,
        counts: demoCounts(snapshot()),
      };
    }

    case "snapshot":
      return snapshot();
    case "clearPrograms":
      await pool.importDb("/previous.sqlite3", pool.exportFile(FILE));
      return transaction(() => {
        exec(
          "DELETE FROM google_exports; DELETE FROM program_rows; DELETE FROM program_sessions; DELETE FROM program_weeks; DELETE FROM programs;",
        );
        return snapshot();
      });
    case "resetPrograms":
      transaction(() => {
        exec(
          "DELETE FROM google_exports; DELETE FROM program_rows; DELETE FROM program_sessions; DELETE FROM program_weeks; DELETE FROM programs; UPDATE folders SET parent_id=NULL; DELETE FROM folders;",
        );
      });
      return snapshot();
    case "saveClassificationGroup":
    case "saveProgramTag": {
      if (r.action === "saveProgramTag") validateProgramTag(r.input);
      else validateDefinition(r.input);
      const d = { ...r.input, name: r.input.name.trim() };
      const table =
        r.action === "saveProgramTag"
          ? "program_tags"
          : "classification_groups";
      const existing = readDefinitions<ProgramTag>(table);
      if (
        existing.some(
          (x) =>
            x.id !== d.id &&
            x.name.toLocaleLowerCase("it") === d.name.toLocaleLowerCase("it"),
        )
      )
        throw new UserError(
          "VAL_INPUT",
          "Esiste già un elemento con questo nome.",
        );
      if (r.action === "saveProgramTag") {
        const t = r.input;
        if (existing.some((x) => x.id !== t.id && x.number === t.number))
          throw new UserError(
            "VAL_INPUT",
            "Questo numero è già assegnato a un tag.",
          );
        exec(
          "INSERT INTO program_tags(id,name,number,active) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,number=excluded.number,active=excluded.active",
          [d.id, d.name, t.number, Number(d.active)],
        );
      } else
        exec(
          "INSERT INTO classification_groups(id,name,active) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,active=excluded.active",
          [d.id, d.name, Number(d.active)],
        );
      return snapshot();
    }
    case "saveClassification": {
      validateClassification(r.input);
      const c = { ...r.input, name: r.input.name.trim() };
      const groups = readDefinitions<ClassificationGroup>(
        "classification_groups",
      );
      const group = groups.find((g) => g.id === c.group);
      const definitions = readClassifications(db, groups);
      const old = definitions.find((x) => x.id === c.id);
      if (!group || (!group.active && old?.group !== group.id))
        throw new UserError("VAL_INPUT", "Seleziona un gruppo attivo.");
      if (
        definitions.some(
          (other) =>
            other.id !== c.id &&
            other.name.trim().toLocaleLowerCase("it") ===
              c.name.toLocaleLowerCase("it"),
        )
      )
        throw new UserError(
          "VAL_INPUT",
          "Esiste già una classificazione con questo nome.",
        );
      exec(
        'INSERT INTO classifications(id,name,"group",active,color) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,"group"=excluded."group",active=excluded.active,color=excluded.color',
        [
          c.id,
          c.name,
          c.group,
          Number(c.active),
          c.color ?? classificationColor(c.id),
        ],
      );
      return snapshot();
    }
    case "saveTag": {
      validate_tag(JSON.stringify(r.input));
      const tag = { ...r.input, name: r.input.name.trim() };
      const existing = rows<Tag>("SELECT * FROM tags WHERE category=?", [
        tag.category,
      ]).find(
        (t) =>
          t.name.trim().toLocaleLowerCase("en-US") ===
          tag.name.toLocaleLowerCase("en-US"),
      );
      if (existing) return existing;
      exec("INSERT INTO tags(id,name,category) VALUES(?,?,?)", [
        tag.id,
        tag.name,
        tag.category,
      ]);
      return tag;
    }
    case "saveExercise": {
      validate_exercise(JSON.stringify(r.input));
      const e = { ...r.input, name: r.input.name.trim() };
      associations(
        e.tags,
        new Map(rows<Tag>("SELECT * FROM tags").map((t) => [t.id, t])),
      );
      if (e.classification_id != null) {
        const groups = readDefinitions<ClassificationGroup>(
          "classification_groups",
        );
        const c = readClassifications(db, groups).find(
          (c) => c.id === e.classification_id,
        );
        const old = rows<{ classification_id: string | null }>(
          "SELECT classification_id FROM exercises WHERE id=?",
          [e.id],
        )[0];
        if (
          !c ||
          ((!c.active || !groups.find((g) => g.id === c.group)?.active) &&
            old?.classification_id !== c.id)
        )
          throw new UserError("VAL_INPUT", "Classificazione non disponibile.");
      }
      if (
        rows<{ id: string; name: string }>(
          "SELECT id,name FROM exercises",
        ).some(
          (other) =>
            other.id !== e.id &&
            other.name.trim().toLocaleLowerCase("en-US") ===
              e.name.toLocaleLowerCase("en-US"),
        )
      )
        throw new UserError(
          "VAL_INPUT",
          "Esiste già un esercizio con questo nome.",
        );
      transaction(() => {
        exec(
          "INSERT INTO exercises(id,name,source_id,classification_id) VALUES(?,?,NULL,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,classification_id=excluded.classification_id",
          [e.id, e.name, e.classification_id ?? null],
        );
        exec("DELETE FROM exercise_tags WHERE exercise_id=?", [e.id]);
        insertAssociations(e);
        if (e.maximumReference !== undefined) {
          const ids = catalogIds();
          const config = readCalculator(db, ids);
          if (e.maximumReference === null)
            delete config.maximumReferences?.[e.id];
          else {
            if (
              !isClientLift(e.maximumReference) ||
              !ids.has(e.maximumReference)
            )
              throw new UserError(
                "VAL_INPUT",
                "Massimale di riferimento non valido.",
              );
            config.maximumReferences = {
              ...config.maximumReferences,
              [e.id]: e.maximumReference,
            };
          }
          writeCalculator(config);
        }
      });
      return;
    }
    case "saveFolder": {
      const folder = {
        ...r.input,
        name: r.input.name.trim(),
        updated_at: new Date().toISOString(),
      };
      validate_folder(JSON.stringify(folder));
      const folders = rows<Folder>("SELECT * FROM folders").filter(
        (f) => f.id !== folder.id,
      );
      try {
        const previous = rows<Folder>("SELECT * FROM folders WHERE id=?", [
          folder.id,
        ])[0];
        if (previous && previous.client_id !== folder.client_id)
          throw new Error(
            "Non è possibile cambiare il cliente di una cartella.",
          );
        validateFolders([...folders, folder]);
        validateClientLibrary({ ...snapshot(), folders: [...folders, folder] });
      } catch (e) {
        throw new UserError("VAL_INPUT", (e as Error).message);
      }
      exec(
        "INSERT INTO folders(id,name,parent_id,updated_at,client_id) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,parent_id=excluded.parent_id,updated_at=excluded.updated_at",
        [
          folder.id,
          folder.name,
          folder.parent_id,
          folder.updated_at,
          folder.client_id!,
        ],
      );
      return snapshot();
    }
    case "deleteFolder": {
      const folders = rows<Folder>("SELECT * FROM folders");
      if (
        !folders.some(
          (f) => f.id === r.input.id && f.client_id === r.input.clientId,
        )
      )
        throw new UserError(
          "VAL_INPUT",
          "Cartella non disponibile per questo cliente.",
        );
      validateClientLibrary(snapshot());
      const ids = [...descendants(folders, r.input.id)];
      transaction(() => {
        // Delete descendants explicitly to avoid SQLite's recursive-trigger depth limit.
        for (const id of ids.reverse())
          exec("DELETE FROM folders WHERE id=?", [id]);
      });
      return snapshot();
    }
    case "saveBodyMeasurement":
    case "deleteBodyMeasurement": {
      const data = snapshot();
      const client = data.clients?.find((c) => c.id === r.input.clientId);
      if (!client) throw new UserError("VAL_INPUT", "Cliente non disponibile.");
      let next: Client;
      try {
        next =
          r.action === "saveBodyMeasurement"
            ? saveBodyMeasurement(client, r.input.measurement, r.input.editing)
            : deleteBodyMeasurement(client, r.input.id);
        validateLibrary({
          ...data,
          clients: data.clients!.map((c) => (c.id === client.id ? next : c)),
        });
      } catch (error) {
        throw new UserError("VAL_INPUT", (error as Error).message);
      }
      transaction(() =>
        exec("UPDATE clients SET data=? WHERE id=?", [
          JSON.stringify(next),
          client.id,
        ]),
      );
      return snapshot();
    }
    case "prepareProgramMaximum": {
      pendingMaximum = undefined;
      const data = snapshot();
      try {
        const { program, client, changes } = prepareProgramMaximum(
          data,
          r.input,
        );
        const token = crypto.randomUUID();
        pendingMaximum = {
          token,
          program,
          client,
          before: maximumState(data, program.id, client.id),
        };
        return { token, changes };
      } catch (error) {
        throw new UserError("VAL_INPUT", (error as Error).message);
      }
    }
    case "confirmProgramMaximum": {
      const prepared = pendingMaximum;
      const data = snapshot();
      if (
        !prepared ||
        r.input.token !== prepared.token ||
        maximumState(data, prepared.program.id, prepared.client.id) !==
          prepared.before
      )
        throw new UserError(
          "VAL_INPUT",
          "I dati sono cambiati. Riprova a salvare.",
        );
      const { client, program } = prepared;
      validateLibrary({
        ...data,
        clients: data.clients!.map((c) => (c.id === client.id ? client : c)),
        programs: data.programs.map((p) => (p.id === program.id ? program : p)),
      });
      transaction(() => {
        exec("UPDATE clients SET data=? WHERE id=?", [
          JSON.stringify(client),
          client.id,
        ]);
        insertProgram(program);
      });
      pendingMaximum = undefined;
      return { program, client };
    }
    case "prepareClientRm": {
      pendingRm = undefined;
      const data = snapshot();
      const client = data.clients?.find((c) => c.id === r.input.clientId);
      if (!client) throw new UserError("VAL_INPUT", "Cliente non disponibile.");
      try {
        const calculator = data.calculator ?? defaultCalculator();
        const result = prepareRmChange(client, calculator, r.input);
        const token = crypto.randomUUID();
        pendingRm = {
          token,
          clientId: client.id,
          before: JSON.stringify(client),
          calculator: JSON.stringify(calculator),
          next: result.next,
        };
        return {
          token,
          exerciseId: r.input.exerciseId,
          before: result.before,
          after: result.after,
          reference: result.reference,
          needsConfirmation: result.needsConfirmation,
          deleting: r.input.deleteIds.length > 0,
        };
      } catch (e) {
        throw new UserError("VAL_INPUT", (e as Error).message);
      }
    }
    case "confirmClientRm": {
      const pending = pendingRm;
      const data = snapshot();
      if (
        !pending ||
        pending.token !== r.input.token ||
        JSON.stringify(data.clients?.find((c) => c.id === pending.clientId)) !==
          pending.before ||
        JSON.stringify(data.calculator ?? defaultCalculator()) !==
          pending.calculator
      )
        throw new UserError(
          "VAL_INPUT",
          "I dati sono cambiati. Torna alla modifica e prepara una nuova anteprima.",
        );
      validateLibrary({
        ...data,
        clients: data.clients!.map((c) =>
          c.id === pending.clientId ? pending.next : c,
        ),
      });
      transaction(() =>
        exec("UPDATE clients SET data=? WHERE id=?", [
          JSON.stringify(pending.next),
          pending.clientId,
        ]),
      );
      pendingRm = undefined;
      return snapshot();
    }
    case "saveClient": {
      const data = snapshot();
      validateClient(r.input);
      const existing = data.clients?.find((c) => c.id === r.input.id);
      if (
        existing &&
        (JSON.stringify(r.input.history) !== JSON.stringify(existing.history) ||
          JSON.stringify(r.input.rmCalculations) !==
            JSON.stringify(existing.rmCalculations) ||
          JSON.stringify(
            r.input.maxima.filter((m) => isClientLift(m.exercise_id)),
          ) !==
            JSON.stringify(
              existing.maxima.filter((m) => isClientLift(m.exercise_id)),
            ))
      )
        throw new UserError(
          "VAL_INPUT",
          "Gestisci le alzate principali dalla dashboard o dalla pagina Massimali.",
        );
      const client = existing
        ? { ...r.input, bodyMeasurements: existing.bodyMeasurements }
        : upgradeClientRm(
            r.input.history === undefined
              ? upgradeClientHistory(r.input)
              : r.input,
            data.calculator ?? defaultCalculator(),
          );
      const next = {
        ...data,
        clients: [
          ...(data.clients ?? []).filter((c) => c.id !== r.input.id),
          client,
        ],
      };
      validateLibrary(next);
      exec(
        "INSERT INTO clients(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
        [client.id, JSON.stringify(client)],
      );
      return snapshot();
    }
    case "refreshClientPrograms": {
      const data = snapshot();
      const { clientId, programIds } = r.input;
      const client = data.clients?.find((c) => c.id === clientId);
      if (
        !client ||
        !Array.isArray(programIds) ||
        !programIds.length ||
        new Set(programIds).size !== programIds.length
      )
        throw new UserError(
          "VAL_INPUT",
          "Seleziona almeno un programma del cliente.",
        );
      const selected = programIds.map((id) => {
        const program = data.programs.find(
          (p) => p.id === id && p.client_id === clientId,
        );
        if (!program)
          throw new UserError(
            "VAL_INPUT",
            "Programma non disponibile per questo cliente.",
          );
        return {
          ...program,
          updated_at: new Date().toISOString(),
          calculation: {
            config: structuredClone(data.calculator ?? defaultCalculator()),
            maxima: structuredClone(client.maxima),
            client_name: client.name,
            captured_at: new Date().toISOString(),
          },
        };
      });
      validateLibrary({
        ...data,
        programs: data.programs.map(
          (p) => selected.find((s) => s.id === p.id) ?? p,
        ),
      });
      transaction(() => {
        for (const program of selected)
          exec(
            "UPDATE programs SET calculation_data=?,updated_at=? WHERE id=?",
            [
              JSON.stringify(program.calculation),
              program.updated_at,
              program.id,
            ],
          );
      });
      return snapshot();
    }
    case "saveCalculator":
      try {
        validateCalculator(r.input);
        const ids = catalogIds();
        validateMaximumReferences(r.input, ids);
        // The exercise editor owns these associations, even with an older settings draft.
        r.input.maximumReferences = readCalculator(db, ids).maximumReferences;
      } catch (error) {
        throw new UserError("VAL_CALCULATOR", (error as Error).message);
      }
      writeCalculator(r.input);
      return snapshot();
    case "getProgram": {
      const program = readPrograms(db, r.input.id).find(
        (p) => p.id === r.input.id && p.client_id === r.input.clientId,
      );
      if (!program)
        throw new UserError("VAL_INPUT", "Programma non disponibile.");
      return program;
    }
    case "saveProgram": {
      const program = {
        ...r.input,
        name: r.input.name.trim(),
        updated_at: new Date().toISOString(),
      };
      validate_program(JSON.stringify(program));
      validateExecution(program);
      const data = snapshot();
      const previous = data.programs.find((p) => p.id === program.id);
      if (previous && previous.client_id !== program.client_id)
        throw new UserError(
          "VAL_INPUT",
          "Non è possibile cambiare il cliente di un programma.",
        );
      const client = data.clients?.find((c) => c.id === program.client_id);
      if (!client)
        throw new UserError(
          "VAL_INPUT",
          "Seleziona un cliente per il programma.",
        );
      if (!previous && !program.calculation)
        program.calculation = {
          config: structuredClone(data.calculator ?? defaultCalculator()),
          maxima: structuredClone(client.maxima),
          client_name: client.name,
          captured_at: new Date().toISOString(),
        };
      validateLibrary({
        ...data,
        programs: [
          ...data.programs.filter((p) => p.id !== program.id),
          program,
        ],
      });
      transaction(() => insertProgram(program));
      return program;
    }
    case "deleteProgram":
      if (
        typeof r.input.id !== "string" ||
        typeof r.input.clientId !== "string" ||
        !rows("SELECT 1 FROM programs WHERE id=? AND client_id=?", [
          r.input.id,
          r.input.clientId,
        ]).length
      )
        throw new UserError(
          "VAL_INPUT",
          "Programma non disponibile per questo cliente.",
        );
      transaction(() =>
        exec("DELETE FROM programs WHERE id=? AND client_id=?", [
          r.input.id,
          r.input.clientId,
        ]),
      );
      return snapshot();
    case "export":
      return pool.exportFile(FILE);
    case "exportPrevious":
      if (!pool.getFileNames().includes("/previous.sqlite3"))
        throw new UserError(
          "BACKUP_MISSING",
          "Non è ancora presente un backup precedente alla migrazione o al ripristino.",
        );
      return pool.exportFile("/previous.sqlite3");
    case "inspectBackup":
      return inspect(r.input);
    case "restore": {
      if (!candidate || candidate.token !== r.input) throw invalid();
      await pool.importDb("/previous.sqlite3", pool.exportFile(FILE));
      const c = candidate;
      const result = transaction(() => {
        exec(
          "DELETE FROM calendar_sync_queue; DELETE FROM calendar_events; DELETE FROM calendar_settings; DELETE FROM client_subscriptions; DELETE FROM subscription_plans; DELETE FROM google_exports; DELETE FROM google_settings; DELETE FROM program_rows; DELETE FROM program_sessions; DELETE FROM program_weeks; DELETE FROM programs; UPDATE folders SET parent_id=NULL; DELETE FROM folders; DELETE FROM clients; DELETE FROM calculator_settings; DELETE FROM exercise_tags; DELETE FROM exercises; DELETE FROM tags; DELETE FROM classifications; DELETE FROM classification_groups; DELETE FROM program_tags;",
        );
        insertDefinitions(c);
        insertClassifications(c.classifications);
        insertCatalog(c);
        insertLibrary(c);
        persistAgenda(c.agenda);
        if (c.legacySettings)
          exec("INSERT INTO google_settings(id,data) VALUES(1,?)", [
            JSON.stringify(c.legacySettings),
          ]);
        for (const item of c.exports)
          exec("INSERT INTO google_exports(id,program_id,data) VALUES(?,?,?)", [
            item.id,
            item.programId,
            JSON.stringify(item),
          ]);
        return snapshot();
      });
      intensityConversion = c.intensityConversion;
      pendingMaximum = undefined;
      candidate = undefined;
      return { ...result, intensityConversion };
    }
    default:
      throw new UserError("VAL_INPUT", "Richiesta non valida.");
  }
}
let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Request>) => {
  queue = queue.then(async () => {
    try {
      self.postMessage({ id: data.id, data: await handle(data) });
    } catch (e) {
      const error =
        e instanceof UserError
          ? e
          : e instanceof CalendarError ||
              e instanceof SubscriptionValidationError ||
              e instanceof ClassificationValidationError ||
              e instanceof IntensityReferenceError
            ? new UserError("VAL_INPUT", e.message)
            : typeof e === "string"
              ? new UserError("VAL_INPUT", e)
              : new UserError(
                  "DB_OPERATION",
                  "Operazione non riuscita. I dati del modulo sono stati mantenuti: verifica lo spazio disponibile e riprova.",
                );
      self.postMessage({
        id: data.id,
        error: { code: error.code, message: error.message },
      });
    }
  });
};
