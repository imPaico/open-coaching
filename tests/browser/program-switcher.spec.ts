import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  openClient,
  startProgramDay,
  editProgramName,
} from "../client-navigation";

async function create(
  page: Page,
  kind: "Programma" | "Cartella",
  name: string,
) {
  const direct = page.getByRole("button", {
    name: kind === "Cartella" ? "Crea cartella" : "Crea programma",
    exact: true,
  });
  if (await direct.isVisible()) await direct.click();
  else {
    await page.getByRole("button", { name: "Nuovo", exact: true }).click();
    await page.getByRole("button", { name: kind, exact: true }).click();
  }
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
const title = (page: Page) =>
  page.getByRole("button", { name: "Titolo programma", exact: true });
const back = (page: Page) =>
  page.getByRole("button", { name: "Torna alla cartella", exact: true });
async function select(page: Page, name: string) {
  await title(page).click();
  await page.getByRole("menuitemradio", { name, exact: false }).click();
  await expect(title(page)).toHaveText(name);
  await expect(title(page)).toBeFocused();
}
async function settings(page: Page, action: string) {
  await page
    .getByRole("button", { name: "Impostazioni blocco", exact: true })
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

for (const width of [1487, 390, 320]) {
  test(`blocchi: selettore, ingranaggio, cartella, isolamento e offline a ${width}px`, async ({
    page,
    context,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/");
    await openClient(page, "Altro cliente");
    await create(page, "Programma", "Blocco riservato");
    await openClient(page);
    await create(page, "Programma", "Blocco A");
    await startProgramDay(page);
    await back(page).click();
    await create(page, "Cartella", "Preparazione");
    await page
      .getByRole("button", { name: "Preparazione", exact: true })
      .click();
    await create(page, "Programma", "Blocco B");
    await back(page).focus();
    await page.keyboard.press("Tab");
    await expect(title(page)).toBeFocused();
    await title(page).press("Enter");
    await expect(page.getByRole("menuitemradio")).toHaveCount(2);
    await expect(
      page.getByRole("menuitemradio", { name: /Blocco B/ }),
    ).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("menu")).not.toContainText("Blocco riservato");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: info.outputPath(`switcher-${width}.png`) });
    await page.keyboard.press("Escape");
    await expect(title(page)).toBeFocused();
    await title(page).press("Enter");
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await expect(title(page)).toHaveText("Blocco A");
    // Switch immediately after typing: the latest draft must be flushed.
    await page
      .getByLabel("Note, riga 1", { exact: true })
      .fill("Prima del cambio");
    await select(page, "Blocco B");
    await back(page).click();
    await expect(
      page.getByRole("button", { name: "Blocco B", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Blocco A", exact: true }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Blocco B", exact: true }).click();
    await select(page, "Blocco A");
    await expect(page.getByLabel("Note, riga 1", { exact: true })).toHaveValue(
      "Prima del cambio",
    );
    await page
      .getByRole("button", { name: "Impostazioni blocco", exact: true })
      .click();
    await expect(page.getByRole("menuitem")).toHaveText([
      "Duplica blocco",
      "Elimina blocco",
      "Rinomina blocco",
    ]);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await editProgramName(page);
    await page
      .getByRole("textbox", { name: "Titolo programma" })
      .fill("Blocco rinominato");
    await page
      .getByRole("textbox", { name: "Titolo programma" })
      .press("Enter");
    await expect(title(page)).toHaveText("Blocco rinominato");
    await settings(page, "Duplica blocco");
    await expect(title(page)).toHaveText("Blocco rinominato (copia)");
    await expect(page.getByLabel("Note, riga 1", { exact: true })).toHaveValue(
      "Prima del cambio",
    );
    await settings(page, "Elimina blocco");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Impostazioni blocco", exact: true }),
    ).toBeFocused();
    await settings(page, "Elimina blocco");
    await page.getByRole("button", { name: "Conferma eliminazione" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: "Blocco rinominato (copia)",
        exact: true,
      }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Blocco rinominato", exact: true })
      .click();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await select(page, "Blocco B");
    await select(page, "Blocco rinominato");
    await expect(page.getByLabel("Note, riga 1", { exact: true })).toHaveValue(
      "Prima del cambio",
    );
    await page.reload();
    await openClient(page);
    await page
      .getByRole("button", { name: "Blocco rinominato", exact: true })
      .click();
    await expect(page.getByLabel("Note, riga 1", { exact: true })).toHaveValue(
      "Prima del cambio",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test("errore salvataggio: blocca cambio e duplicazione, conserva la bozza", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      postMessage(message: any) {
        if (
          message.action === "saveProgram" &&
          message.input.weeks[0].sessions[0]?.rows[0]?.notes ===
            "Errore simulato"
        ) {
          queueMicrotask(() =>
            this.dispatchEvent(
              new MessageEvent("message", {
                data: {
                  id: message.id,
                  error: {
                    code: "TEST",
                    message: "Scrittura simulata non riuscita",
                  },
                },
              }),
            ),
          );
          return;
        }
        super.postMessage(message);
      }
    };
  });
  await page.goto("/");
  await openClient(page);
  await create(page, "Programma", "Blocco A");
  await startProgramDay(page);
  await back(page).click();
  await create(page, "Programma", "Blocco B");
  await select(page, "Blocco A");
  await page
    .getByLabel("Note, riga 1", { exact: true })
    .fill("Errore simulato");
  await title(page).click();
  await page.getByRole("menuitemradio", { name: /Blocco B/ }).click();
  await expect(title(page)).toHaveText("Blocco A");
  await expect(
    page.getByText("Le modifiche al programma non sono state salvate.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByLabel("Note, riga 1", { exact: true })).toHaveValue(
    "Errore simulato",
  );
  await expect(title(page)).toBeFocused();
  await settings(page, "Duplica blocco");
  await expect(page.getByRole("status")).toHaveText("Modifiche non salvate");
  await expect(
    page.getByRole("button", { name: "Impostazioni blocco", exact: true }),
  ).toBeFocused();
  await title(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await page.getByLabel("Note, riga 1", { exact: true }).fill("Corretto");
  await select(page, "Blocco B");
  await select(page, "Blocco A");
  await expect(page.getByLabel("Note, riga 1", { exact: true })).toHaveValue(
    "Corretto",
  );
});
