import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { build } from "vite";
import { readFileSync } from "node:fs";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { convertIntensity } from "../src/intensity-migration.ts";
import { newProgram, newWeek, newSession, newRow } from "../src/programs.ts";
import { initialExecution } from "../src/program-execution.ts";
import { programFingerprint } from "../src/intensity.ts";
const sqlite3 = await sqlite3InitModule();

// Exercise the real worker, SQL migrations and Rust validators in Node. Only
// browser plumbing is substituted. Playwright covers actual OPFS and Web Locks.
const result = await build({
  configFile: false,
  logLevel: "error",
  envFile: false,
  build: {
    write: false,
    minify: false,
    target: "esnext",
    lib: { entry: "src/db.worker.ts", formats: ["iife"], name: "worker" },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
  plugins: [
    {
      name: "test-storage",
      enforce: "pre",
      resolveId(id) {
        if (
          id === "@sqlite.org/sqlite-wasm" ||
          id.endsWith(".wasm?url") ||
          id === "./intensity-client"
        )
          return "\0worker-fixture:" + id;
      },
      load(id) {
        if (!id.startsWith("\0worker-fixture:")) return;
        if (id.endsWith("intensity-client"))
          return "export const convertIntensityAsync = async (input) => globalThis.convertIntensityForTest(input)";
        if (id.endsWith("?url")) return "export default globalThis.coreForTest";
        return "export default async ()=>globalThis.sqliteForTest";
      },
    },
  ],
});
const output = (Array.isArray(result) ? result[0] : result).output.find(
  (item) => item.isEntry,
);

function startWorker(t, seed) {
  const files = new Map();
  const active = new Map();
  const sqlitePool = {
    OpfsSAHPoolDb: class extends sqlite3.oo1.DB {
      constructor(filename) {
        super();
        if (files.has(filename)) {
          const bytes = files.get(filename);
          const rc = sqlite3.capi.sqlite3_deserialize(
            this.pointer,
            "main",
            sqlite3.wasm.allocFromTypedArray(bytes),
            bytes.length,
            bytes.length,
            sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE |
              sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE,
          );
          if (rc !== 0) throw new Error("Cannot deserialize fixture");
        }
        active.set(filename, this);
      }
    },
    exportFile(filename) {
      return active.has(filename)
        ? sqlite3.capi.sqlite3_js_db_export(active.get(filename).pointer)
        : files.get(filename);
    },
    async importDb(filename, bytes) {
      files.set(filename, bytes.slice());
    },
    getFileNames() {
      return [...new Set([...files.keys(), ...active.keys()])];
    },
    unlink(filename) {
      files.delete(filename);
      active.delete(filename);
    },
  };

  if (seed) files.set("/coaching.sqlite3", seed);
  t.after(() => {
    for (const db of active.values()) db.close();
  });
  const pending = new Map();
  let number = 0;
  const self = {
    postMessage({ id, data, error }) {
      const { resolve, reject } = pending.get(id);
      pending.delete(id);
      if (error)
        reject(Object.assign(new Error(error.message), { code: error.code }));
      else resolve(structuredClone(data));
    },
  };
  runInNewContext(
    output.code,
    {
      self,
      sqliteForTest: { installOpfsSAHPoolVfs: async () => sqlitePool },
      coreForTest: readFileSync("./src/wasm/training_core_bg.wasm"),
      convertIntensityForTest: convertIntensity,
      AbortSignal,
      navigator: {
        locks: { request: async (_, __, fn) => fn({}) },
        storage: { getDirectory: () => {} },
      },
      Uint8Array,
      TextEncoder,
      TextDecoder,
      URL,
      crypto,
      structuredClone,
      console,
    },
    { filename: "db.worker.js" },
  );
  function request(action, input) {
    const id = ++number;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      self.onmessage({ data: { id, action, input: structuredClone(input) } });
    });
  }

  return { request, current: () => active.get("/coaching.sqlite3") };
}

test("fresh storage contains all exercises and rejects retired integration actions", async (t) => {
  const { request } = startWorker(t);
  const data = await request("init");
  assert.equal(data.exercises.length, 876);
  for (const action of [
    "getDriveSettings",
    "saveDriveSettings",
    "listGoogleExports",
    "saveGoogleExport",
    "applyGoogleResults",
    "discardGoogleExport",
  ]) {
    await assert.rejects(request(action), {
      code: "VAL_INPUT",
      message: "Richiesta non valida.",
    });
  }
});

test("scoped program reads preserve position, execution and client isolation across a restore", async (t) => {
  const { request } = startWorker(t);
  const ids = [];
  for (let i = 0; i < 2; ++i) {
    const clientId = "client" + i;
    await request("saveClient", {
      id: clientId,
      name: clientId,
      email: "",
      archived: false,
      maxima: [],
    });
    for (let j = 0; j < 2; ++j) {
      const p = newProgram("Program " + j, null, clientId);
      p.weeks = Array.from({ length: 3 }, (_, wi) => {
        const w = newWeek("Week " + wi, true);
        w.sessions = [0, 2, 5].map((day_index) => {
          const s = newSession("Day " + day_index);
          s.day_index = day_index;
          s.rows = Array.from({ length: 4 }, (_, ri) => {
            const row = newRow();
            row.exercise_name =
              "Squat " + i + "-" + j + "-" + wi + "-" + day_index + "-" + ri;
            row.sets = 2;
            row.execution = initialExecution(row);
            row.execution.sets[0].weight = 100 + ri;
            row.execution.sets[0].manual.weight = true;
            row.execution.comment = "Conservare";
            return row;
          });
          return s;
        });
        return w;
      });
      ids.push({ id: p.id, clientId });
      await request("saveProgram", p);
    }
  }
  const snapshot = await request("snapshot");
  assert.ok(snapshot.programs.length === 4, "program count");
  for (const input of ids) {
    const full = snapshot.programs.find((p) => p.id === input.id);
    const single = await request("getProgram", input);
    assert.deepEqual(single, full);
    assert.ok(
      full.weeks.length === 3 && full.weeks[1].sessions.length === 3,
      "week structure",
    );
    const row = single.weeks[1].sessions[2].rows[2];
    assert.ok(row.exercise_name.endsWith("-1-5-2"), "order");
    assert.ok(
      row.execution.sets[0].weight === 102 &&
        row.execution.comment === "Conservare",
      "execution",
    );
  }
  const wrongOwner = { ...ids[0], clientId: ids[3].clientId };
  for (const action of ["getProgram", "deleteProgram"]) {
    await assert.rejects(request(action, wrongOwner), { code: "VAL_INPUT" });
  }
  const bytes = await request("export");
  const preview = await request("inspectBackup", bytes);
  assert.ok(preview.version === 14 && preview.programs === 4, "inspect");
  const afterDelete = await request("deleteProgram", ids[1]);
  assert.ok(afterDelete.programs.length === 3, "delete");
  const restored = await request("restore", preview.token);
  assert.deepEqual(restored.programs, snapshot.programs);
  const previous = await request(
    "inspectBackup",
    await request("exportPrevious"),
  );
  assert.ok(previous.programs === 3, "safety copy");
});
function fixture(version, customize) {
  const legacy = new sqlite3.oo1.DB();
  try {
    for (let i = 1; i <= version; i++)
      legacy.exec(
        readFileSync(
          "src/migrations/" + String(i).padStart(3, "0") + ".sql",
          "utf-8",
        ),
      );
    legacy.exec(
      "INSERT INTO tags VALUES('t','Test','custom'); INSERT INTO exercises(id,name,source_id) VALUES('exercise','Test',NULL); INSERT INTO exercise_tags VALUES('exercise','t',NULL)",
    );
    if (version >= 3) {
      legacy.exec({
        sql: "INSERT INTO google_settings VALUES(1,?)",
        bind: [
          JSON.stringify({
            enabled: true,
            accountId: "account",
            email: "test@example.com",
            folderId: "folder",
            folderName: "Old",
          }),
        ],
      });
    }
    const updated_at = "2026-10-25T10:00:00.000Z";
    if (version >= 5) {
      const client = {
        id: "c",
        name: "Cliente",
        email: "",
        archived: false,
        maxima: [],
      };
      if (version >= 7) client.history = [];
      if (version >= 8) client.rmCalculations = {};
      legacy.exec({
        sql: "INSERT INTO clients VALUES('c',?)",
        bind: [JSON.stringify(client)],
      });
      legacy.exec({
        sql: "INSERT INTO programs(id,name,folder_id,updated_at,client_id) VALUES('p','Legacy',NULL,?,'c')",
        bind: [updated_at],
      });
    } else if (version >= 2)
      legacy.exec({
        sql: "INSERT INTO programs VALUES('p','Legacy',NULL,?)",
        bind: [updated_at],
      });
    if (version >= 2) {
      legacy.exec(
        "INSERT INTO program_weeks VALUES('w','p','Settimana 1',0); INSERT INTO program_sessions(id,week_id,name,position) VALUES('s','w','Sessione',0)",
      );
      if (version < 4)
        legacy.exec(
          "INSERT INTO program_rows VALUES('r','s',0,NULL,'Squat libero','4x5','8','')",
        );
      else
        legacy.exec(
          "INSERT INTO program_rows(id,session_id,position,exercise_id,exercise_name,classification_id,classification_name,classification_group,sets,reps,intensity,notes) VALUES('r','s',0,NULL,'Squat libero',NULL,'',NULL,2,NULL,'','')",
        );
    }
    if (version >= 5) {
      const row = {
        ...newRow(),
        id: "r",
        exercise_name: "Squat libero",
        sets: 2,
      };
      const program = {
        id: "p",
        client_id: "c",
        name: "Legacy",
        updated_at,
        folder_id: null,
        weeks: [
          {
            id: "w",
            name: "Settimana 1",
            sessions: [{ id: "s", name: "Sessione", rows: [row] }],
          },
        ],
      };
      const historical = {
        id: "export",
        programId: "p",
        accountId: "account",
        email: "test@example.com",
        folderId: "folder",
        createdAt: updated_at,
        fileId: "file",
        stage: "complete",
        mode: "link",
        recipient: "",
        program: null,
        sets: { r: 2 },
        manifest: {
          fingerprint: programFingerprint(program),
          client_id: "c",
          rows: [{ id: "r", sets: 2, exercise_id: null }],
        },
        results: {
          read_at: updated_at,
          rows: {
            r: [
              { weight: 80, reps: 5, rpe: 8 },
              { weight: 75, reps: 5, rpe: 8 },
            ],
          },
        },
      };
      legacy.exec({
        sql: "INSERT INTO google_exports VALUES('export','p',?)",
        bind: [JSON.stringify(historical)],
      });
      if (version >= 12) {
        const execution = initialExecution(row);
        execution.sets[0].weight = 120;
        execution.sets[0].manual.weight = true;
        legacy.exec({
          sql: "UPDATE program_rows SET execution_data=? WHERE id='r'",
          bind: [JSON.stringify(execution)],
        });
      }
    }
    customize?.(legacy);
    return sqlite3.capi.sqlite3_js_db_export(legacy.pointer);
  } finally {
    legacy.close();
  }
}

for (let version = 1; version <= 14; version++)
  test(
    "restore v" +
      version +
      " preserves historical data and current manual sets",
    async (t) => {
      const { request, current } = startWorker(t, fixture(13));
      const preview = await request("inspectBackup", fixture(version));
      assert.equal(preview.version, version);
      assert.equal(preview.programs, version >= 5 ? 1 : 0);
      assert.equal(
        preview.excludedPrograms,
        version >= 2 && version < 5 ? 1 : 0,
      );
      const restored = await request("restore", preview.token);
      assert.equal(restored.exercises[0].name, "Test");
      assert.equal(restored.programs.length, version >= 5 ? 1 : 0);
      if (version >= 5) {
        const row = restored.programs[0].weeks[0].sessions[0].rows[0];
        assert.equal(row.execution?.sets[0].weight, version >= 12 ? 120 : 80);
      }
      const db = current();
      assert.equal(db.selectValue("PRAGMA user_version"), 14);
      assert.equal(
        db.selectValue("SELECT count(*) FROM google_settings"),
        version >= 3 ? 1 : 0,
      );
      assert.equal(
        db.selectValue("SELECT count(*) FROM google_exports"),
        version >= 5 ? 1 : 0,
      );
    },
  );

for (let version = 1; version <= 13; version++)
  test(`startup migrates v${version} with an untouched previous archive`, async (t) => {
    const source = fixture(version);
    const { request, current } = startWorker(t, source);
    const data = await request("init");
    assert.equal(data.exercises[0].name, "Test");
    assert.equal(data.programs.length, version >= 5 ? 1 : 0);
    if (version >= 5)
      assert.equal(
        data.programs[0].weeks[0].sessions[0].rows[0].execution.sets[0].weight,
        version >= 12 ? 120 : 80,
      );
    assert.equal(current().selectValue("PRAGMA user_version"), 14);
    const previous = await request("exportPrevious");
    assert.deepEqual(previous, source);
    assert.equal((await request("inspectBackup", previous)).version, version);
  });

test("failed restoration rolls back the transaction and keeps the preview available", async (t) => {
  const { request, current } = startWorker(t, fixture(13));
  const preview = await request("inspectBackup", fixture(1));
  const before = await request("snapshot");
  const db = current();
  const exec = db.exec.bind(db);
  let failed = false;
  db.exec = function (...args) {
    const result = exec(...args);
    if (!failed && args[0]?.sql?.startsWith("INSERT INTO tags")) {
      failed = true;
      throw new Error("Injected restore fault");
    }
    return result;
  };
  await assert.rejects(request("restore", preview.token), {
    code: "DB_OPERATION",
  });
  assert.ok(failed);
  assert.deepEqual(await request("snapshot"), before);
  const after = await request("restore", preview.token);
  assert.equal(after.programs.length, 0);
});

test("RM, body measurements and subscription terms survive client changes and backup", async (t) => {
  const { request } = startWorker(t);
  const clientId = "c";
  const exerciseId = "fedb:Barbell_Full_Squat";
  const client = {
    id: clientId,
    name: "Cliente",
    email: "",
    archived: false,
    maxima: [],
  };
  await request("saveClient", client);
  const change = {
    clientId,
    exerciseId,
    step: 2.5,
    deleteIds: [],
    upserts: [
      {
        editing: false,
        measurement: {
          id: "rm",
          exercise_id: exerciseId,
          kg: 125,
          reps: 1,
          step: 2.5,
          date: "2026-10-25",
        },
      },
    ],
  };
  const stale = await request("prepareClientRm", change);
  const measurement = {
    id: "body",
    date: "2026-10-25",
    values: { armLeft: 34, neck: 38 },
  };
  const measured = await request("saveBodyMeasurement", {
    clientId,
    measurement,
    editing: false,
  });
  assert.deepEqual(measured.clients[0].history, []);
  await assert.rejects(request("confirmClientRm", { token: stale.token }), {
    code: "VAL_INPUT",
  });
  const rm = await request("prepareClientRm", change);
  const confirmed = await request("confirmClientRm", { token: rm.token });
  assert.equal(confirmed.clients[0].maxima[0].kg, 125);
  assert.deepEqual(confirmed.clients[0].bodyMeasurements, [measurement]);
  const plan = {
    id: "plan",
    name: "Mensile",
    durationDays: 30,
    priceCents: 5000,
    archived: false,
  };
  const period = {
    id: "sub",
    clientId,
    planId: plan.id,
    planName: plan.name,
    durationDays: plan.durationDays,
    startDate: "2026-10-01",
    endDate: "2026-10-30",
    priceCents: 4700,
    paid: true,
  };
  await request("saveSubscriptionPlan", plan);
  await request("saveClientSubscription", { period, editing: false });
  await assert.rejects(
    request("saveClientSubscription", {
      period: { ...period, id: "duplicate" },
      editing: false,
    }),
    { code: "VAL_INPUT" },
  );
  const changed = await request("saveSubscriptionPlan", {
    ...plan,
    name: "Nuovo",
    priceCents: 6500,
    archived: true,
  });
  assert.deepEqual(changed.clientSubscriptions, [period]);
  const preview = await request("inspectBackup", await request("export"));
  await request("deleteClientSubscription", { id: period.id, clientId });
  await request("deleteBodyMeasurement", { id: measurement.id, clientId });
  const restored = await request("restore", preview.token);
  assert.deepEqual(restored.clients, confirmed.clients);
  assert.deepEqual(restored.clientSubscriptions, [period]);
  assert.deepEqual(restored.subscriptionPlans, changed.subscriptionPlans);
});

test("calendar migration preserves v13 manual maximum associations through restore", async (t) => {
  const source = fixture(13, (db) => {
    db.exec({
      sql: "UPDATE program_rows SET calculation_data=? WHERE id='r'",
      bind: [JSON.stringify({ maximum_id: "exercise" })],
    });
  });
  const { request } = startWorker(t, source);
  const reference = (data) =>
    data.programs[0].weeks[0].sessions[0].rows[0].calculation.maximum_id;
  assert.equal(reference(await request("init")), "exercise");
  assert.deepEqual(await request("exportPrevious"), source);
  const preview = await request("inspectBackup", await request("export"));
  assert.equal(preview.version, 14);
  assert.equal(reference(await request("restore", preview.token)), "exercise");
});

test("calendar migration rolls back partial DDL when a v14 table cannot be created", async (t) => {
  const source = fixture(13, (db) =>
    db.exec("CREATE TABLE calendar_settings(id INTEGER PRIMARY KEY)"),
  );
  const { request, current } = startWorker(t, source);
  await assert.rejects(request("init"));
  const db = current();
  assert.equal(db.selectValue("PRAGMA user_version"), 13);
  assert.equal(
    db.selectValue("SELECT count(*) FROM sqlite_master WHERE name='calendar_events'"),
    0,
  );
  assert.equal(db.selectValue("SELECT count(*) FROM program_rows"), 1);
});

test("calendar mutations are atomic, coalesced and survive interruption, restore and delayed replies", async (t) => {
  const { request, current } = startWorker(t, fixture(13));
  await request("init");
  const event = {
    title: "Prova",
    start: "2026-12-14T15:00",
    end: "2026-12-14T16:00",
    allDay: false,
    clientId: "c",
    location: "",
    description: "",
  };
  const empty = { events: [], jobs: [], link: null };
  await assert.rejects(
    request("saveAppointment", { event: { ...event, clientId: "missing" } }),
  );
  current().exec(
    "CREATE TRIGGER fail_queue BEFORE INSERT ON calendar_sync_queue BEGIN SELECT RAISE(ABORT,'fault'); END;",
  );
  await assert.rejects(request("saveAppointment", { event }));
  current().exec("DROP TRIGGER fail_queue");
  assert.deepEqual(await request("calendar"), empty);
  const first = (await request("saveAppointment", { event })).events[0];
  assert.equal(first.clientName, "Cliente");
  assert.deepEqual(await request("deleteAppointment", first), empty);
  const link = {
    calendarId: "demo@group.calendar.google.com",
    accountId: "1234",
    active: true,
  };
  await request("linkCalendar", link);
  const previous = (await request("saveAppointment", { event })).events[0];
  await assert.rejects(
    request("startCalendarSync", { ...previous, ...link, accountId: "wrong" }),
  );
  await request("startCalendarSync", { ...previous, ...link });
  const second = await request("saveAppointment", {
    event: { ...event, title: "Cambiato" },
    previous,
  });
  assert.equal(second.jobs.length, 1);
  assert.equal(second.jobs[0].attempted, previous.revision);
  await assert.rejects(request("saveAppointment", { event, previous }));
  const preview = await request("inspectBackup", await request("export"));
  assert.equal(preview.appointments, 1);
  assert.equal(preview.version, 14);
  await request("restore", preview.token);
  const after = await request("calendar");
  assert.equal(after.link.active, false);
  assert.deepEqual(after.jobs, second.jobs);
  assert.deepEqual(after.events, second.events);
  await assert.rejects(
    request("startCalendarSync", { ...second.events[0], ...link }),
  );
  await request("linkCalendar", link);
  const updated = await request("finishCalendarSync", {
    ...previous,
    ok: true,
    etag: '"v1"',
  });
  assert.equal(updated.jobs.length, 1);
  assert.equal(updated.events[0].title, "Cambiato");
  assert.equal(updated.events[0].etag, '"v1"');
  await request("startCalendarSync", { ...updated.events[0], ...link });
  const deleted = await request("deleteAppointment", updated.events[0]);
  assert.ok(deleted.events[0].deleted);
  const ack = await request("finishCalendarSync", {
    ...updated.events[0],
    ok: true,
    etag: '"v2"',
  });
  assert.equal(ack.events[0].etag, '"v2"');
  assert.ok(ack.events[0].deleted);
  await request("startCalendarSync", { ...ack.events[0], ...link });
  assert.deepEqual(
    await request("finishCalendarSync", {
      ...ack.events[0],
      ok: true,
      etag: null,
    }),
    { ...empty, link },
  );
  await request("restore", (await request("inspectBackup", fixture(13))).token);
  assert.deepEqual(await request("calendar"), empty);
});

test("calendar rejects malformed backup metadata and missing references before replacing data", async (t) => {
  const { request } = startWorker(t, fixture(14));
  await request("init");
  const event = {
    title: "Controllo",
    start: "2027-01-02",
    end: "2027-01-04",
    allDay: true,
    clientId: "c",
    location: "",
    description: "",
  };
  const data = await request("saveAppointment", { event });
  const original = await request("export");
  for (const sql of [
    "UPDATE calendar_events SET data=json_set(data,'$.clientId','missing')",
    "UPDATE calendar_events SET data=json_set(data,'$.end','2027-01-02')",
    "DELETE FROM calendar_sync_queue",
    "UPDATE calendar_sync_queue SET data=json_set(data,'$.retryAt',-1)",
    "INSERT INTO calendar_settings VALUES(1,'{}')",
  ]) {
    const copy = startWorker(t, original);
    await copy.request("init");
    const db = copy.current();
    db.exec(sql);
    const bytes = sqlite3.capi.sqlite3_js_db_export(db.pointer);
    await assert.rejects(
      request("inspectBackup", bytes),
      {
        code: "BACKUP_INVALID",
      },
      sql,
    );
    assert.deepEqual(await request("calendar"), data);
  }
});

test("massimale dalla griglia: isolamento, conferma obsoleta, rollback SQL e riuso dal profilo", async (t) => {
  const { request, current } = startWorker(t);
  await request("init");
  const clientId = "athlete";
  await request("saveClient", {
    id: clientId,
    name: "Atleta",
    archived: false,
    email: "",
    maxima: [],
  });
  const create = async (name) => {
    const p = newProgram(name, null, clientId);
    const session = newSession();
    session.day_index = 0;
    session.rows[0].intensity = "80%";
    p.weeks[0].sessions = [session];
    return request("saveProgram", p);
  };
  const a = await create("Primo"),
    b = await create("Secondo");
  const input = (p) => ({
    clientId,
    programId: p.id,
    rowId: p.weeks[0].sessions[0].rows[0].id,
    exerciseId: "fedb:Pullups",
  });
  const add = {
    ...input(a),
    measurement: { kg: 40, step: 1, date: "2026-03-10" },
  };
  const prepare = (i) => request("prepareProgramMaximum", i);
  const confirm = ({ token }) => request("confirmProgramMaximum", { token });
  await assert.rejects(prepare({ ...add, clientId: "wrong" }));
  await assert.rejects(prepare({ ...add, rowId: input(b).rowId }));
  await assert.rejects(
    prepare({ ...add, measurement: { ...add.measurement, kg: -1 } }),
  );
  const stale = await prepare(add);
  await request("saveProgram", { ...a, name: "Modificato" });
  await assert.rejects(confirm(stale), /cambiati/);
  const initial = await request("snapshot");
  const preview = await prepare(add);
  assert.deepEqual(await request("snapshot"), initial);
  current().exec(
    "CREATE TRIGGER reject_maximum BEFORE UPDATE ON programs BEGIN SELECT RAISE(ABORT,'rollback'); END",
  );
  await assert.rejects(confirm(preview));
  current().exec("DROP TRIGGER reject_maximum");
  assert.deepEqual(await request("snapshot"), initial);
  const { program, client } = await confirm(await prepare(add));
  assert.equal(client.maxima.length, 1);
  assert.equal(program.calculation.maxima[0].kg, 40);
  assert.deepEqual(program.calculation.config, a.calculation.config);
  assert.equal(program.calculation.captured_at, a.calculation.captured_at);
  assert.deepEqual(
    (await request("getProgram", { id: b.id, clientId })).calculation,
    b.calculation,
  );
  await assert.rejects(prepare({ ...add, ...input(b) }), /già registrato/);
  const reused = await confirm(await prepare(input(b)));
  assert.deepEqual(reused.client, client);
  assert.deepEqual(reused.program.calculation.maxima, client.maxima);
  const invalid = structuredClone(program);
  invalid.weeks[0].sessions[0].rows[0].calculation.maximum_id = "unknown";
  await assert.rejects(request("saveProgram", invalid));
});
