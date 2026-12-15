import {
  startProgramDay,
  addProgramSession,
  addProgramWeek,
  confirmSessionCopy,
} from "../client-navigation";
import { openClient, editProgramName } from "../client-navigation";
import { test, expect, type Page, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function start(page: Page) {
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Scorciatoie");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await expect(page.getByLabel("Titolo programma")).toBeVisible();
}
const cell = (page: Page, col: number, row = 0) =>
  page
    .locator(`textarea[data-row="${row}"][data-col="${[1, 2, 3, 4, 5][col]}"]`)
    .first();
const undo = (page: Page) =>
  page.getByRole("button", { name: "Annulla modifica", exact: true });
const redo = (page: Page) =>
  page.getByRole("button", { name: "Ripristina modifica", exact: true });
const saved = (page: Page) =>
  expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
async function action(page: Page, label: string, name: string) {
  const row = label.match(/^Azioni riga (\d+)$/);
  if (row) {
    await page
      .locator('textarea[data-col="1"]')
      .nth(Number(row[1]) - 1)
      .press("Shift+F10");
    await page.getByRole("menuitem", { name, exact: true }).click();
  } else if (label.startsWith("Azioni settimana ")) {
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
async function paste(target: Locator, value: string) {
  await target.focus();
  await target.evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, value);
}

for (const modifier of ["Meta", "Control"]) {
  test(`selezione ${modifier}: clic su ogni colonna, riga intera e poi sessione`, async ({
    page,
  }) => {
    await start(page);
    await paste(
      cell(page, 0),
      "Squat\t4\t7\t75%\tPrima\nPanca\t3\t8\t70%\tSeconda",
    );
    await addProgramSession(page);
    const grid = page.locator(".session-grid").first();
    for (let col = 0; col < 5; col++) {
      const target = cell(page, col, 1);
      await target.click();
      await target.press(`${modifier}+a`);
      await expect(grid.locator('td[data-selected="true"]')).toHaveCount(6);
      await expect(
        grid.locator("tbody tr").nth(1).locator('td[data-selected="true"]'),
      ).toHaveCount(6);
      await expect(target).toBeFocused();
      await target.press(`${modifier}+a`);
      await expect(grid.locator('td[data-selected="true"]')).toHaveCount(12);
      // Clicking the first grid deselects the second; select-all stays local.
      await expect(
        page
          .locator(".session-grid")
          .nth(1)
          .locator('td[data-selected="true"]'),
      ).toHaveCount(0);
    }
    await cell(page, 2, 1).click();
    await cell(page, 2, 1).press(`${modifier}+a`);
    const copied = await cell(page, 2, 1).evaluate((el) => {
      const clipboardData = new DataTransfer();
      el.dispatchEvent(
        new ClipboardEvent("copy", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
      return clipboardData.getData("text/plain");
    });
    expect(copied).toBe("\tPanca\t3\t8\t70%\tSeconda");
    await cell(page, 2, 1).press("Escape");
    await expect(grid.locator('td[data-selected="true"]')).toHaveCount(1);
    await cell(page, 2, 1).press(`${modifier}+a`);
    await cell(page, 2, 1).press("Backspace");
    await expect(grid.locator("tbody tr")).toHaveCount(1);
    await expect(cell(page, 0)).toHaveValue("Squat");
    await undo(page).click();
    await expect(grid.locator("tbody tr")).toHaveCount(2);
    await expect(cell(page, 0, 1)).toHaveValue("Panca");
    await cell(page, 3, 1).click();
    await cell(page, 3, 1).press(`${modifier}+a`);
    await expect(
      grid.locator("tbody tr").nth(1).locator('td[data-selected="true"]'),
    ).toHaveCount(6);
  });

  test(`cronologia ${modifier}: digitazione, cambio campo, eventi nativi, redo e salvataggio`, async ({
    page,
  }) => {
    await start(page);
    await page
      .getByRole("button", { name: "Torna alla cartella", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Scorciatoie", exact: true })
      .click();
    await expect(undo(page)).toBeDisabled();
    await cell(page, 1).focus();
    await cell(page, 1).pressSequentially("4");
    await cell(page, 1).press(`${modifier}+z`);
    await expect(cell(page, 1)).toHaveValue("");
    await expect(undo(page)).toBeDisabled();
    await cell(page, 1).press(`${modifier}+Shift+z`);
    await expect(cell(page, 1)).toHaveValue("4");
    await cell(page, 1).press("Tab");
    await cell(page, 2).pressSequentially("8");
    await cell(page, 2).press(`${modifier}+z`);
    await expect(cell(page, 2)).toHaveValue("");
    await expect(cell(page, 1)).toHaveValue("4");
    await cell(page, 2).press(`${modifier}+y`);
    await expect(cell(page, 2)).toHaveValue("8");
    await cell(page, 2).evaluate((el) =>
      el.dispatchEvent(
        new InputEvent("beforeinput", {
          inputType: "historyUndo",
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await expect(cell(page, 2)).toHaveValue("");
    await cell(page, 2).evaluate((el) =>
      el.dispatchEvent(
        new InputEvent("beforeinput", {
          inputType: "historyRedo",
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await expect(cell(page, 2)).toHaveValue("8");
    await cell(page, 2).press(`${modifier}+z`);
    await cell(page, 2).pressSequentially("7");
    await expect(redo(page)).toBeDisabled();
    await cell(page, 2).press(`${modifier}+s`);
    await saved(page);
    await page.reload();
    await openClient(page);
    await page
      .getByRole("button", { name: "Scorciatoie", exact: true })
      .click();
    await expect(cell(page, 1)).toHaveValue("4");
    await expect(cell(page, 2)).toHaveValue("7");
    await expect(undo(page)).toBeDisabled();
  });
}

test("selezione a due pressioni, taglio TSV, riempimento e validazione atomica", async ({
  page,
}) => {
  await start(page);
  await paste(
    cell(page, 0),
    "Squat\t4\t7\t75%\tPrima\nPanca\t3\t8\t70%\tSeconda",
  );
  await cell(page, 0).press("Control+a");
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await cell(page, 0).press("Control+a");
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(12);
  const cut = await cell(page, 0).evaluate((el) => {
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
  expect(cut).toBe("\tSquat\t4\t7\t75%\tPrima\n\tPanca\t3\t8\t70%\tSeconda");
  await expect(cell(page, 0)).toHaveValue("");
  await undo(page).click();
  await expect(cell(page, 0)).toHaveValue("Squat");
  await expect(cell(page, 4, 1)).toHaveValue("Seconda");
  await cell(page, 1).click();
  await cell(page, 1).press("Shift+ArrowDown");
  await cell(page, 1, 1).press("Control+d");
  await expect(cell(page, 1, 1)).toHaveValue("4");
  await cell(page, 1, 1).press("Control+z");
  await expect(cell(page, 1, 1)).toHaveValue("3");
  await cell(page, 2).click();
  await cell(page, 2).press("Control+r");
  await expect(cell(page, 2)).toHaveValue("4");
  await paste(cell(page, 1), "4\tAMRAP");
  await expect(page.getByRole("alert")).toContainText("interi positivi");
  await expect(cell(page, 2)).toHaveValue("4");
  await cell(page, 2).press("Control+z");
  await expect(cell(page, 1)).toHaveValue("4");
  await expect(page.getByRole("alert")).toHaveCount(0);
  // A pointer interaction resets the select-all sequence.
  await cell(page, 0).press("Meta+a");
  await cell(page, 1).click();
  await cell(page, 1).press("Meta+a");
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
});

test("Ripristina non sottrae il focus alla cella prima di Shift+F10", async ({
  page,
}) => {
  await start(page);
  const exercise = cell(page, 0);
  await exercise.fill("Barbell Full");
  await page
    .getByRole("option", { name: "Barbell Full Squat", exact: true })
    .click();
  await undo(page).click();
  await expect(exercise).toHaveValue("Barbell Full");

  // Return to the cell on the first frame after redo, before a delayed tab focus can run.
  await redo(page).evaluate((button: HTMLButtonElement) => {
    button.click();
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLTextAreaElement>(
          'textarea[data-row="0"][data-col="1"]',
        )!
        .focus(),
    );
  });
  await expect(exercise).toHaveValue("Barbell Full Squat");
  await saved(page);
  await expect(exercise).toBeFocused();
  // Use the current focus. Locator.press() would refocus the cell and hide the bug.
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Azioni riga 1" });
  await expect(
    menu.getByRole("menuitem", { name: "Elimina riga", exact: true }),
  ).toBeVisible();
});

test("struttura: copie ed eliminazioni con ID stabili, attraversamento settimane e catalogo", async ({
  page,
}) => {
  await start(page);
  await page
    .getByRole("textbox", { name: "Esercizio, riga 1", exact: true })
    .fill("Barbell Full");
  await page
    .getByRole("option", { name: "Barbell Full Squat", exact: true })
    .click();
  await undo(page).click();
  await expect(cell(page, 0)).toHaveValue("Barbell Full");
  await redo(page).click();
  await expect(cell(page, 0)).toHaveValue("Barbell Full Squat");
  const id = await page
    .locator("tbody tr")
    .first()
    .getAttribute("data-program-row");
  await action(page, "Azioni riga 1", "Elimina riga");
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await undo(page).click();
  await expect(page.locator("tbody tr").first()).toHaveAttribute(
    "data-program-row",
    id!,
  );
  await action(page, "Azioni sessione Sessione 1", "Duplica sessione");
  await confirmSessionCopy(page);
  await expect(page.locator(".program-session")).toHaveCount(2);
  const copyId = await page
    .locator(".program-session")
    .nth(1)
    .locator("tbody tr")
    .getAttribute("data-program-row");
  await undo(page).click();
  await expect(page.locator(".program-session")).toHaveCount(1);
  await redo(page).click();
  await expect(
    page.locator(".program-session").nth(1).locator("tbody tr"),
  ).toHaveAttribute("data-program-row", copyId!);
  await addProgramWeek(page);
  await cell(page, 3).fill("Settimana due");
  await page.getByRole("tab", { name: "Settimana 1", exact: true }).click();
  await undo(page).click();
  await expect(page.getByRole("tab", { selected: true })).toHaveText(
    "Settimana 2",
  );
  await expect(cell(page, 3)).toHaveValue("");
  await expect(cell(page, 3)).toBeFocused();
  await redo(page).click();
  await expect(cell(page, 3)).toHaveValue("Settimana due");
  await action(page, "Azioni settimana Settimana 2", "Elimina settimana");
  await page
    .getByRole("button", { name: "Conferma eliminazione", exact: true })
    .click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await undo(page).click();
  await expect(page.getByRole("tab", { selected: true })).toHaveText(
    "Settimana 2",
  );
  await expect(cell(page, 3)).toHaveValue("Settimana due");
  await redo(page).click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(page.getByRole("tab", { selected: true })).toBeFocused();
  await saved(page);
});

test("dialog e catalogo isolati; pausa, composizione e recupero da errore", async ({
  page,
}) => {
  await start(page);
  await cell(page, 3).fill("Base");
  await page.clock.install();
  await page.clock.fastForward(1100);
  await cell(page, 3).pressSequentially(" nuova");
  await cell(page, 3).press("Control+z");
  await expect(cell(page, 3)).toHaveValue("Base");
  await cell(page, 3).evaluate((el) =>
    el.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    ),
  );
  await cell(page, 3).fill("中");
  await page.clock.fastForward(1500);
  await cell(page, 3).fill("中文");
  await cell(page, 3).evaluate((el) =>
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })),
  );
  await page.clock.runFor(10);
  await cell(page, 3).press("Control+z");
  await expect(cell(page, 3)).toHaveValue("Base");
  // Finish undo's animation-frame focus restoration before opening another menu.
  await page.clock.runFor(32);
  await page.clock.resume();
  await action(page, "Azioni settimana Settimana 1", "Rinomina settimana");
  await page.getByLabel("Nome settimana").fill("Provvisoria");
  await page.getByLabel("Nome settimana").press("Control+z");
  await expect(cell(page, 3)).toHaveValue("Base");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await cell(page, 0).fill("Squat");
  await cell(page, 0).press("Meta+z");
  await expect(cell(page, 0)).toHaveValue("");
  await expect(cell(page, 3)).toHaveValue("Base");
  await page.keyboard.press("Escape");
  await saved(page);
  await editProgramName(page);
  await page.getByLabel("Titolo programma").fill("");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Titolo programma").press("Meta+z");
  await expect(page.getByLabel("Titolo programma")).toHaveValue("Scorciatoie");
  await saved(page);
  await editProgramName(page);
  await page.getByLabel("Titolo programma").fill("");
  await expect(page.getByRole("alert")).toBeVisible();
  await page
    .getByRole("button", { name: "Scarta modifiche non salvate", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Scarta modifiche", exact: true })
    .click();
  await expect(page.getByLabel("Titolo programma")).toHaveValue("Scorciatoie");
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
});

for (const width of [1487, 390, 320]) {
  test(`pulsanti e guida accessibili, viewport ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await start(page);
    await cell(page, 1).fill("4");
    await undo(page).click();
    await expect(cell(page, 1)).toHaveValue("");
    await redo(page).click();
    await expect(cell(page, 1)).toHaveValue("4");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page
      .getByRole("button", { name: "Guida della griglia", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Guida della griglia" }),
    ).toContainText("Ctrl+D");
    await expect(
      page.getByRole("dialog", { name: "Guida della griglia" }),
    ).toContainText("⌘A / Ctrl+A: seleziona la riga");
    await page
      .locator('[data-slot="popover-content"]')
      .evaluateAll((nodes) =>
        Promise.all(
          nodes.flatMap((node) =>
            node.getAnimations().map((animation) => animation.finished),
          ),
        ),
      );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await page.screenshot({
      path: `output/playwright/program-shortcuts-${width}.png`,
    });
  });
}
