import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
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

const plan = {
  id: "plan",
  name: "Coaching mensile",
  durationDays: 30,
  priceCents: 12000,
  archived: false,
};
const client = {
  id: "subscriber",
  name: "Cliente Abbonamenti",
  email: "",
  archived: false,
  maxima: [],
  history: [],
};
async function start(page: Page) {
  await page.clock.setFixedTime(new Date("2026-11-15T12:00:00Z"));
  await bridge(page);
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Aggiungi cliente", exact: true }),
  ).toBeVisible();
  await request(page, "saveClient", client);
  await page.reload();
}
test("catalogo, assegnazione, proroga, pagamento, rinnovo e persistenza offline", async ({
  page,
  context,
}, info) => {
  await start(page);
  await page.getByRole("button", { name: "Abbonamenti", exact: true }).click();
  await page
    .getByRole("button", { name: "Nuovo abbonamento", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Coaching mensile");
  await page.getByLabel("Durata in giorni").fill("30");
  await page.getByLabel("Prezzo in euro").fill("120,00");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("table")).toContainText("120,00");
  await page.screenshot({
    path: info.outputPath("catalogo-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Clienti", exact: true }).click();
  await page.getByRole("button", { name: client.name, exact: true }).click();
  await page.getByRole("tab", { name: "Abbonamento", exact: true }).click();
  await page
    .getByRole("button", { name: "Associa abbonamento", exact: true })
    .click();
  await page.getByLabel("Data di partenza").fill("2026-11-01");
  await expect(page.getByLabel("Data di scadenza")).toHaveValue("2026-11-30");
  await page.getByLabel("Prezzo concordato in euro").fill("110,50");
  await page.getByLabel("Pagamento", { exact: true }).click();
  await page.getByRole("option", { name: "Pagato", exact: true }).click();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: /Modifica Coaching/ }).click();
  await page.getByLabel("Data di scadenza").fill("2026-12-02");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  let data = await request(page, "snapshot");
  expect(data.clientSubscriptions[0]).toMatchObject({
    endDate: "2026-12-02",
    priceCents: 11050,
    paid: true,
  });
  expect(data.subscriptionPlans[0].durationDays).toBe(30);
  await page.getByRole("button", { name: "Rinnova", exact: true }).click();
  await expect(page.getByLabel("Data di partenza")).toHaveValue("2026-12-03");
  await expect(page.getByLabel("Prezzo concordato in euro")).toHaveValue(
    "120.00",
  );
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Modifica Coaching mensile del 01/11/2026",
      exact: true,
    })
    .click();
  await page.getByLabel("Data di scadenza").fill("2026-12-04");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("sovrapposto");
  await expect(page.getByLabel("Data di scadenza")).toHaveValue("2026-12-04");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  data = await request(page, "snapshot");
  expect(
    data.clientSubscriptions.find((p: any) => p.startDate === "2026-11-01")
      .endDate,
  ).toBe("2026-12-02");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({
    path: info.outputPath("abbonamento-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("abbonamento-mobile.png"),
    fullPage: true,
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Aggiungi cliente", exact: true }),
  ).toBeVisible();
  expect((await request(page, "snapshot")).clientSubscriptions).toHaveLength(2);
});
test("worker: isolamento, archiviazione, backup e ripristino", async ({
  page,
}) => {
  await start(page);
  await request(page, "saveSubscriptionPlan", plan);
  const p = {
    id: "period",
    clientId: client.id,
    planId: plan.id,
    planName: plan.name,
    durationDays: 30,
    startDate: "2026-11-01",
    endDate: "2026-11-30",
    priceCents: 12000,
    paid: false,
  };
  await request(page, "saveClientSubscription", { period: p, editing: false });
  await expect(
    request(page, "saveClientSubscription", {
      period: { ...p, clientId: "other" },
      editing: true,
    }),
  ).rejects.toThrow();
  await expect(
    request(page, "deleteClientSubscription", { id: p.id, clientId: "other" }),
  ).rejects.toThrow();
  await request(page, "saveSubscriptionPlan", {
    ...plan,
    archived: true,
    priceCents: 15000,
  });
  await request(page, "saveClientSubscription", {
    period: { ...p, endDate: "2026-12-02", paid: true },
    editing: true,
  });
  await expect(
    request(page, "saveClientSubscription", {
      period: {
        ...p,
        id: "new",
        startDate: "2027-01-01",
        endDate: "2027-01-30",
      },
      editing: false,
    }),
  ).rejects.toThrow();
  const preview: any = await page.evaluate(async () => {
    const w = window as any;
    const bytes = await w.ocRequest("export");
    return w.ocRequest("inspectBackup", bytes);
  });
  expect(preview.version).toBe(14);
  expect(preview.subscriptionPlans).toBe(1);
  expect(preview.clientSubscriptions).toBe(1);
  await request(page, "deleteClientSubscription", {
    id: p.id,
    clientId: p.clientId,
  });
  await request(page, "restore", preview.token);
  const data = await request(page, "snapshot");
  expect(data.clientSubscriptions[0]).toMatchObject({
    endDate: "2026-12-02",
    paid: true,
    priceCents: 12000,
  });
});

for (const fault of [false, true]) {
  test(`migration v12, copie précédente et rollback ${fault}`, async ({
    page,
  }) => {
    const { readFileSync } = await import("node:fs");
    const fixture =
      Array.from({ length: 12 }, (_, i) =>
        readFileSync(
          `src/migrations/${String(i + 1).padStart(3, "0")}.sql`,
          "utf8",
        ),
      ).join("\n") +
      `\nINSERT INTO clients VALUES('legacy','{"id":"legacy","name":"Legacy","email":"","archived":false,"maxima":[],"history":[],"rmCalculations":{}}');`;
    let injected = false;
    await bridge(page);
    await page.route("**/assets/db.worker-*.js", async (route) => {
      const response = await route.fetch(),
        body = await response.text();
      const match = body.match(
        /([\w$]+)=new ([\w$]+)\.OpfsSAHPoolDb\([\w$]+\)/,
      )!;
      expect(match).toBeTruthy();
      const code = injected
        ? fault
          ? "if(db.selectValue('PRAGMA user_version')!==12)throw new Error('rollback failed');"
          : ""
        : `db.exec({sql:${JSON.stringify(fixture)}});` +
          (fault
            ? "const run=db.exec.bind(db);db.exec=function(...args){const result=run(...args);if(String(typeof args[0]==='string'?args[0]:args[0]?.sql).includes('PRAGMA user_version=13'))throw new Error('fault');return result;};"
            : "");
      injected = true;
      await route.fulfill({
        response,
        body: body.replace(
          match[0],
          `${match[0]},((db)=>{${code}})(${match[1]})`,
        ),
      });
    });
    await page.goto("/");
    if (fault) {
      await expect(page.getByRole("alert")).toBeVisible();
      await page.reload();
    }
    await expect(
      page.getByRole("button", { name: "Aggiungi cliente", exact: true }),
    ).toBeVisible();
    const snapshot = await request(page, "snapshot");
    expect(snapshot.clients[0].name).toBe("Legacy");
    expect(snapshot.subscriptionPlans).toEqual([]);
    expect(snapshot.clientSubscriptions).toEqual([]);
    const preview = await page.evaluate(async () => {
      const w = window as any;
      return w.ocRequest("inspectBackup", await w.ocRequest("exportPrevious"));
    });
    expect((preview as any).version).toBe(12);
    await request(page, "saveSubscriptionPlan", plan);
    await request(page, "restore", (preview as any).token);
    expect((await request(page, "snapshot")).subscriptionPlans).toEqual([]);
  });
}

test.describe("errore transazionale senza cache", () => {
  test.use({ serviceWorkers: "block" });
  test("rollback della scrittura e bozza conservata su errore", async ({
    page,
  }) => {
    await page.route("**/assets/db.worker-*.js", async (route) => {
      const response = await route.fetch(),
        body = await response.text();
      const match = body.match(
        /([\w$]+)=new ([\w$]+)\.OpfsSAHPoolDb\([\w$]+\)/,
      )!;
      const code =
        "let fired=false;const run=db.exec.bind(db);db.exec=function(...args){const result=run(...args);const sql=String(typeof args[0]==='string'?args[0]:args[0]?.sql);if(!fired&&sql.startsWith('INSERT INTO client_subscriptions')){fired=true;throw new Error('Errore di scrittura simulato');}return result;};";
      await route.fulfill({
        response,
        body: body.replace(
          match[0],
          `${match[0]},((db)=>{${code}})(${match[1]})`,
        ),
      });
    });
    await start(page);
    await request(page, "saveSubscriptionPlan", plan);
    await page.reload();
    await page.getByRole("button", { name: client.name, exact: true }).click();
    await page.getByRole("tab", { name: "Abbonamento", exact: true }).click();
    await page
      .getByRole("button", { name: "Associa abbonamento", exact: true })
      .click();
    await page.getByLabel("Prezzo concordato in euro").fill("99,99");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(
      "I dati del modulo sono stati mantenuti",
    );
    await expect(page.getByLabel("Prezzo concordato in euro")).toHaveValue(
      "99,99",
    );
    expect((await request(page, "snapshot")).clientSubscriptions).toEqual([]);
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      (await request(page, "snapshot")).clientSubscriptions[0].priceCents,
    ).toBe(9999);
  });
});

test("catalogo modificabile e archiviabile; modulo mobile e tastiera", async ({
  page,
}, info) => {
  await start(page);
  await request(page, "saveSubscriptionPlan", plan);
  await page.reload();
  await page.getByRole("button", { name: "Abbonamenti", exact: true }).click();
  const menu = page.getByRole("button", {
    name: `Azioni ${plan.name}`,
    exact: true,
  });
  await menu.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Modifica", exact: true }).click();
  await page.getByLabel("Durata in giorni").fill("45");
  await page.getByLabel("Prezzo in euro").fill("150");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole("menuitem", { name: "Archivia", exact: true }).click();
  await expect(page.getByRole("table")).toContainText("Archiviato");
  await menu.click();
  await page.getByRole("menuitem", { name: "Riattiva", exact: true }).click();
  await expect(page.getByRole("table")).toContainText("Attivo");
  await page.getByRole("button", { name: "Clienti", exact: true }).click();
  await page.getByRole("button", { name: client.name, exact: true }).click();
  await page.getByRole("tab", { name: "Abbonamento", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 844 });
  const assign = page.getByRole("button", {
    name: "Associa abbonamento",
    exact: true,
  });
  await assign.click();
  await expect(page.getByLabel("Prezzo concordato in euro")).toHaveValue(
    "150.00",
  );
  await page.getByLabel("Piano", { exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await page
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("modulo-mobile.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(assign).toBeFocused();
});
