import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openClient, startProgramDay } from "../client-navigation";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true });
async function create(page: Page, name: string, kind = "Programma") {
  const direct = button(
    page,
    kind === "Cartella" ? "Crea cartella" : "Crea programma",
  );
  if (await direct.isVisible()) await direct.click();
  else {
    await button(page, "Nuovo").click();
    await button(page, kind).click();
  }
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await button(page, "Salva").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
async function paste(page: Page, rows: string) {
  await page
    .getByLabel("Classificazione, riga 1", { exact: true })
    .evaluate((cell, value) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", value);
      cell.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, rows);
}
const sets = (page: Page) => page.getByLabel("Sets, riga 1", { exact: true });
async function begin(page: Page) {
  await page.goto("/");
  await openClient(page);
  await create(page, "Blocco 5 · Novembre");
  await startProgramDay(page);
  await paste(
    page,
    "Squat\tLow Bar Squat\t1\t3\t85%\nSquat\tLow Bar Squat\t4\t4\t75%\nPanca\tBench Press\t4\t8\nStacco\tDeadlift\t3\t5\nDorso\tPull Up\t3\t8",
  );
  await expect(sets(page)).toHaveValue("1");
}

test("volume offline, modifica della bozza, barre, filtro e ritorno alle serie", async ({
  page,
  context,
}, info) => {
  await begin(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await button(page, "Analisi blocco").click();
  const panel = page.getByRole("complementary", { name: "Analisi blocco" });
  await expect(panel).toBeVisible();
  const handle = page.getByRole("separator", { name: "Larghezza analisi" });
  await expect(handle).toHaveAttribute("aria-valuenow", "480");
  await handle.press("Home");
  await expect(handle).toHaveAttribute("aria-valuenow", "400");
  await handle.press("ArrowLeft");
  await expect(handle).toHaveAttribute("aria-valuenow", "420");
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x - 54, box.y + 40);
  await page.mouse.up();
  await expect(handle).toHaveAttribute("aria-valuenow", "480");
  const squat = button(page, "Squat, Settimana 1, 5 serie");
  await expect(squat).toBeVisible();
  await sets(page).fill("3");
  await expect(button(page, "Squat, Settimana 1, 7 serie")).toBeVisible();
  await button(page, "Annulla modifica").click();
  await expect(squat).toBeVisible();
  await button(page, "Ripristina modifica").click();
  await expect(button(page, "Squat, Settimana 1, 7 serie")).toBeVisible();
  await button(page, "Annulla modifica").click();
  const bar = panel.locator(".recharts-bar-rectangle path").first();
  await bar.hover();
  await expect(panel.locator(".recharts-tooltip-wrapper")).toContainText(
    "Settimana 1",
  );
  await bar.click();
  await expect(squat).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-analysis-match]")).toHaveCount(2);
  await panel.getByLabel("Classificazioni nel grafico").click();
  await panel.getByRole("checkbox", { name: "Dorso" }).check();
  await panel.getByLabel("Classificazioni nel grafico").click();
  await expect(button(page, "Dorso")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Panca").click();
  await expect(button(page, "Panca, Settimana 1, 4 serie")).toBeVisible();
  await page.screenshot({ path: info.outputPath("volume.png") });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await button(page, "Aggiungi settimana").click();
  await expect(tab(page, "Settimana 2")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await panel.locator("summary").filter({ hasText: "Low Bar Squat" }).click();
  await panel.getByRole("button", { name: /Riga 2.*Low Bar Squat/ }).click();
  await expect(page.getByLabel("Sets, riga 2", { exact: true })).toBeFocused();
  await expect(tab(page, "Settimana 1")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await sets(page).fill("");
  await panel.getByText("Righe senza Sets escluse: 1").click();
  await panel.getByRole("button", { name: /Low Bar Squat.*Riga 1/ }).click();
  await expect(sets(page)).toBeFocused();
  await page
    .getByLabel("Eseguito, serie 1, kg, riga 1", { exact: true })
    .fill("95");
  await expect(button(page, "Squat, Settimana 1, 4 serie")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  await handle.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(button(page, "Analisi blocco")).toBeFocused();
});

test("confronto limitato al cliente, percorso, dettaglio settimanale e cambio programma", async ({
  page,
}, info) => {
  await page.goto("/");
  await openClient(page, "Altro cliente");
  await create(page, "Riservato");
  await openClient(page);
  await create(page, "Blocco A");
  await startProgramDay(page);
  await paste(page, "Squat\tLow Bar Squat\t4\nPanca\tBench Press\t6");
  await button(page, "Torna alla cartella").click();
  await create(page, "Forza", "Cartella");
  await button(page, "Forza").click();
  await create(page, "Blocco B");
  await startProgramDay(page);
  await paste(page, "Squat\tLow Bar Squat\t5\nPanca\tBench Press\t6");
  await button(page, "Titolo programma").click();
  await page.getByRole("menuitemradio", { name: /Blocco A/ }).click();
  await button(page, "Analisi blocco").click();
  await tab(page, "Confronto").click();
  await page.getByRole("combobox", { name: "Confronta con" }).click();
  await expect(page.getByRole("option")).toHaveCount(1);
  await expect(page.getByRole("option")).toContainText("Programmi / Forza");
  await page.getByRole("option", { name: /Blocco B/ }).click();
  const table = page.getByRole("table", {
    name: "Confronto medie settimanali",
  });
  await expect(table).toContainText("-20,0%");
  await page.screenshot({ path: info.outputPath("confronto.png") });
  await page.getByText("Confronto per settimana", { exact: true }).click();
  await expect(page.getByRole("table", { name: "Settimana 1" })).toContainText(
    "-1",
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await button(page, "Titolo programma").click();
  await page.getByRole("menuitemradio", { name: /Blocco B/ }).click();
  await expect(tab(page, "Confronto")).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("combobox", { name: "Confronta con" }),
  ).toHaveText("Seleziona un blocco");
});

for (const width of [390, 1100]) {
  test(
    "pannello in sovrapposizione e focus a " + width,
    async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await begin(page);
      await button(page, "Analisi blocco").click();
      const dialog = page.getByRole("dialog", { name: "Analisi blocco" });
      await expect(dialog).toBeVisible();
      await expect
        .poll(async () => (await dialog.boundingBox())?.width)
        .toBe(Math.min(480, width));
      const box = (await dialog.boundingBox())!;
      expect(box.height).toBe(844);
      expect(box.x + box.width).toBeCloseTo(width);
      await button(page, "Panca, Settimana 1, 4 serie").click();
      await page.screenshot({ path: info.outputPath("overlay.png") });
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await dialog.getByRole("button", { name: /Bench Press/ }).click();
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByLabel("Sets, riga 3", { exact: true }),
      ).toBeFocused();
      await button(page, "Analisi blocco").click();
      await button(page, "Chiudi analisi").click();
      await expect(button(page, "Analisi blocco")).toBeFocused();
    },
  );
}

test("settimane numerose, colonne fisse e aggiornamento della classificazione", async ({
  page,
}, info) => {
  await begin(page);
  await button(page, "Analisi blocco").click();
  const panel = page.getByRole("complementary", { name: "Analisi blocco" });
  await expect(panel).toBeVisible();
  for (let i = 2; i <= 14; i++) {
    await button(page, "Aggiungi settimana").click();
    await expect(tab(page, "Settimana " + i)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    if (i <= 4) {
      await startProgramDay(page);
      await paste(
        page,
        `Squat\tLow Bar Squat\t${6 + i}\nPanca\tBench Press\t${8 + i}\nStacco\tDeadlift\t${3 + i}\nDorso\tPull Up\t3`,
      );
    }
    if (i === 4) {
      await button(page, "Squat, Settimana 1, 5 serie").click();
      await page.screenshot({ path: info.outputPath("quattro-settimane.png") });
    }
  }
  const scroller = panel.getByRole("region", { name: "Tabella del volume" });
  const first = panel.getByRole("columnheader", { name: "Classe" });
  const last = panel.getByRole("columnheader", { name: "Media" });
  const x = async () => [
    (await first.boundingBox())!.x,
    (await last.boundingBox())!.x,
  ];
  await scroller.evaluate((element) => (element.scrollLeft = 0));
  const before = await x();
  await scroller.evaluate(
    (element) => (element.scrollLeft = element.scrollWidth),
  );
  expect(await scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  expect(await x()).toEqual(before);
  await button(page, "Apri Settimana 4").focus();
  await button(page, "Apri Settimana 4").click();
  await expect(tab(page, "Settimana 4")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await paste(
    page,
    "Panca\tBench Press\t4\nPanca\tBench Press\t3\nStacco\tDeadlift\t4\nDorso\tRow\t2\nPetto\tChest Press\t3\nSpalle\tPress\t2\nBicipiti\tCurl\t3",
  );
  await expect(button(page, "Panca, Settimana 4, 7 serie")).toBeAttached();
  await expect(button(page, "Squat, Settimana 4, 0 serie")).toBeAttached();
  await expect(button(page, "Bicipiti, Settimana 4, 3 serie")).toBeAttached();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(1487);
  await button(page, "Analisi blocco").click();
  await expect(panel).toHaveCount(0);
});

const metric = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });

test("tonnellaggio e volume relativo offline con massimale, dettaglio, incolla e cronologia", async ({
  page,
  context,
}, info) => {
  await page.goto("/");
  await openClient(page);
  await tab(page, "Dashboard").click();
  await button(page, "Nuova rilevazione").click();
  await page.getByLabel("Massimale (kg)").fill("200");
  await button(page, "Salva").click();
  await button(page, "Conferma e salva").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await tab(page, "Programmi").click();
  await create(page, "Volume");
  await startProgramDay(page);
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await button(page, "Analisi blocco").click();
  const panel = page.getByRole("complementary", { name: "Analisi blocco" });
  await expect(metric(page, "Serie")).toBeChecked();
  await metric(page, "Serie").press("ArrowRight");
  await expect(metric(page, "Tonnellaggio")).toBeChecked();
  await paste(
    page,
    "Squat\tSquat\t1\t3\t170kg\nSquat\tSquat\t4\t5\t75%\nSquat\tHigh Bar Squat\t3\t6\t120kg",
  );
  const squat = button(page, "Squat, Settimana 1, 5.670 kg");
  await expect(squat).toBeVisible();
  await squat.click();
  await expect(panel.locator(".analysis-summary dd")).toHaveText([
    "5.670 kg",
    "5.670 kg",
  ]);
  await expect(panel.locator(".analysis-detail")).toContainText(
    "3 × 6 × 120 kg",
  );
  await page.getByLabel("Reps, riga 1", { exact: true }).fill("4");
  await expect(button(page, "Squat, Settimana 1, 5.840 kg")).toBeVisible();
  await button(page, "Annulla modifica").click();
  await expect(squat).toBeVisible();
  await button(page, "Ripristina modifica").click();
  await expect(button(page, "Squat, Settimana 1, 5.840 kg")).toBeVisible();
  await button(page, "Annulla modifica").click();
  await metric(page, "Volume relativo").click();
  await expect(button(page, "Squat, Settimana 1, 28,35 eq.")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(panel.locator(".analysis-detail")).toContainText("60% 1RM");
  await panel.locator("summary").filter({ hasText: "Squat" }).click();
  await expect(panel.locator(".analysis-detail")).toContainText(
    "4 × 5 × 150 kg · 75% 1RM",
  );
  await panel.screenshot({ path: info.outputPath("relativo.png") });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await panel.getByRole("button", { name: /Riga 2.*Squat/ }).click();
  await expect(page.getByLabel("Sets, riga 2", { exact: true })).toBeFocused();
  await page
    .getByLabel("Eseguito, serie 1, kg, riga 1", { exact: true })
    .fill("65");
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  await expect(button(page, "Squat, Settimana 1, 28,35 eq.")).toBeVisible();
});

test("medie per blocchi di durata diversa, righe escluse e confronto parziale", async ({
  page,
}, info) => {
  await page.goto("/");
  await openClient(page);
  await create(page, "Prima");
  await startProgramDay(page);
  await paste(
    page,
    "Squat\tSquat\t2\t5\t100kg\nPetto\tChest Press\t2\t6\t30-40kg",
  );
  await button(page, "Torna alla cartella").click();
  await create(page, "Dopo");
  await startProgramDay(page);
  await paste(
    page,
    "Squat\tSquat\t5\t5\t100kg\nPetto\tChest Press\t3\t6\t35kg\nPetto\tFly\t1\t8\tlibero",
  );
  await button(page, "Aggiungi settimana").click();
  await button(page, "Analisi blocco").click();
  await metric(page, "Tonnellaggio").click();
  const panel = page.getByRole("complementary", { name: "Analisi blocco" });
  await expect(panel.locator(".analysis-summary dd")).toHaveText([
    "3.130 kg*",
    "1.565 kg*",
  ]);
  await expect(button(page, "Petto, Settimana 1, 630 kg")).toHaveText("630*");
  await expect(button(page, "Petto, Settimana 2, 0 kg")).toBeVisible();
  await panel.screenshot({ path: info.outputPath("tonnellaggio.png") });
  await tab(page, "Confronto").click();
  await expect(metric(page, "Tonnellaggio")).toBeChecked();
  await page.getByRole("combobox", { name: "Confronta con" }).click();
  await page.getByRole("option", { name: /Prima/ }).click();
  const averages = panel.getByRole("table", {
    name: "Confronto medie settimanali",
  });
  await expect(
    averages.getByRole("row", { name: /Squat/ }).getByRole("cell"),
  ).toHaveText(["1.000", "1.250", "+25,0%"]);
  await expect(
    averages.getByRole("row", { name: /Totale/ }).getByRole("cell"),
  ).toHaveText(["1.000*", "1.565*", "—"]);
  await expect(panel.locator(".analysis-incomplete")).toHaveCount(2);
  await panel.getByText("Confronto per settimana").click();
  await expect(panel.getByRole("table", { name: "Settimana 1" })).toContainText(
    "+1.500",
  );
  await expect(
    panel
      .getByRole("table", { name: "Settimana 2" })
      .getByRole("row", { name: /Squat/ })
      .getByRole("cell"),
  ).toHaveText(["—", "0", "—"]);
  await metric(page, "Volume relativo").click();
  await expect(
    averages.getByRole("row", { name: /Squat/ }).getByRole("cell"),
  ).toHaveText(["—", "—", "—"]);
  await tab(page, "Volume").click();
  await expect(metric(page, "Volume relativo")).toBeChecked();
  await panel.locator(".analysis-incomplete summary").click();
  await panel
    .getByRole("button", { name: /Chest Press.*1RM non disponibile/ })
    .click();
  await expect(page.getByLabel("Sets, riga 2", { exact: true })).toBeFocused();
});

test("metriche su mobile, focus e accessibilità dei risultati mancanti", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await openClient(page);
  await create(page, "Mobile");
  await startProgramDay(page);
  await paste(
    page,
    "Squat\tSquat\t4\t6\t150kg\nPetto\tChest Press\t3\t6\t35kg",
  );
  await button(page, "Analisi blocco").click();
  const dialog = page.getByRole("dialog", { name: "Analisi blocco" });
  await metric(page, "Tonnellaggio").click();
  await button(page, "Squat, Settimana 1, 3.600 kg").click();
  await dialog.screenshot({ path: info.outputPath("mobile-tonnellaggio.png") });
  await metric(page, "Volume relativo").click();
  await expect(dialog.locator(".analysis-summary dd")).toHaveText(["—", "—"]);
  await expect(dialog.locator(".analysis-incomplete summary")).toContainText(
    "2 righe escluse",
  );
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await metric(page, "Volume relativo").press("Escape");
  await expect(button(page, "Analisi blocco")).toBeFocused();
});

test("e1RM offline per esercizio, sedute mancanti, cronologia e ritorno all’Eseguito", async ({
  page,
  context,
}, info) => {
  await page.goto("/");
  await openClient(page);
  await tab(page, "Dashboard").click();
  await button(page, "Nuova rilevazione").click();
  await page.getByLabel("Massimale (kg)").fill("200");
  await button(page, "Salva").click();
  await button(page, "Conferma e salva").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await tab(page, "Programmi").click();
  await create(page, "Forza · 4 settimane");
  await startProgramDay(page);
  const squat = "Squat\tBarbell Full Squat\t1\t1\t150kg";
  const variant = "Squat\tHigh Bar Squat\t1\t1\t120kg";
  await paste(
    page,
    [squat, squat, variant, "Panca\tBench Press\t1\t1\t80kg"].join("\n"),
  );
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await button(page, "Analisi blocco").click();
  await tab(page, "e1RM").click();
  await expect(page.getByText("Nessuna stima disponibile")).toBeVisible();
  const field = (row: number, name = "kg") =>
    page.getByLabel(`Eseguito, serie 1, ${name}, riga ${row}`, { exact: true });
  async function record(row: number, weight: number) {
    await field(row).fill(String(weight));
    await field(row, "reps").fill("1");
    await field(row, "RPE").fill("10");
    await expect(
      page.getByRole("cell", { name: `e1RM, riga ${row}`, exact: true }),
    ).toHaveText(weight + " kg");
  }
  const points = page.locator(".e1rm-point");
  const charts = page.locator(".e1rm-chart");
  const gaps = charts.locator('line[stroke-dasharray="5 5"]');
  const summary = page.getByRole("region", {
    name: "Barbell Full Squat",
    exact: true,
  });
  await record(1, 220);
  await expect(points).toHaveCount(1);
  await expect(points).toHaveAccessibleName(/Barbell Full Squat, .*220 kg/);
  await expect(summary).toContainText("Dal primo e1RM—");
  await expect(summary).toContainText("1RM Squat · 200 kg+20 kg (+10%)");
  await record(2, 215);
  await record(3, 195);
  await record(4, 110);
  await expect(points).toHaveCount(3);
  await expect(charts).toHaveCount(3);
  await expect(metric(page, "Grafico unico")).toHaveCount(0);
  await expect(metric(page, "Grafici separati")).toHaveCount(0);
  await expect(summary.locator(".e1rm-point")).toHaveCount(1);
  const highBar = page.getByRole("region", {
    name: "High Bar Squat",
    exact: true,
  });
  await expect(highBar.locator(".e1rm-point")).toHaveAccessibleName(
    /High Bar Squat, .*195 kg/,
  );
  const select = page.getByRole("combobox", {
    name: "Filtra per classificazione",
  });
  await select.click();
  await page.getByRole("option", { name: "Squat", exact: true }).click();
  await expect(points).toHaveCount(2);
  await expect(page.locator(".e1rm-summary")).toHaveCount(2);
  await expect(charts).toHaveCount(2);
  for (const rows of [[squat, variant], [variant], [squat, variant]]) {
    await button(page, "Aggiungi settimana").click();
    await startProgramDay(page);
    await paste(page, rows.join("\n"));
    await record(rows.length, rows.length === 1 ? 199 : 197);
  }
  await record(1, 225);
  await expect(gaps).toHaveCount(1);
  await expect(summary.locator("dd")).toHaveText([
    "220 kg",
    "225 kg",
    "225 kg",
  ]);
  await expect(summary).toContainText("+5 kg (+2,3%)");
  await tab(page, "Settimana 2").click();
  await record(1, 222);
  await expect(gaps).toHaveCount(0);
  await button(page, "Annulla modifica").click();
  await expect(gaps).toHaveCount(1);
  await button(page, "Ripristina modifica").click();
  await expect(gaps).toHaveCount(0);
  await field(1).fill("");
  await expect(gaps).toHaveCount(1);
  const first = page.getByRole("button", {
    name: /^Barbell Full Squat, .*220 kg$/,
  });
  await first.press("Enter");
  const readings = page.getByRole("region", {
    name: "Rilevazioni della seduta",
  });
  await expect(readings).toBeFocused();
  await expect(
    summary.getByRole("region", { name: "Rilevazioni della seduta" }),
  ).toBeVisible();
  await expect(readings.getByRole("button")).toHaveCount(2);
  await expect(readings.getByText("Migliore")).toHaveCount(1);
  await expect(readings).toContainText("215 kg × 1 · RPE 10");
  const panel = page.getByRole("complementary", { name: "Analisi blocco" });
  await panel.screenshot({ path: info.outputPath("e1rm.png") });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await readings.getByRole("button", { name: /Riga 2/ }).press("Enter");
  await expect(field(2)).toBeFocused();
  await expect(field(2)).toHaveValue("215");
  await expect(summary.locator(".e1rm-point")).toHaveCount(2);
  await expect(highBar.locator(".e1rm-point")).toHaveCount(4);
  await expect(charts).toHaveCount(2);
  await expect(gaps).toHaveCount(1);
  await button(page, "High Bar Squat").click();
  await select.click();
  await page.getByRole("option", { name: "Tutte le classificazioni" }).click();
  await expect(charts).toHaveCount(2);
  await tab(page, "Volume").click();
  await expect(metric(page, "Serie")).toBeChecked();
  await tab(page, "e1RM").click();
  await expect(button(page, "High Bar Squat")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(summary.locator("dd")).toHaveText([
    "220 kg",
    "225 kg",
    "225 kg",
  ]);
  await page.setViewportSize({ width: 360, height: 800 });
  const dialog = page.getByRole("dialog", { name: "Analisi blocco" });
  await expect(dialog).toBeVisible();
  await expect(charts).toHaveCount(2);
  await expect(summary.locator(".e1rm-chart")).toHaveCount(1);
  await expect(highBar).toHaveCount(0);
  const last = page.getByRole("button", {
    name: /^Barbell Full Squat, .*225 kg$/,
  });
  await last.click();
  await expect(readings).toContainText("225 kg");
  await dialog.screenshot({ path: info.outputPath("e1rm-mobile.png") });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await readings.getByRole("button", { name: /Riga 1/ }).click();
  await expect(field(1)).toBeFocused();
  await expect(field(1)).toHaveValue("225");
});
