import { startProgramDay } from "../client-navigation";
import { openClient } from "../client-navigation";
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

for (const failMigration of [false, true]) {
  test(`migrazione archivio v1 esistente${failMigration ? " con rollback e riavvio" : ""}`, async ({
    page,
  }) => {
    const schema = readFileSync("src/migrations/001.sql", "utf8");
    const fixture =
      schema +
      "INSERT INTO exercises VALUES('custom','Esercizio precedente',NULL); INSERT INTO tags VALUES('tag','my tag','custom'); INSERT INTO exercise_tags VALUES('custom','tag',NULL);";
    let injected = false;
    await page.route("**/assets/db.worker-*.js", async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      if (!injected) {
        injected = true;
        const assignment = body.match(
          /([\w$]+)=new [\w$]+\.OpfsSAHPoolDb\([\w$]+\)/,
        );
        expect(assignment).not.toBeNull();
        const fault = failMigration
          ? "const original=db.exec.bind(db);db.exec=(options,...rest)=>{const result=original(options,...rest);if(options.sql?.startsWith('CREATE TABLE folders'))throw new Error('Injected migration failure');return result};"
          : "";
        body = body.replace(
          assignment![0],
          `${assignment![0]},((db)=>{db.exec({sql:${JSON.stringify(fixture)}});${fault}})(${assignment![1]})`,
        );
      }
      await route.fulfill({ response, body });
    });
    await page.goto("/");
    if (failMigration) {
      await expect(page.getByRole("alert")).toContainText(
        "Impossibile aprire il database persistente",
      );
      await page.reload();
    }
    await expect(
      page.getByRole("heading", { name: "Clienti", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Esercizi", exact: true }).click();
    await expect(
      page.getByRole("cell", { name: "Esercizio precedente", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Backup", exact: true }).click();
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Esporta backup", exact: true })
      .click();
    const file = (await (await download).path())!;
    execFileSync("python3", [
      "-c",
      `import sqlite3,sys,json
db=sqlite3.connect(sys.argv[1])
assert db.execute('PRAGMA user_version').fetchone()[0]==13
assert db.execute('SELECT id,name,source_id FROM exercises').fetchall()==[('custom','Esercizio precedente',None)]
assert db.execute('SELECT * FROM tags').fetchall()==[('tag','my tag','custom')]
assert db.execute('SELECT * FROM exercise_tags').fetchall()==[('custom','tag',None)]
assert db.execute('SELECT count(*) FROM programs').fetchone()[0]==0
assert not db.execute('PRAGMA foreign_key_check').fetchall()`,
      file,
    ]);
  });
}

test("una risposta lenta non sovrascrive le celle più recenti", async ({
  page,
}) => {
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch();
    const delay =
      "const ocDelayed=new Set();self.addEventListener('message',({data})=>{if(data.action==='saveProgram'&&data.input.weeks[0].sessions[0]?.rows[0]?.intensity==='prima modifica')ocDelayed.add(data.id)});const ocPost=self.postMessage.bind(self);self.postMessage=(data,...args)=>{if(ocDelayed.delete(data.id)){console.info('oc-save-delayed');setTimeout(()=>ocPost(data,...args),700)}else ocPost(data,...args)};\n";
    await route.fulfill({ response, body: delay + (await response.text()) });
  });
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Risposte lente");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  const delayed = page.waitForEvent(
    "console",
    (message) => message.text() === "oc-save-delayed",
  );
  await page
    .getByRole("textbox", { name: "Intensità, riga 1", exact: true })
    .fill("prima modifica");
  await delayed;
  await page
    .getByRole("textbox", { name: "Intensità, riga 1", exact: true })
    .fill("ultima modifica");
  await expect(page.getByRole("status")).toContainText(
    "Salvato sul dispositivo",
  );
  await expect(
    page.getByRole("textbox", { name: "Intensità, riga 1", exact: true }),
  ).toHaveValue("ultima modifica");
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Risposte lente", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Intensità, riga 1", exact: true }),
  ).toHaveValue("ultima modifica");
});

test("undo durante un salvataggio in corso persiste la revisione annullata", async ({
  page,
}) => {
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch();
    const delay =
      "const ocUndoDelayed=new Set();self.addEventListener('message',({data})=>{if(data.action==='saveProgram'&&data.input.weeks[0].sessions[0]?.rows[0]?.intensity==='da annullare')ocUndoDelayed.add(data.id)});const ocUndoPost=self.postMessage.bind(self);self.postMessage=(data,...args)=>{if(ocUndoDelayed.delete(data.id)){console.info('oc-undo-save-delayed');setTimeout(()=>ocUndoPost(data,...args),700)}else ocUndoPost(data,...args)};\n";
    await route.fulfill({ response, body: delay + (await response.text()) });
  });
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Undo in coda");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  const cell = page.getByRole("textbox", {
    name: "Intensità, riga 1",
    exact: true,
  });
  const delayed = page.waitForEvent(
    "console",
    (message) => message.text() === "oc-undo-save-delayed",
  );
  await cell.fill("da annullare");
  await delayed;
  await cell.press("Meta+z");
  await expect(cell).toHaveValue("");
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  await page.reload();
  await openClient(page);
  await page.getByRole("button", { name: "Undo in coda", exact: true }).click();
  await expect(cell).toHaveValue("");
});

for (const version of [2, 3])
  for (const mode of version === 3
    ? ["migration", "restore", "rollback"]
    : ["migration", "restore"]) {
    test(`archivio v${version}: ${mode} esclude programmi senza cliente e conserva personalizzazioni`, async ({
      page,
    }, info) => {
      let fixture = ["001", "002", ...(version === 3 ? ["003"] : [])]
        .map((v) => readFileSync(`src/migrations/${v}.sql`, "utf8"))
        .join("\n");
      fixture += `
      INSERT INTO exercises VALUES('custom','Esercizio storico',NULL);
      INSERT INTO tags VALUES('tag','personal','custom');
      INSERT INTO exercise_tags VALUES('custom','tag',NULL);
      INSERT INTO folders VALUES('folder','Cartella precedente',NULL,'2026-10-19T10:00:00.000Z');
      INSERT INTO programs VALUES('program','Programma precedente','folder','2026-10-19T10:00:00.000Z');
      INSERT INTO program_weeks VALUES('week','program','Settimana 1',0);
      INSERT INTO program_sessions VALUES('session','week','Sessione 1',0);
      INSERT INTO program_rows VALUES('row','session',0,'custom','Esercizio storico','4x5 @75%','8','Nota storica');
    `;
      if (version === 3)
        fixture += `INSERT INTO google_settings VALUES(1,'{"accountId":"","email":"","folderId":"","folderName":"","config":{"clientId":"fixture.apps.googleusercontent.com","apiKey":"fixture","appId":"1234"}}');`;
      if (version === 3) {
        const pending = {
          id: "export",
          programId: "program",
          accountId: "coach",
          email: "coach@example.com",
          folderId: "drive-folder",
          fileId: "drive-file",
          stage: "building",
          mode: "link",
          recipient: "",
          createdAt: "2026-10-19T10:00:00.000Z",
          sets: { row: 4 },
          program: {
            id: "program",
            name: "Programma precedente",
            folder_id: "folder",
            updated_at: "2026-10-19T10:00:00.000Z",
            weeks: [
              {
                id: "week",
                name: "Settimana 1",
                sessions: [
                  {
                    id: "session",
                    name: "Sessione 1",
                    rows: [
                      {
                        id: "row",
                        exercise_id: "custom",
                        exercise_name: "Esercizio storico",
                        scheme: "4x5 @75%",
                        rpe: "8",
                        notes: "Nota storica",
                      },
                    ],
                  },
                ],
              },
            ],
          },
        };
        fixture += `INSERT INTO google_exports VALUES('export','program','${JSON.stringify(pending).replaceAll("'", "''")}');`;
      }
      if (mode !== "restore") {
        let injected = false;
        await page.route("**/assets/db.worker-*.js", async (route) => {
          const response = await route.fetch();
          let body = await response.text();
          if (!injected) {
            injected = true;
            const assignment = body.match(
              /([\w$]+)=new [\w$]+\.OpfsSAHPoolDb\([\w$]+\)/,
            )!;
            expect(assignment).not.toBeNull();
            body = body.replace(
              assignment[0],
              `${assignment[0]},((db)=>{db.exec({sql:${JSON.stringify(fixture)}});${mode === "rollback" ? "const original=db.exec.bind(db);db.exec=(options,...rest)=>{const result=original(options,...rest);if(options.sql?.startsWith('CREATE TABLE classifications'))throw new Error('Injected v4 failure');return result};" : ""}})(${assignment[1]})`,
            );
          }
          await route.fulfill({ response, body });
        });
        await page.goto("/");
        if (mode === "rollback") {
          await expect(page.getByRole("alert")).toContainText(
            "Impossibile aprire il database persistente",
          );
          await page.reload();
        }
      } else {
        const file = info.outputPath(`legacy-${version}.sqlite3`);
        execFileSync("python3", [
          "-c",
          "import sqlite3,sys; db=sqlite3.connect(sys.argv[1]);db.executescript(sys.argv[2]);db.close()",
          file,
          fixture,
        ]);
        await page.goto("/");
        await page.getByRole("button", { name: "Backup", exact: true }).click();
        await page
          .getByLabel("Scegli un backup SQLite", { exact: false })
          .setInputFiles(file);
        await expect(
          page.getByText("Backup verificato", { exact: true }),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Ripristina backup", exact: true })
          .click();
        await page
          .getByRole("button", { name: "Conferma", exact: true })
          .click();
        await expect(page.getByRole("status")).toContainText(
          "Ripristino completato",
        );
        await page
          .getByRole("button", { name: "Clienti", exact: true })
          .click();
      }
      await expect(
        page.getByRole("button", { name: "Cartella precedente", exact: true }),
      ).toHaveCount(0);
      await page.getByRole("button", { name: "Backup", exact: true }).click();
      const download = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "Esporta backup", exact: true })
        .click();
      const file = (await (await download).path())!;
      execFileSync("python3", [
        "-c",
        `import sqlite3,sys,json
db=sqlite3.connect(sys.argv[1])
assert db.execute('PRAGMA user_version').fetchone()[0]==13
assert db.execute('SELECT count(*) FROM programs').fetchone()[0]==0
assert db.execute('SELECT count(*) FROM program_rows').fetchone()[0]==0
assert db.execute('SELECT count(*) FROM folders').fetchone()[0]==0
assert db.execute('SELECT count(*) FROM classifications').fetchone()[0]==17
assert db.execute('SELECT id,name,source_id FROM exercises').fetchall()==[('custom','Esercizio storico',None)]
assert db.execute('SELECT count(*) FROM google_settings').fetchone()[0]==${version === 3 ? 1 : 0}
assert db.execute('SELECT count(*) FROM google_exports').fetchone()[0]==0

assert not db.execute('PRAGMA foreign_key_check').fetchall()`,
        file,
      ]);
    });
  }
