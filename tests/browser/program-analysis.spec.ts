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
