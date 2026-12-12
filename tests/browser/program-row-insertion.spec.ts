import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openClient, startProgramDay } from "../client-navigation";

const cell = (page: Page, name: string, row = 1) =>
  page.locator(`textarea[aria-label="${name}, riga ${row}"]`).first();
async function dismissClassification(page: Page, row: number) {
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("combobox", {
      name: `Classificazione, riga ${row}`,
      exact: true,
    }),
  ).toBeFocused();
}
async function start(page: Page, seed = true) {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Inserimento righe");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  if (seed)
    await cell(page, "Esercizio").evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData(
        "text/plain",
        "Squat\t1\t5\t100kg\t\nBack-off\t3\t5\t-10%\t\nPanca\t2\t6\t60kg\t",
      );
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
}

test("inserimento sul bordo, menu, focus, storico, riferimenti e riapertura", async ({
  page,
}, info) => {
  await start(page);
  await page
    .getByRole("button", { name: "Scegli riferimento, riga 2" })
    .click();
  await page
    .getByRole("button", { name: "Usa 100 kg da Squat, riga 1" })
    .click();
  await page
    .getByRole("button", { name: "Conferma riferimento", exact: true })
    .click();
  const rows = page.locator("[data-program-row]");
  const ids = await rows.evaluateAll((elements) =>
    elements.map((el) => el.getAttribute("data-program-row")),
  );
  const insert = page.getByRole("button", {
    name: "Inserisci riga prima della riga 2",
    exact: true,
  });
  await cell(page, "Esercizio", 2).click();
  await expect(insert).toHaveCSS("opacity", "0");
  await rows.nth(1).locator(".row-handle").hover();
  await expect(insert).toHaveCSS("opacity", "1");
  await cell(page, "Note", 2).hover();
  await expect(insert).toHaveCSS("opacity", "0");
  await page
    .getByRole("button", { name: "Azioni riga 2", exact: true })
    .focus();
  await page.keyboard.press("Shift+Tab");
  await expect(insert).toBeFocused();
  await expect(insert).toHaveCSS("opacity", "1");
  await cell(page, "Esercizio", 2).click();
  await expect(insert).toHaveCSS("opacity", "0");
  await rows.nth(1).locator(".row-handle").hover();
  await expect(insert).toHaveCSS("opacity", "1");
  await insert.hover();
  await expect(rows.nth(1).locator("td").first()).toHaveCSS(
    "box-shadow",
    "rgb(35, 99, 75) 0px 2px 0px 0px inset",
  );
  await page.screenshot({
    path: info.outputPath("row-insertion-desktop.png"),
    fullPage: true,
  });
  await insert.click();
  await expect(rows).toHaveCount(4);
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("classification-menu-desktop.png"),
    fullPage: false,
  });
  await dismissClassification(page, 2);
  await expect(cell(page, "Esercizio", 2)).toHaveValue("");
  await expect(rows.nth(2)).toHaveAttribute("data-program-row", ids[1]!);
  await expect(rows.nth(2).locator(".intensity-result")).toHaveText("90 kg");
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(rows).toHaveCount(3);
  await page
    .getByRole("button", { name: "Ripristina modifica", exact: true })
    .click();
  await expect(rows).toHaveCount(4);
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await cell(page, "Esercizio", 3).press("Shift+F10");
  await page
    .getByRole("menuitem", { name: "Inserisci riga sotto", exact: true })
    .click();
  await expect(rows).toHaveCount(5);
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.getByRole("option", { name: "Squat", exact: true }).click();
  await expect(
    page.getByRole("combobox", {
      name: "Classificazione, riga 4",
      exact: true,
    }),
  ).toHaveText("Squat");
  await cell(page, "Esercizio", 4).fill("Nuova serie");
  await cell(page, "Note", 4).focus();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Inserimento righe", exact: true })
    .click();
  await expect(rows).toHaveCount(5);
  await expect(cell(page, "Esercizio", 4)).toHaveValue("Nuova serie");
  await expect(rows.nth(2).locator(".intensity-result")).toHaveText("90 kg");
  await expect(rows.nth(4)).toHaveAttribute("data-program-row", ids[2]!);
  await rows.last().hover();
  const add = page.getByRole("button", { name: "Aggiungi riga", exact: true });
  await expect(add).toHaveCSS("opacity", "1");
  await expect(add.locator("span")).toHaveCSS("border-radius", "50%");
  const boundary = await page.locator(".session-grid").boundingBox();
  const plus = await add.boundingBox();
  const lastRow = await rows.last().boundingBox();
  expect(
    Math.abs(plus!.y + plus!.height / 2 - lastRow!.y - lastRow!.height),
  ).toBeLessThanOrEqual(2);
  expect(
    Math.abs(plus!.y + plus!.height / 2 - boundary!.y - boundary!.height),
  ).toBeLessThanOrEqual(2);
  expect(
    Math.abs(plus!.x + plus!.width / 2 - boundary!.x - boundary!.width / 2),
  ).toBeLessThanOrEqual(1);
  await add.hover();
  const border = await page.locator(".session-grid").evaluate((el) => {
    const style = getComputedStyle(el, "::after");
    return {
      color: style.backgroundColor,
      left: style.left,
      right: style.right,
      height: style.height,
    };
  });
  expect(border).toEqual({
    color: "rgb(35, 99, 75)",
    left: "0px",
    right: "0px",
    height: "2px",
  });
  await page.screenshot({
    path: info.outputPath("row-insertion-final-border.png"),
    fullPage: true,
  });
  await add.click();
  await dismissClassification(page, 6);
});

for (const width of [390, 320])
  test.describe(`touch ${width}`, () => {
    test.use({ hasTouch: true, viewport: { width, height: 844 } });
    test("più raggiungibile senza hover, inserimento iniziale e finale", async ({
      page,
    }, info) => {
      await start(page);
      const insert = page.getByRole("button", {
        name: "Inserisci riga prima della riga 1",
        exact: true,
      });
      await expect(insert).toHaveCSS("opacity", "1");
      await insert.tap();
      await dismissClassification(page, 1);
      await expect(cell(page, "Esercizio", 2)).toHaveValue("Squat");
      const add = page.getByRole("button", {
        name: "Aggiungi riga",
        exact: true,
      });
      await add.scrollIntoViewIfNeeded();
      const gridBox = await page.locator(".session-grid").boundingBox();
      const addBox = await add.boundingBox();
      expect(
        Math.abs(
          addBox!.x + addBox!.width / 2 - gridBox!.x - gridBox!.width / 2,
        ),
      ).toBeLessThanOrEqual(1);
      await expect
        .poll(async () => {
          const b = await add.locator("svg").boundingBox();
          return !!b && b.x >= 0 && b.x + b.width <= width;
        })
        .toBe(true);
      await add.locator("svg").tap();
      await expect(page.getByRole("listbox")).toBeVisible();
      await page.keyboard.press("End");
      const lastOption = page.getByRole("option", {
        name: "Collo",
        exact: true,
      });
      await expect(lastOption).toBeFocused();
      const menuBox = (await page.getByRole("listbox").boundingBox())!;
      const optionBox = (await lastOption.boundingBox())!;
      expect(optionBox.y + optionBox.height).toBeLessThanOrEqual(
        menuBox.y + menuBox.height,
      );
      await page.keyboard.press("Home");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        (await new AxeBuilder({ page }).include('[role="listbox"]').analyze())
          .violations,
      ).toEqual([]);
      await page.screenshot({
        path: info.outputPath(`row-insertion-touch-${width}.png`),
        fullPage: false,
      });
      await dismissClassification(page, 5);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });
  });

test("sessione vuota e inserimento da tastiera mantengono il percorso di aggiunta", async ({
  page,
}) => {
  await start(page, false);
  await page
    .getByRole("button", { name: "Azioni riga 1", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Seleziona riga", exact: true })
    .click();
  await expect(page.locator('textarea[data-col="1"]:focus')).toBeVisible();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await page.keyboard.press("Backspace");
  const add = page.getByRole("button", { name: "Aggiungi riga", exact: true });
  await expect(add).toBeFocused();
  await add.press("Enter");
  await dismissClassification(page, 1);
  await cell(page, "Note", 1).press("Tab");
  await expect(
    page.getByRole("button", { name: "Aggiungi serie eseguita, riga 1" }),
  ).toBeFocused();
  await cell(page, "Note", 1).press("Enter");
  await expect(page.locator("[data-program-row]")).toHaveCount(2);
  await expect(page.locator('[data-row="1"][data-col="5"]')).toBeFocused();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await cell(page, "Esercizio", 2).press("Shift+F10");
  await page
    .getByRole("menuitem", { name: "Inserisci riga sopra", exact: true })
    .click();
  await expect(page.locator("[data-program-row]")).toHaveCount(3);
  await dismissClassification(page, 2);
});
