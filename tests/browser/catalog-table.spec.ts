import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";

async function start(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await expect(page.getByText("876 esercizi", { exact: true })).toBeVisible();
}
const range = (page: Page) => page.locator(".catalog-footer > p");

test("paginazione, ordinamento e colonne conservati nella navigazione interna", async ({
  page,
}) => {
  await start(page);
  await expect(page.getByRole("row")).toHaveCount(51);
  await expect(range(page)).toHaveText("1–50 di 876");
  await page
    .getByRole("button", { name: "Pagina successiva", exact: true })
    .click();
  await expect(range(page)).toHaveText("51–100 di 876");
  await page
    .getByRole("combobox", { name: "Righe per pagina", exact: true })
    .click();
  await page.getByRole("option", { name: "100", exact: true }).click();
  await expect(page.getByRole("row")).toHaveCount(101);
  await expect(range(page)).toHaveText("1–100 di 876");
  await page
    .getByRole("combobox", { name: "Righe per pagina", exact: true })
    .click();
  await page.getByRole("option", { name: "25", exact: true }).click();
  await expect(page.getByRole("row")).toHaveCount(26);
  await expect(range(page)).toHaveText("1–25 di 876");
  await page
    .getByRole("button", { name: "Ordina per Nome", exact: true })
    .click();
  await expect(
    page.getByRole("columnheader", { name: "Ordina per Nome", exact: true }),
  ).toHaveAttribute("aria-sort", "descending");
  await page.getByRole("button", { name: "Colonne", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Muscoli secondari", exact: true })
    .uncheck();
  await page
    .getByRole("checkbox", { name: "Tag personali", exact: true })
    .uncheck();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Colonne", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("columnheader", {
      name: "Ordina per Muscoli secondari",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("columnheader", {
      name: "Ordina per Tag personali",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Pagina successiva", exact: true })
    .click();
  await expect(range(page)).toHaveText("26–50 di 876");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await expect(range(page)).toHaveText("26–50 di 876");
  await expect(
    page.getByRole("columnheader", { name: "Ordina per Nome", exact: true }),
  ).toHaveAttribute("aria-sort", "descending");
  await expect(
    page.getByRole("columnheader", {
      name: "Ordina per Tag personali",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await expect(range(page)).toHaveText("1–50 di 876");
  await expect(
    page.getByRole("columnheader", { name: "Ordina per Nome", exact: true }),
  ).toHaveAttribute("aria-sort", "ascending");
  await expect(
    page.getByRole("columnheader", {
      name: "Ordina per Tag personali",
      exact: true,
    }),
  ).toBeVisible();
});

test("chip rimovibili, reset e ordinamento dal menu con colonne nascoste", async ({
  page,
}) => {
  await start(page);
  await page.getByLabel("Cerca esercizio", { exact: true }).fill("pulldown");
  await page.getByRole("button", { name: "Filtri", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "vertical pull", exact: true })
    .check();
  await page.getByRole("checkbox", { name: "lats", exact: true }).check();
  await page.getByRole("checkbox", { name: "biceps", exact: true }).check();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page
    .getByRole("button", { name: "Chiudi filtri", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Rimuovi filtro Muscolo: biceps",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Wide-Grip Lat Pulldown", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Rimuovi filtro Muscolo: biceps",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Rimuovi filtro Muscolo: biceps",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Ordina", exact: true }).click();
  await page.getByRole("combobox", { name: "Ordina per", exact: true }).click();
  await page
    .getByRole("option", { name: "Muscoli secondari", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Direzione ordinamento", exact: true })
    .click();
  await page
    .getByRole("option", { name: "Decrescente (Z–A)", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Colonne", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Muscoli secondari", exact: true })
    .uncheck();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Ordine: Muscoli secondari · Z–A")).toBeVisible();
  await page
    .getByRole("button", { name: "Cancella filtri", exact: true })
    .click();
  await expect(page.getByLabel("Cerca esercizio", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    page.getByRole("button", { name: "Rimuovi ricerca", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText("876 esercizi", { exact: true })).toBeVisible();
  await expect(range(page)).toHaveText("1–50 di 876");
  await expect(page.getByText("Ordine: Muscoli secondari · Z–A")).toBeVisible();
});

test("modificare l'ultimo risultato della pagina mantiene valida la pagina e i filtri", async ({
  page,
}, info) => {
  await start(page);
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Esporta backup", exact: true })
    .click();
  const original = (await (await download).path())!;
  const fixture = info.outputPath("26-exercises.sqlite3");
  // A valid, isolated v1 backup containing 26 real catalog exercises and their original tags.
  execFileSync("python3", [
    "-c",
    `import sqlite3,sys
src=sqlite3.connect(sys.argv[1]); dst=sqlite3.connect(sys.argv[2]);src.backup(dst)
ids=[r[0] for r in dst.execute("SELECT id FROM exercises WHERE name LIKE '%press%' ORDER BY name LIMIT 26")]
assert len(ids)==26
placeholders=','.join('?' for _ in ids)
dst.execute('DELETE FROM exercise_tags WHERE exercise_id NOT IN ('+placeholders+')',ids)
dst.execute('DELETE FROM exercises WHERE id NOT IN ('+placeholders+')',ids)
dst.commit()
`,
    original,
    fixture,
  ]);
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(fixture);
  await expect(
    page.getByText("Backup verificato", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ripristina backup", exact: true })
    .click();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Ripristino completato");
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await page.getByLabel("Cerca esercizio", { exact: true }).fill("press");
  await page
    .getByRole("combobox", { name: "Righe per pagina", exact: true })
    .click();
  await page.getByRole("option", { name: "25", exact: true }).click();
  await page
    .getByRole("button", { name: "Pagina successiva", exact: true })
    .click();
  await expect(range(page)).toHaveText("26–26 di 26");
  const last = await page
    .getByRole("row")
    .nth(1)
    .getByRole("cell")
    .first()
    .innerText();
  await page
    .getByRole("button", { name: `Modifica esercizio ${last}`, exact: true })
    .click();
  await page.getByLabel("Nome esercizio").fill("Catalog test variant");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(range(page)).toHaveText("1–25 di 25");
  await expect(page.getByLabel("Cerca esercizio", { exact: true })).toHaveValue(
    "press",
  );
  await expect(
    page.getByRole("button", { name: "Pagina successiva", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Rimuovi ricerca", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Catalog test variant", exact: true }),
  ).toBeVisible();
});

test("finestra stretta, nomi lunghi, scroll da tastiera, stato vuoto e offline", async ({
  page,
  context,
}) => {
  await start(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("Bent Over Dumbbell Rear Delt Raise With Head On Bench");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("cell", {
      name: "Bent Over Dumbbell Rear Delt Raise With Head On Bench",
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const table = page.getByRole("region", {
    name: "Tabella esercizi",
    exact: true,
  });
  await table.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => table.evaluate((e) => e.scrollLeft))
    .toBeGreaterThan(0);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({ path: "output/playwright/catalog-mobile.png" });
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("not in the catalog");
  await expect(
    page.getByText("Nessun esercizio trovato", { exact: true }),
  ).toBeVisible();
  await expect(range(page)).toHaveText("0–0 di 0");
  await expect(
    page.getByRole("button", { name: "Pagina precedente", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Pagina successiva", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Cancella filtri", exact: true })
    .click();
  await expect(page.getByText("876 esercizi", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1487, height: 1058 });
  await page.screenshot({ path: "output/playwright/catalog-table.png" });
});
