import { legacyRecords, restoreWithLegacyData } from "./legacy-backup";
import { startProgramDay } from "../client-navigation";
import { openClient } from "../client-navigation";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";

async function workerBridge(page: Page) {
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
              if (data.error) reject(new Error(data.error.message));
              else resolve(data.data);
            };
            this.addEventListener("message", listener);
            this.postMessage({ id, action, input });
          });
      }
    };
  });
}
async function request(
  page: Page,
  action: string,
  input?: unknown,
): Promise<any> {
  return page.evaluate(
    ([a, i]) => (window as any).ocRequest(a, i),
    [action, input],
  );
}
async function start(page: Page) {
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Classificazioni");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
}
const cell = (page: Page, name: string, row = 1) =>
  page.getByLabel(`${name}, riga ${row}`, { exact: true });
async function paste(page: Page, text: string) {
  await cell(page, "Classificazione").focus();
  await cell(page, "Classificazione").evaluate((el, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
  }, text);
}
for (const width of [1487, 390])
  test(`classificazioni, numeri, TSV, cronologia e accessibilità a ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await start(page);
    await expect(page.getByRole("columnheader")).toHaveText([
      "Prescrizione",
      "Eseguito",
      "Selezione e spostamento riga",
      "Classificazione",
      "Esercizio",
      "Sets",
      "Reps",
      "Intensità",
      "Note",
      "e1RM",
      "N. serie",
      "Serie 1",
      "Commento coach",
      "kg",
      "reps",
      "RPE",
    ]);
    await cell(page, "Esercizio").fill("Barbell Full");
    await page
      .getByRole("option", { name: "Barbell Full Squat", exact: true })
      .click();
    await expect(cell(page, "Classificazione")).toContainText("Squat");
    await cell(page, "Sets").fill("4");
    await cell(page, "Reps").fill("6");
    await cell(page, "Intensità").fill("75% · RPE 8");
    await cell(page, "Classificazione").click();
    await expect(
      page.getByRole("group", { name: "Multiarticolari", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Complementari", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("option", { name: "Squat", exact: true }),
    ).toBeFocused();
    await page
      .locator('[data-slot="select-content"]')
      .evaluateAll((nodes) =>
        Promise.all(
          nodes.flatMap((node) =>
            node.getAnimations().map((animation) => animation.finished),
          ),
        ),
      );
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.getByRole("option", { name: "Panca", exact: true }).click();
    await expect(cell(page, "Esercizio")).toHaveValue("");
    await expect(cell(page, "Sets")).toHaveValue("4");
    await expect(cell(page, "Intensità")).toHaveValue("75% · RPE 8");
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(cell(page, "Esercizio")).toHaveValue("Barbell Full Squat");
    await cell(page, "Classificazione").click();
    await page.getByRole("option", { name: "Panca", exact: true }).click();
    await cell(page, "Esercizio").fill("Barbell Full");
    await expect(
      page.getByRole("option", { name: "Barbell Full Squat", exact: true }),
    ).toHaveCount(0);
    await cell(page, "Esercizio").fill("Bench Press");
    await expect(
      page.getByRole("option", {
        name: "Barbell Bench Press - Medium Grip",
        exact: true,
      }),
    ).toBeVisible();
    await cell(page, "Esercizio").press("Escape");
    await paste(
      page,
      "Panca\tPanca libera\t3\t8\t100 kg\tPausa\nDorso\tRematore\t4\t10\tRPE 7\tControllo",
    );
    await expect(cell(page, "Sets", 2)).toHaveValue("4");
    await expect(cell(page, "Note", 2)).toHaveValue("Controllo");
    await cell(page, "Note", 2).click();
    await cell(page, "Classificazione").click({ modifiers: ["Shift"] });
    await expect(page.locator('td[data-selected="true"]')).toHaveCount(12);
    await expect(page.getByRole("listbox")).toHaveCount(0);
    const copied = await cell(page, "Classificazione").evaluate((el) => {
      const clipboardData = new DataTransfer();
      el.dispatchEvent(
        new ClipboardEvent("cut", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
      return clipboardData.getData("text/plain");
    });
    expect(copied).toBe(
      "Panca\tPanca libera\t3\t8\t100 kg\tPausa\nDorso\tRematore\t4\t10\tRPE 7\tControllo",
    );
    await expect(cell(page, "Sets")).toHaveValue("");
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(cell(page, "Classificazione")).toContainText("Panca");
    await expect(cell(page, "Note", 2)).toHaveValue("Controllo");
    await paste(page, "Squat\tNon applicare\t0\t6");
    await expect(page.getByRole("alert")).toContainText("interi positivi");
    await expect(cell(page, "Esercizio")).toHaveValue("Panca libera");
    await expect(cell(page, "Classificazione")).toContainText("Panca");
    await cell(page, "Sets").fill("2.5");
    await expect(cell(page, "Sets")).toHaveValue("3");
    await cell(page, "Sets").fill("5");
    await cell(page, "Intensità").fill("test libero");
    await cell(page, "Esercizio").press("Shift+Tab");
    await expect(cell(page, "Classificazione")).toBeFocused();
    await cell(page, "Classificazione").press("Tab");
    await expect(cell(page, "Esercizio")).toBeFocused();
    await expect(page.getByRole("status")).toHaveText(
      "Salvato sul dispositivo",
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `output/playwright/classifications-${width}.png`,
      fullPage: true,
    });
    await page.reload();
    await openClient(page);
    await page
      .getByRole("button", { name: "Classificazioni", exact: true })
      .click();
    await expect(cell(page, "Classificazione")).toContainText("Panca");
    await expect(cell(page, "Sets")).toHaveValue("5");
  });

test("gestione classificazioni e associazioni: storico, duplicati, disattivazione e reload", async ({
  page,
}) => {
  await start(page);
  await cell(page, "Esercizio").fill("Barbell Full");
  await page
    .getByRole("option", { name: "Barbell Full Squat", exact: true })
    .click();
  await page.getByRole("button", { name: "Impostazioni", exact: true }).click();
  await page
    .getByRole("tab", { name: "Classificazioni e tag", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Modifica classificazione Squat",
      exact: true,
    })
    .click();
  await page.getByLabel("Nome classificazione").fill("pAnCa");
  await page
    .getByRole("button", { name: "Salva classificazione", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "già una classificazione",
  );
  await page.getByLabel("Nome classificazione").fill("Squat tecnico");
  await page.getByLabel("Gruppo classificazione", { exact: true }).click();
  await page
    .getByRole("option", { name: "Complementari", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Salva classificazione", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Aggiungi classificazione", exact: true })
    .click();
  await page.getByLabel("Nome classificazione").fill("Braccia");
  await page
    .getByRole("button", { name: "Salva classificazione", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Disattiva Squat tecnico", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Riattiva Squat tecnico", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("Barbell Full Squat");
  await page
    .getByRole("button", {
      name: "Modifica esercizio Barbell Full Squat",
      exact: true,
    })
    .click();
  await page.getByLabel("Classificazione predefinita", { exact: true }).click();
  await page.getByRole("option", { name: "Braccia", exact: true }).click();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("cell", { name: "Braccia", exact: true }),
  ).toBeVisible();
  await openClient(page);
  await page
    .getByRole("button", { name: "Classificazioni", exact: true })
    .click();
  await expect(cell(page, "Classificazione")).toContainText("Squat");
  await cell(page, "Classificazione").click();
  await expect(
    page.getByRole("option", { name: /Squat.*disattivata/ }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Classificazioni", exact: true })
    .click();
  await expect(cell(page, "Classificazione")).toHaveText("Squat");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Esporta backup", exact: true })
    .click();
  const file = (await (await download).path())!;
  execFileSync("python3", [
    "-c",
    `import sqlite3,sys
db=sqlite3.connect(sys.argv[1])
assert db.execute("SELECT name,[group],active FROM classifications WHERE id='classification:squat'").fetchone()==('Squat tecnico','accessory',0)
assert db.execute('SELECT classification_name,classification_group FROM program_rows').fetchone()==('Squat','compound')
assert db.execute("SELECT classification_id FROM exercises WHERE id='fedb:Barbell_Full_Squat'").fetchone()[0]==db.execute("SELECT id FROM classifications WHERE name='Braccia'").fetchone()[0]`,
    file,
  ]);
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(file);
  await expect(
    page.getByText("Backup verificato", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ripristina backup", exact: true })
    .click();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Ripristino completato");
  await openClient(page);
  await page
    .getByRole("button", { name: "Classificazioni", exact: true })
    .click();
  await expect(cell(page, "Classificazione")).toHaveText("Squat");
});

test("reset esplicito: conserva esattamente esercizi, tag e dati legacy; non si ripete all’avvio", async ({
  page,
}) => {
  await workerBridge(page);
  await start(page);
  const config = {
    accountId: "",
    email: "",
    folderId: "",
    folderName: "",
    config: {
      clientId: "fixture.apps.googleusercontent.com",
      apiKey: "fixture-public",
      appId: "123456789",
    },
  };
  await request(page, "saveExercise", {
    id: "personal",
    name: "Personalizzato da conservare",
    tags: [{ tag_id: "muscle:quadriceps", role: "primary" }],
    classification_id: "classification:squat",
  });
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  const before = await request(page, "snapshot");
  await request(page, "saveFolder", {
    id: "folder",
    client_id: before.programs[0].client_id,
    name: "Cartella da eliminare",
    parent_id: null,
    updated_at: new Date().toISOString(),
  });
  await request(page, "saveProgram", {
    ...before.programs[0],
    folder_id: "folder",
  });
  const item = {
    id: "export",
    programId: before.programs[0].id,
    accountId: "coach",
    email: "coach@example.com",
    folderId: "drive-folder",
    fileId: "drive-file",
    createdAt: new Date().toISOString(),
    stage: "complete",
    mode: "link",
    recipient: "",
    program: null,
    sets: {},
  };
  await restoreWithLegacyData(page, { settings: config, item });
  expect(await legacyRecords(page)).toEqual({
    settings: config,
    exports: [item],
  });
  const after = await request(page, "resetPrograms");
  expect(await legacyRecords(page)).toEqual({ settings: config, exports: [] });
  expect(after.programs).toEqual([]);
  expect(after.folders).toEqual([]);
  expect(after.exercises).toEqual(before.exercises);
  expect(after.tags).toEqual(before.tags);
  expect(after.classifications).toEqual(before.classifications);
  await page.reload();
  await openClient(page);
  await start(page);
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await page.reload();
  await openClient(page);
  await expect(
    page.getByRole("button", { name: "Classificazioni", exact: true }),
  ).toBeVisible();
});
