import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openClient } from "../client-navigation";

for (const width of [320, 390, 1487]) {
  test(`empty state comuni: tastiera, focus e Axe a ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await openClient(page, "Cliente senza dati");
    for (const [tab, title, action] of [
      ["Dashboard", "Inizia a seguire i progressi", "Nuova rilevazione"],
      ["Programmi", "Crea il primo programma", "Crea programma"],
      ["Misurazioni", "Aggiungi le prime misurazioni", "Nuova rilevazione"],
    ]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      const empty = page.locator(".client-empty-state");
      await expect(empty.getByRole("heading", { name: title })).toBeVisible();
      await expect(page.getByRole("figure")).toHaveCount(0);
      const button = page.getByRole("button", { name: action, exact: true });
      await expect(button).toHaveCount(1);
      if (tab === "Programmi") {
        await expect(page.getByLabel("Cerca nella cartella")).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Nuovo", exact: true }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", {
            name: "Aggiorna dati di calcolo",
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("navigation", { name: "Percorso cartelle" }),
        ).toHaveCount(0);
        await expect(page.getByText("0 elementi", { exact: true })).toHaveCount(
          0,
        );
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({
        path: info.outputPath(`${tab}-${width}.png`),
        fullPage: true,
      });
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toHaveCount(1);
      await page.getByRole("button", { name: "Annulla", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(button).toBeFocused();
      await expect(empty).toBeVisible();
    }
  });
}

test("empty state: dati RM parziali e cartelle non sono un archivio vuoto", async ({
  page,
}) => {
  await page.goto("/");
  await openClient(page, "Cliente parziale");
  await page.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await page
    .getByRole("button", { name: "Nuova rilevazione", exact: true })
    .click();
  await page.getByLabel("Massimale (kg)").fill("100");
  await page
    .getByRole("combobox", { name: "Ripetizioni", exact: true })
    .selectOption("8");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page.getByRole("button", { name: "Conferma e salva" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".client-empty-state")).toHaveCount(0);
  await expect(page.getByRole("figure")).toHaveCount(3);
  await expect(page.getByText("Non registrato", { exact: true })).toHaveCount(
    3,
  );
  await expect(page.locator(".recharts-wrapper")).toHaveCount(0);
  await page.getByRole("button", { name: "Apri dettaglio Squat" }).click();
  await expect(page.getByText("Nessun 1RM rilevato nel periodo")).toBeVisible();
  await expect(page.locator(".client-empty-state")).toHaveCount(0);
  await page.getByRole("tab", { name: "Programmi", exact: true }).click();
  await page
    .getByRole("button", { name: "Crea cartella", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Preparazione");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".client-empty-state")).toHaveCount(0);
  await page.getByRole("button", { name: "Preparazione", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Questa cartella è vuota" }),
  ).toBeVisible();
  await page.getByLabel("Cerca nella cartella").fill("inesistente");
  await expect(
    page.getByRole("heading", { name: "Nessun risultato" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Crea programma", exact: true }),
  ).toHaveCount(0);
});
