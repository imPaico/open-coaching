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
    .fill("Completamento esercizi");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await expect(page.getByLabel("Titolo programma")).toBeVisible();
}
const cell = (page: Page, name = "Esercizio", row = 1) =>
  page.getByRole("textbox", { name: `${name}, riga ${row}`, exact: true });

test("completamento nella textarea: tastiera, mouse e annulla/ripristina", async ({
  page,
}) => {
  await start(page);
  expect(await cell(page).evaluate((el) => el.tagName)).toBe("TEXTAREA");
  await expect(
    page
      .locator(".sheet-cell")
      .filter({ has: cell(page) })
      .getByRole("button"),
  ).toHaveCount(0);
  await cell(page).fill("Barbell Full");
  await expect(cell(page)).toBeFocused();
  const option = page.getByRole("option", {
    name: "Barbell Full Squat",
    exact: true,
  });
  await expect(option).toBeVisible();
  await cell(page).press("ArrowDown");
  await expect(option).toHaveAttribute("aria-selected", "true");
  await cell(page).press("Enter");
  await expect(cell(page)).toHaveValue("Barbell Full Squat");
  await expect(cell(page)).toBeFocused();
  await expect(cell(page, "Esercizio", 2)).toHaveCount(0);
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await cell(page).press("Meta+z");
  await expect(cell(page)).toHaveValue("Barbell Full");
  await cell(page).press("Meta+Shift+z");
  await expect(cell(page)).toHaveValue("Barbell Full Squat");
  await cell(page).fill("Barbell Full");
  await option.click();
  await expect(cell(page)).toHaveValue("Barbell Full Squat");
  await expect(cell(page)).toBeFocused();
  await cell(page).fill("Barbell");
  const first = page.getByRole("listbox").getByRole("option").first();
  const firstName = await first.innerText();
  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("listbox").getByRole("option").nth(1),
  ).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(cell(page)).toHaveValue(firstName);
  await expect(cell(page)).toBeFocused();
});

test("testo libero, Escape, Tab, Invio e composizione non forzano una scelta", async ({
  page,
}) => {
  await start(page);
  await cell(page).fill("Squat");
  await cell(page).press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(cell(page)).toHaveValue("Squat");
  await cell(page).fill("Barbell");
  await cell(page).press("Tab");
  await expect(cell(page, "Sets")).toBeFocused();
  await expect(cell(page)).toHaveValue("Barbell");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await cell(page).fill("Squat");
  await cell(page).press("ArrowDown");
  await cell(page).dispatchEvent("keydown", {
    key: "Enter",
    isComposing: true,
  });
  await expect(cell(page)).toHaveValue("Squat");
  await cell(page).fill("Barbell Full");
  await cell(page).press("Enter");
  await expect(cell(page, "Esercizio", 2)).toBeFocused();
  await expect(cell(page)).toHaveValue("Barbell Full");
  await cell(page, "Esercizio", 2).fill("Esercizio libero");
  await expect(
    page.getByText("Nessun risultato. Puoi mantenere il testo libero."),
  ).toBeVisible();
  await cell(page, "Esercizio", 2).press("End");
  await cell(page, "Esercizio", 2).press("Shift+Enter");
  await cell(page, "Esercizio", 2).pressSequentially("Variante");
  await expect(cell(page, "Esercizio", 2)).toHaveValue(
    "Esercizio libero\nVariante",
  );
  await cell(page, "Esercizio", 2).press("Tab");
  await expect(page.getByRole("status")).toContainText(
    "Salvato sul dispositivo",
  );
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Completamento esercizi", exact: true })
    .click();
  await expect(cell(page, "Esercizio", 2)).toHaveValue(
    "Esercizio libero\nVariante",
  );
});

for (const width of [1440, 768, 390]) {
  test(`suggerimenti accessibili e contenuti nel viewport a ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await start(page);
    await cell(page).fill("Squat");
    await expect(
      page.getByRole("listbox").getByRole("option").first(),
    ).toBeVisible();
    await cell(page).press("ArrowDown");
    const popup = page.locator(".exercise-picker");
    const box = (await popup.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(900);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: `output/playwright/autocomplete-${width}.png`,
      fullPage: true,
    });
    await cell(page).fill("Esercizio inesistente");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("selezione di un suggerimento con tap", async ({ page }) => {
    await start(page);
    await cell(page).fill("Barbell Full");
    await page
      .getByRole("option", { name: "Barbell Full Squat", exact: true })
      .tap();
    await expect(cell(page)).toHaveValue("Barbell Full Squat");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(cell(page)).toBeFocused();
  });
});
