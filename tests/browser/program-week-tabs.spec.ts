import { startProgramDay, addProgramWeek } from "../client-navigation";
import { openClient } from "../client-navigation";
import { test, expect, type Page, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const tab = (page: Page, number: number) =>
  page.getByRole("tab", { name: `Settimana ${number}`, exact: true });
async function start(page: Page, count = 1) {
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Tab settimane");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await expect(page.getByLabel("Titolo programma")).toBeVisible();
  await page
    .getByLabel("Esercizio, riga 1", { exact: true })
    .fill("Squat settimana uno");
  for (let i = 1; i < count; i++) await addProgramWeek(page);
}
async function beginDrag(page: Page, source: Locator) {
  await source.scrollIntoViewIfNeeded();
  const box = (await source.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y - 8, { steps: 4 });
  await page.mouse.move(x + 14, y - 8);
  await expect(source).toHaveAttribute("data-dragging", "true");
}
async function over(page: Page, destination: Locator, after = false) {
  const box = (await destination.boundingBox())!;
  await page.mouse.move(
    box.x + box.width * (after ? 0.8 : 0.2),
    box.y + box.height / 2,
    { steps: 8 },
  );
}

test("menu sul tab inattivo: rinomina, eliminazione, focus, undo e reload", async ({
  page,
}) => {
  await start(page, 3);
  const originalId = await tab(page, 1).getAttribute("data-week-id");
  await tab(page, 1).click({ button: "right" });
  await expect(page.getByRole("tab", { selected: true })).toHaveText(
    "Settimana 3",
  );
  await expect(
    page.getByRole("menu", { name: "Azioni tab Settimana 1" }),
  ).toBeVisible();
  await page
    .getByRole("menuitem", { name: "Rinomina settimana", exact: true })
    .click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page
    .getByRole("textbox", { name: "Nome settimana", exact: true })
    .fill("Blocco base");
  await page.getByRole("button", { name: "Salva nome", exact: true }).click();
  const renamed = page.getByRole("tab", { name: "Blocco base", exact: true });
  await expect(renamed).toHaveAttribute("data-week-id", originalId!);
  await expect(renamed).toBeFocused();
  await expect(renamed).toHaveAttribute("data-state", "active");
  await expect(
    page.getByLabel("Esercizio, riga 1", { exact: true }),
  ).toHaveValue("Squat settimana uno");
  await tab(page, 3).click();
  await renamed.click({ button: "right" });
  await page
    .getByRole("menuitem", { name: "Elimina settimana", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Conferma eliminazione", exact: true })
    .click();
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(tab(page, 3)).toBeFocused();
  await page.keyboard.press("Meta+z");
  await expect(renamed).toHaveAttribute("data-week-id", originalId!);
  await expect(page.getByRole("tab", { selected: true })).toHaveText(
    "Blocco base",
  );
  await expect(
    page.getByLabel("Esercizio, riga 1", { exact: true }),
  ).toHaveValue("Squat settimana uno");
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Tab settimane", exact: true })
    .click();
  await expect(page.getByRole("tab")).toHaveText([
    "Blocco base",
    "Settimana 2",
    "Settimana 3",
  ]);
});

for (const width of [1487, 390]) {
  test(`duplica tab: copia adiacente indipendente, undo/redo e reload ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await start(page, 3);
    await tab(page, 1).click();
    await page.getByLabel("Intensità, riga 1", { exact: true }).fill("4x6");
    const originalId = await tab(page, 1).getAttribute("data-week-id");
    const originalRow = await page
      .locator("[data-program-row]")
      .getAttribute("data-program-row");
    await tab(page, 3).click();
    await tab(page, 1).click({ button: "right" });
    await page
      .getByRole("menuitem", { name: "Duplica settimana", exact: true })
      .click();
    const copy = page.getByRole("tab", {
      name: "Settimana 1 (copia)",
      exact: true,
    });
    const order = [
      "Settimana 1",
      "Settimana 1 (copia)",
      "Settimana 2",
      "Settimana 3",
    ];
    await expect(page.getByRole("tab")).toHaveText(order);
    await expect(copy).toBeFocused();
    await expect(copy).toHaveAttribute("aria-selected", "true");
    const copyId = await copy.getAttribute("data-week-id");
    expect(copyId).not.toBe(originalId);
    const copyRow = await page
      .locator("[data-program-row]")
      .getAttribute("data-program-row");
    expect(copyRow).not.toBe(originalRow);
    await expect(
      page.getByLabel("Esercizio, riga 1", { exact: true }),
    ).toHaveValue("Squat settimana uno");
    await expect(
      page.getByLabel("Intensità, riga 1", { exact: true }),
    ).toHaveValue("4x6");
    await page.keyboard.press("Meta+z");
    await expect(copy).toHaveCount(0);
    await expect(tab(page, 1)).toHaveAttribute("data-week-id", originalId!);
    await expect(page.getByRole("tab", { selected: true })).toBeFocused();
    await page.keyboard.press("Meta+Shift+z");
    await expect(page.getByRole("tab")).toHaveText(order);
    await expect(copy).toHaveAttribute("data-week-id", copyId!);
    await copy.click();
    await expect(page.locator("[data-program-row]")).toHaveAttribute(
      "data-program-row",
      copyRow!,
    );
    await page.getByLabel("Intensità, riga 1", { exact: true }).fill("3x10");
    await tab(page, 1).click();
    await expect(
      page.getByLabel("Intensità, riga 1", { exact: true }),
    ).toHaveValue("4x6");
    await expect(page.getByRole("status")).toHaveText(
      "Salvato sul dispositivo",
    );
    await page.reload();
    await openClient(page);
    await page
      .getByRole("button", { name: "Tab settimane", exact: true })
      .click();
    await expect(page.getByRole("tab")).toHaveText(order);
    await copy.click();
    await expect(
      page.getByLabel("Intensità, riga 1", { exact: true }),
    ).toHaveValue("3x10");
    await tab(page, 3).focus();
    await tab(page, 3).press("Shift+F10");
    await page
      .getByRole("menuitem", { name: "Duplica settimana", exact: true })
      .press("Enter");
    await expect(page.getByRole("tab")).toHaveText([
      ...order,
      "Settimana 3 (copia)",
    ]);
    await expect(
      page.getByRole("tab", { name: "Settimana 3 (copia)", exact: true }),
    ).toBeFocused();
  });
}

test("menu tastiera: ultima settimana protetta, Escape e spostamento", async ({
  page,
}) => {
  await start(page);
  await tab(page, 1).focus();
  await tab(page, 1).press("Shift+F10");
  await expect(
    page.getByRole("menuitem", { name: "Elimina settimana", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("menuitem", {
      name: "Sposta settimana a sinistra",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    page.getByRole("menuitem", {
      name: "Sposta settimana a destra",
      exact: true,
    }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(tab(page, 1)).toBeFocused();
  await addProgramWeek(page);
  await tab(page, 2).press("Shift+F10");
  await page
    .getByRole("menuitem", { name: "Sposta settimana a sinistra", exact: true })
    .click();
  await expect(page.getByRole("tab")).toHaveText([
    "Settimana 2",
    "Settimana 1",
  ]);
  await expect(tab(page, 2)).toBeFocused();
});

test("drag mouse: inserimento lontano, identità, undo/redo e persistenza", async ({
  page,
}) => {
  await start(page, 5);
  const ids = await page
    .getByRole("tab")
    .evaluateAll((tabs) => tabs.map((t) => t.getAttribute("data-week-id")));
  await beginDrag(page, tab(page, 1));
  await over(page, tab(page, 5), true);
  await expect(tab(page, 5)).toHaveAttribute("data-drop-after", "true");
  await page.mouse.up();
  await expect(page.getByRole("tab")).toHaveText([
    "Settimana 2",
    "Settimana 3",
    "Settimana 4",
    "Settimana 5",
    "Settimana 1",
  ]);
  expect(
    await page
      .getByRole("tab")
      .evaluateAll((tabs) => tabs.map((t) => t.getAttribute("data-week-id"))),
  ).toEqual([...ids.slice(1), ids[0]]);
  await expect(page.getByRole("tab", { selected: true })).toHaveText(
    "Settimana 1",
  );
  await expect(
    page.getByLabel("Esercizio, riga 1", { exact: true }),
  ).toHaveValue("Squat settimana uno");
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(page.getByRole("tab").first()).toHaveText("Settimana 1");
  await page
    .getByRole("button", { name: "Ripristina modifica", exact: true })
    .click();
  await expect(page.getByRole("tab").last()).toHaveText("Settimana 1");
  await beginDrag(page, tab(page, 1));
  await over(page, tab(page, 2));
  await expect(tab(page, 2)).toHaveAttribute("data-drop-before", "true");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.getByRole("tab").last()).toHaveText("Settimana 1");
  await beginDrag(page, tab(page, 1));
  await page.mouse.move(400, 250, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole("tab").last()).toHaveText("Settimana 1");
  await expect(page.locator('[data-dragging="true"]')).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Tab settimane", exact: true })
    .click();
  await expect(page.getByRole("tab")).toHaveText([
    "Settimana 2",
    "Settimana 3",
    "Settimana 4",
    "Settimana 5",
    "Settimana 1",
  ]);
});

test("drag con molti tab: scorrimento orizzontale e inserimento in fondo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 780, height: 844 });
  await start(page, 12);
  await tab(page, 1).click();
  await beginDrag(page, tab(page, 1));
  const list = page.getByRole("tablist");
  const box = (await list.boundingBox())!;
  await page.mouse.move(box.x + box.width - 8, box.y + box.height / 2, {
    steps: 5,
  });
  await expect
    .poll(
      () =>
        list.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft),
      { timeout: 10000 },
    )
    .toBeLessThanOrEqual(1);
  await expect
    .poll(
      async () =>
        (await tab(page, 12).boundingBox())!.x +
        (await tab(page, 12).boundingBox())!.width,
    )
    .toBeLessThanOrEqual(box.x + box.width + 1);
  await over(page, tab(page, 12), true);
  await page.mouse.up();
  await expect(page.getByRole("tab").last()).toHaveText("Settimana 1");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

for (const width of [1487, 390]) {
  test(`menu tab sopra la barra e Axe ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await start(page, 2);
    await tab(page, 2).click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Azioni tab Settimana 2" });
    await expect(menu).toBeVisible();
    const bounds = (await menu.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: `output/playwright/program-week-tabs-${width}.png`,
    });
  });
}

test.describe("menu tab touch", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  test("pressione lunga, rinomina e ritorno al tab", async ({
    page,
    context,
  }) => {
    await start(page, 2);
    const target = tab(page, 1);
    await target.tap();
    await expect(target).toHaveAttribute("aria-selected", "true");
    await tab(page, 2).tap();
    await expect(tab(page, 2)).toHaveAttribute("aria-selected", "true");
    const box = (await target.boundingBox())!;
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    await expect(
      page.getByRole("menu", { name: "Azioni tab Settimana 1" }),
    ).toBeVisible();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(
      page.getByRole("menu", { name: "Azioni tab Settimana 1" }),
    ).toBeVisible();
    await page
      .getByRole("menuitem", { name: "Rinomina settimana", exact: true })
      .tap();
    await expect(
      page.getByRole("textbox", { name: "Nome settimana", exact: true }),
    ).toHaveValue("Settimana 1");
    await page.getByRole("button", { name: "Annulla", exact: true }).tap();
    await expect(target).toBeFocused();
  });
});

for (const width of [1487, 390]) {
  test(`frecce di scorrimento: bordi, tastiera e ridimensionamento ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await start(page);
    const left = page.getByRole("button", {
      name: "Scorri settimane a sinistra",
      exact: true,
    });
    const right = page.getByRole("button", {
      name: "Scorri settimane a destra",
      exact: true,
    });
    const list = page.getByRole("tablist");
    await expect(left).toHaveCount(0);
    await expect(right).toHaveCount(0);
    for (let i = 1; i < 12; i++)
      await page
        .getByRole("button", { name: "Aggiungi settimana", exact: true })
        .click();
    await expect(left).toBeEnabled();
    await expect(right).toBeDisabled();
    const end = await list.evaluate((el) => el.scrollLeft);
    await left.focus();
    await left.press("Enter");
    await expect
      .poll(() => list.evaluate((el) => el.scrollLeft))
      .toBeLessThan(end);
    for (
      let i = 0;
      i < 30 && (await list.evaluate((el) => el.scrollLeft > 1));
      i++
    ) {
      const previous = await list.evaluate((el) => el.scrollLeft);
      await left.click();
      await expect
        .poll(() => list.evaluate((el) => el.scrollLeft))
        .toBeLessThan(previous);
    }
    await expect(left).toBeDisabled();
    await expect(right).toBeEnabled();
    await expect(page.getByRole("tab", { selected: true })).toHaveText(
      "Settimana 12",
    );
    for (
      let i = 0;
      i < 30 &&
      (await list.evaluate(
        (el) => el.scrollWidth - el.clientWidth - el.scrollLeft > 1,
      ));
      i++
    ) {
      const previous = await list.evaluate((el) => el.scrollLeft);
      await right.click();
      await expect
        .poll(() => list.evaluate((el) => el.scrollLeft))
        .toBeGreaterThan(previous);
    }
    await expect(right).toBeDisabled();
    await expect(left).toBeEnabled();
    await expect(page.getByRole("tab", { selected: true })).toHaveText(
      "Settimana 12",
    );
    await expect(
      page.getByRole("button", { name: "Aggiungi settimana", exact: true }),
    ).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: `output/playwright/program-week-scroll-${width}.png`,
    });
    await page.setViewportSize({ width: 2200, height: 844 });
    await expect(left).toHaveCount(0);
    await expect(right).toHaveCount(0);
    await page.setViewportSize({ width, height: 844 });
    await expect(left).toBeVisible();
    await expect(right).toBeVisible();
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(page.getByRole("tab")).toHaveCount(11);
  });
}
