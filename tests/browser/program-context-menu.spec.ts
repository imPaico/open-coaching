import { startProgramDay } from "../client-navigation";
import { openClient } from "../client-navigation";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function start(page: Page) {
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Menu righe");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await expect(page.getByLabel("Titolo programma")).toBeVisible();
}
const cell = (page: Page, row: number, col = 0) =>
  page
    .locator(`textarea[data-row="${row}"][data-col="${[1, 2, 3, 4, 5][col]}"]`)
    .first();
async function rows(page: Page, count = 3) {
  await cell(page, 0).evaluate((element, count) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(
      "text/plain",
      Array.from(
        { length: count },
        (_, i) => `Esercizio ${i + 1}\t${i + 1}\t7\t75%\tNote ${i + 1}`,
      ).join("\n"),
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
  }, count);
}

test("clic sulla maniglia: menu con icone e scorciatoie, selezione e tastiera", async ({
  page,
}) => {
  await start(page);
  await rows(page);
  const selected = page.locator('td[data-selected="true"]');
  const handle = page.getByRole("button", {
    name: "Azioni riga 2",
    exact: true,
  });
  await handle.click();
  const menu = page.getByRole("menu", { name: "Azioni riga 2" });
  await expect(menu).toBeVisible();
  await expect(menu.locator('[role="menuitem"] > svg')).toHaveCount(7);
  await expect(
    menu
      .getByRole("menuitem", { name: "Seleziona riga", exact: true })
      .locator("kbd"),
  ).toHaveText(/⌘A|Ctrl\+A/);
  await expect(
    menu
      .getByRole("menuitem", { name: "Elimina riga", exact: true })
      .locator("kbd"),
  ).toHaveText(/(⌘A|Ctrl\+A) → ⌫/);
  await page.keyboard.press("Escape");
  await expect(handle).toBeFocused();
  await handle.locator("svg").click();
  await expect(menu).toBeVisible();
  await menu
    .getByRole("menuitem", { name: "Seleziona riga", exact: true })
    .click();
  await expect(page.locator('textarea[data-col="1"]:focus')).toBeVisible();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await expect(selected).toHaveCount(6);
  await expect(
    page.locator("tbody tr").nth(1).locator('td[data-selected="true"]'),
  ).toHaveCount(6);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(cell(page, 1)).toBeFocused();
  const copied = await cell(page, 1).evaluate((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
    return clipboardData.getData("text/plain");
  });
  expect(copied).toBe("\tEsercizio 2\t2\t7\t75%\tNote 2");
  await cell(page, 1).press("Delete");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  for (let col = 0; col < 5; col++)
    await expect(cell(page, 1, col)).toHaveValue("");
  await expect(cell(page, 0)).toHaveValue("Esercizio 1");
  await expect(cell(page, 2)).toHaveValue("Esercizio 3");
  await cell(page, 1).press("Meta+z");
  await expect(cell(page, 1, 4)).toHaveValue("Note 2");
  for (const key of ["Enter", "Space"]) {
    await handle.focus();
    await handle.press(key);
    await expect(menu).toBeVisible();
    await menu
      .getByRole("menuitem", { name: "Seleziona riga", exact: true })
      .press("Enter");
    await expect(selected).toHaveCount(6);
    await expect(cell(page, 1)).toBeFocused();
  }
  await page.locator("tbody th.row-handle").nth(2).click();
  await page
    .getByRole("menuitem", { name: "Seleziona riga", exact: true })
    .click();
  await expect(page.locator('textarea[data-col="1"]:focus')).toBeVisible();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await expect(
    page.locator("tbody tr").nth(2).locator('td[data-selected="true"]'),
  ).toHaveCount(6);
  await expect(selected).toHaveCount(6);
  await cell(page, 2, 1).click();
  await expect(selected).toHaveCount(1);
  await expect(cell(page, 2, 1)).toBeFocused();
});

test("Shift + clic sulle maniglie seleziona un intervallo inclusivo e conserva l’origine", async ({
  page,
}) => {
  await start(page);
  await rows(page, 5);
  const handle = (row: number) =>
    page.getByRole("button", { name: `Azioni riga ${row}`, exact: true });
  const extendTo = async (row: number) => {
    await page.keyboard.down("Shift");
    try {
      await expect(page.getByRole("menu")).toHaveCount(0);
      await handle(row).click();
    } finally {
      await page.keyboard.up("Shift");
    }
  };
  const selected = page.locator('td[data-selected="true"]');
  await handle(2).click();
  await expect(selected).toHaveCount(6);
  await expect(page.getByRole("menu")).toBeVisible();
  await extendTo(5);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(selected).toHaveCount(24);
  await expect(cell(page, 4)).toBeFocused();
  const copied = await cell(page, 4).evaluate((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
    return clipboardData.getData("text/plain");
  });
  expect(copied.split("\n")).toHaveLength(4);
  expect(copied).toContain("Esercizio 2");
  expect(copied).toContain("Esercizio 5");
  expect(copied).not.toContain("Esercizio 1");
  await extendTo(3);
  await expect(selected).toHaveCount(12);
  await extendTo(1);
  await expect(selected).toHaveCount(12);
  await expect(
    page.locator("tbody tr").nth(0).locator('td[data-selected="true"]'),
  ).toHaveCount(6);
  await expect(
    page.locator("tbody tr").nth(1).locator('td[data-selected="true"]'),
  ).toHaveCount(6);
  await extendTo(2);
  await expect(selected).toHaveCount(6);
  await handle(4).click();
  await extendTo(5);
  await expect(selected).toHaveCount(12);
  await page.keyboard.press("Backspace");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(cell(page, 2)).toHaveValue("Esercizio 3");
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(5);
  await expect(cell(page, 4)).toHaveValue("Esercizio 5");
  await cell(page, 0, 1).click();
  await extendTo(5);
  await expect(selected).toHaveCount(6);
});

test("clic destro: riga bersaglio, eliminazione, focus e undo/redo persistente", async ({
  page,
}) => {
  await start(page);
  await rows(page);
  await expect(page.locator(".row-actions")).toHaveCount(0);
  await expect(page.locator("thead th")).toHaveCount(24);
  await expect(page.locator("tfoot td")).toHaveAttribute("colspan", "19");
  await cell(page, 0, 1).focus();
  await cell(page, 0, 1).press("Shift+ArrowDown");
  await cell(page, 1, 1).press("Shift+ArrowDown");
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(3);
  const id = await page
    .locator("tbody tr")
    .nth(1)
    .getAttribute("data-program-row");
  await cell(page, 1, 1).click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Azioni riga 2" })).toBeVisible();
  await page
    .getByRole("menuitem", { name: "Elimina riga", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(cell(page, 1, 1)).toHaveValue("3");
  await expect(cell(page, 1, 1)).toBeFocused();
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(page.locator("tbody tr").nth(1)).toHaveAttribute(
    "data-program-row",
    id!,
  );
  await page
    .getByRole("button", { name: "Ripristina modifica", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  await page.reload();
  await openClient(page);
  await page.getByRole("button", { name: "Menu righe", exact: true }).click();
  await expect(cell(page, 1, 1)).toHaveValue("3");
});

test("tastiera, menu nativo del testo, azioni disabilitate e sessione vuota", async ({
  page,
}) => {
  await start(page);
  await rows(page, 2);
  await cell(page, 0, 1).focus();
  await cell(page, 0, 1).evaluate((el) => (el as HTMLTextAreaElement).select());
  await page.evaluate(() => {
    window.addEventListener(
      "contextmenu",
      (event) => {
        queueMicrotask(
          () =>
            (document.documentElement.dataset.nativeContextPrevented = String(
              event.defaultPrevented,
            )),
        );
      },
      { capture: true, once: true },
    );
  });
  await cell(page, 0, 1).click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute(
    "data-native-context-prevented",
    "false",
  );
  await page.keyboard.press("Escape");
  await cell(page, 0, 1).press("Shift+F10");
  await expect(
    page.getByRole("menuitem", { name: "Sposta su", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("menuitem", {
      name: "Sposta in altra sessione…",
      exact: true,
    }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(cell(page, 0, 1)).toBeFocused();
  const handle = page.getByRole("button", {
    name: "Azioni riga 2",
    exact: true,
  });
  await handle.focus();
  await handle.press("Shift+F10");
  await expect(
    page.getByRole("menuitem", { name: "Sposta giù", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(handle).toBeFocused();
  await cell(page, 1, 3).press("Shift+F10");
  await page
    .getByRole("menuitem", { name: "Elimina riga", exact: true })
    .click();
  await expect(cell(page, 0, 3)).toBeFocused();
  await cell(page, 0, 3).press("Shift+F10");
  await page
    .getByRole("menuitem", { name: "Elimina riga", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Aggiungi riga", exact: true }),
  ).toBeFocused();
  await expect(page.locator("tbody tr")).toHaveCount(0);
});

for (const width of [1487, 390]) {
  test(`menu vicino alla barra fissa e Axe ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await start(page);
    await rows(page, 25);
    await cell(page, 24, 3).focus();
    await cell(page, 24, 3).press("Shift+F10");
    const menu = page.getByRole("menu", { name: "Azioni riga 25" });
    await expect(menu).toBeVisible();
    const bounds = (await menu.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
    expect(
      await menu.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(box.x + 20, box.bottom - 20),
        );
      }),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: `output/playwright/program-row-context-${width}.png`,
    });
  });
}

test.describe("touch", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  test("pressione lunga reale emulata sulla maniglia, movimento e testo preservati", async ({
    page,
    context,
  }) => {
    await start(page);
    const handle = page.locator(".row-drag-handle");
    await handle.scrollIntoViewIfNeeded();
    await handle.tap();
    await expect(
      page.getByRole("menu", { name: "Azioni riga 1" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(handle).toBeFocused();
    const box = (await handle.boundingBox())!;
    const cdp = await context.newCDPSession(page);
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
    await expect(
      page.getByRole("menu", { name: "Azioni riga 1" }),
    ).toBeVisible();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(
      page.getByRole("menu", { name: "Azioni riga 1" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(handle).toBeFocused();
    await page.clock.install();
    await handle.dispatchEvent("pointerdown", {
      pointerType: "touch",
      button: 0,
      clientX: point.x,
      clientY: point.y,
    });
    await handle.dispatchEvent("pointermove", {
      pointerType: "touch",
      clientX: point.x,
      clientY: point.y + 30,
    });
    await page.clock.fastForward(800);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await handle.dispatchEvent("pointerup", { pointerType: "touch" });
    await handle.dispatchEvent("pointerdown", {
      pointerType: "touch",
      button: 0,
    });
    await handle.dispatchEvent("pointerup", { pointerType: "touch" });
    await page.clock.fastForward(800);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await cell(page, 0).dispatchEvent("pointerdown", {
      pointerType: "touch",
      button: 0,
    });
    await page.clock.fastForward(800);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await cell(page, 0).dispatchEvent("pointerup", { pointerType: "touch" });
    await page.clock.resume();
  });
});

test("Backspace elimina righe complete, conserva testo e selezioni parziali, con annulla e persistenza", async ({
  page,
}) => {
  await start(page);
  await rows(page);
  const gridRows = page.locator(".sheet-table tbody tr");
  const ids = await gridRows.evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-program-row")),
  );
  const undo = page.getByRole("button", {
    name: "Annulla modifica",
    exact: true,
  });
  const redo = page.getByRole("button", {
    name: "Ripristina modifica",
    exact: true,
  });
  await page
    .getByRole("button", { name: "Azioni riga 2", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Seleziona riga", exact: true })
    .click();
  await expect(page.locator('textarea[data-col="1"]:focus')).toBeVisible();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await page.keyboard.press("Backspace");
  await expect(gridRows).toHaveCount(2);
  await expect(gridRows.nth(0)).toHaveAttribute("data-program-row", ids[0]!);
  await expect(gridRows.nth(1)).toHaveAttribute("data-program-row", ids[2]!);
  await expect(cell(page, 1)).toHaveValue("Esercizio 3");
  await expect(cell(page, 1)).toBeFocused();
  await undo.click();
  await expect(gridRows).toHaveCount(3);
  await expect(gridRows.nth(1)).toHaveAttribute("data-program-row", ids[1]!);
  await expect(cell(page, 1, 4)).toHaveValue("Note 2");
  await redo.click();
  await expect(gridRows).toHaveCount(2);
  // A click inside a cell returns to text editing, even after selecting a row.
  await page
    .getByRole("button", { name: "Azioni riga 1", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Seleziona riga", exact: true })
    .click();
  await expect(page.locator('textarea[data-col="1"]:focus')).toBeVisible();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await cell(page, 0, 4).click();
  await cell(page, 0, 4).press("End");
  await page.keyboard.press("Backspace");
  await expect(cell(page, 0, 4)).toHaveValue("Note ");
  await expect(gridRows).toHaveCount(2);
  await undo.click();
  await expect(cell(page, 0, 4)).toHaveValue("Note 1");
  await cell(page, 0, 4).click();
  await cell(page, 0, 4).press("Shift+ArrowDown");
  await page.keyboard.press("Backspace");
  await expect(gridRows).toHaveCount(2);
  await expect(cell(page, 0, 4)).toHaveValue("");
  await expect(cell(page, 1, 4)).toHaveValue("");
  await undo.click();
  await expect(cell(page, 1, 4)).toHaveValue("Note 3");
  // Full-session selection removes rows as one undoable operation.
  await cell(page, 0, 4).click();
  await cell(page, 0, 4).press("Control+a");
  await cell(page, 0, 4).press("Control+a");
  await page.keyboard.press("Backspace");
  await expect(gridRows).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Aggiungi riga", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(gridRows).toHaveCount(2);
  await page
    .getByRole("button", { name: "Azioni riga 2", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Seleziona riga", exact: true })
    .click();
  await expect(page.locator('textarea[data-col="1"]:focus')).toBeVisible();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await page.keyboard.press("Backspace");
  await expect(gridRows).toHaveCount(1);
  await expect(cell(page, 0)).toBeFocused();
  await page
    .getByRole("button", { name: "Azioni riga 1", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Seleziona riga", exact: true })
    .click();
  await expect(page.locator('textarea[data-col="1"]:focus')).toBeVisible();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await page.keyboard.press("Backspace");
  await expect(gridRows).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Aggiungi riga", exact: true }),
  ).toBeFocused();
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.reload();
  await openClient(page);
  await page.getByRole("button", { name: "Menu righe", exact: true }).click();
  await expect(gridRows).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Aggiungi riga", exact: true }),
  ).toBeVisible();
});

test("clic fuori tabella rimuove focus e selezione senza modificare celle o bloccare i controlli", async ({
  page,
}) => {
  await start(page);
  await rows(page);
  const selected = page.locator('td[data-selected="true"]');
  await cell(page, 0, 4).click();
  await expect(cell(page, 0, 4)).toBeFocused();
  await expect(selected).toHaveCount(1);
  // The empty toolbar area is not focusable: deselection must be explicit.
  await page
    .locator(".program-reference-maxima")
    .click({ position: { x: 2, y: 2 } });
  await expect(cell(page, 0, 4)).not.toBeFocused();
  await expect(selected).toHaveCount(0);
  await page.keyboard.press("Backspace");
  await expect(cell(page, 0, 4)).toHaveValue("Note 1");
  await expect(page.locator(".sheet-table tbody tr")).toHaveCount(3);
  await page
    .getByRole("button", { name: "Azioni riga 2", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Seleziona riga", exact: true })
    .click();
  await expect(page.locator('textarea[data-col="1"]:focus')).toBeVisible();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await expect(selected).toHaveCount(6);
  await page
    .getByRole("button", { name: "Guida della griglia", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Guida della griglia" }),
  ).toBeVisible();
  await expect(selected).toHaveCount(0);
  await page.keyboard.press("Escape");
  await cell(page, 0, 4).click();
  await cell(page, 0, 4).press("Control+a");
  await page.locator('.program-day-button[data-day="1"]').click();
  const grids = page.locator(".session-grid");
  await expect(grids).toHaveCount(2);
  await expect(grids.nth(0).locator('td[data-selected="true"]')).toHaveCount(0);
  await expect(grids.nth(1).locator('textarea[data-col="1"]')).toBeFocused();
  await cell(page, 0, 4).click();
  await cell(page, 0, 4).press("Control+a");
  await expect(grids.nth(0).locator('td[data-selected="true"]')).toHaveCount(6);
  await expect(grids.nth(1).locator('td[data-selected="true"]')).toHaveCount(0);
  await cell(page, 0, 4).press("Escape");
  await cell(page, 0, 4).press("Tab");
  await expect(
    grids
      .nth(0)
      .getByRole("button", { name: "Aggiungi serie eseguita, riga 1" }),
  ).toBeFocused();
  await expect(cell(page, 0, 4)).toHaveValue("Note 1");
});
