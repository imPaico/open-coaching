import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("avvio su Clienti, branding, nessun modulo escluso e archivio isolato", async ({
  page,
}) => {
  await page.addInitScript(async () => {
    const root = await navigator.storage.getDirectory();
    const old = await root.getDirectoryHandle("open-training-tracker", {
      create: true,
    });
    const marker = await old.getFileHandle("legacy-marker", { create: true });
    const writer = await marker.createWritable();
    await writer.write("original archive untouched");
    await writer.close();
    void navigator.locks.request(
      "open-training-tracker-database",
      () => new Promise(() => {}),
    );
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page).toHaveTitle("Open Coaching");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    /\/open-coaching\.svg$/,
  );
  await expect(
    page.locator('img[src$="open-coaching.svg"]').first(),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Clienti", exact: true }),
  ).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "Sezioni" });
  await expect(navigation.getByRole("button")).toHaveCount(6);
  for (const name of [
    "Clienti",
    "Calendario",
    "Esercizi",
    "Abbonamenti",
    "Backup",
    "Impostazioni",
  ])
    await expect(
      navigation.getByRole("button", { name, exact: true }),
    ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Atleti|Sedute|Statistiche/ }),
  ).toHaveCount(0);
  expect(
    await page.locator('meta[name="theme-color"]').getAttribute("content"),
  ).toBe("#173d36");
  const namespaces = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const old = await root.getDirectoryHandle("open-training-tracker");
    const marker = await old.getFileHandle("legacy-marker");
    await root.getDirectoryHandle("open-coaching");
    return (await marker.getFile()).text();
  });
  expect(namespaces).toBe("original archive untouched");
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({ path: "output/playwright/desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "output/playwright/mobile.png" });
  expect(errors).toEqual([]);
});

test("avvio durante il rilascio del lock precedente senza ricarica manuale", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const clients = { name: "Clienti", exact: true } as const;
  await expect(page.getByRole("heading", clients)).toBeVisible();
  const next = await context.newPage();
  await next.goto("/");
  await next.waitForFunction(
    async () => {
      const { held, pending } = await navigator.locks.query();
      const database = (lock: LockInfo) => lock.name === "open-coaching-database";
      return held?.some(database) && pending?.some(database);
    },
    undefined,
    { timeout: 5000 },
  );
  await page.close();
  await expect(next.getByRole("heading", clients)).toBeVisible();
});

test("una seconda scheda è bloccata e può riaprire dopo la chiusura della prima", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Clienti", exact: true }),
  ).toBeVisible();
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.getByRole("alert")).toContainText(
    "già aperto in un’altra scheda",
  );
  await page.close();
  await second.getByRole("button", { name: "Riprova", exact: true }).click();
  await expect(
    second.getByRole("heading", { name: "Clienti", exact: true }),
  ).toBeVisible();
});

test("OPFS assente: errore esplicito senza archivio temporaneo", async ({
  page,
}) => {
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        "Object.defineProperty(navigator.storage,'getDirectory',{value:undefined});\n" +
        (await response.text()),
    });
  });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(
    "persistenza locale non è disponibile",
  );
  await expect(
    page.getByRole("heading", { name: "Clienti", exact: true }),
  ).toHaveCount(0);
});

test("salvataggio fallito conserva il form e il database, poi permette di riprovare", async ({
  page,
}) => {
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch();
    const fault =
      "const ocWrite=FileSystemSyncAccessHandle.prototype.write;let ocFail=false,ocDone=false;self.addEventListener('message',({data})=>{if(data.action==='saveExercise'&&!ocDone){ocFail=true;ocDone=true}});FileSystemSyncAccessHandle.prototype.write=function(...args){if(ocFail){ocFail=false;throw new DOMException('Injected write fault','QuotaExceededError')}return ocWrite.apply(this,args)};\n";
    await route.fulfill({ response, body: fault + (await response.text()) });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await page
    .getByRole("button", { name: "Modifica esercizio 3/4 Sit-Up", exact: true })
    .click();
  await page.getByLabel("Nome esercizio").fill("Sit-up retry");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Operazione non riuscita",
  );
  await expect(page.getByLabel("Nome esercizio")).toHaveValue("Sit-up retry");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "3/4 Sit-Up", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Modifica esercizio 3/4 Sit-Up", exact: true })
    .click();
  await page.getByLabel("Nome esercizio").fill("Sit-up retry");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Esercizi", exact: true }).click();
  await page
    .getByLabel("Cerca esercizio", { exact: true })
    .fill("Sit-up retry");
  await expect(
    page.getByRole("cell", { name: "Sit-up retry", exact: true }),
  ).toBeVisible();
});
