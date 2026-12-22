import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openClient, startProgramDay } from "../client-navigation";

const cell = (page: Page, name: string, row = 1) =>
  page.locator(`textarea[aria-label="${name}, riga ${row}"]`).first();
const result = (page: Page, row: number) =>
  page
    .locator("td")
    .filter({ has: cell(page, "Intensità", row) })
    .locator(".intensity-result");
const request = (page: Page, action: string, input?: unknown) =>
  page.evaluate(([a, i]) => (window as any).ocRequest(a, i), [action, input]);
async function start(page: Page) {
  await page.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (!String(url).includes("db.worker")) return;
        let id = -1;
        (window as any).ocRequest = (action: string, input: unknown) =>
          new Promise((resolve, reject) => {
            const sequence = id--;
            const listener = ({ data }: MessageEvent) => {
              if (data.id !== sequence) return;
              this.removeEventListener("message", listener);
              data.error
                ? reject(new Error(data.error.message))
                : resolve(data.data);
            };
            this.addEventListener("message", listener);
            this.postMessage({ id: sequence, action, input });
          });
      }
    };
  });
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Intensità relativa");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await cell(page, "Esercizio").evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(
      "text/plain",
      "Squat\t1\t8\t100kg\t\nBack-off\t3\t8\t\t\nBack-off 2\t2\t8\t\t\nIntervallo\t1\t8\t80–90kg\t",
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(result(page, 1)).toHaveText("100 kg");
}
async function link(page: Page, row: number, sourceName: string) {
  await cell(page, "Intensità", row).fill("-10%");
  await page
    .getByRole("button", { name: new RegExp(`Usa .* da ${sourceName},`) })
    .click();
  await page
    .getByRole("button", { name: "Conferma riferimento", exact: true })
    .click();
  await expect(cell(page, "Intensità", row)).toBeFocused();
  await expect(result(page, row)).toHaveAttribute("data-has-weight", "true");
}
async function saved(page: Page) {
  await expect
    .poll(
      async () =>
        (await request(page, "snapshot")).programs[0]?.weeks[0]?.sessions[0]
          ?.rows[1].calculation?.reference_row_id,
    )
    .toBeTruthy();
  return (await request(page, "snapshot")).programs[0];
}

test("selezione: blur selettivo, anteprima, tastiera, focus, catene e aggiornamento dinamico", async ({
  page,
}, info) => {
  await start(page);
  await cell(page, "Intensità", 2).fill("-10%");
  const candidate = page.getByRole("button", {
    name: "Usa 100 kg da Squat, riga 1",
  });
  await expect(candidate).toBeVisible();
  await expect(page.locator(".reference-candidate")).toHaveCount(1);
  await expect(cell(page, "Intensità", 2)).toBeFocused();
  expect(
    await cell(page, "Esercizio").evaluate(
      (el) => !!el.closest("[inert]") && !el.closest(".reference-muted"),
    ),
  ).toBe(true);
  expect(
    await page
      .locator('[aria-label="Torna alla cartella"]')
      .evaluate((el) => !!el.closest("[inert]")),
  ).toBe(true);
  const selectedWeek = await page
    .locator('[role="tab"][aria-selected="true"][data-week-id]')
    .getAttribute("data-week-id");
  await page
    .locator(".session-grid")
    .dispatchEvent("wheel", { deltaX: 250, deltaY: 0 });
  await expect(
    page.locator('[role="tab"][aria-selected="true"][data-week-id]'),
  ).toHaveAttribute("data-week-id", selectedWeek!);
  const confirm = page.getByRole("button", {
    name: "Conferma riferimento",
    exact: true,
  });
  await expect(confirm).toBeDisabled();
  await candidate.focus();
  await candidate.press("Enter");
  await expect(page.locator(".reference-preview")).toHaveText("90 kg");
  await expect(candidate).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("dialog", { name: "Peso di riferimento" }),
  ).toBeVisible();
  await expect(
    page.locator(".intensity-input .reference-picker-status"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Annulla riferimento", exact: true }),
  ).toHaveCSS("color", "rgb(180, 35, 24)");
  await expect(confirm).toHaveCSS("color", "rgb(35, 99, 75)");
  await expect(page.locator("[data-reference-picking]")).toHaveCount(1);
  await cell(page, "Intensità", 2).fill("-20%");
  await expect(page.locator(".reference-preview")).toHaveText("80 kg");
  await cell(page, "Intensità", 2).fill("-10%");
  await expect(page.locator(".reference-preview")).toHaveText("90 kg");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({
    path: info.outputPath("relative-selection-desktop.png"),
    fullPage: true,
  });
  await page.keyboard.press("Tab");
  expect(
    await page.locator(":focus").getAttribute("data-reference-allowed"),
  ).not.toBeNull();
  await confirm.focus();
  await confirm.press("Enter");
  await expect(result(page, 2)).toHaveText("90 kg");
  await expect(cell(page, "Intensità", 2)).toBeFocused();
  await expect(page.locator(".reference-muted")).toHaveCount(0);
  await link(page, 3, "Back-off");
  await expect(result(page, 3)).toHaveText("80 kg");
  await cell(page, "Intensità").fill("200kg");
  await expect(result(page, 2)).toHaveText("180 kg");
  await expect(result(page, 3)).toHaveText("162,5 kg");
  await cell(page, "Intensità", 2).fill("-20%");
  await expect(page.locator("[data-reference-picking]")).toHaveCount(0);
  await expect(result(page, 2)).toHaveText("160 kg");
  await expect(result(page, 3)).toHaveText("145 kg");
  await saved(page);
});

test("annulla, modifica intermedia, nessun candidato, fonte eliminata e cronologia", async ({
  page,
}) => {
  await start(page);
  await cell(page, "Intensità", 2).fill("-10%");
  await page.keyboard.press("Escape");
  await expect(result(page, 2)).toHaveText("Scegli riferimento");
  await expect(cell(page, "Intensità", 2)).toHaveValue("-10%");
  await expect(page.locator("[data-reference-picking]")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Scegli riferimento, riga 2" })
    .click();
  await page
    .getByRole("button", { name: "Usa 100 kg da Squat, riga 1" })
    .click();
  await page
    .getByRole("button", { name: "Conferma riferimento", exact: true })
    .click();
  await cell(page, "Intensità", 2).fill("-");
  await cell(page, "Intensità", 2).fill("-20%");
  await expect(result(page, 2)).toHaveText("80 kg");
  await cell(page, "Intensità", 3).fill("50kg");
  await expect(result(page, 3)).toHaveText("50 kg");
  await page
    .getByRole("button", { name: "Cambia riferimento, riga 2" })
    .click();
  await page
    .getByRole("button", { name: "Usa 50 kg da Back-off 2, riga 3" })
    .click();
  await expect(page.locator(".reference-preview")).toHaveText("40 kg");
  const beforeCancel = await saved(page);
  const rows = beforeCancel.weeks[0].sessions[0].rows;
  expect(rows[1].calculation.reference_row_id).toBe(rows[0].id);
  await page
    .getByRole("button", { name: "Annulla riferimento", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("80 kg");
  await page
    .getByRole("button", { name: "Azioni riga 1", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Seleziona riga", exact: true })
    .click();
  await expect(page.locator('textarea[data-col="1"]:focus')).toBeVisible();
  await expect(page.locator('td[data-selected="true"]')).toHaveCount(6);
  await page.keyboard.press("Backspace");
  await expect(result(page, 1)).toHaveText("Riferimento mancante");
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("80 kg");
  await cell(page, "Intensità", 3).fill("");
  await cell(page, "Intensità").fill("libero");
  await page
    .getByRole("button", { name: "Cambia riferimento, riga 2" })
    .click();
  await expect(page.locator(".reference-picker-status")).toContainText(
    "Nessun peso selezionabile",
  );
  await page.keyboard.press("Escape");
  await expect(result(page, 2)).toHaveText(
    "Carico di riferimento non disponibile",
  );
  await cell(page, "Intensità", 2).fill("50kg");
  await cell(page, "Note", 2).focus();
  await expect
    .poll(
      async () =>
        (await request(page, "snapshot")).programs[0]?.weeks[0]?.sessions[0]
          ?.rows[1],
    )
    .toMatchObject({ intensity: "50kg", calculation: {} });
  expect(
    (await request(page, "snapshot")).programs[0].weeks[0].sessions[0].rows[1]
      .calculation?.reference_row_id,
  ).toBeUndefined();
});

test("persistenza, ripristino backup, copia sessione e rifiuto dei cicli nel worker", async ({
  page,
}) => {
  await start(page);
  await link(page, 2, "Squat");
  await link(page, 3, "Back-off");
  let program = await saved(page);
  await expect
    .poll(
      async () =>
        (await request(page, "snapshot")).programs[0].weeks[0].sessions[0]
          .rows[2].calculation?.reference_row_id,
    )
    .toBeTruthy();
  program = (await request(page, "snapshot")).programs[0];
  const bad = structuredClone(program);
  const rows = bad.weeks[0].sessions[0].rows;
  rows[0].intensity = "-10%";
  rows[0].calculation = { reference_row_id: rows[2].id };
  await expect(request(page, "saveProgram", bad)).rejects.toThrow(/circolare/);
  const bytes = await page.evaluate(async () =>
    Array.from(await (window as any).ocRequest("export")),
  );
  const preview = await page.evaluate(
    (bytes) =>
      (window as any).ocRequest(
        "inspectBackup",
        new Uint8Array(bytes as number[]),
      ),
    bytes,
  );
  await request(page, "restore", preview.token);
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Intensità relativa", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("90 kg");
  await expect(result(page, 3)).toHaveText("80 kg");
  await expect(page.locator("[data-reference-picking]")).toHaveCount(0);
  // Duplicate via the existing program command: all descendant links must be remapped.
  await page.getByRole("button", { name: "Impostazioni blocco" }).click();
  await page
    .getByRole("menuitem", { name: "Duplica blocco", exact: true })
    .click();
  await expect
    .poll(async () => (await request(page, "snapshot")).programs.length)
    .toBe(2);
  const copy = (await request(page, "snapshot")).programs.find(
    (p: any) => p.id !== program.id,
  );
  const copied = copy.weeks[0].sessions[0].rows;
  expect(copied[1].calculation.reference_row_id).toBe(copied[0].id);
  expect(copied[2].calculation.reference_row_id).toBe(copied[1].id);
  expect(copied[0].id).not.toBe(program.weeks[0].sessions[0].rows[0].id);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("selezione senza hover, scorrimento confinato e accessibilità mobile", async ({
    page,
  }, info) => {
    await start(page);
    await cell(page, "Intensità", 2).fill("-10%");
    const source = page.getByRole("button", {
      name: "Usa 100 kg da Squat, riga 1",
    });
    await source.scrollIntoViewIfNeeded();
    await expect(source).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await source.tap();
    await expect(page.locator(".reference-preview")).toHaveText("90 kg");
    await expect(page.locator("[data-reference-picking]")).toHaveCount(1);
    await expect
      .poll(() =>
        page.locator(".reference-picker-status").evaluate((element) => {
          const box = element.getBoundingClientRect();
          return (
            box.left >= 12 &&
            box.right <= innerWidth - 12 &&
            box.top >= 0 &&
            box.bottom <= innerHeight
          );
        }),
      )
      .toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath("relative-selection-mobile.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Conferma riferimento", exact: true })
      .tap();
    await expect(result(page, 2)).toHaveText("90 kg");
    await expect(page.locator(".reference-muted")).toHaveCount(0);
    await cell(page, "Intensità", 2).scrollIntoViewIfNeeded();
    await page
      .getByRole("button", { name: "Cambia riferimento, riga 2" })
      .tap();
    await page
      .getByRole("button", { name: "Annulla riferimento", exact: true })
      .tap();
    await expect(result(page, 2)).toHaveText("90 kg");
  });
});

test("RPE centrale, esclusione dei cicli, incolla senza riferimenti nascosti e scelta separata in cronologia", async ({
  page,
}) => {
  await start(page);
  await expect
    .poll(
      async () =>
        (await request(page, "snapshot")).programs[0]?.weeks[0]?.sessions[0]
          ?.rows.length,
    )
    .toBe(4);
  const data = await request(page, "snapshot");
  const p = data.programs[0];
  const exercise = data.exercises[0].id;
  p.calculation.maxima = [
    { exercise_id: exercise, kg: 100, step: 2.5, date: "2026-10-22" },
  ];
  p.weeks[0].sessions[0].rows[0].exercise_id = exercise;
  p.weeks[0].sessions[0].rows[0].intensity = "@8";
  await request(page, "saveProgram", p);
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Intensità relativa", exact: true })
    .click();
  await expect(result(page, 1)).toHaveText("72,5–75 kg");
  await cell(page, "Intensità", 2).fill("-10%");
  await page
    .getByRole("button", { name: "Usa 75 kg da Squat, riga 1" })
    .click();
  await page
    .getByRole("button", { name: "Conferma riferimento", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("67,5 kg");
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(cell(page, "Intensità", 2)).toHaveValue("-10%");
  await expect(result(page, 2)).toHaveText("Scegli riferimento");
  await page
    .getByRole("button", { name: "Ripristina modifica", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("67,5 kg");
  await link(page, 3, "Back-off");
  await expect(result(page, 3)).toHaveText("60 kg");
  await page
    .getByRole("button", { name: "Cambia riferimento, riga 2" })
    .click();
  await expect(page.locator(".reference-candidate")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Usa 75 kg da Squat, riga 1" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await cell(page, "Intensità", 2).evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "-20%\n-5%");
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.locator("[data-reference-picking]")).toHaveCount(0);
  await expect(result(page, 2)).toHaveText("Scegli riferimento");
  await expect(result(page, 3)).toHaveText("Scegli riferimento");
});

async function startWithMaximum(page: Page) {
  await start(page);
  await expect
    .poll(
      async () =>
        (await request(page, "snapshot")).programs[0]?.weeks[0]?.sessions[0]
          ?.rows.length,
    )
    .toBe(4);
  const p = (await request(page, "snapshot")).programs[0];
  p.calculation.maxima = [
    {
      exercise_id: "fedb:Barbell_Full_Squat",
      kg: 180,
      step: 1,
      date: "2026-10-22",
    },
  ];
  await request(page, "saveProgram", p);
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Intensità relativa", exact: true })
    .click();
}

test("massimale header: tastiera, conferma, sostituzione, annulla, persistenza e backup", async ({
  page,
}, info) => {
  await startWithMaximum(page);
  await expect(page.locator(".program-maximum-candidate")).toHaveCount(0);
  await cell(page, "Intensità", 2).fill("-10%");
  const maximum = page.getByRole("button", {
    name: "Usa massimale Squat: 180 kg",
  });
  await expect(maximum).toBeVisible();
  await expect(page.locator(".program-maximum-candidate")).toHaveCount(1);
  expect(
    await maximum.evaluate((el) => !el.closest("[inert], .reference-muted")),
  ).toBe(true);
  await maximum.focus();
  await expect(maximum).toBeFocused();
  await maximum.press("Enter");
  await expect(page.locator(".reference-preview")).toHaveText("162,5 kg");
  await expect(maximum).toHaveAttribute("aria-pressed", "true");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({
    path: info.outputPath("maximum-reference-desktop.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Conferma riferimento", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("162,5 kg");
  await expect(cell(page, "Intensità", 2)).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Cambia riferimento, riga 2" }),
  ).toHaveAttribute("aria-description", "Da massimale Squat");
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("Scegli riferimento");
  await page
    .getByRole("button", { name: "Ripristina modifica", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("162,5 kg");
  await cell(page, "Intensità", 2).fill("-");
  await cell(page, "Intensità", 2).fill("-20%");
  await expect(result(page, 2)).toHaveText("145 kg");
  await expect(page.locator("[data-reference-picking]")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Cambia riferimento, riga 2" })
    .click();
  await page
    .getByRole("button", { name: "Usa 100 kg da Squat, riga 1" })
    .click();
  await page
    .getByRole("button", { name: "Annulla riferimento", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("145 kg");
  await page
    .getByRole("button", { name: "Cambia riferimento, riga 2" })
    .click();
  await page
    .getByRole("button", { name: "Usa 100 kg da Squat, riga 1" })
    .click();
  await page
    .getByRole("button", { name: "Conferma riferimento", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("80 kg");
  let p = await saved(page);
  expect(
    p.weeks[0].sessions[0].rows[1].calculation.reference_maximum_id,
  ).toBeUndefined();
  await page
    .getByRole("button", { name: "Cambia riferimento, riga 2" })
    .click();
  await maximum.click();
  await page
    .getByRole("button", { name: "Conferma riferimento", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await request(page, "snapshot")).programs[0].weeks[0].sessions[0]
          .rows[1].calculation.reference_maximum_id,
    )
    .toBe("fedb:Barbell_Full_Squat");
  p = (await request(page, "snapshot")).programs[0];
  expect(
    p.weeks[0].sessions[0].rows[1].calculation.reference_row_id,
  ).toBeUndefined();
  const bad = structuredClone(p);
  bad.weeks[0].sessions[0].rows[1].calculation.reference_maximum_id =
    "unknown-exercise";
  await expect(request(page, "saveProgram", bad)).rejects.toThrow();
  const preview = await page.evaluate(async () =>
    (window as any).ocRequest(
      "inspectBackup",
      await (window as any).ocRequest("export"),
    ),
  );
  await request(page, "restore", preview.token);
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Intensità relativa", exact: true })
    .click();
  await expect(result(page, 2)).toHaveText("145 kg");
  await expect(page.locator("[data-reference-picking]")).toHaveCount(0);
  await page.getByRole("button", { name: "Impostazioni blocco" }).click();
  await page
    .getByRole("menuitem", { name: "Duplica blocco", exact: true })
    .click();
  await expect
    .poll(async () => (await request(page, "snapshot")).programs.length)
    .toBe(2);
  const copied = (await request(page, "snapshot")).programs.find(
    (item: any) => item.id !== p.id,
  );
  expect(
    copied.weeks[0].sessions[0].rows[1].calculation.reference_maximum_id,
  ).toBe("fedb:Barbell_Full_Squat");
});

test.describe("massimale header touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("tap sul massimale e preview senza hover", async ({ page }, info) => {
    await startWithMaximum(page);
    await cell(page, "Intensità", 2).fill("-10%");
    await page
      .getByRole("button", { name: "Usa massimale Squat: 180 kg" })
      .tap();
    await expect(page.locator(".reference-preview")).toHaveText("162,5 kg");
    await expect
      .poll(() =>
        page.locator(".reference-picker-status").evaluate((el) => {
          const b = el.getBoundingClientRect();
          return (
            b.left >= 12 &&
            b.right <= innerWidth - 12 &&
            b.top >= 0 &&
            b.bottom <= innerHeight
          );
        }),
      )
      .toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath("maximum-reference-touch.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Conferma riferimento", exact: true })
      .tap();
    await expect(result(page, 2)).toHaveText("162,5 kg");
  });
});

test("tra settimane: navigazione, anteprima, ritorno, ricalcolo, copia e backup", async ({
  page,
}, info) => {
  await start(page);
  await cell(page, "Intensità").fill("160kg");
  await page.getByRole("button", { name: "Aggiungi settimana" }).click();
  await startProgramDay(page);
  await cell(page, "Esercizio").fill("Squat");
  await cell(page, "Intensità").fill("170kg");
  await page.locator('.program-day-button[data-day="4"]').click();
  await expect(
    page.locator(
      '.program-session[data-session-slot="4"] textarea[data-col="1"]',
    ),
  ).toBeFocused();
  const friday = page.locator('.program-session[data-session-slot="4"]');
  const target = friday.locator('textarea[data-col="4"]');
  const tabs = page.locator("[data-week-id]");
  const confirm = page.getByRole("button", {
    name: "Conferma riferimento",
    exact: true,
  });
  await friday.locator('textarea[data-col="1"]').fill("Squat");
  await target.fill("-8%");
  await expect(page.locator(".reference-candidate")).toContainText("170kg");
  await tabs.first().click();
  await expect(page.locator(".reference-origin")).toContainText("Venerdì");
  await expect(page.locator(".reference-candidate")).toHaveCount(1);
  await page
    .locator(".reference-candidate")
    .getByText("160kg", { exact: true })
    .click();
  await expect(page.locator(".reference-source")).toContainText(
    "Settimana 1 · Lunedì · Squat",
  );
  await expect(page.locator(".reference-preview")).toHaveText("147,5 kg");
  await page.screenshot({ path: info.outputPath("scelta-tra-settimane.png") });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await confirm.click();
  await expect(target).toBeFocused();
  await expect(friday.locator(".intensity-result")).toHaveText("147,5 kg");
  await friday
    .getByRole("button", { name: "Cambia riferimento, riga 1" })
    .click();
  await tabs.first().press("Enter");
  await expect(page.locator(".reference-origin")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(target).toBeFocused();
  await expect(friday.locator(".intensity-result")).toHaveText("147,5 kg");
  await tabs.first().click();
  await cell(page, "Intensità").fill("150kg");
  await tabs.nth(1).click();
  await expect(friday.locator(".intensity-result")).toHaveText("137,5 kg");
  await tabs.nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplica settimana" }).click();
  await expect(tabs).toHaveCount(3);
  await expect(friday.locator(".intensity-result")).toHaveText("157,5 kg");
  await expect
    .poll(
      async () => (await request(page, "snapshot")).programs[0].weeks.length,
    )
    .toBe(3);
  const program = (await request(page, "snapshot")).programs[0];
  const monday = (index: number) => program.weeks[index].sessions[0].rows[0];
  const backoff = (index: number) => program.weeks[index].sessions[1].rows[0];
  expect(backoff(1).calculation.reference_row_id).toBe(monday(0).id);
  expect(backoff(2).calculation.reference_row_id).toBe(monday(1).id);
  monday(0).intensity = "-10%";
  monday(0).calculation = { reference_row_id: backoff(1).id };
  await expect(request(page, "saveProgram", program)).rejects.toThrow(
    /circolare/,
  );
  await page.evaluate(async () => {
    const oc = (window as any).ocRequest;
    const backup = await oc("export");
    const preview = await oc("inspectBackup", new Uint8Array(backup));
    await oc("restore", preview.token);
  });
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Intensità relativa", exact: true })
    .click();
  await tabs.nth(2).click();
  await expect(friday.locator(".intensity-result")).toHaveText("157,5 kg");
});

test("duplicazione senza sorgente: percentuale e link recuperabili dopo la riapertura", async ({
  page,
}) => {
  await start(page);
  await page.getByRole("button", { name: "Aggiungi settimana" }).click();
  await page.locator('.program-day-button[data-day="4"]').click();
  await expect(
    page.locator(
      '.program-session[data-session-slot="4"] textarea[data-col="1"]',
    ),
  ).toBeFocused();
  const tabs = page.locator("[data-week-id]");
  await cell(page, "Intensità").fill("-8%");
  await tabs.first().click();
  await page.locator(".reference-candidate").press("Enter");
  await page.getByRole("button", { name: "Conferma riferimento" }).click();
  await expect(result(page, 1)).toHaveText("92,5 kg");
  await tabs.nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplica settimana" }).click();
  await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(result(page, 1)).toHaveText("Riferimento mancante");
  await expect
    .poll(
      async () =>
        (await request(page, "snapshot")).programs[0].weeks[2]?.sessions[0]
          .rows[0].calculation?.reference_row_id,
    )
    .toBeNull();
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Intensità relativa", exact: true })
    .click();
  await tabs.nth(2).click();
  await expect(cell(page, "Intensità")).toHaveValue("-8%");
  await page
    .getByRole("button", { name: "Scegli riferimento, riga 1" })
    .click();
  await tabs.first().click();
  await page.locator(".reference-candidate").click();
  await page.getByRole("button", { name: "Conferma riferimento" }).click();
  await expect(cell(page, "Intensità")).toBeFocused();
  await expect(result(page, 1)).toHaveText("92,5 kg");
  await expect
    .poll(
      async () =>
        (await request(page, "snapshot")).programs[0].weeks[2].sessions[0]
          .rows[0].calculation.reference_row_id,
    )
    .toBeTruthy();
});

test("tra giorni: selezione sul testo 80%, undo, redo e sorgenti cicliche escluse", async ({
  page,
}) => {
  await start(page);
  await expect
    .poll(
      async () =>
        (await request(page, "snapshot")).programs[0]?.weeks[0]?.sessions[0]
          ?.rows.length,
    )
    .toBe(4);
  const p = (await request(page, "snapshot")).programs[0];
  const exercise_id = "fedb:Barbell_Full_Squat";
  p.calculation.maxima = [
    { exercise_id, kg: 200, step: 2.5, date: "2026-10-22" },
  ];
  Object.assign(p.weeks[0].sessions[0].rows[0], {
    exercise_id,
    intensity: "80%",
  });
  await request(page, "saveProgram", p);
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Intensità relativa", exact: true })
    .click();
  await expect(result(page, 1)).toHaveText("160 kg");
  await page.locator('.program-day-button[data-day="4"]').click();
  const friday = page.locator('.program-session[data-session-slot="4"]');
  await expect(friday.locator('textarea[data-col="1"]')).toBeFocused();
  const target = friday.locator('textarea[data-col="4"]');
  await friday.locator('textarea[data-col="1"]').fill("Squat");
  await target.fill("-8%");
  await page
    .locator(".reference-candidate")
    .getByText("80%", { exact: true })
    .click();
  await expect(page.locator(".reference-preview")).toHaveText("147,5 kg");
  await page
    .getByRole("button", { name: "Conferma riferimento", exact: true })
    .click();
  await expect(target).toBeFocused();
  const weight = friday.locator(".intensity-result");
  await expect(weight).toHaveText("147,5 kg");
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(weight).toHaveText("Scegli riferimento");
  await page
    .getByRole("button", { name: "Ripristina modifica", exact: true })
    .click();
  await expect(weight).toHaveText("147,5 kg");
  await cell(page, "Intensità").fill("-10%");
  await page.locator(".program-maximum-candidate").click();
  await page
    .getByRole("button", { name: "Conferma riferimento", exact: true })
    .click();
  await expect(weight).toHaveText("165 kg");
  await page
    .locator('.program-session[data-session-slot="0"]')
    .getByRole("button", { name: "Cambia riferimento, riga 1" })
    .click();
  await expect(page.locator(".program-maximum-candidate")).toBeVisible();
  await expect(friday.locator(".reference-candidate")).toHaveCount(0);
  await page.keyboard.press("Escape");
});
