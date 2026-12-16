import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";

async function catalog(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Esercizi", exact: true }),
  ).toBeVisible();
}
async function exportBackup(page: Page) {
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Esporta backup", exact: true })
    .click();
  return (await (await download).path())!;
}
function checkDatabase(file: string, assertions: string) {
  execFileSync("python3", [
    "-c",
    "import sqlite3,sys\ndb=sqlite3.connect(sys.argv[1])\n" + assertions,
    file,
  ]);
}

test("catalogo completo, filtri AND e muscoli secondari, senza richieste esterne", async ({
  page,
}) => {
  const external: string[] = [];
  page.on("request", (r) => {
    if (
      !r.url().startsWith(test.info().project.use.baseURL!) &&
      !r.url().startsWith("blob:")
    )
      external.push(r.url());
  });
  await catalog(page);
  await expect(page.getByText("876 esercizi", { exact: true })).toBeVisible();
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("Barbell Full Squat");
  await page.getByRole("button", { name: "Filtri", exact: true }).click();
  await page.getByRole("checkbox", { name: "quadriceps", exact: true }).check();
  await page.getByRole("checkbox", { name: "glutes", exact: true }).check();
  await page
    .getByRole("button", { name: "Chiudi filtri", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Barbell Full Squat", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", {
          name: "Barbell Full Squat",
          exact: true,
        }),
      })
      .getByRole("cell")
      .nth(2),
  ).toContainText("glutes");
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("Wide-Grip Lat Pulldown");
  await page.getByRole("button", { name: "Filtri", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "quadriceps", exact: true })
    .uncheck();
  await page.getByRole("checkbox", { name: "glutes", exact: true }).uncheck();
  await page
    .getByRole("checkbox", { name: "vertical pull", exact: true })
    .check();
  await page.getByRole("checkbox", { name: "lats", exact: true }).check();
  await page.getByRole("checkbox", { name: "biceps", exact: true }).check();
  await page
    .getByRole("button", { name: "Chiudi filtri", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Wide-Grip Lat Pulldown", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Filtri", exact: true }).click();
  await page.getByRole("checkbox", { name: "squat", exact: true }).check();
  await expect(
    page.getByText("Nessun esercizio trovato", { exact: true }),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: "squat", exact: true }).uncheck();
  await page
    .getByRole("button", { name: "Chiudi filtri", exact: true })
    .click();
  await page.screenshot({ path: "output/playwright/catalog.png" });
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const file = await exportBackup(page);
  checkDatabase(
    file,
    `assert db.execute('PRAGMA user_version').fetchone()[0]==14
assert db.execute('SELECT count(*) FROM exercises').fetchone()[0]==876
assert db.execute('SELECT count(DISTINCT source_id) FROM exercises').fetchone()[0]==876
assert {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}=={'exercises','tags','exercise_tags','folders','programs','program_weeks','program_sessions','program_rows','google_settings','google_exports','classifications','classification_groups','program_tags','clients','calculator_settings','client_subscriptions','subscription_plans','calendar_events','calendar_settings','calendar_sync_queue'}
assert not db.execute('SELECT id FROM exercises WHERE NOT EXISTS(SELECT 1 FROM exercise_tags WHERE exercise_id=exercises.id)').fetchall()
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert not db.execute("SELECT 1 FROM exercise_tags et JOIN tags t ON t.id=et.tag_id WHERE (t.category='muscle' AND (et.role IS NULL OR et.role NOT IN ('primary','secondary'))) OR (t.category!='muscle' AND et.role IS NOT NULL)").fetchall()
`,
  );
  expect(external).toEqual([]);
});

test("tag condivisi, modifica dei ruoli e persistenza offline", async ({
  page,
  context,
}) => {
  await catalog(page);
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("Wide-Grip Lat Pulldown");
  await page
    .getByRole("button", {
      name: "Modifica esercizio Wide-Grip Lat Pulldown",
      exact: true,
    })
    .click();
  await page
    .getByRole("combobox", { name: "Ruolo biceps", exact: true })
    .click();
  await page.getByRole("option", { name: "Principale", exact: true }).click();
  await page.getByLabel("Nome nuovo tag").fill("éccentric tempo");
  await page
    .getByRole("button", { name: "Crea e associa tag", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Rimuovi tag éccentric tempo",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel("Nome nuovo tag").fill(" ÉCCENTRIC TEMPO ");
  await page
    .getByRole("button", { name: "Crea e associa tag", exact: true })
    .click();
  await expect(page.getByLabel("Nome nuovo tag")).toHaveValue("");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("Wide-Grip Lat Pulldown");
  await expect(
    page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", {
          name: "Wide-Grip Lat Pulldown",
          exact: true,
        }),
      })
      .getByRole("cell")
      .nth(1),
  ).toContainText("biceps");
  await page.getByRole("button", { name: "Filtri", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "éccentric tempo", exact: true })
    .check();
  await expect(
    page.getByRole("cell", { name: "Wide-Grip Lat Pulldown", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Chiudi filtri", exact: true })
    .click();
  const file = await exportBackup(page);
  checkDatabase(
    file,
    `assert db.execute("SELECT count(*) FROM tags WHERE category='custom' AND lower(trim(name))='éccentric tempo'").fetchone()[0]==1
assert db.execute("SELECT source_id FROM exercises WHERE name='Wide-Grip Lat Pulldown'").fetchone()[0]=='Wide-Grip_Lat_Pulldown'
`,
  );
});

test("nuovo esercizio: tag obbligatori e vocabolario condiviso anche dopo annullamento", async ({
  page,
}) => {
  await catalog(page);
  await page
    .getByRole("button", { name: "Aggiungi esercizio", exact: true })
    .click();
  await page.getByLabel("Nome nuovo tag").fill("pause verified");
  await page
    .getByRole("button", { name: "Crea e associa tag", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Rimuovi tag pause verified",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await page
    .getByRole("button", { name: "Aggiungi esercizio", exact: true })
    .click();
  await page.getByLabel("Nome esercizio").fill("Paused squat test");
  await page
    .getByRole("button", { name: "Rimuovi tag unclassified", exact: true })
    .click();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Associa almeno un tag");
  await expect(page.getByLabel("Nome esercizio")).toHaveValue(
    "Paused squat test",
  );
  await page.getByText("Associa tag", { exact: true }).click();
  await page
    .getByRole("checkbox", { name: "pause verified", exact: true })
    .check();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("Paused squat test");
  await expect(
    page.getByRole("cell", { name: "Paused squat test", exact: true }),
  ).toBeVisible();
  const file = await exportBackup(page);
  checkDatabase(
    file,
    `assert db.execute("SELECT count(*) FROM exercises WHERE name='Paused squat test'").fetchone()[0]==1
assert db.execute("SELECT count(*) FROM exercise_tags et JOIN exercises e ON e.id=et.exercise_id JOIN tags t ON t.id=et.tag_id WHERE e.name='Paused squat test' AND t.name='pause verified'").fetchone()[0]==1
`,
  );
});
