import { startProgramDay, confirmSessionCopy } from "../client-navigation";
import { openClient, editProgramName } from "../client-navigation";
import { test, expect, type Page, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";

async function create(
  page: Page,
  kind: "Cartella" | "Programma",
  name: string,
) {
  const direct = page.getByRole("button", {
    name: kind === "Cartella" ? "Crea cartella" : "Crea programma",
    exact: true,
  });
  if (await direct.isVisible()) await direct.click();
  else {
    await page.getByRole("button", { name: "Nuovo", exact: true }).click();
    await page.getByRole("button", { name: kind, exact: true }).click();
  }
  await page.getByRole("textbox", { name: "Nome", exact: true }).fill(name);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  if (kind === "Programma") await startProgramDay(page);
}
async function action(page: Page, label: string, name: string) {
  if (label.startsWith("Azioni settimana ")) {
    await page
      .getByRole("tab", {
        name: label.slice("Azioni settimana ".length),
        exact: true,
      })
      .press("Shift+F10");
    await page.getByRole("menuitem", { name, exact: true }).click();
  } else {
    await page.getByRole("button", { name: label, exact: true }).click();
    await page.getByRole("button", { name, exact: true }).click();
  }
}
const cell = (page: Page, label: string, row = 1) =>
  page.getByRole("textbox", { name: `${label}, riga ${row}`, exact: true });
async function paste(target: Locator, text: string) {
  await target.evaluate((element, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", value);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}
async function exportFile(page: Page) {
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Esporta backup", exact: true })
    .click();
  return (await (await download).path())!;
}
function sql(file: string, script: string) {
  return execFileSync(
    "python3",
    [
      "-c",
      "import sqlite3,sys,json\ndb=sqlite3.connect(sys.argv[1])\n" + script,
      file,
    ],
    { encoding: "utf8" },
  );
}
async function inspect(page: Page, file: string) {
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
  await expect(page.getByRole("status")).toContainText("Ripristino completato");
}

test("cartelle, settimane, griglia, catalogo, copie, backup e riapertura offline", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await openClient(page);
  await create(page, "Cartella", "Powerlifting");
  await page.getByRole("button", { name: "Powerlifting", exact: true }).click();
  await create(page, "Cartella", "Blocco autunno");
  await page
    .getByRole("button", { name: "Blocco autunno", exact: true })
    .click();
  await create(page, "Programma", "Forza — 4 settimane");
  await cell(page, "Esercizio").fill("Squat libero");
  await cell(page, "Intensità").fill("4 × 6");
  await cell(page, "Reps").fill("8");
  await cell(page, "Note").fill("Pausa 2 secondi");
  await page
    .getByRole("textbox", { name: "Esercizio, riga 1", exact: true })
    .fill("Barbell Full");
  await page
    .getByRole("option", { name: "Barbell Full Squat", exact: true })
    .click();
  await expect(cell(page, "Esercizio")).toHaveValue("Barbell Full Squat");
  await cell(page, "Note").press("Tab");
  await expect(
    page.getByRole("button", { name: "Aggiungi serie eseguita, riga 1" }),
  ).toBeFocused();
  await cell(page, "Note").press("Enter");
  await expect(cell(page, "Note", 2)).toBeFocused();
  await paste(
    cell(page, "Esercizio", 2),
    'Panca libera\t5\t5\tRPE 8\t"Controllo\ne pausa"\nRematore\t3\t10\tRPE 7\t',
  );
  await expect(cell(page, "Note", 2)).toHaveValue("Controllo\ne pausa");
  await expect(cell(page, "Esercizio", 3)).toHaveValue("Rematore");
  await paste(cell(page, "Reps"), "a\tb\tc\td");
  await expect(page.getByRole("alert")).toContainText("supera le sei colonne");
  await expect(cell(page, "Reps")).toHaveValue("8");
  await cell(page, "Intensità").fill("4 × 6");
  await cell(page, "Esercizio").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(4);
  const copied = await cell(page, "Sets", 2).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
  expect(copied).toBe("Barbell Full Squat\t\nPanca libera\t5");
  await page.keyboard.press("Escape");
  await action(page, "Azioni settimana Settimana 1", "Duplica settimana");
  await expect(page.getByRole("tab")).toHaveCount(2);
  await cell(page, "Intensità").fill("5 × 6");
  await action(
    page,
    "Azioni settimana Settimana 1 (copia)",
    "Rinomina settimana",
  );
  await page.getByLabel("Nome settimana", { exact: true }).fill("Settimana 2");
  await page.getByRole("button", { name: "Salva nome", exact: true }).click();
  await action(page, "Azioni sessione Sessione 1", "Duplica sessione");
  await confirmSessionCopy(page);
  await expect(page.locator(".program-session")).toHaveCount(2);
  await page.getByRole("button", { name: /^Rinomina sessione 2:/ }).click();
  await page
    .getByRole("textbox", { name: "Nome sessione 2", exact: true })
    .fill("Sessione B");
  await page.getByRole("tab", { name: "Settimana 1", exact: true }).click();
  await expect(cell(page, "Intensità")).toHaveValue("4 × 6");
  await expect(page.locator(".program-session")).toHaveCount(1);
  await expect(page.getByRole("status")).toContainText(
    "Salvato sul dispositivo",
  );
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({
    path: "output/playwright/program-editor.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({
    path: "output/playwright/program-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1487, height: 1058 });
  const original = await exportFile(page);
  sql(
    original,
    `assert db.execute('PRAGMA user_version').fetchone()[0]==14
assert db.execute('SELECT count(*) FROM folders').fetchone()[0]==2
assert db.execute('SELECT count(*) FROM program_weeks').fetchone()[0]==2
assert db.execute('SELECT count(*) FROM program_sessions').fetchone()[0]==3
assert db.execute('SELECT count(*) FROM program_rows').fetchone()[0]==9
assert db.execute("SELECT exercise_id FROM program_rows WHERE exercise_name='Barbell Full Squat' LIMIT 1").fetchone()[0]=='fedb:Barbell_Full_Squat'
assert not db.execute('PRAGMA foreign_key_check').fetchall()`,
  );
  await openClient(page);
  await action(page, "Azioni Forza — 4 settimane", "Duplica");
  await expect(
    page.getByRole("button", {
      name: "Forza — 4 settimane (copia)",
      exact: true,
    }),
  ).toBeVisible();
  await action(page, "Azioni Forza — 4 settimane (copia)", "Sposta");
  await page.getByLabel("Cartella di destinazione").selectOption("");
  await page.getByRole("button", { name: "Sposta", exact: true }).click();
  await page
    .getByRole("button", { name: "Tutti i programmi", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Forza — 4 settimane (copia)",
      exact: true,
    }),
  ).toBeVisible();
  await page.screenshot({ path: "output/playwright/program-library.png" });
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  await inspect(page, original);
  await restore(page);
  const restored = await exportFile(page);
  for (const table of [
    "folders",
    "programs",
    "program_weeks",
    "program_sessions",
    "program_rows",
  ]) {
    const query = `print(json.dumps(db.execute('SELECT * FROM ${table} ORDER BY id').fetchall()))`;
    expect(sql(restored, query)).toBe(sql(original, query));
  }
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await openClient(page);
  await page.getByRole("button", { name: "Powerlifting", exact: true }).click();
  await page
    .getByRole("button", { name: "Blocco autunno", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Forza — 4 settimane", exact: true })
    .click();
  await expect(cell(page, "Intensità")).toHaveValue("4 × 6");
  await page.getByRole("tab", { name: "Settimana 2", exact: true }).click();
  await expect(page.locator(".program-session")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("autosalvataggio rapido, uscita immediata ed errore con bozza conservata", async ({
  page,
}) => {
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch();
    const fault =
      "const ocWrite=FileSystemSyncAccessHandle.prototype.write;let ocFail=false,ocDone=false;self.addEventListener('message',({data})=>{if(data.action==='saveProgram'&&data.input.name==='Errore simulato'&&!ocDone){ocFail=true;ocDone=true}});FileSystemSyncAccessHandle.prototype.write=function(...args){if(ocFail){ocFail=false;throw new DOMException('Injected write fault','QuotaExceededError')}return ocWrite.apply(this,args)};\n";
    await route.fulfill({ response, body: fault + (await response.text()) });
  });
  await page.goto("/");
  await openClient(page);
  await create(page, "Programma", "Autosave");
  await cell(page, "Intensità").fill("1x1");
  await cell(page, "Intensità").fill("2x2");
  await cell(page, "Intensità").fill("3x3");
  const file = await exportFile(page);
  sql(
    file,
    "assert db.execute('SELECT intensity FROM program_rows').fetchone()[0]=='3x3'",
  );
  await openClient(page);
  await page.getByRole("button", { name: "Autosave", exact: true }).click();
  await editProgramName(page);
  await page.getByLabel("Titolo programma").fill("Errore simulato");
  await expect(page.getByRole("alert")).toContainText(
    "Operazione non riuscita",
  );
  await expect(page.getByLabel("Titolo programma")).toHaveValue(
    "Errore simulato",
  );
  await expect(page.getByRole("status")).toHaveText("Modifiche non salvate");
  await page
    .getByRole("button", { name: "Stato salvataggio", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Stato salvataggio" }),
  ).toHaveText("Modifiche non salvate");
  await page.keyboard.press("Escape");

  await expect(cell(page, "Intensità")).toHaveValue("3x3");
  await page
    .getByRole("button", { name: "Riprova salvataggio", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Salvato sul dispositivo",
  );
  await editProgramName(page);
  await page.getByLabel("Titolo programma").fill("");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  await expect(page.getByLabel("Titolo programma")).toBeVisible();
  await expect(
    page.getByText("Le modifiche al programma non sono state salvate.", {
      exact: false,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Scarta modifiche non salvate", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Scarta modifiche", exact: true })
    .click();
  await expect(page.getByLabel("Titolo programma")).toHaveValue(
    "Errore simulato",
  );
  await exportFile(page);
});

test("cartelle: spostamento protetto, ricerca, rinomina ed eliminazione ricorsiva", async ({
  page,
}) => {
  await page.goto("/");
  await openClient(page);
  await create(page, "Cartella", "A");
  await page.getByRole("button", { name: "A", exact: true }).click();
  await create(page, "Cartella", "B");
  await page.getByRole("button", { name: "B", exact: true }).click();
  await create(page, "Programma", "Dentro");
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Tutti i programmi", exact: true })
    .click();
  await action(page, "Azioni A", "Sposta");
  await expect(
    page.getByLabel("Cartella di destinazione").locator("option"),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await action(page, "Azioni A", "Rinomina");
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Archivio");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page.getByLabel("Cerca nella cartella").fill("assente");
  await expect(
    page.getByText("Nessun risultato", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Cerca nella cartella").fill("");
  await action(page, "Azioni Archivio", "Elimina");
  await expect(page.getByRole("dialog")).toContainText(
    "1 sottocartelle e 1 programmi",
  );
  await page
    .getByRole("button", { name: "Conferma eliminazione", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  sql(
    await exportFile(page),
    "assert db.execute('SELECT count(*) FROM folders').fetchone()[0]==0\nassert db.execute('SELECT count(*) FROM programs').fetchone()[0]==0\nassert db.execute('SELECT count(*) FROM program_rows').fetchone()[0]==0",
  );
});

test("backup v1 compatibile, avviso e rifiuto di cicli e riferimenti orfani v2", async ({
  page,
}, info) => {
  await page.goto("/");
  await openClient(page);
  await create(page, "Cartella", "A");
  await create(page, "Programma", "Test");
  const original = await exportFile(page);
  const legacy = info.outputPath("legacy.sqlite3");
  await fs.copyFile(original, legacy);
  sql(
    legacy,
    "db.executescript('DROP TABLE calendar_sync_queue; DROP TABLE calendar_events; DROP TABLE calendar_settings; DROP TABLE client_subscriptions; DROP TABLE subscription_plans; DROP TABLE google_exports; DROP TABLE google_settings; DROP TABLE program_rows; DROP TABLE program_sessions; DROP TABLE program_weeks; DROP TABLE programs; DROP TABLE folders; DROP TABLE clients; DROP TABLE calculator_settings; ALTER TABLE exercises DROP COLUMN classification_id; DROP TABLE classifications; DROP TABLE classification_groups; DROP TABLE program_tags; PRAGMA user_version=1;');db.commit()",
  );
  const mutations = [
    "UPDATE folders SET parent_id=id",
    "UPDATE programs SET folder_id='missing'",
    "UPDATE program_rows SET exercise_id='missing'",
    "UPDATE program_weeks SET position=4",
    "UPDATE program_rows SET session_id='missing'",
    "DELETE FROM program_weeks",
    "UPDATE programs SET updated_at='invalid'",
  ];
  for (const [i, mutation] of mutations.entries()) {
    const invalid = info.outputPath(`invalid-program-${i}.sqlite3`);
    await fs.copyFile(original, invalid);
    sql(invalid, `db.execute(${JSON.stringify(mutation)});db.commit()`);
    await page
      .getByLabel("Scegli un backup SQLite", { exact: false })
      .setInputFiles(invalid);
    await expect(page.getByRole("alert")).toContainText(
      "non è un backup valido",
    );
  }
  expect(await fs.readFile(await exportFile(page))).toEqual(
    await fs.readFile(original),
  );
  await inspect(page, legacy);
  await expect(
    page.getByText("Questo backup v1 non contiene programmi.", {
      exact: false,
    }),
  ).toBeVisible();
  await restore(page);
  sql(
    await exportFile(page),
    "assert db.execute('PRAGMA user_version').fetchone()[0]==14\nassert db.execute('SELECT count(*) FROM programs').fetchone()[0]==0\nassert db.execute('SELECT count(*) FROM exercises').fetchone()[0]==876",
  );
});
