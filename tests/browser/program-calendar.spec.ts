import { legacyRecords, restoreWithLegacyData } from "./legacy-backup";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { openClient } from "../client-navigation";
import { defaultCalculator } from "../../src/intensity";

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
async function create(page: Page) {
  await page.clock.setFixedTime(new Date("2026-10-21T12:00:00Z"));
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Calendario");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByLabel("Titolo programma")).toBeVisible();
}
async function openCalendarProgram(page: Page) {
  await page
    .getByRole("region", { name: "Cartelle e programmi" })
    .getByRole("button", { name: "Calendario", exact: true })
    .click();
}
async function saved(page: Page) {
  await expect(page.getByRole("status")).toContainText(
    "Salvato sul dispositivo",
  );
}
async function action(page: Page, name: string, choice: string) {
  await page
    .getByRole("button", { name: `Azioni sessione ${name}`, exact: true })
    .click();
  await page.getByRole("button", { name: choice, exact: true }).click();
}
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
for (const width of [1487, 390])
  test(`sette giorni, griglie, scambio, copia, eliminazione e Axe ${width}`, async ({
    page,
  }, info) => {
    await bridge(page);
    await page.setViewportSize({ width, height: 1058 });
    await create(page);
    const days = page.locator(".program-day-button");
    await expect(days).toHaveCount(7);
    await expect(days.first()).toHaveText("Lunedì – 19/10/2026");
    await expect(days.last()).toHaveText("Domenica – 25/10/2026");
    await expect(page.locator(".program-session")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Aggiungi sessione", exact: true }),
    ).toHaveCount(0);
    expect(
      await days.first().evaluate((el) => getComputedStyle(el).borderTopStyle),
    ).toBe("dashed");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`calendar-empty-${width}.png`),
      fullPage: true,
    });
    await days.first().focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByLabel("Esercizio, riga 1", { exact: true }),
    ).toBeFocused();
    await page
      .getByLabel("Esercizio, riga 1", { exact: true })
      .fill("Squat libero");
    await page
      .getByLabel("Note, riga 1", { exact: true })
      .fill("Mantieni contenuto");
    await page.locator('.program-day-button[data-day="1"]').click();
    await saved(page);
    const before = (await request(page, "snapshot")).programs[0];
    const firstId = before.weeks[0].sessions[0].id;
    await action(page, "Sessione 1", "Duplica sessione");
    await page.getByLabel("Giorno di destinazione").selectOption("3");
    await expect(page.getByRole("dialog")).toHaveCSS("opacity", "1");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Duplica", exact: true })
      .click();
    await expect(page.locator(".program-session")).toHaveCount(3);
    await action(page, "Sessione 1", "Sposta giorno");
    await page.getByLabel("Giorno di destinazione").selectOption("1");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Sposta", exact: true })
      .click();
    await saved(page);
    const swapped = (await request(page, "snapshot")).programs[0];
    expect(swapped.weeks[0].sessions.map((s: any) => s.day_index)).toEqual([
      0, 1, 3,
    ]);
    expect(swapped.weeks[0].sessions[1].id).toBe(firstId);
    expect(swapped.weeks[0].sessions[1].rows[0].notes).toBe(
      "Mantieni contenuto",
    );
    await action(page, "Sessione 2", "Elimina sessione");
    await page.keyboard.press("Escape");
    await expect(
      page.locator(".program-session").first().locator("[data-session-title]"),
    ).toBeFocused();
    await expect(page.locator(".program-session")).toHaveCount(3);
    await action(page, "Sessione 2", "Elimina sessione");
    await page
      .getByRole("button", { name: "Conferma eliminazione", exact: true })
      .click();
    await expect(
      page.locator('.program-day-button[data-day="0"]'),
    ).toBeFocused();
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(page.locator('.program-day-button[data-day="0"]')).toHaveCount(
      0,
    );
    await page
      .getByRole("button", { name: "Ripristina modifica", exact: true })
      .click();
    while (await days.count()) await days.first().click();
    await expect(page.locator(".program-session")).toHaveCount(7);
    await page
      .locator(".program-session")
      .first()
      .getByRole("button", { name: /^Azioni sessione / })
      .click();
    await expect(
      page.getByRole("button", { name: "Duplica sessione", exact: true }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`calendar-filled-${width}.png`),
      fullPage: true,
    });
  });

test("date persistenti, settimane in ordine, offline, snapshot e validazione worker", async ({
  page,
  context,
}) => {
  await bridge(page);
  await create(page);
  await page.locator('[data-day="2"]').click();
  await page.getByLabel("Esercizio, riga 1", { exact: true }).fill("Stacco");
  await saved(page);
  const original = (await request(page, "snapshot")).programs[0];
  for (const bad of ["2026-02-30", "2026-10-20"]) {
    expect(
      await request(page, "saveProgram", { ...original, start_date: bad }).then(
        () => "accepted",
        (e) => e.message,
      ),
    ).not.toBe("accepted");
  }
  const duplicate = structuredClone(original);
  duplicate.weeks[0].sessions.push({
    ...duplicate.weeks[0].sessions[0],
    id: "extra",
    rows: [],
  });
  expect(
    await request(page, "saveProgram", duplicate).then(
      () => "accepted",
      (e) => e.message,
    ),
  ).not.toBe("accepted");
  await page
    .getByRole("tab", { name: "Settimana 1", exact: true })
    .press("Shift+F10");
  await page
    .getByRole("menuitem", { name: "Duplica settimana", exact: true })
    .click();
  await expect(
    page.getByText("Mercoledì – 28/10/2026", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Aggiungi settimana", exact: true })
    .click();
  await expect(page.locator(".program-day-button")).toHaveCount(7);
  await expect(page.locator(".program-day-button").first()).toHaveText(
    "Lunedì – 02/11/2026",
  );
  await page
    .getByRole("tab", { name: "Settimana 3", exact: true })
    .press("Shift+F10");
  await page
    .getByRole("menuitem", { name: "Sposta settimana a sinistra", exact: true })
    .click();
  await expect(page.locator(".program-day-button").first()).toHaveText(
    "Lunedì – 26/10/2026",
  );
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await page.clock.setFixedTime(new Date("2026-11-08T12:00:00Z"));
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await openClient(page);
  await openCalendarProgram(page);
  await expect(
    page.getByText("Mercoledì – 21/10/2026", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Esercizio, riga 1", { exact: true }),
  ).toHaveValue("Stacco");
  const exported = await request(page, "export");
  const preview = await request(page, "inspectBackup", exported);
  expect(preview.version).toBe(14);
  await request(page, "restore", preview.token);
  expect((await request(page, "snapshot")).programs[0]).toEqual(
    await request(page, "getProgram", {
      id: original.id,
      clientId: original.client_id,
    }),
  );
});

for (const fault of [false, true])
  test(`v9→v10 conserva programmi e copia precedente${fault ? ", rollback" : ""}`, async ({
    page,
  }) => {
    const quote = (value: unknown) =>
      `'${JSON.stringify(value).replaceAll("'", "''")}'`;
    const fixture =
      ["001", "002", "003", "004", "005", "006", "007", "008", "009"]
        .map((n) => readFileSync(`src/migrations/${n}.sql`, "utf8"))
        .join("\n") +
      `INSERT INTO clients VALUES('c',${quote({ id: "c", name: "Cliente", email: "", archived: false, maxima: [], history: [], rmCalculations: {} })}); INSERT INTO calculator_settings VALUES(1,${quote(defaultCalculator())}); INSERT INTO programs VALUES('p','Legacy',NULL,'2026-10-21T00:00:00.000Z','c',NULL); INSERT INTO program_weeks VALUES('w','p','Settimana 1',0); INSERT INTO program_sessions VALUES('s','w','Vecchia sessione',0);`;
    await bridge(page);
    let injected = false;
    await routeDb(page, () => {
      if (injected)
        return fault
          ? `if(db.selectValue('PRAGMA user_version')!==9)throw new Error('rollback failed');`
          : "";
      injected = true;
      return (
        `db.exec({sql:${JSON.stringify(fixture)}});` +
        (fault
          ? `const run=db.exec.bind(db); db.exec=function(...args){const result=run(...args); if(String(typeof args[0]==='string'?args[0]:args[0]?.sql).includes('PRAGMA user_version=10'))throw new Error('fault');return result;};`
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
    expect(s.programs[0].start_date).toBeUndefined();
    expect(s.programs[0].weeks[0].sessions[0].name).toBe("Vecchia sessione");
    const old = await request(page, "exportPrevious");
    const preview = await request(page, "inspectBackup", old);
    expect(preview.version).toBe(9);
    expect(await request(page, "snapshot")).toEqual(s);
    await request(page, "restore", preview.token);
    expect(await request(page, "snapshot")).toEqual(s);
  });

for (const fault of ["none", "copy", "transaction"])
  test(`pulizia programmi separata, copia recuperabile, conservazione e rollback ${fault}`, async ({
    page,
  }) => {
    await bridge(page);
    if (fault !== "none")
      await routeDb(page, () =>
        fault === "copy"
          ? `let armed = false, fired = false;
             // Arm before the worker queues the operation, not in a later listener.
             const dispatch = self.onmessage;
             self.onmessage = function(event) {
               if (event.data.action === "clearPrograms") armed = true;
               return dispatch.call(this, event);
             };
             const run = pool.importDb.bind(pool);
             pool.importDb = async function(name, ...args) {
               if (armed && !fired && name === "/previous.sqlite3") {
                 fired = true;
                 throw new Error("copy fault");
               }
               return run(name, ...args);
             };`
          : `let fired=false;const run=db.exec.bind(db);db.exec=function(...args){const sql=String(typeof args[0]==='string'?args[0]:args[0]?.sql);if(!fired&&sql==='DELETE FROM google_exports; DELETE FROM program_rows; DELETE FROM program_sessions; DELETE FROM program_weeks; DELETE FROM programs;'){fired=true;run(...args);throw new Error('fault');}return run(...args);};`,
      );
    await create(page);
    await page.locator('.program-day-button[data-day="0"]').click();
    await page
      .getByLabel("Esercizio, riga 1", { exact: true })
      .fill("Squat da recuperare");
    await page
      .getByLabel("Note, riga 1", { exact: true })
      .fill("Contenuto nel backup");
    await saved(page);
    let s = await request(page, "snapshot");
    const rm = await request(page, "prepareClientRm", {
      clientId: s.clients[0].id,
      exerciseId: "fedb:Barbell_Full_Squat",
      step: 2.5,
      upserts: [
        {
          editing: false,
          measurement: {
            id: "keep-rm",
            exercise_id: "fedb:Barbell_Full_Squat",
            reps: 1,
            kg: 210,
            date: "2026-10-21",
            step: 2.5,
          },
        },
      ],
      deleteIds: [],
    });
    await request(page, "confirmClientRm", { token: rm.token });
    await request(page, "saveFolder", {
      id: "keep-folder",
      name: "Conservata",
      parent_id: null,
      client_id: s.clients[0].id,
      updated_at: new Date().toISOString(),
    });
    const old = s.programs[0];
    const item = {
      id: "export-test",
      programId: old.id,
      accountId: "account",
      email: "test@example.com",
      folderId: "folder",
      createdAt: new Date().toISOString(),
      fileId: "file",
      stage: "complete",
      mode: "link",
      recipient: "",
      program: null,
      sets: {},
    };
    await restoreWithLegacyData(page, { item });
    s = await request(page, "snapshot");
    const bytes = await request(page, "export");
    if (fault !== "none") {
      await expect(request(page, "clearPrograms")).rejects.toThrow();
      expect(await request(page, "snapshot")).toEqual(s);
      expect((await legacyRecords(page)).exports).toEqual([item]);
    }
    const cleared = await request(page, "clearPrograms");
    expect(cleared.programs).toEqual([]);
    expect((await legacyRecords(page)).exports).toEqual([]);
    expect({ ...cleared, programs: s.programs }).toEqual(s);
    const preview = await request(
      page,
      "inspectBackup",
      await request(page, "exportPrevious"),
    );
    expect(preview.programs).toBe(1);
    await page.reload();
    expect((await request(page, "snapshot")).programs).toEqual([]);
    const restore = await request(page, "inspectBackup", bytes);
    await request(page, "restore", restore.token);
    expect((await legacyRecords(page)).exports).toEqual([item]);
    await page.reload();
    expect(await request(page, "snapshot")).toEqual(s);
  });

for (const width of [1487, 390])
  test(`selezione tabella sessione, celle indipendenti, eliminazione e cronologia ${width}`, async ({
    page,
  }) => {
    await bridge(page);
    await page.setViewportSize({ width, height: 1058 });
    await create(page);
    await page.locator('[data-day="1"]').click();
    const session = page.locator(".program-session");
    const input = session.getByLabel("Esercizio, riga 1", { exact: true });
    await input.fill("Squat da conservare");
    await session.locator(".session-calendar-date").click();
    await expect(session).toHaveAttribute("data-session-selected", "true");
    await expect(session).toBeFocused();
    await expect(session.locator('td[data-selected="true"]')).toHaveCount(0);
    await input.click();
    await expect(session).not.toHaveAttribute("data-session-selected");
    await input.press("End");
    await input.press("Backspace");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(session).toHaveCount(1);
    await input.fill("Squat da conservare");
    await session
      .getByRole("button", {
        name: "Seleziona sessione Sessione 2",
        exact: true,
      })
      .click();
    await page.keyboard.press("Escape");
    await expect(session).not.toHaveAttribute("data-session-selected");
    await session
      .getByRole("button", {
        name: "Seleziona sessione Sessione 2",
        exact: true,
      })
      .click();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(session).toHaveAttribute("data-session-slot", "2");
    await expect(session).toHaveAttribute("data-session-selected", "true");
    await page.keyboard.press("Backspace");
    await expect(page.getByRole("dialog")).toContainText(
      "Eliminare Sessione 2?",
    );
    await page
      .getByRole("button", { name: "Conferma eliminazione", exact: true })
      .click();
    await expect(session).toHaveCount(0);
    await expect(page.locator('[data-day="2"]')).toBeFocused();
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await expect(input).toHaveValue("Squat da conservare");
    await page
      .getByRole("button", { name: "Ripristina modifica", exact: true })
      .click();
    await expect(session).toHaveCount(0);
    await page
      .getByRole("button", { name: "Annulla modifica", exact: true })
      .click();
    await saved(page);
    const program = (await request(page, "snapshot")).programs[0];
    expect(program.weeks[0].sessions[0].day_index).toBe(2);
    expect(program.weeks[0].sessions[0].rows[0].exercise_name).toBe(
      "Squat da conservare",
    );
    await session
      .getByRole("button", {
        name: "Seleziona sessione Sessione 2",
        exact: true,
      })
      .click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`oc-session-selected-${width}.png`),
    });
    await page
      .locator(".program-reference-maxima")
      .click({ position: { x: 10, y: 10 } });
    await expect(session).not.toHaveAttribute("data-session-selected");
  });

test("trascina tabella sessione 2 sul quarto giorno, giorno libero, annulla e riapri offline", async ({
  page,
  context,
}) => {
  await bridge(page);
  await create(page);
  for (const day of [1, 3]) {
    await page.locator(`[data-day="${day}"]`).click();
    await page
      .locator(`[data-session-slot="${day}"]`)
      .getByLabel("Esercizio, riga 1", { exact: true })
      .fill(`Contenuto ${day}`);
  }
  await saved(page);
  const before = (await request(page, "snapshot")).programs[0];
  const [second, fourth] = before.weeks[0].sessions;
  const session = page.locator(`[data-calendar-session="${second.id}"]`);
  const target = page.locator(`[data-calendar-session="${fourth.id}"]`);
  await session
    .locator(".session-select-handle")
    .dragTo(page.locator(".program-reference-maxima"));
  await expect(session).toHaveAttribute("data-session-slot", "1");
  await expect(session).not.toHaveAttribute("data-session-dragging");
  await session
    .locator(".session-select-handle")
    .dragTo(target.locator(".session-heading"));
  await expect(session).toHaveAttribute("data-session-slot", "3");
  await expect(target).toHaveAttribute("data-session-slot", "1");
  await expect(session).toHaveAttribute("data-session-selected", "true");
  await session
    .locator(".session-select-handle")
    .dragTo(page.locator('[data-day="4"]'));
  await expect(session).toHaveAttribute("data-session-slot", "4");
  await expect(page.locator('[data-day="3"]')).toBeVisible();
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(session).toHaveAttribute("data-session-slot", "3");
  await page
    .getByRole("button", { name: "Ripristina modifica", exact: true })
    .click();
  await expect(session).toHaveAttribute("data-session-slot", "4");
  await saved(page);
  const after = (await request(page, "snapshot")).programs[0];
  expect(
    after.weeks[0].sessions.find((s: any) => s.id === second.id).rows,
  ).toEqual(second.rows);
  expect(
    after.weeks[0].sessions.find((s: any) => s.id === fourth.id).rows,
  ).toEqual(fourth.rows);
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await openClient(page);
  await openCalendarProgram(page);
  await expect(session).toHaveAttribute("data-session-slot", "4");
  await expect(
    session.getByLabel("Esercizio, riga 1", { exact: true }),
  ).toHaveValue("Contenuto 1");
});

test("tabella sessione legacy: trascinamento dalla seconda alla quarta posizione", async ({
  page,
}) => {
  await bridge(page);
  await create(page);
  const program = (await request(page, "snapshot")).programs[0];
  delete program.start_date;
  program.weeks[0].sessions = [1, 2, 3, 4].map((n) => ({
    id: `legacy-session-${n}`,
    name: `Sessione ${n}`,
    rows: [],
  }));
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await request(page, "saveProgram", program);
  await page.reload();
  await openClient(page);
  await openCalendarProgram(page);
  const second = page.locator('[data-calendar-session="legacy-session-2"]');
  const fourth = page.locator('[data-calendar-session="legacy-session-4"]');
  await second.locator(".session-select-handle").dragTo(fourth, {
    targetPosition: { x: 50, y: (await fourth.boundingBox())!.height - 5 },
  });
  await expect(page.locator(".program-session").first()).toHaveAttribute(
    "data-session-slot",
    "-1",
  );
  await expect(page.locator(".program-session").last()).toHaveAttribute(
    "data-calendar-session",
    "legacy-session-2",
  );
  await page.keyboard.press("Alt+ArrowUp");
  await expect(page.locator(".program-session").nth(2)).toHaveAttribute(
    "data-calendar-session",
    "legacy-session-2",
  );
  await page.keyboard.press("Delete");
  await page
    .getByRole("button", { name: "Conferma eliminazione", exact: true })
    .click();
  await expect(second).toHaveCount(0);
  await expect(page.locator(".program-session").first()).toBeFocused();
  await page
    .getByRole("button", { name: "Annulla modifica", exact: true })
    .click();
  await expect(second).toBeVisible();
});
