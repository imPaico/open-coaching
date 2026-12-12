import { startProgramDay, addProgramSession } from "../client-navigation";
import { openClient } from "../client-navigation";
import { test, expect, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function start(page: Page) {
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Programma drag");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await expect(page.getByLabel("Titolo programma")).toBeVisible();
}
const session = (page: Page, index: number) =>
  page.locator(".program-session").nth(index);
const row = (grid: Locator, index: number) =>
  grid.locator("tbody tr").nth(index);
const names = (grid: Locator) =>
  grid
    .locator('textarea[data-col="1"]')
    .evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLTextAreaElement).value),
    );
async function paste(grid: Locator, text: string) {
  await grid
    .locator('textarea[data-col="1"]')
    .first()
    .evaluate((element, value) => {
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
async function beginDrag(page: Page, source: Locator) {
  const handle = source.locator(".row-drag-handle");
  await handle.scrollIntoViewIfNeeded();
  const bounds = (await handle.boundingBox())!;
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 10, { steps: 4 });
  await page.mouse.move(x + 12, y + 12);
  await expect(source).toHaveAttribute("data-dragging", "true");
}
async function over(page: Page, target: Locator, after = false) {
  const bounds = (await target.boundingBox())!;
  const x = bounds.x + 80,
    y = bounds.y + bounds.height * (after ? 0.75 : 0.25);
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.move(x, y);
}
async function saved(page: Page) {
  await expect(page.getByRole("status")).toContainText(
    "Salvato sul dispositivo",
  );
}

test("drag mouse: riordino per inserimento, trasferimento fra sessioni e reload", async ({
  page,
}) => {
  await start(page);
  const first = session(page, 0);
  await paste(
    first,
    "Squat\t4\t6\t75%\tPausa\nPanca\t3\t8\t80%\tControllo\nRematore\t3\t10\t70%\tLento",
  );
  const originalId = await row(first, 0).getAttribute("data-program-row");
  await expect(
    first.getByRole("columnheader", { name: "#", exact: true }),
  ).toHaveCount(0);
  await expect(row(first, 0).locator(".row-handle")).toHaveText("Riga 1");
  await beginDrag(page, row(first, 0));
  await over(page, row(first, 2), true);
  await expect(first.locator("tfoot tr")).toHaveAttribute(
    "data-drop-before",
    "true",
  );
  await page.screenshot({ path: "output/playwright/program-row-drag.png" });
  await page.mouse.up();
  await expect.poll(() => names(first)).toEqual(["Panca", "Rematore", "Squat"]);
  expect(await row(first, 2).getAttribute("data-program-row")).toBe(originalId);
  await addProgramSession(page);
  const second = session(page, 1);
  await second.locator('textarea[data-col="1"]').fill("Affondi");
  await beginDrag(page, row(first, 2));
  await over(page, row(second, 0));
  await expect(row(second, 0)).toHaveAttribute("data-drop-before", "true");
  await page.mouse.up();
  await expect.poll(() => names(first)).toEqual(["Panca", "Rematore"]);
  await expect.poll(() => names(second)).toEqual(["Squat", "Affondi"]);
  expect(await row(second, 0).getAttribute("data-program-row")).toBe(
    originalId,
  );
  await expect(row(second, 0).locator('textarea[data-col="4"]')).toHaveValue(
    "75%",
  );
  await expect(row(second, 0).locator('textarea[data-col="3"]')).toHaveValue(
    "6",
  );
  await expect(row(second, 0).locator('textarea[data-col="5"]')).toHaveValue(
    "Pausa",
  );
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(1);
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect.poll(() => names(first)).toEqual(["Panca", "Rematore", "Squat"]);
  await expect.poll(() => names(second)).toEqual(["Affondi"]);
  await page
    .getByRole("button", { name: "Ripristina modifica", exact: true })
    .click();
  await expect.poll(() => names(second)).toEqual(["Squat", "Affondi"]);
  expect(await row(second, 0).getAttribute("data-program-row")).toBe(
    originalId,
  );
  await saved(page);
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Programma drag", exact: true })
    .click();
  await expect
    .poll(() => names(session(page, 1)))
    .toEqual(["Squat", "Affondi"]);
  expect(await row(session(page, 1), 0).getAttribute("data-program-row")).toBe(
    originalId,
  );
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
});

test("drag mouse: sessione vuota, ultima riga e annullamento senza modifiche", async ({
  page,
}) => {
  await start(page);
  const first = session(page, 0);
  await first.locator('textarea[data-col="1"]').fill("Squat");
  await first.locator('textarea[data-col="1"]').press("Escape");
  await addProgramSession(page);
  const second = session(page, 1);
  await second.locator("textarea").first().press("Shift+F10");
  await page
    .getByRole("menuitem", { name: "Elimina riga", exact: true })
    .click();
  await beginDrag(page, row(first, 0));
  await over(page, second.locator("tfoot tr"));
  await expect(second.locator("tfoot tr")).toHaveAttribute(
    "data-drop-before",
    "true",
  );
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => names(first)).toEqual(["Squat"]);
  await expect.poll(() => names(second)).toEqual([]);
  await expect(page.locator('[data-drop-before="true"]')).toHaveCount(0);
  await beginDrag(page, row(first, 0));
  await page.mouse.move(120, 500, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => names(first)).toEqual(["Squat"]);
  await expect(page.locator('[data-dragging="true"]')).toHaveCount(0);
  await beginDrag(page, row(first, 0));
  await over(page, second.locator("tfoot tr"));
  await page.mouse.up();
  await expect.poll(() => names(first)).toEqual([]);
  await expect.poll(() => names(second)).toEqual(["Squat"]);
  await expect(page.locator(".program-session")).toHaveCount(2);
  await saved(page);
});

test("drag mouse: scorrimento automatico sopra la barra fissa e annullamento", async ({
  page,
}) => {
  await start(page);
  const first = session(page, 0);
  await paste(
    first,
    Array.from(
      { length: 35 },
      (_, index) => `Esercizio ${index + 1}\t4\t6`,
    ).join("\n"),
  );
  const original = await names(first);
  await beginDrag(page, row(first, 0));
  const bar = (await page.locator(".week-tabs-bar").boundingBox())!;
  await page.mouse.move(400, bar.y - 20, { steps: 8 });
  await page.mouse.move(400, bar.y - 20);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(250);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator('[data-dragging="true"]')).toHaveCount(0);
  const scroll = await page.evaluate(() => scrollY);
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  expect(await names(first)).toEqual(original);
});

for (const mobile of [false, true]) {
  test(`menu sposta: alternativa ${mobile ? "mobile" : "tastiera"}, annulla e conferma`, async ({
    page,
  }) => {
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    await start(page);
    await session(page, 0).locator('textarea[data-col="1"]').fill("Squat");
    await session(page, 0).locator('textarea[data-col="1"]').press("Escape");
    await addProgramSession(page);
    const trigger = session(page, 0).getByRole("button", {
      name: "Azioni riga 1",
      exact: true,
    });
    const openMove = async () => {
      await trigger.focus();
      await trigger.press("Shift+F10");
      await page
        .getByRole("menuitem", {
          name: "Sposta in altra sessione…",
          exact: true,
        })
        .press("Enter");
      await expect(page.getByRole("dialog")).toBeVisible();
    };
    await openMove();
    await page
      .getByRole("button", { name: "Annulla", exact: true })
      .press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await names(session(page, 0))).toEqual(["Squat"]);
    await openMove();
    await page
      .getByLabel("Sessione di destinazione")
      .selectOption({ label: "2 · Sessione 2" });
    await page
      .locator('[data-slot="dialog-content"], [data-slot="dialog-overlay"]')
      .evaluateAll(async (elements) => {
        await Promise.all(
          elements
            .flatMap((element) => element.getAnimations())
            .map((animation) => animation.finished),
        );
      });
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page
      .getByRole("button", { name: "Sposta riga", exact: true })
      .press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => names(session(page, 0))).toEqual([]);
    await expect.poll(() => names(session(page, 1))).toEqual(["", "Squat"]);
    await expect(
      row(session(page, 1), 1).locator('textarea[data-col="1"]'),
    ).toBeFocused();
    await saved(page);
  });
}
