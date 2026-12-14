import { legacyRecords, restoreWithLegacyData } from "./legacy-backup";
import { startProgramDay, openClient } from "../client-navigation";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createRequire } from "node:module";
const ExcelJS = createRequire(import.meta.url)("exceljs");
import { readFile } from "node:fs/promises";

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
        const post = this.postMessage.bind(this);
        this.postMessage = (data: any) => {
          if (
            data.action === "saveProgram" &&
            (window as any).failProgramSave
          ) {
            queueMicrotask(() =>
              this.dispatchEvent(
                new MessageEvent("message", {
                  data: {
                    id: data.id,
                    error: {
                      message: "Salvataggio di prova non riuscito",
                      code: "TEST",
                    },
                  },
                }),
              ),
            );
          } else post(data);
        };
      }
    };
  });
}
const request = (page: Page, action: string, input?: unknown): Promise<any> =>
  page.evaluate(([a, i]) => (window as any).ocRequest(a, i), [action, input]);
async function start(page: Page) {
  await bridge(page);
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Test locale");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await page.getByLabel("Esercizio, riga 1", { exact: true }).fill("Squat");
  await page.getByLabel("Intensità, riga 1", { exact: true }).fill("72,5kg");
}

test("download XLSX offline senza Google, serie mancanti e dialog accessibile", async ({
  page,
  context,
}) => {
  const googleRequests: string[] = [];
  page.on("request", (req) => {
    if (/accounts\.google|apis\.google|googleapis/.test(req.url()))
      googleRequests.push(req.url());
  });
  await start(page);
  await expect(
    page.getByRole("button", { name: "Genera Google Fogli", exact: true }),
  ).toHaveCount(0);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  await page.reload();
  await openClient(page);
  await page.getByRole("button", { name: "Test locale", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await page
    .getByRole("button", { name: "Scarica foglio (.xlsx)", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("button", { name: "Scarica file", exact: true }),
  ).toBeDisabled();
  await dialog.getByLabel("Serie — Squat", { exact: true }).fill("3");
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
      true,
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: `output/playwright/local-export-${width}.png`,
    });
  }
  const downloaded = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Scarica file", exact: true })
    .click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toMatch(/^Test locale_.*\.xlsx$/);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await readFile((await file.path())!)) as never);
  expect(book.worksheets[0].getCell("D4").result).toBe(72.5);
  expect(book.worksheets[0].getCell("D5").value).toBeNull();
  await expect(dialog.getByRole("status")).toHaveText(
    "File pronto. Il download è stato avviato.",
  );
  await dialog
    .getByRole("button", { name: "Chiudi", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "Scarica foglio (.xlsx)", exact: true }),
  ).toBeFocused();
  const p = (await request(page, "snapshot")).programs[0];
  expect(p.weeks[0].sessions[0].rows[0].sets).toBeNull();
  expect(await legacyRecords(page)).toEqual({ settings: null, exports: [] });
  expect(googleRequests).toEqual([]);
});

test("backup con configurazione Google storica non attiva la nuova integrazione", async ({
  page,
  context,
  baseURL,
}) => {
  const external: string[] = [];
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (
      /^https?:$/.test(url.protocol) &&
      url.origin !== new URL(baseURL!).origin
    )
      external.push(url.href);
  });
  await start(page);
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  const settings = {
    enabled: true,
    accountId: "old-account",
    email: "coach@example.com",
    folderId: "old-folder",
    folderName: "Storico",
    config: {
      clientId: "legacy.apps.googleusercontent.com",
      apiKey: "legacy-public",
      appId: "123456",
    },
  };
  const before = await request(page, "snapshot");
  await restoreWithLegacyData(page, { settings });
  await page.reload();
  await page.getByRole("button", { name: "Impostazioni", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Intensità", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "Esportazione", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "Integrazioni" }).click();
  await expect(page.getByLabel("ID client OAuth 2.0")).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Connetti Google" }),
  ).toBeDisabled();
  await expect(page.locator("body")).not.toContainText(
    /legacy-public|old-folder|legacy\.apps|coach@example.com/i,
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await openClient(page);
  await page.getByRole("button", { name: "Test locale", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Scarica foglio (.xlsx)", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Google|Drive|Condividi|Leggi serie/i }),
  ).toHaveCount(0);
  for (const action of [
    "getDriveSettings",
    "saveDriveSettings",
    "listGoogleExports",
    "saveGoogleExport",
    "applyGoogleResults",
    "discardGoogleExport",
  ]) {
    await expect(request(page, action, null)).rejects.toThrow(
      /Richiesta non valida/,
    );
  }
  expect(await request(page, "snapshot")).toEqual(before);
  expect(await legacyRecords(page)).toEqual({ settings, exports: [] });
  expect(external).toEqual([]);
});

test("errore di salvataggio impedisce il download e mantiene la bozza", async ({
  page,
}) => {
  await start(page);
  await page.getByLabel("Sets, riga 1", { exact: true }).fill("3");
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  await page.evaluate(() => {
    (window as any).failProgramSave = true;
  });
  await page
    .getByLabel("Note, riga 1", { exact: true })
    .fill("Bozza da conservare");
  const files: string[] = [];
  page.on("download", (d) => files.push(d.suggestedFilename()));
  await page
    .getByRole("button", { name: "Scarica foglio (.xlsx)", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText(
    "Salvataggio di prova non riuscito",
  );
  await expect(
    dialog.getByRole("button", { name: "Scarica file", exact: true }),
  ).toBeDisabled();
  expect(files).toEqual([]);
  await page.evaluate(() => {
    (window as any).failProgramSave = false;
  });
  await dialog.getByRole("button", { name: "Riprova", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Scarica file", exact: true }),
  ).toBeEnabled();
  const file = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Scarica file", exact: true })
    .click();
  await file;
  await dialog
    .getByRole("button", { name: "Chiudi", exact: true })
    .first()
    .click();
  await expect(page.getByLabel("Note, riga 1", { exact: true })).toHaveValue(
    "Bozza da conservare",
  );
});

test("programma cambiato durante il dialog richiede controllo delle serie prima del download", async ({
  page,
}) => {
  await start(page);
  await page
    .getByRole("button", { name: "Scarica foglio (.xlsx)", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Serie — Squat", { exact: true }).fill("3");
  const p = (await request(page, "snapshot")).programs[0];
  p.weeks[0].sessions[0].rows[0].notes = "Versione aggiornata";
  await request(page, "saveProgram", p);
  const files: string[] = [];
  page.on("download", (d) => files.push(d.suggestedFilename()));
  await dialog
    .getByRole("button", { name: "Scarica file", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Il programma è cambiato",
  );
  await expect(dialog.getByLabel("Serie — Squat", { exact: true })).toBeEmpty();
  expect(files).toEqual([]);
  await dialog.getByLabel("Serie — Squat", { exact: true }).fill("4");
  const downloaded = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Scarica file", exact: true })
    .click();
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(
    (await readFile((await (await downloaded).path())!)) as never,
  );
  expect(book.worksheets[0].getCell("A4").text).toContain(
    "Versione aggiornata",
  );
  expect(book.worksheets[0].getCell("G3").text).toBe("4");
});
