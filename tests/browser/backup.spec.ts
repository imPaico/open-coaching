import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";

async function backupPage(page: Page) {
  await page.getByRole("button", { name: "Backup", exact: true }).click();
}
async function exportFile(page: Page, previous = false) {
  await backupPage(page);
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", {
      name: previous ? "Scarica backup precedente" : "Esporta backup",
      exact: true,
    })
    .click();
  const result = await download;
  expect(result.suggestedFilename()).toMatch(
    /^open-coaching-(precedente-)?\d{4}-\d{2}-\d{2}\.sqlite3$/,
  );
  return (await result.path())!;
}
function sql(file: string, script: string) {
  execFileSync("python3", [
    "-c",
    "import sqlite3,sys\ndb=sqlite3.connect(sys.argv[1])\n" + script,
    file,
  ]);
}
async function inspect(page: Page, file: string) {
  await backupPage(page);
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(file);
  await expect(
    page.getByText("Backup verificato", { exact: true }),
  ).toBeVisible();
}
async function restore(page: Page) {
  await page
    .getByRole("button", { name: "Ripristina backup", exact: true })
    .click();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();
}
async function rename(page: Page, name: string) {
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await page.getByLabel("Cerca esercizio", { exact: true }).fill("3/4 Sit-Up");
  await page
    .getByRole("button", { name: "Modifica esercizio 3/4 Sit-Up", exact: true })
    .click();
  await page.getByLabel("Nome esercizio").fill(name);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("backup completo, conferma annullabile, ripristino e copia precedente persistente", async ({
  page,
}) => {
  await page.goto("/");
  const original = await exportFile(page);
  sql(
    original,
    "assert db.execute('PRAGMA application_id').fetchone()[0]==1330597699\nassert db.execute('PRAGMA user_version').fetchone()[0]==13",
  );
  await page
    .getByRole("button", { name: "Scarica backup precedente", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("Non è ancora presente");
  await rename(page, "Sit-up personalizzato");
  await inspect(page, original);
  await page
    .getByRole("button", { name: "Ripristina backup", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Sostituire il database?",
  );
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Annulla ripristino", exact: true })
    .click();
  sql(
    await exportFile(page),
    "assert db.execute(\"SELECT name FROM exercises WHERE source_id='3_4_Sit-Up'\").fetchone()[0]=='Sit-up personalizzato'",
  );
  await inspect(page, original);
  await restore(page);
  await expect(page.getByRole("status")).toContainText("Ripristino completato");
  const restored = await exportFile(page);
  const previous = await exportFile(page, true);
  execFileSync("python3", [
    "-c",
    `import sqlite3,sys
a=sqlite3.connect(sys.argv[1]);b=sqlite3.connect(sys.argv[2])
for table in ['exercises','tags','exercise_tags']:
 assert a.execute('SELECT * FROM '+table+' ORDER BY 1,2').fetchall()==b.execute('SELECT * FROM '+table+' ORDER BY 1,2').fetchall()
`,
    original,
    restored,
  ]);
  sql(
    previous,
    "assert db.execute(\"SELECT name FROM exercises WHERE source_id='3_4_Sit-Up'\").fetchone()[0]=='Sit-up personalizzato'",
  );
  await page.reload();
  sql(
    await exportFile(page, true),
    "assert db.execute(\"SELECT name FROM exercises WHERE source_id='3_4_Sit-Up'\").fetchone()[0]=='Sit-up personalizzato'",
  );
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
});

test("rifiuta vecchi backup, versioni, schema e associazioni non validi senza modificare dati", async ({
  page,
}, info) => {
  await page.goto("/");
  const original = await exportFile(page);
  const mutations = [
    "PRAGMA application_id=1330926676",
    "PRAGMA user_version=14",
    "DELETE FROM exercise_tags WHERE exercise_id='fedb:Barbell_Full_Squat'",
    "UPDATE exercise_tags SET tag_id='unknown' WHERE exercise_id='fedb:Barbell_Full_Squat' AND tag_id='muscle:quadriceps'",
    "UPDATE exercise_tags SET role='primary' WHERE exercise_id='fedb:Barbell_Full_Squat' AND tag_id='movement:squat'",
    "INSERT INTO tags VALUES('duplicate',' GLUTES ','muscle')",
    "UPDATE exercises SET name=' ' WHERE id='fedb:Barbell_Full_Squat'",
    "UPDATE classifications SET name=' ' WHERE id='classification:squat'",
    "UPDATE exercises SET classification_id='missing' WHERE id='fedb:Barbell_Full_Squat'",
    "UPDATE classifications SET color='#ffffff' WHERE id='classification:squat'",
    "UPDATE classifications SET [group]='missing' WHERE id='classification:squat'",
    "UPDATE program_tags SET name=' ' WHERE id='program-tag:primary'",
    "UPDATE classification_groups SET name=' ' WHERE id='compound'",
    "CREATE TABLE unexpected(id TEXT)",
    "CREATE TRIGGER unwanted AFTER INSERT ON exercises BEGIN DELETE FROM tags; END",
  ];
  for (const [index, mutation] of mutations.entries()) {
    const file = info.outputPath(`invalid-${index}.sqlite3`);
    await fs.copyFile(original, file);
    sql(file, `db.execute(${JSON.stringify(mutation)});db.commit()`);
    await page
      .getByLabel("Scegli un backup SQLite", { exact: false })
      .setInputFiles(file);
    await expect(page.getByRole("alert")).toContainText(
      "non è un backup valido",
    );
    await expect(
      page.getByText("Backup verificato", { exact: true }),
    ).toHaveCount(0);
  }
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles({
      name: "corrupt.sqlite3",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("SQLite format 3\0broken"),
    });
  await expect(page.getByRole("alert")).toContainText("non è un backup valido");
  const oversized = info.outputPath("oversized.sqlite3");
  const handle = await fs.open(oversized, "w");
  await handle.truncate(64 * 1024 * 1024 + 1);
  await handle.close();
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(oversized);
  await expect(page.getByRole("alert")).toContainText("64 MB");
  sql(
    await exportFile(page),
    "assert db.execute('SELECT count(*) FROM exercises').fetchone()[0]==876\nassert not db.execute('PRAGMA foreign_key_check').fetchall()",
  );
  const unchanged = await exportFile(page);
  expect(await fs.readFile(unchanged)).toEqual(await fs.readFile(original));
});

test("un catalogo valido senza tag predefiniti permette di aggiungere esercizi", async ({
  page,
}, info) => {
  await page.goto("/");
  const original = await exportFile(page);
  const empty = info.outputPath("empty.sqlite3");
  await fs.copyFile(original, empty);
  sql(
    empty,
    "db.executescript('DELETE FROM exercise_tags; DELETE FROM exercises; DELETE FROM tags;');db.commit()",
  );
  await inspect(page, empty);
  await restore(page);
  await expect(page.getByRole("status")).toContainText("Ripristino completato");
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await page
    .getByRole("button", { name: "Aggiungi esercizio", exact: true })
    .click();
  await page.getByLabel("Nome esercizio").fill("Personal squat");
  await page.getByLabel("Nome nuovo tag").fill("custom tempo");
  await page
    .getByRole("button", { name: "Crea e associa tag", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Rimuovi tag custom tempo", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("cell", { name: "Personal squat", exact: true }),
  ).toBeVisible();
});

for (const failure of ["copy", "transaction"] as const) {
  test(`ripristino: errore ${failure} conserva archivio e permette di riprovare`, async ({
    page,
  }, info) => {
    await page.route("**/assets/db.worker-*.js", async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      if (failure === "copy") {
        const assignment = body.match(
          /([\w$]+)=new ([\w$]+)\.OpfsSAHPoolDb\([\w$]+\)/,
        );
        expect(assignment).not.toBeNull();
        body = body.replace(
          assignment![0],
          `${assignment![0]},((ocPool)=>{const ocImport=ocPool.importDb.bind(ocPool);let ocFail=true;ocPool.importDb=async(...args)=>{if(args[0]==='/previous.sqlite3'&&ocFail){ocFail=false;throw new Error('Injected copy failure')}return ocImport(...args)}})(${assignment![2]})`,
        );
      } else {
        const assignment = body.match(
          /([\w$]+)=new [\w$]+\.OpfsSAHPoolDb\([\w$]+\)/,
        );
        expect(assignment).not.toBeNull();
        body = body.replace(
          assignment![0],
          `${assignment![0]},((ocDb)=>{const ocExec=ocDb.exec.bind(ocDb);ocDb.exec=(...args)=>{if(self.ocRestoreArmed&&args[0]?.sql?.startsWith('INSERT INTO tags')){self.ocRestoreArmed=false;self.ocRestoreFailed=true;throw new Error('Injected insert failure')}return ocExec(...args)}})(${assignment![1]})`,
        );
      }
      if (failure === "transaction")
        body =
          "self.addEventListener('message',({data})=>{if(data.action==='restore'&&!self.ocRestoreFailed)self.ocRestoreArmed=true});\n" +
          body;
      await route.fulfill({ response, body });
    });
    await page.goto("/");
    const original = await exportFile(page);
    const replacement = info.outputPath("replacement.sqlite3");
    await fs.copyFile(original, replacement);
    sql(
      replacement,
      "db.execute(\"UPDATE exercises SET name='Replacement name' WHERE source_id='3_4_Sit-Up'\");db.commit()",
    );
    await inspect(page, replacement);
    await restore(page);
    await expect(page.getByRole("alert")).toContainText(
      "Operazione non riuscita",
    );
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const current = await exportFile(page);
    sql(
      current,
      "assert db.execute(\"SELECT name FROM exercises WHERE source_id='3_4_Sit-Up'\").fetchone()[0]=='3/4 Sit-Up'\nassert db.execute('SELECT count(*) FROM exercises').fetchone()[0]==876\nassert not db.execute('PRAGMA foreign_key_check').fetchall()",
    );
    if (failure === "transaction")
      sql(
        await exportFile(page, true),
        "assert db.execute('SELECT count(*) FROM exercises').fetchone()[0]==876",
      );
    await restore(page);
    await expect(page.getByRole("status")).toContainText(
      "Ripristino completato",
    );
    sql(
      await exportFile(page),
      "assert db.execute(\"SELECT name FROM exercises WHERE source_id='3_4_Sit-Up'\").fetchone()[0]=='Replacement name'",
    );
    await page.reload();
    sql(
      await exportFile(page),
      "assert db.execute(\"SELECT name FROM exercises WHERE source_id='3_4_Sit-Up'\").fetchone()[0]=='Replacement name'",
    );
  });
}
