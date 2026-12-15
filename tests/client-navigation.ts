import { expect, type Page } from "@playwright/test";

async function openProgramLibrary(page: Page) {
  await page.getByRole("tab", { name: "Programmi", exact: true }).click();
  // Wait for the lazy library before callers choose between Crea and Nuovo.
  await expect(
    page
      .getByRole("tabpanel", { name: "Programmi" })
      .getByRole("heading", { name: "Programmi", exact: true }),
  ).toBeAttached();
}

/** Enter a real client library through the UI, creating this test's client if needed. */
export async function openClient(page: Page, name = "Cliente test") {
  await page.getByRole("button", { name: "Clienti", exact: true }).click();
  const dashboardBack = page.getByRole("button", {
    name: "← Dashboard",
    exact: true,
  });
  if (await dashboardBack.count()) await dashboardBack.click();
  if (await page.getByRole("heading", { name, exact: true }).count()) {
    return openProgramLibrary(page);
  }
  const back = page.getByRole("button", {
    name: "Tutti i clienti",
    exact: true,
  });
  if (await back.count()) await back.click();
  if (!(await page.getByRole("button", { name, exact: true }).count())) {
    await page
      .getByRole("button", { name: "Aggiungi cliente", exact: true })
      .click();
    await page.getByLabel("Nome", { exact: true }).fill(name);
    await page
      .getByRole("button", { name: "Salva cliente", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await openProgramLibrary(page);
}

/** Populate a calendar day when a regression case needs an editable session. */
export async function startProgramDay(page: Page) {
  await page.locator('.program-day-button[data-day="0"]').click();
  await expect(
    page.getByLabel("Esercizio, riga 1", { exact: true }),
  ).toBeFocused();
}
export async function addProgramSession(page: Page) {
  await page.locator(".program-day-button").first().click();
  await expect(page.locator("textarea:focus")).toHaveCount(1);
}
export async function addProgramWeek(page: Page) {
  await page
    .getByRole("button", { name: "Aggiungi settimana", exact: true })
    .click();
  await startProgramDay(page);
  await page.getByRole("tab", { selected: true }).focus();
}
export async function confirmSessionCopy(page: Page) {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Duplica", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Enter inline rename through the dedicated block settings. */
export async function editProgramName(page: Page) {
  if (
    !(await page
      .getByRole("textbox", { name: "Titolo programma", exact: true })
      .count())
  ) {
    await page
      .getByRole("button", { name: "Impostazioni blocco", exact: true })
      .click();
    await page
      .getByRole("menuitem", { name: "Rinomina blocco", exact: true })
      .click();
  }
  await expect(
    page.getByRole("textbox", { name: "Titolo programma", exact: true }),
  ).toBeFocused();
}
