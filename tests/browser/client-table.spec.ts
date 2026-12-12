import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { newProgram } from "../../src/programs";
import { clientLifts } from "../../src/client-history";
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
const request = (page: Page, action: string, input?: unknown): Promise<any> =>
  page.evaluate(([a, i]) => (window as any).ocRequest(a, i), [action, input]);
async function start(page: Page, count = 3) {
  await bridge(page);
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Aggiungi cliente", exact: true }),
  ).toBeVisible();
  for (let i = 0; i < count; i++)
    await request(page, "saveClient", {
      id: `table-${i}`,
      name:
        i === 0
          ? "Anna"
          : i === 1
            ? "Bruno"
            : `Cliente ${String(i).padStart(2, "0")}`,
      email: `cliente${i}@example.com`,
      archived: i === count - 1 && count > 2,
      maxima: [],
      history: [],
    });
  await page.reload();
  await expect(
    page.getByRole("table", { name: "Lista clienti" }),
  ).toBeVisible();
}
async function addRm(
  page: Page,
  date: string,
  kg: number,
  reps = 1,
  lift = 0,
  clientId = "table-0",
) {
  const preview = await request(page, "prepareClientRm", {
    clientId,
    exerciseId: clientLifts[lift].id,
    step: 2.5,
    upserts: [
      {
        editing: false,
        measurement: {
          id: `${clientId}-${date}-${reps}-${lift}`,
          exercise_id: clientLifts[lift].id,
          reps,
          kg,
          date,
          step: 2.5,
        },
      },
    ],
    deleteIds: [],
  });
  await request(page, "confirmClientRm", { token: preview.token });
}
async function select(page: Page, name: string, value: string) {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: value, exact: true }).click();
}
const row = (page: Page, name: string) =>
  page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name, exact: true }) });

test("Mercato: reali, variazioni, grafici, confronto da tastiera, ricerca, focus e stato", async ({
  page,
}) => {
  await start(page);
  await addRm(page, "2026-03-01", 120);
  await addRm(page, "2026-01-01", 150);
  await addRm(page, "2026-02-01", 125);
  await addRm(page, "2026-04-01", 140, 8);
  await addRm(page, "2026-01-01", 70, 1, 1);
  await addRm(page, "2026-01-01", 80, 8, 0, "table-1");
  await request(page, "saveBodyMeasurement", {
    clientId: "table-0",
    editing: false,
    measurement: { id: "body", date: "2026-02-03", values: { neck: 35 } },
  });
  await page.reload();
  const anna = row(page, "Anna");
  await expect(anna).toContainText("120 kg");
  await expect(anna).toContainText("↘ −5 kg");
  await expect(anna).toContainText("01/04/2026");
  await expect(anna).toContainText("03/02/2026");
  await expect(anna.locator(".client-market-chart .sr-only li")).toHaveCount(3);
  await expect(anna.locator(".recharts-line-curve")).toHaveCount(1);
  await expect(
    anna.locator(".recharts-line-dots circle, .recharts-active-dot circle"),
  ).toHaveCount(0);
  await expect(anna.locator(".recharts-line-curve")).not.toHaveAttribute(
    "stroke-dasharray",
  );
  await expect(
    row(page, "Bruno").locator(".client-market-chart .sr-only li"),
  ).toHaveCount(0);
  await anna.getByRole("button", { name: "Dettagli Squat: 120 kg" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Confronto Squat")).toContainText(
    "125 kg · 01/02/2026",
  );
  await page.keyboard.press("Escape");
  await expect(
    anna.getByRole("button", { name: "Dettagli Squat: 120 kg" }),
  ).toBeFocused();
  await select(page, "Alzata del grafico", "Panca");
  await expect(anna.locator(".client-market-chart .sr-only li")).toHaveCount(1);
  await expect(
    anna.getByText("Una rilevazione", { exact: true }),
  ).toBeVisible();
  await expect(anna.locator(".recharts-line-dots circle")).toHaveCount(0);
  await page.getByLabel("Cerca cliente").fill("ANNA");
  await page.getByRole("button", { name: "Ordina per Squat" }).click();
  await page.getByRole("button", { name: "Anna", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Dashboard", exact: true }),
  ).toHaveAttribute("data-state", "active");
  await page.getByRole("button", { name: "Tutti i clienti" }).click();
  await expect(
    page.getByRole("button", { name: "Anna", exact: true }),
  ).toBeFocused();
  await expect(page.getByLabel("Cerca cliente")).toHaveValue("ANNA");
  await expect(
    page.getByRole("combobox", { name: "Alzata del grafico" }),
  ).toHaveText("Panca");
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await page.getByRole("button", { name: "Clienti", exact: true }).click();
  await expect(page.getByLabel("Cerca cliente")).toHaveValue("ANNA");
  await page.getByLabel("Cerca cliente").fill("nonesiste");
  await expect(
    page.getByText(
      "Nessun cliente corrisponde alla ricerca con i filtri selezionati.",
    ),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Cerca cliente")).toHaveValue("");
  await expect(
    page.getByRole("combobox", { name: "Alzata del grafico" }),
  ).toHaveText("Squat");
});

test("Mercato: modifica, errore conserva bozza, archiviazione e riattivazione preservano dati; offline", async ({
  page,
  context,
}) => {
  await start(page, 2);
  await addRm(page, "2026-01-01", 100);
  await request(page, "saveBodyMeasurement", {
    clientId: "table-0",
    editing: false,
    measurement: { id: "body", date: "2026-02-03", values: { neck: 35 } },
  });
  await page.reload();
  const before = (await request(page, "snapshot")).clients.find(
    (c: any) => c.id === "table-0",
  );
  await page.getByRole("button", { name: "Azioni Anna" }).click();
  await page.getByRole("menuitem", { name: "Modifica cliente" }).click();
  await page.getByLabel("Nome", { exact: true }).fill("   ");
  await page.getByRole("button", { name: "Salva cliente" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("   ");
  await page.getByLabel("Nome", { exact: true }).fill("Anna aggiornata");
  await page.getByRole("button", { name: "Salva cliente" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Azioni Anna aggiornata" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Azioni Anna aggiornata" }).click();
  await page.getByRole("menuitem", { name: "Archivia cliente" }).click();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Anna aggiornata", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Azioni Anna aggiornata" }).click();
  await page.getByRole("menuitem", { name: "Archivia cliente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Archivia cliente", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Anna aggiornata", exact: true }),
  ).toHaveCount(0);
  await select(page, "Stato clienti", "Archiviati");
  await expect(row(page, "Anna aggiornata")).toContainText("100 kg");
  await page.getByRole("button", { name: "Azioni Anna aggiornata" }).click();
  await page.getByRole("menuitem", { name: "Riattiva cliente" }).click();
  await expect(page.getByText("Nessun cliente archiviato.")).toBeVisible();
  const after = (await request(page, "snapshot")).clients.find(
    (c: any) => c.id === "table-0",
  );
  expect({ ...after, name: before.name }).toEqual(before);
  await expect(
    page.getByText("Pronto anche offline", { exact: true }),
  ).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(row(page, "Anna aggiornata")).toContainText("100 kg");
  await expect(row(page, "Anna aggiornata")).toContainText("03/02/2026");
});

test("Mercato: paginazione, scroll e focus al ritorno", async ({ page }) => {
  await start(page, 57);
  await expect(page.locator(".client-market-footer > p")).toHaveText(
    "1–50 di 56",
  );
  await select(page, "Righe per pagina", "25");
  await page
    .getByRole("button", { name: "Pagina successiva", exact: true })
    .click();
  await expect(page.locator(".client-market-footer > p")).toHaveText(
    "26–50 di 56",
  );
  await page
    .getByRole("button", { name: "Cliente 40", exact: true })
    .scrollIntoViewIfNeeded();
  const top = await page.evaluate(() => scrollY);
  await page.getByRole("button", { name: "Cliente 40", exact: true }).click();
  await page.getByRole("button", { name: "Tutti i clienti" }).click();
  await expect(
    page.getByRole("button", { name: "Cliente 40", exact: true }),
  ).toBeFocused();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(top, 0);
  await expect(page.locator(".client-market-footer > p")).toHaveText(
    "26–50 di 56",
  );
  await page.getByLabel("Cerca cliente").fill("cliente0@example.com");
  await expect(page.locator(".client-market-footer > p")).toHaveText(
    "1–1 di 1",
  );
});

for (const width of [320, 390, 1487])
  test(`Mercato: tastiera, Axe e colonne fisse a ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await start(page, 2);
    await addRm(page, "2026-01-01", 100);
    await addRm(page, "2026-03-01", 102.5);
    await page.reload();
    await expect(
      row(page, "Anna").locator(".client-market-chart .sr-only li"),
    ).toHaveCount(2);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const cells = row(page, "Anna").getByRole("cell");
    const first = await cells.first().boundingBox(),
      last = await cells.last().boundingBox();
    await page.locator(".client-market-scroll").evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    expect((await cells.first().boundingBox())!.x).toBeCloseTo(first!.x, 0);
    expect((await cells.last().boundingBox())!.x).toBeCloseTo(last!.x, 0);
    expect(first!.x + first!.width).toBeLessThanOrEqual(last!.x);
    await page.getByRole("button", { name: "Azioni Anna" }).focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("menuitem", { name: "Modifica cliente" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Azioni Anna" }),
    ).toBeFocused();
    await page.screenshot({
      path: info.outputPath(`client-market-${width}.png`),
      fullPage: true,
    });
  });

test("Mercato: modifica ed eliminazione in dashboard aggiornano subito valori e grafico", async ({
  page,
}) => {
  await start(page, 2);
  await addRm(page, "2026-01-01", 100);
  await addRm(page, "2026-02-01", 105);
  await page.reload();
  await page.getByRole("button", { name: "Anna", exact: true }).click();
  await page.getByRole("button", { name: "Apri dettaglio Squat" }).click();
  await page
    .getByRole("button", {
      name: "Modifica Squat 1RM del 01/02/2026",
      exact: true,
    })
    .click();
  await page.getByLabel("Massimale (kg)").fill("110");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page
    .getByRole("button", { name: "Conferma e salva", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Tutti i clienti" }).click();
  await expect(row(page, "Anna")).toContainText("110 kg");
  await expect(row(page, "Anna")).toContainText("+10 kg");
  await page.getByRole("button", { name: "Anna", exact: true }).click();
  await page.getByRole("button", { name: "Apri dettaglio Squat" }).click();
  await page
    .getByRole("button", {
      name: "Elimina Squat 1RM del 01/02/2026",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Conferma eliminazione", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Tutti i clienti" }).click();
  await expect(row(page, "Anna")).toContainText("100 kg");
  await expect(row(page, "Anna").locator(".client-delta")).toHaveCount(0);
  await expect(
    row(page, "Anna").locator(".client-market-chart .sr-only li"),
  ).toHaveCount(1);
  await expect(
    row(page, "Bruno").locator(".client-market-chart .sr-only li"),
  ).toHaveCount(0);
});

test("Mercato: archiviazione dal modulo richiede conferma e conserva la bozza annullando", async ({
  page,
}) => {
  await start(page, 2);
  const before = await request(page, "snapshot");
  await page.getByRole("button", { name: "Azioni Anna" }).click();
  await page.getByRole("menuitem", { name: "Modifica cliente" }).click();
  await page.getByLabel("Nome", { exact: true }).fill("Anna archiviata");
  await page.getByRole("checkbox", { name: "Archiviato", exact: true }).check();
  await page.getByRole("button", { name: "Salva cliente" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Archivia Anna archiviata?" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Torna alla modifica" }),
  ).toBeFocused();
  expect(await request(page, "snapshot")).toEqual(before);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue(
    "Anna archiviata",
  );
  await expect(
    page.getByRole("checkbox", { name: "Archiviato", exact: true }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Salva cliente" }).click();
  await page
    .getByRole("button", { name: "Archivia e salva", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await select(page, "Stato clienti", "Archiviati");
  await expect(
    page.getByRole("button", { name: "Anna archiviata", exact: true }),
  ).toBeVisible();
  await expect(row(page, "Anna archiviata")).toContainText("Archiviato");
});

for (const width of [320, 390, 1487]) {
  test(`Profilo: identità, tab, tastiera e Axe a ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await start(page, 2);
    const snapshot = await request(page, "snapshot");
    const name = "Anna Maria " + "Lunghissimo".repeat(6);
    const email = "indirizzo".repeat(10) + "@example.com";
    await request(page, "saveClient", { ...snapshot.clients[0], name, email });
    await page.reload();
    await page.getByRole("button", { name, exact: true }).click();
    const header = page.locator(".client-profile-header");
    await expect(header.getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(header.locator(".client-profile-avatar")).toHaveText("AL");
    await expect(header.locator(".client-profile-avatar")).toHaveCSS(
      "width",
      width > 640 ? "64px" : "48px",
    );
    await expect(header.locator(".client-profile-email")).toHaveText(email);
    await expect(header.getByText("Attivo", { exact: true })).toBeVisible();
    for (const tab of ["Dashboard", "Programmi", "Misurazioni"]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      await expect(
        header.getByRole("button", { name: "Tutti i clienti" }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({
        path: info.outputPath(`profilo-${tab}-${width}.png`),
        fullPage: true,
      });
    }
    const edit = header.getByRole("button", { name: "Modifica profilo" });
    await edit.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveAccessibleName(
      "Profilo cliente",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(edit).toBeFocused();
    await page
      .getByRole("button", { name: "Nuova rilevazione", exact: true })
      .click();
    for (const action of [
      "Tutti i clienti",
      "Modifica profilo",
      "Azioni cliente",
    ])
      await expect(
        header.getByRole("button", { name: action, includeHidden: true }),
      ).toBeDisabled();
    await page.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await header.getByRole("button", { name: "Tutti i clienti" }).click();
    await expect(page.getByRole("button", { name, exact: true })).toBeFocused();
  });
}

test("Profilo: modifica e archiviazione, errori, conservazione dati e offline", async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    const original = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: any) {
      if ((window as any).failProfileSave && message.action === "saveClient") {
        (window as any).failProfileSave = false;
        queueMicrotask(() =>
          this.dispatchEvent(
            new MessageEvent("message", {
              data: {
                id: message.id,
                error: {
                  code: "TEST",
                  message: "Errore di salvataggio simulato",
                },
              },
            }),
          ),
        );
        return;
      }
      return original.call(this, message);
    };
  });
  await start(page, 2);
  await addRm(page, "2026-01-01", 100);
  await request(page, "saveBodyMeasurement", {
    clientId: "table-0",
    editing: false,
    measurement: {
      id: "profile-body",
      date: "2026-01-01",
      values: { neck: 35 },
    },
  });
  await request(
    page,
    "saveProgram",
    newProgram("Programma conservato", null, "table-0"),
  );
  await page.reload();
  const before = await request(page, "snapshot");
  const original = before.clients.find((c: any) => c.id === "table-0");
  await page.getByRole("button", { name: "Anna", exact: true }).click();
  const header = page.locator(".client-profile-header");
  await expect(header.locator(".client-profile-avatar")).toHaveText("A");
  await header.getByRole("button", { name: "Modifica profilo" }).click();
  await page.getByLabel("Nome", { exact: true }).fill("Anna Bianchi");
  await page.getByLabel("Email (facoltativa)").fill("");
  await page.evaluate(() => {
    (window as any).failProfileSave = true;
  });
  await page.getByRole("button", { name: "Salva cliente" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Errore di salvataggio simulato",
  );
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue(
    "Anna Bianchi",
  );
  expect(await request(page, "snapshot")).toEqual(before);
  await page.getByRole("button", { name: "Salva cliente" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    header.getByRole("button", { name: "Modifica profilo" }),
  ).toBeFocused();
  await expect(header.locator(".client-profile-avatar")).toHaveText("AB");
  await expect(header.locator(".client-profile-email")).toHaveCount(0);
  await expect(header).not.toContainText("Record, rilevazioni e programmi");
  const menu = header.getByRole("button", { name: "Azioni cliente" });
  async function action(label: string) {
    await menu.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: label }).click();
  }
  await action("Archivia cliente");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(menu).toBeFocused();
  await action("Archivia cliente");
  await page.evaluate(() => {
    (window as any).failProfileSave = true;
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Archivia cliente" })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Errore di salvataggio simulato",
  );
  expect(
    (await request(page, "snapshot")).clients.find(
      (c: any) => c.id === "table-0",
    ).archived,
  ).toBe(false);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Archivia cliente" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(menu).toBeFocused();
  await expect(header.getByText("Archiviato", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    (window as any).failProfileSave = true;
  });
  await action("Riattiva cliente");
  await expect(page.getByRole("alert")).toContainText(
    "Errore di salvataggio simulato",
  );
  await expect(header.getByText("Archiviato", { exact: true })).toBeVisible();
  await action("Riattiva cliente");
  await expect(header.getByText("Attivo", { exact: true })).toBeVisible();
  const after = await request(page, "snapshot");
  expect({
    ...after.clients.find((c: any) => c.id === "table-0"),
    name: original.name,
    email: original.email,
  }).toEqual(original);
  expect(after.clients.find((c: any) => c.id === "table-1")).toEqual(
    before.clients.find((c: any) => c.id === "table-1"),
  );
  expect(after.programs).toEqual(before.programs);
  await action("Archivia cliente");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Archivia cliente" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await header.getByRole("button", { name: "Tutti i clienti" }).click();
  await expect(page.getByLabel("Cerca cliente")).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Anna Bianchi", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Pronto anche offline", { exact: true }),
  ).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await select(page, "Stato clienti", "Archiviati");
  await page.getByRole("button", { name: "Anna Bianchi", exact: true }).click();
  await expect(header.getByText("Archiviato", { exact: true })).toBeVisible();
  await expect(header.locator(".client-profile-avatar")).toHaveText("AB");
});

test("Profilo: ritorno dai tab e dettagli, ricerca, ordinamento, alzata e pagina rimossi dal filtro", async ({
  page,
}) => {
  await start(page, 27);
  await addRm(page, "2026-01-01", 100);
  await request(page, "saveBodyMeasurement", {
    clientId: "table-0",
    editing: false,
    measurement: {
      id: "return-body",
      date: "2026-01-01",
      values: { neck: 35 },
    },
  });
  await page.reload();
  await page.getByLabel("Cerca cliente").fill("cliente0@example.com");
  await select(page, "Alzata del grafico", "Panca");
  await page.getByRole("button", { name: "Ordina per Squat" }).click();
  for (const tab of ["Dashboard", "Programmi", "Misurazioni"]) {
    await page.getByRole("button", { name: "Anna", exact: true }).click();
    await page.getByRole("tab", { name: tab, exact: true }).click();
    if (tab === "Dashboard")
      await page.getByRole("button", { name: "Apri dettaglio Squat" }).click();
    if (tab === "Misurazioni")
      await page.getByRole("button", { name: "Apri dettaglio Collo" }).click();
    await page.getByRole("button", { name: "Tutti i clienti" }).click();
    await expect(
      page.getByRole("button", { name: "Anna", exact: true }),
    ).toBeFocused();
    await expect(page.getByLabel("Cerca cliente")).toHaveValue(
      "cliente0@example.com",
    );
    await expect(
      page.getByRole("combobox", { name: "Alzata del grafico", exact: true }),
    ).toContainText("Panca");
    await expect(
      page.getByRole("columnheader", { name: "Ordina per Squat" }),
    ).toHaveAttribute("aria-sort", "ascending");
  }
  await page.getByLabel("Cerca cliente").fill("");
  await page.getByRole("button", { name: "Ordina per Cliente" }).click();
  await select(page, "Righe per pagina", "25");
  await page
    .getByRole("button", { name: "Pagina successiva", exact: true })
    .click();
  await expect(page.locator(".client-market-footer > p")).toHaveText(
    "26–26 di 26",
  );
  await page.getByRole("button", { name: "Cliente 25", exact: true }).click();
  await page
    .getByRole("button", { name: "Azioni cliente", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Archivia cliente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Archivia cliente" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Tutti i clienti" }).click();
  await expect(page.getByLabel("Cerca cliente")).toBeFocused();
  await expect(page.locator(".client-market-footer > p")).toHaveText(
    "1–25 di 25",
  );
});
