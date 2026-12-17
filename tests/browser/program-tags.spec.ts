import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { openClient, startProgramDay } from "../client-navigation";
import { defaultCalculator, programFingerprint } from "../../src/intensity";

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
            const current = id--;
            const listener = ({ data }: MessageEvent) => {
              if (data.id !== current) return;
              this.removeEventListener("message", listener);
              data.error
                ? reject(new Error(data.error.message))
                : resolve(data.data);
            };
            this.addEventListener("message", listener);
            this.postMessage({ id: current, action, input });
          });
      }
    };
  });
}
const request = (page: Page, action: string, input?: unknown): Promise<any> =>
  page.evaluate(
    ([a, i]) =>
      (window as any).ocRequest(
        a,
        a === "inspectBackup" ? new Uint8Array(Object.values(i as object)) : i,
      ),
    [action, input],
  );
const cell = (page: Page, row = 1) =>
  page.getByLabel(`Classificazione, riga ${row}`, { exact: true });
const indicator = (page: Page, row = 1) =>
  cell(page, row).locator(".classification-indicator");
async function saved(page: Page) {
  await expect(page.getByRole("status")).toHaveText("Salvato sul dispositivo");
}
async function start(page: Page) {
  await bridge(page);
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Indicatori");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
}
async function chooseClass(page: Page, name: string, row = 1) {
  if ((await cell(page, row).getAttribute("aria-expanded")) !== "true")
    await cell(page, row).click();
  await page.getByRole("option", { name, exact: true }).click();
  await expect(page.locator('[data-slot="select-content"]')).toHaveCount(0);
}
async function chooseTag(page: Page, name: string, row = 1) {
  await cell(page, row).click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(1);
  await page.getByRole("menuitemradio", { name, exact: false }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}
async function settings(page: Page) {
  await page.getByRole("button", { name: "Impostazioni", exact: true }).click();
  await page
    .getByRole("tab", { name: "Classificazioni e tag", exact: true })
    .click();
}
async function reopen(page: Page) {
  await openClient(page);
  await page.getByRole("button", { name: "Indicatori", exact: true }).click();
}
for (const width of [1487, 390])
  test(`indicatori numerati, menu, cronologia e Axe ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await start(page);
    await cell(page).click({ button: "right" });
    await expect(
      page.getByRole("menuitemradio", { name: /primary/ }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await chooseClass(page, "Squat");
    await chooseTag(page, "primary");
    await expect(indicator(page)).toHaveText("1");
    await expect(indicator(page)).toHaveAttribute(
      "aria-label",
      "Primary Squat",
    );
    const color = await indicator(page).evaluate(
      (el) => getComputedStyle(el).color,
    );
    const before = (await request(page, "snapshot")).programs[0];
    await page
      .getByRole("button", { name: "Aggiungi riga", exact: true })
      .click();
    await chooseClass(page, "Squat", 2);
    await chooseTag(page, "secondary", 2);
    await expect(indicator(page, 2)).toHaveText("2");
    expect(
      await indicator(page, 2).evaluate((el) => getComputedStyle(el).color),
    ).toBe(color);
    await chooseClass(page, "Panca", 2);
    await expect(indicator(page, 2)).toHaveText("2");
    expect(
      await indicator(page, 2).evaluate((el) => getComputedStyle(el).color),
    ).not.toBe(color);
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(cell(page, 2)).toContainText("Squat");
    await cell(page).focus();
    await cell(page).press("Shift+F10");
    await expect(page.getByRole("menu", { name: "Tag Squat" })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(cell(page)).toBeFocused();
    await chooseTag(page, "Nessuno");
    await expect(indicator(page)).toHaveCount(0);
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(indicator(page)).toHaveText("1");
    await saved(page);
    const snapshot = await request(page, "snapshot");
    const p = structuredClone(snapshot.programs[0]);
    const plain = structuredClone(p);
    plain.weeks[0].sessions[0].rows.forEach((r: any) => {
      delete r.role_tag;
      delete r.classification_color;
      delete r.classification_group_name;
    });
    expect(programFingerprint(p)).toBe(programFingerprint(plain));
    expect(before.client_id).toBe(p.client_id);
    await page.screenshot({
      path: `output/playwright/program-tags-${width}.png`,
      fullPage: true,
    });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.reload();
    await reopen(page);
    await expect(indicator(page)).toHaveText("1");
    await expect(indicator(page, 2)).toHaveText("2");
    await page.context().setOffline(true);
    await page.reload();
    await reopen(page);
    await expect(indicator(page)).toHaveText("1");
    await chooseClass(page, "Nessuna classificazione");
    await expect(indicator(page)).toHaveCount(0);
    await saved(page);
  });

test("impostazioni: gruppi, colori, tag, duplicati e snapshot storici", async ({
  page,
}) => {
  await start(page);
  await chooseClass(page, "Squat");
  await chooseTag(page, "primary");
  await saved(page);
  const original = (await request(page, "snapshot")).programs[0];
  await settings(page);
  await page
    .getByRole("button", { name: "Modifica tag primary", exact: true })
    .click();
  await page.getByLabel("Numero tag", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Salva tag", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("già assegnato");
  await expect(page.getByLabel("Numero tag", { exact: true })).toHaveValue("2");
  await page.getByLabel("Numero tag", { exact: true }).fill("7");
  await page.getByLabel("Nome tag").fill("main");
  await page.getByRole("button", { name: "Salva tag", exact: true }).click();
  await page
    .getByRole("button", { name: "Aggiungi gruppo", exact: true })
    .click();
  await page.getByLabel("Nome gruppo").fill("Tecnica");
  await page.getByRole("button", { name: "Salva gruppo", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Modifica classificazione Squat",
      exact: true,
    })
    .click();
  await page.getByLabel("Nome classificazione").fill("Squat tecnico");
  await page
    .getByLabel("Colore classificazione", { exact: true })
    .fill("#ffffff");
  await page
    .getByRole("button", { name: "Salva classificazione", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("contrasto");
  await page
    .getByLabel("Colore classificazione", { exact: true })
    .fill("#7C3AED");
  await page.getByLabel("Gruppo classificazione", { exact: true }).click();
  await page.getByRole("option", { name: "Tecnica", exact: true }).click();
  await page
    .getByRole("button", { name: "Salva classificazione", exact: true })
    .click();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const modified = await request(page, "snapshot");
  expect(modified.programs[0]).toEqual(original);
  await reopen(page);
  await expect(cell(page)).toContainText("Squat");
  await expect(indicator(page)).toHaveText("1");
  await chooseTag(page, "main");
  await expect(indicator(page)).toHaveText("7");
  await saved(page);
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(indicator(page)).toHaveText("1");
  await saved(page);
  await page.locator(".sheet-table tbody tr").last().hover();
  await page
    .getByRole("button", { name: "Aggiungi riga", exact: true })
    .click();
  await chooseClass(page, "Squat tecnico", 2);
  await chooseTag(page, "main", 2);
  await saved(page);
  await expect(indicator(page, 2)).toHaveText("7");
  await expect(indicator(page, 2)).toHaveCSS("color", "rgb(124, 58, 237)");
  await settings(page);
  await page
    .getByRole("button", { name: "Disattiva Tecnica", exact: true })
    .click();
  await reopen(page);
  await cell(page, 2).click();
  await expect(
    page.getByRole("option", {
      name: "Squat tecnico (disattivata)",
      exact: true,
    }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await page
    .getByLabel("Note, riga 1", { exact: true })
    .fill("Storico conservato");
  await saved(page);
  await chooseClass(page, "Nessuna classificazione", 2);
  await saved(page);
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(indicator(page, 2)).toHaveText("7");
  await saved(page);
  const snapshot = await request(page, "snapshot");
  const duplicate = structuredClone(snapshot.programs[0]);
  duplicate.id = "copied";
  duplicate.name = "Copia";
  duplicate.weeks.forEach((w: any) => {
    w.id += "-copy";
    w.sessions.forEach((s: any) => {
      s.id += "-copy";
      s.rows.forEach((r: any) => {
        r.id += "-copy";
      });
    });
  });
  await request(page, "saveProgram", duplicate);
  const bytes = await request(page, "export");
  const preview = await request(page, "inspectBackup", bytes);
  expect(preview.version).toBe(14);
  const beforeRestore = await request(page, "snapshot");
  await request(page, "restore", preview.token);
  expect(await request(page, "snapshot")).toEqual(beforeRestore);
});

test("pressione prolungata sulla classificazione apre solo i tag", async ({
  browser,
}) => {
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await start(page);
  await chooseClass(page, "Squat");
  await cell(page).scrollIntoViewIfNeeded();
  const client = await context.newCDPSession(page);
  const box = (await cell(page).boundingBox())!;
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: box.x + 15, y: box.y + box.height / 2 }],
  });
  await expect(page.getByRole("menu", { name: "Tag Squat" })).toBeVisible();
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(page.getByRole("menu", { name: "Tag Squat" })).toBeVisible();
  await page
    .getByRole("menuitemradio", { name: /primary/ })
    .tap({ timeout: 10000 });
  await expect(indicator(page)).toHaveText("1");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await context.close();
});

async function routeDb(page: Page, code: () => string) {
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch(),
      body = await response.text();
    const match = body.match(/([\w$]+)=new ([\w$]+)\.OpfsSAHPoolDb\([\w$]+\)/)!;
    await route.fulfill({
      response,
      body: body.replace(
        match[0],
        `${match[0]},((db,pool)=>{${code()}})(${match[1]},${match[2]})`,
      ),
    });
  });
}
for (const fault of [false, true])
  test(`migrazione v10→v11 e ripristino${fault ? " con rollback" : ""}`, async ({
    page,
  }) => {
    await bridge(page);
    const quote = (value: unknown) =>
      `'${JSON.stringify(value).replaceAll("'", "''")}'`;
    const fixture =
      Array.from({ length: 10 }, (_, i) =>
        readFileSync(
          `src/migrations/${String(i + 1).padStart(3, "0")}.sql`,
          "utf8",
        ),
      ).join("\n") +
      `INSERT INTO clients VALUES('c',${quote({ id: "c", name: "Cliente", email: "", archived: false, maxima: [], history: [], rmCalculations: {} })}); INSERT INTO calculator_settings VALUES(1,${quote(defaultCalculator())}); INSERT INTO classifications VALUES('squat','Squat','compound',1); INSERT INTO programs VALUES('p','Legacy',NULL,'2026-10-21T00:00:00.000Z','c',NULL,NULL); INSERT INTO program_weeks VALUES('w','p','Settimana 1',0); INSERT INTO program_sessions VALUES('s','w','Sessione',0,NULL); INSERT INTO program_rows VALUES('r','s',0,NULL,'Squat libero','squat','Squat storico','compound',3,5,'80%','Conservare',NULL);`;
    let injected = false;
    await routeDb(page, () => {
      if (injected)
        return fault
          ? `if(db.selectValue('PRAGMA user_version')!==10)throw new Error('rollback failed');`
          : "";
      injected = true;
      return (
        `db.exec({sql:${JSON.stringify(fixture)}});` +
        (fault
          ? `const run=db.exec.bind(db);db.exec=function(...args){const result=run(...args);if(String(typeof args[0]==='string'?args[0]:args[0]?.sql).includes('PRAGMA user_version=11'))throw new Error('fault');return result;};`
          : "")
      );
    });
    await page.goto("/");
    if (fault) {
      await expect(page.getByRole("alert")).toBeVisible();
      await page.reload();
    }
    await expect(
      page.getByRole("heading", { name: "Clienti", exact: true }),
    ).toBeVisible();
    const s = await request(page, "snapshot");
    const row = s.programs[0].weeks[0].sessions[0].rows[0];
    expect(row).toMatchObject({
      id: "r",
      classification_name: "Squat storico",
      classification_group_name: "Multiarticolari",
      classification_color: "#475569",
      intensity: "80%",
      notes: "Conservare",
    });
    expect(row.role_tag).toBeUndefined();
    expect(s.programTags.map((t: any) => t.number)).toEqual([1, 2, 3]);
    const previous = await request(page, "exportPrevious");
    const preview = await request(page, "inspectBackup", previous);
    expect(preview.version).toBe(10);
    expect(await request(page, "snapshot")).toEqual(s);
    await request(page, "restore", preview.token);
    expect(await request(page, "snapshot")).toEqual(s);
  });

test("worker: validazione, isolamento e salvataggio atomico dei tag", async ({
  page,
}) => {
  await bridge(page);
  await routeDb(
    page,
    () =>
      `let fired=false;const run=db.exec.bind(db);db.exec=function(...args){const sql=String(typeof args[0]==='string'?args[0]:args[0]?.sql);const result=run(...args);if(!fired&&sql.startsWith('UPDATE program_rows SET classification_color=')&&args[0].bind[2]){fired=true;throw new Error('write fault');}return result;};`,
  );
  await page.goto("/");
  await openClient(page);
  const s = await request(page, "snapshot");
  const p = {
    id: "p",
    name: "Atomic",
    folder_id: null,
    client_id: s.clients[0].id,
    updated_at: new Date().toISOString(),
    weeks: [
      {
        id: "w",
        name: "Week",
        sessions: [
          {
            id: "s",
            name: "Session",
            rows: [
              {
                id: "r",
                exercise_id: null,
                exercise_name: "",
                classification_id: "classification:squat",
                classification_name: "Squat",
                classification_group: "compound",
                classification_color: "#1D4ED8",
                classification_group_name: "Multiarticolari",
                sets: 3,
                reps: 5,
                intensity: "80%",
                notes: "",
              },
            ],
          },
        ],
      },
    ],
  };
  await request(page, "saveProgram", p);
  const before = await request(page, "snapshot");
  const next = structuredClone(before.programs[0]);
  next.weeks[0].sessions[0].rows[0].role_tag = {
    id: "program-tag:primary",
    name: "primary",
    number: 1,
  };
  await expect(request(page, "saveProgram", next)).rejects.toThrow(
    "Operazione non riuscita",
  );
  expect(await request(page, "snapshot")).toEqual(before);
  await request(page, "saveProgram", next);
  const after = await request(page, "snapshot");
  next.weeks[0].sessions[0].rows[0].role_tag.number = 0;
  await expect(request(page, "saveProgram", next)).rejects.toThrow();
  expect(await request(page, "snapshot")).toEqual(after);
  await expect(
    request(page, "saveProgramTag", {
      id: "new",
      name: "duplicate",
      number: 1,
      active: true,
    }),
  ).rejects.toThrow("già assegnato");
  await expect(
    request(page, "saveClassification", {
      id: "bad",
      name: "Bad",
      group: "missing",
      active: true,
      color: "#000000",
    }),
  ).rejects.toThrow("gruppo");
});

test("errore di autosalvataggio: indicatore in bozza, retry e isolamento clienti", async ({
  page,
}) => {
  await routeDb(
    page,
    () =>
      `let fired=false;const run=db.exec.bind(db);db.exec=function(...args){const sql=String(typeof args[0]==='string'?args[0]:args[0]?.sql);const result=run(...args);if(!fired&&sql.startsWith('UPDATE program_rows SET classification_color=')&&args[0].bind[2]){fired=true;throw new Error('write fault');}return result;};`,
  );
  await start(page);
  await chooseClass(page, "Squat");
  await saved(page);
  const before = await request(page, "snapshot");
  await chooseTag(page, "primary");
  await expect(page.getByRole("alert")).toContainText(
    "Operazione non riuscita",
  );
  await expect(indicator(page)).toHaveText("1");
  expect((await request(page, "snapshot")).programs).toEqual(before.programs);
  await page
    .getByRole("button", { name: "Riprova salvataggio", exact: true })
    .click();
  await saved(page);
  const first = (await request(page, "snapshot")).programs[0];
  await request(page, "saveClient", {
    ...before.clients[0],
    id: "second-client",
    name: "Secondo cliente",
  });
  const other = structuredClone(first);
  other.id = "second-program";
  other.client_id = "second-client";
  other.weeks.forEach((w: any) => {
    w.id += "-2";
    w.sessions.forEach((s: any) => {
      s.id += "-2";
      s.rows.forEach((r: any) => {
        r.id += "-2";
      });
    });
  });
  const savedOther = await request(page, "saveProgram", other);
  await chooseTag(page, "secondary");
  await saved(page);
  const after = await request(page, "snapshot");
  expect(after.programs.find((p: any) => p.id === savedOther.id)).toEqual(
    savedOther,
  );
  expect(
    after.programs.find((p: any) => p.id === first.id).weeks[0].sessions[0]
      .rows[0].role_tag.number,
  ).toBe(2);
});

test("impostazioni mobile: focus, anteprima, numeri e accessibilità", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await settings(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page
    .getByRole("button", {
      name: "Modifica classificazione Squat",
      exact: true,
    })
    .click();
  await expect(page.getByLabel("Nome classificazione")).toBeFocused();
  await expect(
    page
      .getByLabel("Anteprima indicatore")
      .locator(".classification-indicator"),
  ).toHaveText("1");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "output/playwright/program-tags-settings-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await page.getByRole("button", { name: "Aggiungi tag", exact: true }).click();
  await page.getByLabel("Nome tag").fill("warmup");
  await page.getByLabel("Numero tag", { exact: true }).fill("4");
  await page.getByRole("button", { name: "Salva tag", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Modifica tag warmup", exact: true }),
  ).toBeVisible();
});
