import { legacyRecords } from "./legacy-backup";
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { intensityFixture } from "../intensity-fixture";
import { clientLifts } from "../../src/client-history";

const literal = (v: unknown) =>
  v === null ? "NULL" : `'${String(v).replaceAll("'", "''")}'`;
function fixtureSql(hostile = false) {
  const f = intensityFixture();
  if (hostile) {
    f.programs[0].calculation!.config.rules.unshift({
      ...f.calculator.rules[0],
      id: "slow",
      pattern: "(a+)+",
      load: "e1rm",
    });
    f.programs[0].weeks[0].sessions[0].rows[0].intensity =
      "a".repeat(5000) + "!";
  }
  let sql = ["001", "002", "003", "004", "005", "006", "007", "008"]
    .map((n) => readFileSync(`src/migrations/${n}.sql`, "utf8"))
    .join("\n");
  sql += `INSERT INTO tags VALUES('custom:test','Test','custom'); INSERT INTO exercises VALUES('${clientLifts[0].id}','Squat',NULL,NULL); INSERT INTO exercise_tags VALUES('${clientLifts[0].id}','custom:test',NULL);`;
  for (const c of f.clients)
    sql += `INSERT INTO clients VALUES(${literal(c.id)},${literal(JSON.stringify(c))});`;
  sql += `INSERT INTO calculator_settings VALUES(1,${literal(JSON.stringify(f.calculator))});`;
  for (const p of f.programs) {
    sql += `INSERT INTO programs VALUES(${[p.id, p.name, p.folder_id, p.updated_at, p.client_id, JSON.stringify(p.calculation)].map(literal).join(",")});`;
    for (const w of p.weeks) {
      sql += `INSERT INTO program_weeks VALUES(${literal(w.id)},${literal(p.id)},${literal(w.name)},0);`;
      for (const s of w.sessions) {
        sql += `INSERT INTO program_sessions VALUES(${literal(s.id)},${literal(w.id)},${literal(s.name)},0);`;
        for (const [i, r] of s.rows.entries())
          sql += `INSERT INTO program_rows VALUES(${[r.id, s.id, i, r.exercise_id, r.exercise_name, r.classification_id, r.classification_name, r.classification_group, r.sets, r.reps, r.intensity, r.notes, r.calculation ? JSON.stringify(r.calculation) : null].map(literal).join(",")});`;
      }
    }
  }
  sql += `INSERT INTO google_exports VALUES('export','program',${literal(JSON.stringify(f.exported))});`;
  return sql;
}
async function bridge(page: Page) {
  await page.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (!String(url).includes("db.worker")) return;
        let sequence = -1;
        (window as any).ocRequest = (action: string, input: unknown) =>
          new Promise((resolve, reject) => {
            const id = sequence--;
            const listener = ({ data }: MessageEvent) => {
              if (data.id !== id) return;
              this.removeEventListener("message", listener);
              data.error
                ? reject(new Error(data.error.message))
                : resolve(data.data);
            };
            this.addEventListener("message", listener);
            this.postMessage({ id, action, input });
          });
      }
    };
  });
}
const request = (page: Page, action: string, input?: unknown): Promise<any> =>
  page.evaluate(
    ([action, input]) => (window as any).ocRequest(action, input),
    [action, input],
  );
async function routeDb(page: Page, code: () => string) {
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch(),
      body = await response.text();
    const match = body.match(/([\w$]+)=new [\w$]+\.OpfsSAHPoolDb\([\w$]+\)/)!;
    await route.fulfill({
      response,
      body: body.replace(
        match[0],
        `${match[0]},((db)=>{${code()}})(${match[1]})`,
      ),
    });
  });
}
for (const fault of [false, true])
  test(`v8→v9: conteggi, copia recuperabile, esportazioni storiche${fault ? ", rollback" : ""}`, async ({
    page,
  }, info) => {
    await bridge(page);
    let injected = false;
    await routeDb(page, () => {
      if (injected)
        return fault
          ? `if(db.selectValue("PRAGMA user_version")!==8||db.selectValue("SELECT intensity FROM program_rows WHERE id='row-0'")!=="77% e1rm")throw new Error("rollback failed");`
          : "";
      injected = true;
      return (
        `db.exec({sql:${JSON.stringify(fixtureSql())}});` +
        (fault
          ? `const original=db.exec.bind(db); db.exec=(o,...a)=>{const result=original(o,...a);if(o.sql?.includes('PRAGMA user_version=9'))throw new Error('migration fault');return result;};`
          : "")
      );
    });
    await page.goto("/");
    if (fault) {
      await expect(page.getByRole("alert")).toContainText("Impossibile aprire");
      await page.reload();
    }
    await expect(
      page.getByText(
        /Conversione al solo 1RM completata: 3 prescrizioni svuotate/,
      ),
    ).toBeVisible();
    const current = await request(page, "snapshot"),
      original = intensityFixture();
    const p = current.programs.find((p: any) => p.id === "program");
    expect(p.weeks[0].sessions[0].rows.map((r: any) => r.intensity)).toEqual([
      "",
      "",
      "",
      "@8",
      "80kg",
      "memo e1rm",
    ]);
    expect(
      p.weeks[0].sessions[0].rows.every(
        (r: any) => !("top_set" in r.calculation),
      ),
    ).toBe(true);
    expect(p.calculation.maxima[0].kg).toBe(175);
    expect(current.clients.map((c: any) => c.history[0].kg)).toEqual([
      100, 100,
    ]);
    // Unclassified rows acquire two nullable columns during migration v11.
    const other = original.programs[1];
    other.weeks[0].sessions[0].rows[0].classification_color = null;
    other.weeks[0].sessions[0].rows[0].classification_group_name = null;
    expect(current.programs.find((p: any) => p.id === "other")).toEqual(other);
    expect((await legacyRecords(page)).exports).toEqual([original.exported]);
    await page.evaluate(async () => {
      const request = (window as any).ocRequest;
      const previous = await request("exportPrevious");
      const preview = await request("inspectBackup", previous);
      if (
        preview.version !== 8 ||
        preview.intensityConversion.clearedIntensities !== 3 ||
        preview.intensityConversion.removedRules !== 6
      )
        throw new Error("previous archive lost");
      const now = await request("inspectBackup", await request("export"));
      if (now.version !== 13) throw new Error("wrong current version");
    });
    await page.unroute("**/assets/db.worker-*.js");
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Clienti", exact: true }),
    ).toBeVisible();
    expect(await request(page, "snapshot")).toEqual(current);
  });

test("backup v8: anteprima non mutante, ripristino atomico e round trip v13", async ({
  page,
}, info) => {
  await bridge(page);
  await routeDb(
    page,
    () =>
      `let armed=false, failed=false; const original=db.exec.bind(db); db.exec=(o,...a)=>{const result=original(o,...a);if(o.sql?.includes('DELETE FROM google_exports; DELETE FROM google_settings;'))armed=true;if(armed&&!failed&&o.sql?.startsWith('INSERT INTO calculator_settings')){failed=true;throw new Error('restore fault');}return result;};`,
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Clienti", exact: true }),
  ).toBeVisible();
  const before = await request(page, "snapshot");
  const file = info.outputPath("v8.sqlite3");
  execFileSync("python3", [
    "-c",
    "import sqlite3,sys;db=sqlite3.connect(sys.argv[1]);db.executescript(sys.argv[2]);db.close()",
    file,
    fixtureSql(),
  ]);
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(file);
  await expect(
    page.getByText(/3 prescrizioni verranno svuotate e 6 regole eliminate/),
  ).toBeVisible();
  expect(await request(page, "snapshot")).toEqual(before);
  await page
    .getByRole("button", { name: "Ripristina backup", exact: true })
    .click();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Operazione non riuscita",
  );
  expect(await request(page, "snapshot")).toEqual(before);
  const preview = await page.evaluate(
    async (bytes) =>
      (window as any).ocRequest("inspectBackup", new Uint8Array(bytes)),
    [...readFileSync(file)],
  );
  const saved = await request(page, "restore", preview.token);
  expect(saved.intensityConversion).toEqual({
    clearedIntensities: 3,
    removedRules: 6,
  });
  const roundTrip = await page.evaluate(async () => {
    const req = (window as any).ocRequest;
    const preview = await req("inspectBackup", await req("export"));
    if (preview.version !== 13 || preview.intensityConversion)
      throw new Error("unexpected reconversion");
    return req("restore", preview.token);
  });
  expect(roundTrip.programs).toEqual(saved.programs);
  expect((await legacyRecords(page)).exports).toEqual([
    intensityFixture().exported,
  ]);
  const invalid = structuredClone(saved.calculator);
  invalid.rules[0].load = "top_weight";
  await expect(request(page, "saveCalculator", invalid)).rejects.toThrow(
    /non sono più supportate/,
  );
});

test("regex legacy costosa: conversione interrompibile senza scritture", async ({
  page,
}) => {
  await bridge(page);
  let injected = false;
  await routeDb(page, () => {
    if (injected) return "";
    injected = true;
    return `db.exec({sql:${JSON.stringify(fixtureSql(true))}});`;
  });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(
    "Tempo di calcolo superato",
  );
  await page.reload();
  await expect(page.getByRole("alert")).toContainText(
    "Tempo di calcolo superato",
  );
});
