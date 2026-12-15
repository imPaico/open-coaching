import { legacyRecords, restoreWithLegacyData } from "./legacy-backup";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openClient, startProgramDay } from "../client-navigation";
import { newRow } from "../../src/programs";
import { programFingerprint } from "../../src/intensity";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

async function bridge(page: Page) {
  await page.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (!String(url).includes("db.worker")) return;
        let id = -1;
        (window as any).ocRequest = (action: string, input: unknown) =>
          new Promise((resolve, reject) => {
            const current = id--;
            const listener = ({ data }: MessageEvent) => {
              if (data.id !== current) return;
              this.removeEventListener("message", listener);
              data.error
                ? reject(new Error(data.error.message))
                : resolve(data.data);
            };
            this.addEventListener("message", listener);
            this.postMessage({ id: current, action, input });
          });
      }
    };
  });
}
const request = (page: Page, action: string, input?: unknown): Promise<any> =>
  page.evaluate(
    ([a, i]) =>
      (window as any).ocRequest(
        a,
        a === "inspectBackup" ? new Uint8Array(Object.values(i as object)) : i,
      ),
    [action, input],
  );
const actual = (page: Page, field = "kg", set = 1) =>
  page.getByLabel(`Eseguito, serie ${set}, ${field}, riga 1`, { exact: true });
const saved = (page: Page) =>
  expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
async function start(page: Page) {
  await bridge(page);
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Eseguito prova");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await page
    .getByLabel("Esercizio, riga 1", { exact: true })
    .fill("Squat libero");
  await page.getByLabel("Sets, riga 1", { exact: true }).fill("2");
}
for (const width of [1487, 390]) {
  test(`intestazioni di sezione durante lo scorrimento ${width}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await start(page);
    await page.getByLabel("Sets, riga 1", { exact: true }).fill("8");
    const scroller = page
      .locator('.session-grid > [data-slot="table-container"]')
      .first();
    const prescription = page.locator(".sheet-section-label").nth(0);
    const execution = page.locator(".sheet-section-label").nth(1);
    const viewport = (await scroller.boundingBox())!;
    const prescriptionWidth = (await page
      .getByRole("columnheader", { name: "Prescrizione", exact: true })
      .boundingBox())!.width;
    await scroller.evaluate((element) => {
      element.scrollLeft = 200;
    });
    await expect
      .poll(async () =>
        Math.abs((await prescription.boundingBox())!.x - viewport.x - 12),
      )
      .toBeLessThan(2);
    await scroller.evaluate((element, offset) => {
      element.scrollLeft = offset;
    }, prescriptionWidth - 40);
    await expect
      .poll(async () => {
        const left = (await prescription.boundingBox())!;
        const right = (await execution.boundingBox())!;
        return left.x + left.width <= right.x;
      })
      .toBe(true);
    await scroller.evaluate((element, offset) => {
      element.scrollLeft = offset;
    }, prescriptionWidth + 240);
    await expect
      .poll(async () =>
        Math.abs((await execution.boundingBox())!.x - viewport.x - 12),
      )
      .toBeLessThan(2);
    const fixedLeft = viewport.x + 42 + (width > 700 ? 240 : 0);
    for (const section of ["thead", "tbody"]) {
      const estimate = page.locator(`${section} .execution-estimate`).first();
      const count = page.locator(`${section} .execution-count-column`).first();
      expect(
        Math.abs((await estimate.boundingBox())!.x - fixedLeft),
      ).toBeLessThan(2);
      expect(
        Math.abs((await count.boundingBox())!.x - fixedLeft - 100),
      ).toBeLessThan(2);
      expect(
        await estimate.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return element.contains(
            document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            ),
          );
        }),
      ).toBe(true);
    }
    const fixedRow = (await page
      .locator("tbody .row-handle")
      .first()
      .boundingBox())!;
    const fixedClip = {
      x: Math.ceil(fixedRow.x),
      y: Math.ceil(fixedRow.y),
      width: Math.floor(fixedLeft + 220 - Math.ceil(fixedRow.x)),
      height: Math.floor(fixedRow.height),
    };
    const fixedPixels = await page.screenshot({
      clip: fixedClip,
      animations: "disabled",
      caret: "hide",
    });
    await scroller.evaluate((element) => {
      element.scrollLeft += 80;
    });
    expect(
      await page.screenshot({
        clip: fixedClip,
        animations: "disabled",
        caret: "hide",
      }),
    ).toEqual(fixedPixels);
    await page.screenshot({ path: info.outputPath("colonne-fisse.png") });
    await page
      .getByRole("button", { name: "Aggiungi serie eseguita, riga 1" })
      .focus();
    await page.keyboard.press("Tab");
    await expect(actual(page)).toBeFocused();
    expect((await actual(page).boundingBox())!.x).toBeGreaterThanOrEqual(
      fixedLeft + 220,
    );
    await page.screenshot({ path: info.outputPath("sezione-eseguito.png") });
    if (width <= 700) {
      const exercise = page.getByLabel("Esercizio, riga 1", { exact: true });
      await exercise.focus();
      expect(
        await exercise.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return (
            document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            ) === element
          );
        }),
      ).toBe(true);
    }
    await scroller.evaluate((element) => {
      element.scrollLeft = 200;
    });
    await expect
      .poll(async () =>
        Math.abs((await prescription.boundingBox())!.x - viewport.x - 12),
      )
      .toBeLessThan(2);
    await page.screenshot({
      path: info.outputPath("sezione-prescrizione.png"),
    });
  });
  test(`eseguito: input, cronologia, conteggio e accessibilita ${width}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await start(page);
    const estimate = page.getByRole("cell", {
      name: "e1RM, riga 1",
      exact: true,
    });
    await expect(estimate).toHaveText("—");
    await expect(
      page.getByRole("columnheader", { name: "e1RM", exact: true }),
    ).toHaveAttribute("rowspan", "2");
    await expect(
      page.getByRole("columnheader", { name: "Prescrizione", exact: true }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("columnheader", { name: "Serie 1", exact: true }),
    ).toHaveAttribute("colspan", "3");
    await expect(
      page.getByRole("columnheader", { name: "Serie 2", exact: true }),
    ).toHaveCount(1);
    await actual(page).fill("72,5");
    await actual(page).press("Tab");
    await expect(actual(page, "reps")).toBeFocused();
    const sticky = await page
      .locator("tbody .exercise-column")
      .first()
      .boundingBox();
    const field = await actual(page, "reps").boundingBox();
    const viewport = await page
      .getByRole("region", { name: /^Griglia / })
      .first()
      .boundingBox();
    const handle = page.getByRole("button", {
      name: "Azioni riga 1",
      exact: true,
    });
    const handleBounds = await handle.boundingBox();
    const handleCell = await page
      .locator("tbody .row-handle")
      .first()
      .boundingBox();
    expect(sticky).not.toBeNull();
    expect(field).not.toBeNull();
    expect(viewport).not.toBeNull();
    expect(handleCell).not.toBeNull();
    expect(handleBounds).not.toBeNull();
    expect(Math.abs(handleCell!.x - viewport!.x)).toBeLessThan(2);
    expect(
      Math.abs(sticky!.x - (handleCell!.x + handleCell!.width)),
    ).toBeLessThan(2);
    expect(handleBounds!.x).toBeGreaterThanOrEqual(viewport!.x);
    expect(handleBounds!.x + handleBounds!.width).toBeLessThanOrEqual(
      sticky!.x + 1,
    );
    expect(field!.x).toBeGreaterThanOrEqual(sticky!.x + sticky!.width);
    expect(field!.x + field!.width).toBeLessThanOrEqual(
      viewport!.x + viewport!.width + 1,
    );
    await handle.click();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await actual(page, "reps").fill("5");
    await expect(estimate).toHaveText("—");
    await actual(page, "RPE").fill("8");
    await expect(estimate).toHaveText("89,4 kg");
    await actual(page).fill("");
    await expect(estimate).toHaveText("—");
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(estimate).toHaveText("89,4 kg");
    await expect(actual(page)).toBeFocused();
    await actual(page, "RPE").focus();
    await actual(page, "RPE").press("Shift+Tab");
    await expect(actual(page, "reps")).toBeFocused();
    await page.getByLabel("Commento coach, riga 1").fill("Buona esecuzione");
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(page.getByLabel("Commento coach, riga 1")).toHaveValue("");
    await page
      .getByRole("button", { name: "Ripristina modifica", exact: true })
      .click();
    await expect(page.getByLabel("Commento coach, riga 1")).toHaveValue(
      "Buona esecuzione",
    );
    await page.getByLabel("Sets, riga 1", { exact: true }).fill("1");
    await expect(actual(page, "kg", 2)).toHaveCount(1);
    await page
      .getByRole("button", { name: "Aggiungi serie eseguita, riga 1" })
      .click();
    await actual(page, "kg", 3).fill("70");
    await expect(estimate).toHaveText("89,4 kg");
    const remove = page.getByRole("button", {
      name: "Rimuovi ultima serie eseguita, riga 1",
    });
    await remove.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(actual(page, "kg", 3)).toHaveValue("70");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await remove.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page
      .getByRole("button", { name: "Rimuovi serie", exact: true })
      .click();
    await expect(actual(page, "kg", 3)).toHaveCount(0);
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(actual(page, "kg", 3)).toHaveValue("70");
    await saved(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await actual(page).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath("eseguito.png"),
      fullPage: true,
    });
    const before = (await request(page, "snapshot")).programs[0];
    expect(before.weeks[0].sessions[0].rows[0].execution.sets[0]).toEqual({
      weight: 72.5,
      reps: 5,
      rpe: 8,
      manual: { weight: true, reps: true, rpe: true },
    });
    await page.reload();
    await openClient(page);
    await page
      .getByRole("button", { name: "Eseguito prova", exact: true })
      .click();
    await expect(actual(page)).toHaveValue("72.5");
    await expect(estimate).toHaveText("89,4 kg");
    await expect(actual(page, "kg", 3)).toHaveValue("70");
    const backup = await request(page, "export");
    const preview = await request(page, "inspectBackup", backup);
    expect(preview.version).toBe(13);
    await request(page, "restore", preview.token);
    expect((await request(page, "snapshot")).programs[0]).toEqual(before);
  });
}

test("eseguito manuale: cancellazioni, isolamento cliente e validazione del backup", async ({
  page,
}, info) => {
  await start(page);
  await actual(page).fill("80");
  await actual(page, "reps").fill("4");
  await actual(page, "reps").fill("");
  await saved(page);
  const program = (await request(page, "snapshot")).programs[0],
    row = program.weeks[0].sessions[0].rows[0];
  expect(row.execution.sets[0]).toEqual({
    weight: 80,
    reps: null,
    rpe: null,
    manual: { weight: true, reps: true },
  });
  await expect(
    request(page, "saveProgram", { ...program, client_id: "wrong" }),
  ).rejects.toThrow();
  const bad = structuredClone(program);
  bad.weeks[0].sessions[0].rows[0].execution.sets[0].rpe = 11;
  await expect(request(page, "saveProgram", bad)).rejects.toThrow();
  expect((await request(page, "snapshot")).programs[0]).toEqual(program);
  const bytes = await request(page, "export");
  const file = info.outputPath("invalid-execution.sqlite3");
  writeFileSync(file, Buffer.from(Object.values(bytes) as number[]));
  execFileSync("python3", [
    "-c",
    `import sqlite3,sys;db=sqlite3.connect(sys.argv[1]);db.execute("UPDATE program_rows SET execution_data='{}'");db.commit();db.close()`,
    file,
  ]);
  await expect(
    request(page, "inspectBackup", [...readFileSync(file)]),
  ).rejects.toThrow();
  expect((await request(page, "snapshot")).programs[0]).toEqual(program);
  const preview = await request(page, "inspectBackup", bytes);
  await request(page, "restore", preview.token);
  expect((await request(page, "snapshot")).programs[0]).toEqual(program);
});

for (const fault of [false, true])
  test(`migrazione v11 con risultati, backup precedente e rollback ${fault}`, async ({
    page,
  }) => {
    await bridge(page);
    const program = {
      id: "p",
      client_id: "c",
      name: "Legacy",
      folder_id: null,
      updated_at: "2026-10-25T10:00:00.000Z",
      weeks: [
        {
          id: "w",
          name: "Settimana 1",
          sessions: [
            {
              id: "s",
              name: "Sessione",
              rows: [
                {
                  ...newRow(),
                  id: "r",
                  sets: 2,
                  exercise_name: "Squat libero",
                },
              ],
            },
          ],
        },
      ],
    };
    const cache = {
      id: "export",
      programId: "p",
      accountId: "account",
      email: "coach@example.com",
      folderId: "folder",
      createdAt: program.updated_at,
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
        read_at: program.updated_at,
        rows: {
          r: [
            { weight: 80, reps: 5, rpe: 8 },
            { weight: 75, reps: 5, rpe: 8 },
          ],
        },
      },
    };
    const quote = (value: unknown) =>
      `'${JSON.stringify(value).replaceAll("'", "''")}'`;
    const fixture =
      Array.from({ length: 11 }, (_, i) =>
        readFileSync(
          `src/migrations/${String(i + 1).padStart(3, "0")}.sql`,
          "utf8",
        ),
      ).join("\n") +
      `
      INSERT INTO clients VALUES('c',${quote({ id: "c", name: "Cliente", email: "", archived: false, maxima: [], history: [], rmCalculations: {} })});
      INSERT INTO programs(id,name,folder_id,updated_at,client_id) VALUES('p','Legacy',NULL,'${program.updated_at}','c');
      INSERT INTO program_weeks VALUES('w','p','Settimana 1',0);
      INSERT INTO program_sessions(id,week_id,name,position) VALUES('s','w','Sessione',0);
      INSERT INTO program_rows(id,session_id,position,exercise_id,exercise_name,classification_id,classification_name,classification_group,sets,reps,intensity,notes) VALUES('r','s',0,NULL,'Squat libero',NULL,'',NULL,2,NULL,'','');
      INSERT INTO google_exports VALUES('export','p',${quote(cache)});
    `;
    let injected = false;
    await page.route("**/assets/db.worker-*.js", async (route) => {
      const response = await route.fetch(),
        body = await response.text();
      const match = body.match(
        /([\w$]+)=new ([\w$]+)\.OpfsSAHPoolDb\([\w$]+\)/,
      )!;
      const code = injected
        ? fault
          ? "if(db.selectValue('PRAGMA user_version')!==11)throw new Error('rollback failed');"
          : ""
        : `db.exec({sql:${JSON.stringify(fixture)}});` +
          (fault
            ? "const run=db.exec.bind(db);db.exec=function(...args){const result=run(...args);if(String(typeof args[0]==='string'?args[0]:args[0]?.sql).includes('PRAGMA user_version=12'))throw new Error('fault');return result;};"
            : "");
      injected = true;
      await route.fulfill({
        response,
        body: body.replace(
          match[0],
          `${match[0]},((db,pool)=>{${code}})(${match[1]},${match[2]})`,
        ),
      });
    });
    await page.goto("/");
    if (fault) {
      await expect(page.getByRole("alert")).toBeVisible();
      await page.reload();
    }
    await expect(
      page.getByRole("heading", { name: "Clienti", exact: true }),
    ).toBeVisible();
    const previous = await request(page, "exportPrevious");
    const preview = await request(page, "inspectBackup", previous);
    expect(preview.version).toBe(11);
    const before = await request(page, "snapshot");
    expect(
      before.programs[0].weeks[0].sessions[0].rows[0].execution.sets[0].weight,
    ).toBe(80);
    await request(page, "restore", preview.token);
    expect(await request(page, "snapshot")).toEqual(before);
  });

test("rollback della scrittura locale, riprova e conservazione dati storici senza sovrascrivere l’eseguito", async ({
  page,
}) => {
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch(),
      body = await response.text();
    const match = body.match(/([\w$]+)=new ([\w$]+)\.OpfsSAHPoolDb\([\w$]+\)/)!;
    const code = `let fired=false;const run=db.exec.bind(db);db.exec=function(...args){const sql=String(typeof args[0]==='string'?args[0]:args[0]?.sql);const result=run(...args);if(!fired&&sql.startsWith('UPDATE program_rows SET execution_data=')&&args[0].bind[0]){fired=true;throw new Error('write fault');}return result;};`;
    await route.fulfill({
      response,
      body: body.replace(
        match[0],
        `${match[0]},((db)=>{${code}})(${match[1]})`,
      ),
    });
  });
  await start(page);
  await saved(page);
  const program = (await request(page, "snapshot")).programs[0],
    row = program.weeks[0].sessions[0].rows[0];
  const item = {
    id: "export-rollback",
    programId: program.id,
    accountId: "account",
    email: "coach@example.com",
    folderId: "folder",
    createdAt: new Date().toISOString(),
    fileId: "file",
    stage: "complete",
    mode: "link",
    recipient: "",
    program: null,
    sets: { [row.id]: 2 },
    manifest: {
      fingerprint: programFingerprint(program),
      client_id: program.client_id,
      rows: [{ id: row.id, sets: 2, exercise_id: null }],
    },
    results: {
      read_at: new Date().toISOString(),
      rows: {
        [row.id]: [
          { weight: 60, reps: 5, rpe: 8 },
          { weight: 55, reps: 6, rpe: 9 },
        ],
      },
    },
  };
  await restoreWithLegacyData(page, { item });
  expect((await request(page, "snapshot")).programs[0]).toEqual(program);
  const updated = structuredClone(program);
  const rows = updated.weeks[0].sessions[0].rows;
  rows[0].notes = "Nuova nota";
  rows.push({
    ...newRow(),
    classification_color: null,
    classification_group_name: null,
    exercise_name: "Panca",
    execution: {
      countManual: true,
      comment: "Seconda riga",
      sets: [{ weight: 75, reps: null, rpe: null, manual: { weight: true } }],
    },
  });
  await expect(request(page, "saveProgram", updated)).rejects.toThrow(
    /Operazione non riuscita/,
  );
  expect((await request(page, "snapshot")).programs[0]).toEqual(program);
  expect((await legacyRecords(page)).exports).toEqual([item]);
  await request(page, "saveProgram", updated);
  expect((await request(page, "snapshot")).programs[0].weeks).toEqual(
    updated.weeks,
  );
  expect((await legacyRecords(page)).exports).toEqual([item]);
});
