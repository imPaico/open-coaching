import { startProgramDay } from "../client-navigation";
import { openClient } from "../client-navigation";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { clientLifts } from "../../src/client-lifts";
import { newProgram } from "../../src/programs";
async function bridge(page: Page) {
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
}
const request = (page: Page, action: string, input?: unknown) =>
  page.evaluate(([a, i]) => (window as any).ocRequest(a, i), [action, input]);
const cell = (page: Page, key: string, n = 1) =>
  page.getByLabel(`${key}, riga ${n}`, { exact: true });
async function start(page: Page) {
  await page.goto("/");
  await openClient(page);
  await expect(
    page.getByRole("heading", { name: "Programmi", exact: true }),
  ).toBeVisible();
}

test("massimale di riferimento delle varianti, aggiornamento selettivo e backup", async ({
  page,
}) => {
  await bridge(page);
  await start(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const pick = (name: string) =>
    page.getByRole("option", { name, exact: true }).click();
  const press = "fedb:Bench_Press_-_Powerlifting";
  const name = "Bench Press - Powerlifting";
  const [, bench, deadlift] = clientLifts;
  const client = "variant-test";
  const initial = await request(page, "snapshot");
  expect(initial.calculator.maximumReferences).toEqual({
    [press]: bench.id,
    "fedb:Sumo_Deadlift": deadlift.id,
  });
  await request(page, "saveClient", {
    id: client,
    name: "Cliente varianti",
    email: "",
    archived: false,
    maxima: [bench, deadlift].map(({ id }, index) => ({
      exercise_id: id,
      date: "2026-10-20",
      step: 2.5,
      kg: (index + 1) * 100,
    })),
  });
  await page.reload();
  await openClient(page, "Cliente varianti");
  await button("Crea programma").click();
  await page.getByLabel("Nome", { exact: true }).fill("Varianti");
  await button("Salva").click();
  await startProgramDay(page);
  await cell(page, "Esercizio").fill(name);
  await pick(name);
  await cell(page, "Reps").fill("5");
  await cell(page, "Intensità").fill("@8");
  const result = page.locator(".intensity-result").first();
  await expect(result).toHaveText("80–82,5 kg");
  await expect(result).toHaveAttribute(
    "title",
    /Calcolato sul massimale Panca di 100 kg/,
  );
  await button("Torna alla cartella").click();
  const other = await request(
    page,
    "saveProgram",
    newProgram("Altro", null, client),
  );
  await button("Esercizi").click();
  await page.getByLabel("Cerca esercizio", { exact: true }).fill(name);
  await button("Modifica esercizio " + name).click();
  const reference = page.getByRole("combobox", {
    name: "Massimale di riferimento",
    exact: true,
  });
  await expect(reference).toHaveText("Panca");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await reference.click();
  await pick("Solo massimale specifico");
  await button("Salva").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await openClient(page, "Cliente varianti");
  await button("Varianti").click();
  await expect(result).toHaveText("80–82,5 kg");
  await button("Torna alla cartella").click();
  await button("Azioni Varianti").click();
  await button("Aggiorna dati di calcolo").click();
  await button("Aggiorna programma").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button("Varianti").click();
  await expect(result).toHaveText("80–82,5 kg");
  await cell(page, "Classificazione").click();
  await pick("Nessuna classificazione");
  await expect(result).toHaveText("1RM mancante");
  await button("Torna alla cartella").click();
  const restored = await page.evaluate(async () => {
    const req = (window as any).ocRequest;
    const preview = await req("inspectBackup", await req("export"));
    return req("restore", preview.token);
  });
  expect(restored.calculator.maximumReferences).toEqual({
    "fedb:Sumo_Deadlift": deadlift.id,
  });
  expect(
    restored.programs.find((p: { id: string }) => p.id === other.id)
      .calculation,
  ).toEqual(other.calculation);
});

test("nuovo esercizio con 1RM configurato, salvataggio atomico e riapertura offline", async ({
  page,
  context,
}) => {
  await bridge(page);
  await start(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const reference = page.getByRole("combobox", {
    name: "Massimale di riferimento",
    exact: true,
  });
  const name = "Paused bench test";
  const before = await request(page, "snapshot");
  await button("Esercizi").click();
  await button("Aggiungi esercizio").click();
  await page.getByLabel("Nome esercizio").fill(name);
  await expect(reference).toHaveText("Solo massimale specifico");
  await reference.click();
  await page.getByRole("option", { name: "Panca", exact: true }).click();
  await button("Salva").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = await request(page, "snapshot");
  const exercise = after.exercises.find(
    (e: { name: string }) => e.name === name,
  );
  expect(after.calculator.maximumReferences[exercise.id]).toBe(
    clientLifts[1].id,
  );
  await expect(
    request(page, "saveExercise", {
      ...exercise,
      name: "Rollback",
      maximumReference: exercise.id,
    }),
  ).rejects.toThrow(/Massimale di riferimento/);
  await request(page, "saveCalculator", before.calculator);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await button("Esercizi").click();
  await page.getByLabel("Cerca esercizio", { exact: true }).fill(name);
  await button("Modifica esercizio " + name).click();
  await expect(reference).toHaveText("Panca");
});

test.describe("Guida intensità", () => {
  test.use({ hasTouch: true });
  test("guida intensità con lampadina: hover, tastiera e tocco su mobile", async ({
    page,
  }) => {
    await start(page);
    await page
      .getByRole("button", { name: "Crea programma", exact: true })
      .click();
    await page.getByLabel("Nome", { exact: true }).fill("Guida intensità");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await startProgramDay(page);
    const help = page.getByRole("button", {
      name: "Formati intensità, riga 1",
    });
    const tooltip = page.getByRole("tooltip");
    await cell(page, "Intensità").fill("@8");
    await help.hover();
    await expect(tooltip).not.toContainText("e1rm");
    await expect(tooltip).toContainText("Impostazioni → Intensità");
    await page.mouse.move(0, 0, { steps: 10 });
    await expect(tooltip).toBeHidden();
    await help.focus();
    await expect(tooltip).toBeVisible();
    await help.press("ArrowDown");
    await expect(tooltip).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await cell(page, "Intensità").focus();
    await help.tap();
    await expect(tooltip).toBeVisible();
    const bounds = await page
      .locator(".intensity-help-tooltip")
      .first()
      .boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await cell(page, "Intensità").tap();
    await expect(tooltip).toBeHidden();
    await expect(cell(page, "Intensità")).toHaveValue("@8");
  });
});

test("onda rossa sulla cella intera per formato non riconosciuto, testo salvabile", async ({
  page,
}) => {
  await start(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Validazione formato");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  const input = cell(page, "Intensità");
  const td = page.locator("td").filter({ has: input });
  const bulb = td.getByRole("button", { name: "Formati intensità, riga 1" });
  await input.fill("@otto");
  await expect(td).toHaveAttribute("data-format-invalid", "true");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(bulb).toHaveCSS("color", "rgb(180, 35, 50)");
  expect(
    await td.evaluate((el) => {
      const ring = getComputedStyle(el, "::after");
      return {
        animation: ring.animationName,
        inset: [ring.top, ring.right, ring.bottom, ring.left],
        pointerEvents: ring.pointerEvents,
      };
    }),
  ).toEqual({
    animation: "intensity-cell-error-wave",
    inset: ["0px", "0px", "0px", "0px"],
    pointerEvents: "none",
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await td.evaluate((el) => getComputedStyle(el, "::after").animationName),
  ).toBe("none");
  await bulb.click();
  await expect(page.getByRole("tooltip")).toContainText(
    "Formato non riconosciuto",
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Validazione formato", exact: true })
    .click();
  await expect(input).toHaveValue("@otto");
  await expect(td).toHaveAttribute("data-format-invalid", "true");
  await input.fill("100kg");
  await expect(td).not.toHaveAttribute("data-format-invalid");
  await expect(td.locator(".intensity-result")).toHaveText("100 kg");
  await expect(bulb).not.toHaveCSS("color", "rgb(180, 35, 50)");
  await input.fill("77%");
  await expect(td.locator(".intensity-result")).toHaveText("Collega esercizio");
  await expect(td).not.toHaveAttribute("data-format-invalid");
  await input.fill("");
  await expect(input).not.toHaveAttribute("aria-invalid");
});

test("validazione usa le regole personalizzate e distingue gli errori di calcolo", async ({
  page,
}) => {
  await bridge(page);
  await start(page);
  const data = await request(page, "snapshot");
  const custom = (id: string, load: string) => ({
    id,
    name: id,
    pattern: id,
    load,
    low: "",
    high: "",
    cap: "",
    example: id,
  });
  await request(page, "saveCalculator", {
    ...data.calculator,
    rules: [
      custom("leggero", "42.5"),
      custom("tabella", "100 * pct(reps, 8)"),
      custom("formula", "min("),
      ...data.calculator.rules,
    ],
  });
  await page.reload();
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Regole personalizzate");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  const input = cell(page, "Intensità");
  const td = page.locator("td").filter({ has: input });
  for (const [value, message] of [
    ["leggero", "42,5 kg"],
    ["formula", "Calcolo non disponibile"],
  ]) {
    await input.fill(value);
    await expect(td.locator(".intensity-result")).toHaveText(message);
    await expect(td).not.toHaveAttribute("data-format-invalid");
  }
  await cell(page, "Reps").fill("15");
  await input.fill("tabella");
  await expect(td.locator(".intensity-result")).toHaveText(
    "Calcolo non disponibile",
  );
  await expect(td.locator(".intensity-result")).toHaveAttribute(
    "title",
    /Combinazione fuori tabella/,
  );
  await expect(td).not.toHaveAttribute("data-format-invalid");
  await input.fill("sconosciuto");
  await expect(td).toHaveAttribute("data-format-invalid", "true");
});

for (const width of [1487, 390]) {
  test(`ring su celle multilinea, incolla, cronologia e selezione a ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1058 });
    await start(page);
    await page
      .getByRole("button", { name: "Crea programma", exact: true })
      .click();
    await page.getByLabel("Nome", { exact: true }).fill("Celle da validare");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await startProgramDay(page);
    await cell(page, "Esercizio").evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData(
        "text/plain",
        "Squat\t4\t8\t@otto\tControllo\nPanca\t3\t6\t@sette\tPausa",
      );
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect(page.locator('td[data-format-invalid="true"]')).toHaveCount(2);
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(page.locator('td[data-format-invalid="true"]')).toHaveCount(0);
    await page
      .getByRole("button", { name: "Ripristina modifica", exact: true })
      .click();
    await expect(page.locator('td[data-format-invalid="true"]')).toHaveCount(2);
    await cell(page, "Intensità").fill("@otto\npausa");
    await cell(page, "Note", 2).fill("Una nota\nsu due righe");
    const first = page.locator("td").filter({ has: cell(page, "Intensità") });
    const second = page
      .locator("td")
      .filter({ has: cell(page, "Intensità", 2) });
    await expect(first).toHaveAttribute("data-format-invalid", "true");
    await cell(page, "Intensità").click();
    await expect(first).toHaveAttribute("data-selected", "true");
    await cell(page, "Intensità").press("Shift+ArrowDown");
    await expect(second).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("Escape");
    for (const td of [first, second]) {
      const size = await td.evaluate((el) => {
        const ring = getComputedStyle(el, "::after");
        return {
          cell: el.getBoundingClientRect().height,
          ring: parseFloat(ring.height),
        };
      });
      expect(size.cell).toBeGreaterThanOrEqual(66);
      expect(Math.abs(size.cell - size.ring)).toBeLessThanOrEqual(2);
    }
    await cell(page, "Intensità", 2).scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`ring-${width}.png`) });
    const height = (await second.boundingBox())!.height;
    await cell(page, "Intensità", 2).fill("100kg");
    await expect(second.locator(".intensity-result")).toHaveText("100 kg");
    await expect(second).not.toHaveAttribute("data-format-invalid");
    expect((await second.boundingBox())!.height).toBe(height);
    if (width === 1487) {
      const rows = page.locator("tbody tr[data-program-row]");
      const originalId = await rows.first().getAttribute("data-program-row");
      const handle = rows.first().locator(".row-drag-handle");
      const start = (await handle.boundingBox())!;
      await page.mouse.move(start.x + 20, start.y + 20);
      await page.mouse.down();
      await page.mouse.move(start.x + 30, start.y + 30, { steps: 4 });
      await expect(rows.first()).toHaveAttribute("data-dragging", "true");
      const target = (await rows.nth(1).boundingBox())!;
      await page.mouse.move(target.x + 80, target.y + target.height * 0.8, {
        steps: 8,
      });
      await page.mouse.move(target.x + 80, target.y + target.height * 0.8);
      await page.mouse.up();
      await expect(rows.nth(1)).toHaveAttribute(
        "data-program-row",
        originalId!,
      );
      await expect(
        rows.nth(1).locator('td[data-format-invalid="true"]'),
      ).toHaveCount(1);
    }
  });
}

test("peso a destra senza pulsante di calcolo, dati mancanti e intervalli accessibili", async ({
  page,
}, testInfo) => {
  await bridge(page);
  await start(page);
  const data = await request(page, "snapshot");
  const exercise = data.exercises[0];
  const other = data.exercises.find(
    (e: { id: string; classification_id: string | null }) =>
      e.id !== exercise.id &&
      e.classification_id === exercise.classification_id,
  );
  await request(page, "saveClient", {
    id: "inline-load-client",
    name: "Cliente carichi",
    email: "",
    archived: false,
    maxima: [
      { exercise_id: exercise.id, kg: 100, date: "2026-10-20", step: 2.5 },
    ],
  });
  await page.reload();
  await openClient(page, "Cliente carichi");
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Carichi nella cella");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  const input = cell(page, "Intensità");
  const td = page.locator("td").filter({ has: input });
  const result = td.locator(".intensity-result");
  await expect(result).toHaveText("");
  await expect(result).toBeHidden();
  await expect(result.locator("svg")).toHaveCount(0);
  await expect(
    td.getByRole("button", { name: /Dettaglio intensità|Calcolo intensità/ }),
  ).toHaveCount(0);
  await expect(td).not.toContainText("Configura calcolo");
  await input.fill("100kg");
  await expect(result).toHaveText("100 kg");
  await input.fill("80–90kg");
  await expect(result).toHaveText("80–90 kg");
  await input.fill("77%");

  await expect(result).toHaveText("Collega esercizio");
  await cell(page, "Esercizio").fill(other.name);
  await page.getByRole("option", { name: other.name, exact: true }).click();
  await expect(result).toHaveText("1RM mancante");
  await cell(page, "Esercizio").fill(exercise.name);
  await page.getByRole("option", { name: exercise.name, exact: true }).click();
  await cell(page, "Reps").fill("8");
  await input.fill("@8");
  await expect(result).toHaveText("72,5–75 kg");
  await expect(result).toHaveAttribute(
    "aria-label",
    /Carico suggerito: 72,5–75 kg/,
  );
  await expect(result.locator(".intensity-weight")).toHaveCSS(
    "font-size",
    "13px",
  );
  await expect(result.locator(".intensity-weight")).toHaveCSS(
    "font-weight",
    "600",
  );
  await expect(result.locator(".intensity-weight")).toHaveCSS(
    "font-family",
    /monospace/,
  );
  await expect(
    page.getByRole("columnheader", { name: "Intensità", exact: true }),
  ).toHaveCSS("width", "260px");
  const before = (await result.boundingBox())!;
  const prescription = (await input.boundingBox())!;
  const bulb = (await td.locator(".intensity-help-trigger").boundingBox())!;
  expect(before.x).toBeGreaterThanOrEqual(prescription.x + prescription.width);
  expect(before.x + before.width).toBeLessThanOrEqual(bulb.x);
  expect(Math.abs(before.y - prescription.y)).toBeLessThanOrEqual(2);
  await result.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await input.focus();
  await input.press("Tab");
  await expect(cell(page, "Note")).toBeFocused();
  await expect(result).toHaveJSProperty("tabIndex", -1);
  await page.screenshot({
    path: testInfo.outputPath("inline-load-desktop.png"),
  });
  await input.fill("@8 80–90kg");
  await expect(result).toHaveText("72,5–75 kg");
  await expect(result).toHaveAttribute("aria-label", /Stima fuori intervallo/);
  await expect(td).not.toHaveAttribute("data-format-invalid");
  await expect(result).toHaveAttribute("title", /Stima fuori intervallo/);
  await input.fill("@8 cap 73kg");
  await expect(result).toHaveText("72,5–72,5 kg");
  // Hold the next worker response to prove that the previous load disappears.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/intensity.worker-*.js", async (route) => {
    await gate;
    await route.continue();
  });
  await input.fill("@8");
  await expect(result).toHaveAttribute("aria-busy", "true");
  await expect(result).toHaveText("");
  release();
  await expect(result).toHaveText("72,5–75 kg");
  await page.unroute("**/assets/intensity.worker-*.js");
  await page.setViewportSize({ width: 390, height: 844 });
  await input.scrollIntoViewIfNeeded();
  const mobileInput = (await input.boundingBox())!;
  const mobileResult = (await result.boundingBox())!;
  expect(mobileResult.x).toBeGreaterThanOrEqual(
    mobileInput.x + mobileInput.width,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("inline-load-mobile.png"),
  });
  await input.fill("@otto\nnota molto lunga ".repeat(12));
  await expect(td).toHaveAttribute("data-format-invalid", "true");
  await expect(result).toHaveText("");
  await expect(td).not.toContainText("Testo libero");
  await expect(input).toHaveValue("@otto\nnota molto lunga ".repeat(12));
  await expect(result).toBeHidden();
  await input.fill("");
  await expect(result).toHaveText("");
  await expect(td).not.toHaveAttribute("data-format-invalid");
});

test("clienti, massimali, anteprima 1RM, snapshot e riapertura offline", async ({
  page,
  context,
}) => {
  await bridge(page);
  await start(page);
  await page
    .getByRole("button", { name: "Tutti i clienti", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Aggiungi cliente", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Cliente di prova");
  await page.getByLabel("Email (facoltativa)").fill("fixture@example.com");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page
        .getByRole("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    )
    .toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 1487, height: 1058 });
  await page
    .getByRole("button", { name: "Salva cliente", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openClient(page, "Cliente di prova");
  await page.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await page
    .getByRole("button", { name: "Nuova rilevazione", exact: true })
    .click();
  await page.getByLabel("Massimale (kg)").fill("100");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page.getByRole("button", { name: "Conferma e salva" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: "Programmi", exact: true }).click();

  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Calcolo prova");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await cell(page, "Esercizio").fill("Barbell Full");
  await page
    .getByRole("option", { name: "Barbell Full Squat", exact: true })
    .click();
  await cell(page, "Sets").fill("1");
  await cell(page, "Reps").fill("5");
  await cell(page, "Intensità").fill("@8");
  await expect(page.locator(".intensity-result").first()).toHaveText(
    "80–82,5 kg",
  );
  await page
    .getByRole("button", { name: "Aggiungi riga", exact: true })
    .click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("combobox", {
      name: "Classificazione, riga 2",
      exact: true,
    }),
  ).toBeFocused();
  await cell(page, "Esercizio", 2).fill("Barbell Full");
  await page
    .getByRole("option", { name: "Barbell Full Squat", exact: true })
    .click();
  await cell(page, "Sets", 2).fill("4");
  await cell(page, "Reps", 2).fill("8");
  await cell(page, "Intensità", 2).fill("77%");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 1487, height: 1058 });
  await expect(
    page.getByLabel("Top set sorgente", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Dettaglio intensità/ }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  const data = await request(page, "snapshot");
  const p = data.programs[0];
  const session = p.weeks[0].sessions[0];
  expect(session.rows[1].calculation?.top_set).toBeUndefined();
  expect(p.calculation.maxima[0].kg).toBe(100);
  const measurement = data.clients.find((c: any) => c.id === p.client_id)
    .history[0];
  const rmPreview = await request(page, "prepareClientRm", {
    clientId: p.client_id,
    exerciseId: measurement.exercise_id,
    step: measurement.step,
    upserts: [{ editing: true, measurement: { ...measurement, kg: 200 } }],
    deleteIds: [],
  });
  await request(page, "confirmClientRm", { token: rmPreview.token });
  await page.reload();
  await openClient(page, "Cliente di prova");
  await page
    .getByRole("button", { name: "Calcolo prova", exact: true })
    .click();
  await expect(page.locator(".intensity-result").first()).toHaveText(
    "80–82,5 kg",
  );
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Azioni Calcolo prova", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Aggiorna dati di calcolo", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Aggiorna programma", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Calcolo prova", exact: true })
    .click();
  await expect(page.locator(".intensity-result").first()).toHaveText(
    "157,5–167,5 kg",
  );
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await context.setOffline(true);
  await page.reload();
  await openClient(page, "Cliente di prova");
  await page
    .getByRole("button", { name: "Calcolo prova", exact: true })
    .click();
  await expect(page.locator(".intensity-result").first()).toHaveText(
    "157,5–167,5 kg",
  );
});

test("regex interrompibile, regole salvabili e impostazioni accessibili su mobile", async ({
  page,
}) => {
  await bridge(page);
  await start(page);
  const data = await request(page, "snapshot");
  const config = {
    ...data.calculator,
    rules: [
      {
        id: "slow",
        name: "Regex di prova",
        pattern: "(a+)+$",
        load: "100",
        low: "",
        high: "",
        cap: "",
        example: "a".repeat(120) + "!",
      },
    ],
  };
  await request(page, "saveCalculator", config);
  await page.reload();
  await openClient(page);
  await page.getByRole("button", { name: "Impostazioni", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Intensità", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("heading", { name: "Regole intensità", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Intensità", exact: true })
    .fill("a".repeat(120) + "!");
  await page
    .getByRole("button", { name: "Prova calcolo", exact: true })
    .click();
  await expect(page.getByText(/Tempo di calcolo superato/)).toBeVisible();
  await page.getByText("1. Regex di prova", { exact: false }).click();
  await page.getByLabel("Regex (gruppi nominati)").fill("(?<kg>\\d+)kg");
  await page.getByLabel("Formula carico", { exact: true }).fill("kg");
  await page
    .getByRole("textbox", { name: "Intensità", exact: true })
    .fill("95kg");
  await page
    .getByRole("button", { name: "Prova calcolo", exact: true })
    .click();
  await expect(
    page.getByText("Regex di prova · 95 kg", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Salva regole e tabella", exact: true })
    .click();
  await expect(page.getByText(/Regole salvate/)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
});

test("migrazione v4 con rollback, clienti e regole nel backup v14", async ({
  page,
}) => {
  const fixture = ["001", "002", "003", "004"]
    .map((n) => readFileSync(`src/migrations/${n}.sql`, "utf8"))
    .join("\n");
  let injected = false;
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    if (!injected) {
      injected = true;
      const match = body.match(/([\w$]+)=new [\w$]+\.OpfsSAHPoolDb\([\w$]+\)/)!;
      expect(match).toBeTruthy();
      body = body.replace(
        match[0],
        `${match[0]},((db)=>{db.exec({sql:${JSON.stringify(fixture)}});const exec=db.exec.bind(db);db.exec=(o,...a)=>{const result=exec(o,...a);if(o.sql?.startsWith('CREATE TABLE clients'))throw new Error('fixture migration fault');return result;};})(${match[1]})`,
      );
    }
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Impossibile aprire");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Clienti", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clienti", exact: true }).click();
  await page
    .getByRole("button", { name: "Aggiungi cliente", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Backup cliente");
  await page
    .getByRole("button", { name: "Salva cliente", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Esporta backup", exact: true })
    .click();
  const file = (await (await download).path())!;
  execFileSync("python3", [
    "-c",
    "import sqlite3,sys,json\ndb=sqlite3.connect(sys.argv[1]);assert db.execute('pragma user_version').fetchone()[0]==14\nassert json.loads(db.execute('select data from clients').fetchone()[0])['name']=='Backup cliente'\nassert not db.execute('pragma foreign_key_check').fetchall()",
    file,
  ]);
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(file);
  await expect(
    page.getByText("Backup verificato", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ripristina backup", exact: true })
    .click();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();
  await page.getByRole("button", { name: "Clienti", exact: true }).click();
  await expect(page.getByText("Backup cliente", { exact: true })).toBeVisible();
});

test("associa un 1RM mancante, registra Pullups e Stacco e conserva il profilo dopo annulla", async ({
  page,
}, info) => {
  await bridge(page);
  await start(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Crea programma").click();
  await page.getByLabel("Nome", { exact: true }).fill("Riferimenti");
  await button("Salva").click();
  await startProgramDay(page);
  await cell(page, "Esercizio").fill("Sumo Deadlift");
  await page
    .getByRole("option", { name: "Sumo Deadlift", exact: true })
    .click();
  await cell(page, "Sets").fill("3");
  await cell(page, "Reps").fill("5");
  await cell(page, "Intensità").fill("80%");
  const result = page.locator(".intensity-result").first();
  await expect(result).toHaveText("1RM mancante");
  const link = button("Associa massimale, riga 1");
  const dialog = page.getByRole("dialog");
  await link.click();
  await expect(dialog).toHaveCount(1);
  await button("Registra nuovo massimale").click();
  await expect(dialog.getByLabel("Esercizio", { exact: true })).toHaveText(
    "Sumo Deadlift",
  );
  await dialog.getByLabel("Esercizio", { exact: true }).click();
  await page.getByPlaceholder("Cerca esercizio…").fill("pull ups");
  await page.getByRole("option", { name: "Pullups", exact: true }).click();
  await dialog.getByLabel("Massimale 1RM (kg)").fill("40");
  await button("Salva e associa").click();
  await expect(result).toHaveText("32,5 kg");
  await expect(link).toHaveAttribute("title", /Pullups · 40 kg · Manuale/);
  await button("Annulla modifica").click();
  await expect(result).toHaveText("1RM mancante");
  const afterUndo = await request(page, "snapshot");
  expect(afterUndo.clients[0].maxima[0].kg).toBe(40);
  await button("Ripristina modifica").click();
  await expect(result).toHaveText("32,5 kg");
  await link.click();
  await button("Registra nuovo massimale").click();
  await dialog.getByLabel("Esercizio", { exact: true }).click();
  await page.getByPlaceholder("Cerca esercizio…").fill("Stacco");
  await page.getByRole("option", { name: "Stacco", exact: true }).click();
  await dialog.getByLabel("Massimale 1RM (kg)").fill("200");
  await button("Salva e associa").click();
  await expect(dialog.getByText("Prima", { exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(1);
  await dialog.screenshot({ path: info.outputPath("prima-dopo.png") });
  await button("Annulla").click();
  await expect(dialog.getByLabel("Massimale 1RM (kg)")).toHaveValue("200");
  await button("Salva e associa").click();
  await button("Conferma e associa").click();
  await expect(result).toHaveText("160 kg");
  await expect(page.locator(".program-reference-maxima")).toContainText(
    "200 kg",
  );
  await link.click();
  await dialog.screenshot({ path: info.outputPath("associazione.png") });
  expect(
    (await new AxeBuilder({ page }).include(".maximum-dialog").analyze())
      .violations,
  ).toEqual([]);
  await button("Ripristina automatico").click();
  await button("Applica").click();
  await expect(link).toHaveAttribute("title", /Stacco · 200 kg · Automatico/);
  await link.click();
  await dialog.getByLabel("Altro esercizio", { exact: true }).click();
  await page.getByRole("option", { name: /Pullups/ }).click();
  await expect(dialog.locator(".maximum-preview")).toContainText("32,5 kg");
  await button("Applica").click();
  await expect(result).toHaveText("32,5 kg");
  await button("Torna alla cartella").click();
  await page.reload();
  await openClient(page);
  await button("Riferimenti").click();
  await expect(result).toHaveText("32,5 kg");
  await link.click();
  await dialog.getByRole("button", { name: /^Stacco/ }).click();
  await expect(dialog.locator(".maximum-preview")).toContainText("160 kg");
  await button("Annulla").click();
  await expect(result).toHaveText("32,5 kg");
  const backup = await request(
    page,
    "inspectBackup",
    await request(page, "export"),
  );
  const restored = await request(page, "restore", backup.token);
  expect(restored.clients[0].history).toHaveLength(1);
  expect(
    restored.programs[0].weeks[0].sessions[0].rows[0].calculation.maximum_id,
  ).toBe("fedb:Pullups");
});
