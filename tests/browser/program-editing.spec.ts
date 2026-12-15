import {
  startProgramDay,
  addProgramSession,
  addProgramWeek,
} from "../client-navigation";
import { openClient } from "../client-navigation";
import { test, expect, type Page } from "@playwright/test";
async function start(page: Page) {
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nome", exact: true })
    .fill("Programma di prova");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await expect(page.getByLabel("Titolo programma")).toBeVisible();
}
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
const cell = (page: Page, name: string, row = 1) =>
  page.getByRole("textbox", { name: `${name}, riga ${row}`, exact: true });

test("griglia: tastiera, selezione mouse, riordino ed eliminazione righe", async ({
  page,
}) => {
  await start(page);
  await cell(page, "Esercizio").fill("Primo");
  await cell(page, "Esercizio").press("Tab");
  await expect(cell(page, "Sets")).toBeFocused();
  await cell(page, "Sets").fill("4");
  await cell(page, "Sets").press("Shift+Tab");
  await expect(cell(page, "Esercizio")).toBeFocused();
  await cell(page, "Esercizio").press("Enter");
  await expect(cell(page, "Esercizio", 2)).toBeFocused();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await cell(page, "Esercizio", 2).fill("Secondo");
  await cell(page, "Note", 2).fill("Prima");
  await cell(page, "Note", 2).press("End");
  await cell(page, "Note", 2).press("Shift+Enter");
  await cell(page, "Note", 2).pressSequentially("Dopo");
  await expect(cell(page, "Note", 2)).toHaveValue("Prima\nDopo");
  expect(
    (await cell(page, "Note", 2).boundingBox())!.height,
  ).toBeGreaterThanOrEqual(66);
  const first = (await cell(page, "Esercizio").boundingBox())!,
    last = (await cell(page, "Sets", 2).boundingBox())!;
  await page.mouse.move(first.x + 8, first.y + 12);
  await page.mouse.down();
  await page.mouse.move(last.x + 8, last.y + 12, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(4);
  await page.keyboard.press("Escape");
  await action(page, "Azioni riga 2", "Sposta su");
  await expect(cell(page, "Esercizio")).toHaveValue("Secondo");
  await action(page, "Azioni riga 1", "Sposta giù");
  await expect(cell(page, "Esercizio")).toHaveValue("Primo");
  await action(page, "Azioni riga 2", "Elimina riga");
  await expect(cell(page, "Esercizio", 2)).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText(
    "Salvato sul dispositivo",
  );
});

test("settimane e sessioni: aggiunta, riordino, eliminazione e ultima settimana protetta", async ({
  page,
}) => {
  await start(page);
  await page
    .getByRole("tab", { name: "Settimana 1", exact: true })
    .press("Shift+F10");
  await expect(
    page.getByRole("menuitem", { name: "Elimina settimana", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await addProgramWeek(page);
  await action(
    page,
    "Azioni settimana Settimana 2",
    "Sposta settimana a sinistra",
  );
  await expect(page.getByRole("tab").first()).toHaveText("Settimana 2");
  await addProgramSession(page);
  await action(page, "Azioni sessione Sessione 2", "Sposta giorno");
  await page.getByLabel("Giorno di destinazione").selectOption("0");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sposta", exact: true })
    .click();
  await expect(page.locator(".session-title").first()).toHaveText("Sessione 2");
  await action(page, "Azioni sessione Sessione 2", "Elimina sessione");
  await page
    .getByRole("button", { name: "Conferma eliminazione", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".program-session")).toHaveCount(1);
  await expect(page.locator('.program-day-button[data-day="0"]')).toBeFocused();
  await action(page, "Azioni settimana Settimana 2", "Elimina settimana");
  await page
    .getByRole("button", { name: "Conferma eliminazione", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(page.getByRole("tab")).toHaveText("Settimana 1");
  await expect(page.getByRole("status")).toContainText(
    "Salvato sul dispositivo",
  );
});

test("rinominare il catalogo non riscrive il nome nel programma", async ({
  page,
}) => {
  await start(page);
  await page
    .getByRole("textbox", { name: "Esercizio, riga 1", exact: true })
    .fill("Barbell Full");
  await page
    .getByRole("option", { name: "Barbell Full Squat", exact: true })
    .click();
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("Barbell Full Squat");
  await page
    .getByRole("button", {
      name: "Modifica esercizio Barbell Full Squat",
      exact: true,
    })
    .click();
  await page.getByLabel("Nome esercizio").fill("Squat rinominato");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openClient(page);
  await page
    .getByRole("button", { name: "Programma di prova", exact: true })
    .click();
  await expect(cell(page, "Esercizio")).toHaveValue("Barbell Full Squat");
});

for (const viewport of [
  { width: 1487, height: 1058 },
  { width: 390, height: 844 },
]) {
  test(`tabella e settimane fisse: scroll, focus e tab lunghi a ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await start(page);
    const bar = page.locator(".week-tabs-bar");
    const assertBar = async () => {
      const bounds = (await bar.boundingBox())!;
      expect(
        Math.abs(bounds.y + bounds.height - viewport.height),
      ).toBeLessThanOrEqual(1);
      const sidebar = (await page
        .getByRole("complementary", { name: "Navigazione principale" })
        .boundingBox())!;
      expect(bounds.x).toBe(viewport.width > 760 ? sidebar.x + sidebar.width : 0);
      expect(bounds.width).toBe(viewport.width - bounds.x);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    };
    await assertBar();
    await expect(
      page.getByRole("columnheader", { name: "Esercizio", exact: true }),
    ).toBeVisible();
    const addRow = page
      .locator(".session-grid")
      .getByRole("button", { name: "Aggiungi riga", exact: true });
    await expect(addRow).toHaveCount(1);
    expect(
      (await cell(page, "Esercizio").boundingBox())!.height,
    ).toBeGreaterThanOrEqual(44);
    await cell(page, "Esercizio").evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData(
        "text/plain",
        Array.from(
          { length: 35 },
          (_, i) => `Esercizio ${i + 1}\t4\t6\tRPE 7\tNota`,
        ).join("\n"),
      );
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await assertBar();
    await page.locator(".sheet-table tbody tr").last().hover();
    await expect(addRow).toHaveCSS("opacity", "1");
    await addRow.click();
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("combobox", {
        name: "Classificazione, riga 36",
        exact: true,
      }),
    ).toBeFocused();
    expect(
      (await cell(page, "Esercizio", 36).boundingBox())!.y +
        (await cell(page, "Esercizio", 36).boundingBox())!.height,
    ).toBeLessThan((await bar.boundingBox())!.y);
    await cell(page, "Esercizio", 36).press("Enter");
    await expect(cell(page, "Esercizio", 37)).toBeFocused();
    const last = (await cell(page, "Esercizio", 37).boundingBox())!;
    expect(last.y + last.height).toBeLessThan((await bar.boundingBox())!.y);
    await cell(page, "Esercizio", 37).press("Shift+F10");
    await expect(
      page.getByRole("menuitem", { name: "Elimina riga", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("menuitem", { name: "Elimina riga", exact: true })
      .click();
    await expect(cell(page, "Esercizio", 37)).toHaveCount(0);
    for (let i = 0; i < 11; i++) await addProgramWeek(page);
    await action(page, "Azioni settimana Settimana 12", "Rinomina settimana");
    const longName = "Settimana di preparazione con un titolo molto lungo";
    await page.getByLabel("Nome settimana", { exact: true }).fill(longName);
    await page.getByRole("button", { name: "Salva nome", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect
      .poll(async () => {
        const active = (await page
          .getByRole("tab", { selected: true })
          .boundingBox())!;
        const strip = (await page.getByRole("tablist").boundingBox())!;
        return (
          active.x >= strip.x - 1 &&
          active.x + active.width <= strip.x + strip.width + 1
        );
      })
      .toBe(true);
    await assertBar();
    await page.getByRole("tab", { selected: true }).focus();
    await page.keyboard.press("Home");
    await expect(
      page.getByRole("tab", { name: "Settimana 1", exact: true }),
    ).toBeFocused();
    await expect(
      page.getByRole("tab", { name: "Settimana 1", exact: true }),
    ).toHaveAttribute("data-state", "active");
    await assertBar();
    await page
      .getByRole("button", { name: "Torna alla cartella", exact: true })
      .click();
    await expect(bar).toHaveCount(0);
  });
}

test("intestazione sessione integrata: conteggio, rinomina inline e titolo lungo", async ({
  page,
}) => {
  await start(page);
  const session = page.locator(".program-session").first();
  const title = page.getByRole("button", {
    name: /^Rinomina sessione 1:/,
  });
  await expect(session.locator(".session-count")).toHaveText("1 esercizio");
  expect(
    await title.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await expect(page.getByLabel("Nome sessione 1", { exact: true })).toHaveCount(
    0,
  );
  await session
    .getByRole("button", { name: "Aggiungi riga", exact: true })
    .click();
  await expect(session.locator(".session-count")).toHaveText("2 esercizi");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("combobox", {
      name: "Classificazione, riga 2",
      exact: true,
    }),
  ).toBeFocused();
  await title.focus();
  await title.press("Enter");
  const input = page.getByLabel("Nome sessione 1", { exact: true });
  await expect(input).toBeFocused();
  await input.fill("Sessione forza");
  await input.press("Enter");
  await expect(title).toHaveText("Sessione forza");
  await expect(title).toBeFocused();
  await title.click();
  const longName = "Sessione di preparazione con un titolo molto lungo "
    .repeat(3)
    .slice(0, 150);
  await input.fill(longName);
  await cell(page, "Intensità").first().click();
  await expect(title).toHaveText(longName.trim());
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(
    session.getByRole("button", {
      name: `Azioni sessione ${longName}`,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "Salvato sul dispositivo",
  );
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Programma di prova", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: /^Rinomina sessione 1:/ }),
  ).toHaveText(longName.trim());
});
