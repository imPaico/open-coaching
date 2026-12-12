import { test, expect, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { newProgram } from "../../src/programs";
import { openClient, startProgramDay } from "../client-navigation";
const run = promisify(execFile);
const url = "http://127.0.0.1:4183";
const demoId = "demo:luca:v1";
async function command() {
  try {
    return {
      ...(await run(process.execPath, [
        "scripts/seed-demo.mjs",
        "--url",
        url,
        "--date",
        "2026-10-30",
      ])),
      code: 0,
    };
  } catch (e: any) {
    return { stdout: e.stdout, stderr: e.stderr, code: e.code };
  }
}
const request = (page: Page, action: string, input?: unknown): Promise<any> =>
  page.evaluate(
    async ([action, input]) => {
      // @ts-ignore Vite resolves the real application module in the browser.
      const { request } = await import("/src/db-client.ts");
      return request(action, input);
    },
    [action, input],
  );
function registration(page: Page) {
  return new Promise<void>((resolve) =>
    page.on("websocket", (socket) =>
      socket.on("framereceived", ({ payload }) => {
        if (String(payload).includes('"demo:registered"')) resolve();
      }),
    ),
  );
}
async function ready(page: Page) {
  const registered = registration(page);
  await page.goto("/");
  await registered;
  await expect(
    page.getByRole("heading", { name: "Clienti", exact: true }),
  ).toBeVisible();
}

test("comando, dati preesistenti, grafici, backup, riapertura e idempotenza", async ({
  page,
}) => {
  await ready(page);
  await openClient(page, "Cliente preesistente");
  const original = await request(page, "snapshot");
  const clientId = original.clients[0].id;
  const folder = {
    id: "existing-folder",
    name: "Cartella da conservare",
    client_id: clientId,
    parent_id: null,
    updated_at: "2026-10-01T00:00:00.000Z",
  };
  await request(page, "saveFolder", folder);
  await request(
    page,
    "saveProgram",
    newProgram("Programma da conservare", folder.id, clientId),
  );
  const before = await request(page, "snapshot");
  const first = await command();
  expect(first.code).toBe(0);
  expect(first.stdout).toContain("salvato nel database");
  expect(first.stdout).toContain(
    "13 programmi · 52 settimane · 156 sessioni · 780 esercizi · 36 rilevazioni RM · 12 schede misure",
  );
  const after = await request(page, "snapshot");
  expect(after.clients.filter((c: any) => c.id !== demoId)).toEqual(
    before.clients,
  );
  expect(after.programs.filter((p: any) => p.client_id !== demoId)).toEqual(
    before.programs,
  );
  expect(after.folders.filter((f: any) => f.client_id !== demoId)).toEqual(
    before.folders,
  );
  expect(after.exercises).toEqual(before.exercises);
  expect(after.calculator).toEqual(before.calculator);
  await page
    .getByRole("button", { name: "Tutti i clienti", exact: true })
    .click();
  await page.getByRole("button", { name: "Luca Demo", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Luca Demo", exact: true }),
  ).toBeVisible();
  expect(await page.locator(".recharts-wrapper").count()).toBeGreaterThan(0);
  await page.getByRole("tab", { name: "Misurazioni", exact: true }).click();
  await expect(page.getByRole("figure")).toHaveCount(7);
  await page.getByRole("tab", { name: "Programmi", exact: true }).click();
  await page
    .getByRole("button", { name: "Storico demo — 12 mesi", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Blocco 01 — Accumulo", exact: true })
    .click();
  await expect(
    page.getByLabel("Eseguito, serie 1, kg, riga 1", { exact: true }).first(),
  ).not.toHaveValue("");
  await page
    .getByLabel("Note, riga 1", { exact: true })
    .first()
    .fill("Modifica da conservare");
  const repeat = await command();
  expect(repeat.code).toBe(0);
  expect(repeat.stdout).toContain("già presente");
  expect(
    (await request(page, "snapshot")).programs.find(
      (p: any) => p.id === `${demoId}:program:0`,
    ).weeks[0].sessions[0].rows[0].notes,
  ).toBe("Modifica da conservare");
  const expected = await request(page, "snapshot");
  const saved = await page.evaluate(async () => {
    // @ts-ignore browser module
    const { request } = await import("/src/db-client.ts");
    const bytes = await request("export", undefined);
    const preview = await request("inspectBackup", bytes);
    await request("restore", preview.token);
    return request("snapshot", undefined);
  });
  expect(saved).toEqual(expected);
  const registered = registration(page);
  await page.reload();
  await registered;
  expect(await request(page, "snapshot")).toEqual(expected);
});

test("flush dell’autosalvataggio e modulo non salvato", async ({ page }) => {
  await ready(page);
  await page
    .getByRole("button", { name: "Aggiungi cliente", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Bozza");
  const blocked = await command();
  expect(blocked.code).toBe(1);
  expect(blocked.stderr).toContain("Salva o annulla");
  expect((await request(page, "snapshot")).clients).toHaveLength(0);
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Programma esistente");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await page
    .getByLabel("Esercizio, riga 1", { exact: true })
    .fill("Riga salvata durante il seed");
  const result = await command();
  expect(result.code).toBe(0);
  const current = await request(page, "snapshot");
  expect(
    current.programs.find((p: any) => p.client_id !== demoId).weeks[0]
      .sessions[0].rows[0].exercise_name,
  ).toBe("Riga salvata durante il seed");
  expect(await page.evaluate(() => document.documentElement.inert)).toBe(false);
});

test("rollback dopo una scrittura, poi nuovo tentativo", async ({ page }) => {
  await page.route("**/src/db.worker.ts*", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const marker = "db = new pool.OpfsSAHPoolDb(FILE);";
    expect(source).toContain(marker);
    const fault = `let failDemo = true; const originalExec = db.exec.bind(db); db.exec = function(arg) { const result = originalExec(arg); if (failDemo && arg.sql?.startsWith('INSERT INTO program_rows')) { failDemo = false; throw new Error('demo write failure'); } return result; };`;
    await route.fulfill({
      response,
      body: source.replace(marker, marker + fault),
    });
  });
  await ready(page);
  const before = await request(page, "snapshot");
  expect((await command()).code).toBe(1);
  expect(await request(page, "snapshot")).toEqual(before);
  expect((await command()).code).toBe(0);
  expect((await request(page, "snapshot")).programs).toHaveLength(13);
});

test("scheda assente, browser ambigui e richieste esterne rifiutate", async ({
  page,
  browser,
  request: http,
}) => {
  const absent = await command();
  expect(absent.code).toBe(1);
  expect(absent.stderr).toContain("Apri o ricarica");
  await ready(page);
  const context2 = await browser.newContext();
  const second = await context2.newPage();
  const registered = registration(second);
  await second.goto(url);
  await registered;
  const ambiguous = await command();
  expect(ambiguous.code).toBe(1);
  expect(ambiguous.stderr).toContain("Più browser");
  expect((await request(page, "snapshot")).clients).toHaveLength(0);
  const external = await http.post(`${url}/__dev/seed-demo`, {
    headers: { Origin: "https://example.com" },
    data: {},
  });
  expect(external.status()).toBe(403);
  const badOptions = await http.post(`${url}/__dev/seed-demo`, {
    data: { sql: "DELETE FROM clients" },
  });
  expect(badOptions.status()).toBe(409);
  await context2.close();
});

test("risposta interrotta dopo il commit, ripetizione senza duplicati", async ({
  page,
}) => {
  await page.route("**/src/demo-bridge.ts*", async (route) => {
    const response = await route.fetch();
    const text = await response.text();
    // Drop the first result only, after the application has committed its transaction.
    await route.fulfill({
      response,
      body: text.replace(
        'hot.send("demo:result", { id, result: await seed(options) });',
        "await seed(options);",
      ),
    });
  });
  await ready(page);
  const result = await command();
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("esito non confermato");
  expect((await request(page, "snapshot")).programs).toHaveLength(13);
  await page.unroute("**/src/demo-bridge.ts*");
  const registered = registration(page);
  await page.reload();
  await registered;
  const again = await command();
  expect(again.code).toBe(0);
  expect(again.stdout).toContain("già presente");
  expect((await request(page, "snapshot")).programs).toHaveLength(13);
});

test("backup demo in produzione, riapertura offline e comando disabilitato", async ({
  page,
  context,
  request: http,
}) => {
  await ready(page);
  expect((await command()).code).toBe(0);
  const expected = await request(page, "snapshot");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Esporta backup", exact: true })
    .click();
  const file = (await (await download).path())!;
  await page.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (!String(url).includes("db.worker")) return;
        let id = -1;
        (window as any).demoTestRequest = (action: string, input: unknown) =>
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
  await page.goto("http://127.0.0.1:4184");
  await expect(
    page.getByRole("heading", { name: "Clienti", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Backup", exact: true }).click();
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
  await expect(page.getByText(/Ripristino completato/)).toBeVisible();
  expect(
    await page.evaluate(() => (window as any).demoTestRequest("snapshot")),
  ).toEqual(expected);
  await expect(
    page.evaluate(() => (window as any).demoTestRequest("seedDemoClient", {})),
  ).rejects.toThrow("Richiesta non disponibile");
  const unavailable = await http.post("http://127.0.0.1:4184/__dev/seed-demo", {
    data: {},
  });
  expect(unavailable.headers()["content-type"] ?? "").not.toContain(
    "application/json",
  );
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Clienti", exact: true }),
  ).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Luca Demo", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as any).demoTestRequest("snapshot")),
  ).toEqual(expected);
});
