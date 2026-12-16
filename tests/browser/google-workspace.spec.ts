import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";

const clientId = "123456-coach.apps.googleusercontent.com";
const bearer = "only-in-memory-test-token";
const drive = "https://www.googleapis.com/auth/drive.file";
const calendar = "https://www.googleapis.com/auth/calendar.app.created";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const card = (page: Page, name: string) =>
  page.getByRole("article", { name: "Google " + name });

async function settings(page: Page) {
  await button(page, "Impostazioni").click();
  await page.getByRole("tab", { name: "Integrazioni" }).click();
  await expect(
    page.getByRole("heading", { name: "Google Workspace" }),
  ).toBeVisible();
}

async function setup(page: Page) {
  const calls: string[] = [];
  const logs: string[] = [];
  const mock = {
    email: "coach@example.test",
    failCleanup: false,
    failRead: false,
    calendarStatus: 200,
    offline: false,
  };
  page.on("console", (msg) => logs.push(msg.text()));
  await page
    .context()
    .route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (req.method() === "OPTIONS") {
        return route.fulfill({
          status: 204,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET,POST,PATCH",
            "access-control-allow-headers": "authorization,content-type",
          },
        });
      }
      calls.push(req.method() + " " + url.pathname);
      if (req.url() === "https://accounts.google.com/gsi/client") {
        return route.fulfill({
          contentType: "application/javascript",
          body: `
        window.google = { accounts: { oauth2: {
          initTokenClient(options) {
            window.oauthRequest = [options.client_id, options.scope, options.include_granted_scopes, options.prompt];
            return {requestAccessToken(){
              if(window.mockPopup) return options.error_callback({type:window.mockPopup});
              options.callback({access_token:"${bearer}",expires_in:window.duration || 3600,scope:window.grants || options.scope});
            }};
          },
          revoke(token, done) {
            window.revoked = token === "${bearer}";
            done({successful:window.revoked});
          }
        }}};
      `,
        });
      }
      expect(["www.googleapis.com", "sheets.googleapis.com"]).toContain(
        url.host,
      );
      expect(req.headers().authorization).toBe("Bearer " + bearer);
      expect(req.url()).not.toContain(bearer);
      if (mock.offline) return route.abort();
      const respond = (json: object, status = 200) =>
        route.fulfill({
          json,
          status,
          headers: { "access-control-allow-origin": "*" },
        });
      switch (url.pathname) {
        case "/calendar/v3/colors":
          return respond({ kind: "calendar#colors" }, mock.calendarStatus);
        case "/drive/v3/about":
          return respond({ user: { emailAddress: mock.email } });
        case "/v4/spreadsheets":
          expect(req.postDataJSON()).toEqual({
            properties: {
              title: expect.stringMatching(/^Open Coaching · Prova /),
            },
          });
          return respond({ spreadsheetId: "test-sheet" });
        case "/v4/spreadsheets/test-sheet":
          return respond(
            { spreadsheetId: "test-sheet" },
            mock.failRead ? 500 : 200,
          );
        case "/drive/v3/files/test-sheet":
          expect(req.method()).toBe("PATCH");
          expect(req.postDataJSON()).toEqual({ trashed: true });
          return respond(
            { trashed: !mock.failCleanup },
            mock.failCleanup ? 403 : 200,
          );
        default:
          throw new Error("Richiesta inattesa " + url.pathname);
      }
    });
  await page.goto("/");
  await settings(page);
  await expect(page.getByLabel("Origine JavaScript autorizzata")).toHaveValue(
    new URL(page.url()).origin,
  );
  await page.getByLabel("ID client OAuth 2.0").fill(clientId);
  await button(page, "Salva configurazione").click();
  await expect(button(page, "Connetti Google")).toBeEnabled();
  expect(calls).toEqual([]);
  return { calls, mock, logs };
}

async function connect(page: Page) {
  await button(page, "Connetti Google").click();
  await expect(button(page, "Disconnetti")).toBeEnabled();
}

test("collegamento esplicito, verifica automatica, accessibilità e nessun dato Google nel backup", async ({
  page,
}) => {
  const { calls, logs } = await setup(page);
  await connect(page);
  expect(await page.evaluate(() => (window as any).oauthRequest)).toEqual([
    clientId,
    calendar + " " + drive,
    false,
    "select_account",
  ]);
  await expect(page.getByText("coach@example.test")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "Verifica connessione")).toHaveCount(0);
  expect(calls.slice(0, 3).sort()).toEqual([
    "GET /calendar/v3/colors",
    "GET /drive/v3/about",
    "GET /gsi/client",
  ]);
  expect(calls).toHaveLength(6);
  expect(calls.slice(-3)).toEqual([
    "POST /v4/spreadsheets",
    "GET /v4/spreadsheets/test-sheet",
    "PATCH /drive/v3/files/test-sheet",
  ]);
  for (const service of ["Calendar", "Drive", "Fogli"])
    await expect(card(page, service)).toContainText("Verificato");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await button(page, "Backup").click();
  const download = page.waitForEvent("download");
  await button(page, "Esporta backup").click();
  const bytes = await readFile(await (await download).path());
  expect(bytes.length).toBeGreaterThan(1000);
  for (const value of [bearer, clientId, "coach@example.test", "test-sheet"])
    expect(bytes.includes(Buffer.from(value))).toBe(false);
  const storage = await page.evaluate(async () => ({
    local: { ...localStorage },
    session: { ...sessionStorage },
    external: (
      await Promise.all(
        (await caches.keys()).map(async (key) =>
          (await (await caches.open(key)).keys()).map((r) => r.url),
        ),
      )
    )
      .flat()
      .filter((url) => new URL(url).origin !== location.origin),
  }));
  expect(storage).toEqual({
    local: { "open-coaching.google.client-id": clientId },
    session: {},
    external: [],
  });
  expect(logs.join(" ")).not.toContain(bearer);
  await settings(page);
  await expect(button(page, "Disconnetti")).toBeEnabled();
  const before = calls.length;
  await page.reload();
  await settings(page);
  await expect(page.getByLabel("ID client OAuth 2.0")).toHaveValue(clientId);
  await expect(button(page, "Connetti Google")).toBeEnabled();
  expect(calls).toHaveLength(before);
});

test("consenso parziale, disconnessione locale, revoca e rimozione", async ({
  page,
}) => {
  const { calls } = await setup(page);
  await page.evaluate((scope) => ((window as any).grants = scope), calendar);
  await connect(page);
  await expect(card(page, "Calendar")).toContainText("Verificato");
  for (const name of ["Drive", "Fogli"])
    await expect(card(page, name)).toContainText("Autorizzazione mancante");
  expect(calls).toEqual(["GET /gsi/client", "GET /calendar/v3/colors"]);
  await button(page, "Disconnetti").click();
  expect(await page.evaluate(() => (window as any).revoked)).toBeUndefined();
  await page.evaluate((scope) => ((window as any).grants = scope), drive);
  await connect(page);
  await expect(card(page, "Calendar")).toContainText("Autorizzazione mancante");
  await expect(card(page, "Fogli")).toContainText("Verificato");
  await button(page, "Revoca autorizzazioni").click();
  await button(page, "Conferma revoca").click();
  await expect(button(page, "Connetti Google")).toBeEnabled();
  expect(await page.evaluate(() => (window as any).revoked)).toBe(true);
  await button(page, "Rimuovi configurazione").click();
  await button(page, "Conferma rimozione").click();
  await expect(page.getByLabel("ID client OAuth 2.0")).toHaveValue("");
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test("pulizia ritentabile sullo stesso ID e cestino anche se la lettura fallisce", async ({
  page,
}) => {
  const { calls, mock } = await setup(page);
  mock.failCleanup = true;
  await connect(page);
  await expect(
    page.getByRole("link", { name: "Apri il foglio di prova" }),
  ).toHaveAttribute(
    "href",
    "https://docs.google.com/spreadsheets/d/test-sheet/edit",
  );
  mock.failCleanup = false;
  await button(page, "Riprova pulizia").click();
  await expect(button(page, "Riprova pulizia")).toHaveCount(0);
  await expect(card(page, "Fogli")).toContainText("Verificato");
  expect(calls.filter((c) => c.startsWith("POST"))).toHaveLength(1);
  expect(calls.filter((c) => c.startsWith("PATCH"))).toHaveLength(2);
  await button(page, "Disconnetti").click();
  mock.failRead = true;
  await connect(page);
  await expect(card(page, "Fogli")).toContainText("HTTP 500");
  expect(calls.at(-1)).toBe("PATCH /drive/v3/files/test-sheet");
});

test("connessione dal calendario e recupero della prova solo con lo stesso account", async ({
  page,
}) => {
  const { calls, mock } = await setup(page);
  mock.failCleanup = true;
  await button(page, "Calendario").click();
  await button(page, "Connetti Google").click();
  await expect(button(page, "Collega calendario")).toBeEnabled();
  await settings(page);
  await expect(card(page, "Fogli")).toContainText("Errore");
  await button(page, "Disconnetti").click();
  mock.email = "secondo@example.test";
  mock.failCleanup = false;
  await connect(page);
  await expect(button(page, "Riprova pulizia")).toBeDisabled();
  await expect(card(page, "Fogli")).toContainText("account che ha creato");
  expect(calls.filter((c) => c.startsWith("PATCH"))).toHaveLength(1);
  await button(page, "Disconnetti").click();
  mock.email = "coach@example.test";
  await connect(page);
  await expect(card(page, "Fogli")).toContainText("Verificato");
  await expect(button(page, "Riprova pulizia")).toHaveCount(0);
  expect(calls.filter((c) => c.startsWith("POST"))).toHaveLength(1);
  expect(calls.filter((c) => c.startsWith("PATCH"))).toHaveLength(2);
});

test("errori di popup, rete, API disabilitata, 401 e scadenza con riconnessione", async ({
  page,
}) => {
  const { mock, calls } = await setup(page);
  await page.evaluate(
    () => ((window as any).mockPopup = "popup_failed_to_open"),
  );
  await button(page, "Connetti Google").click();
  await expect(page.getByText(/Popup bloccato/)).toBeVisible();
  await page.evaluate(() => ((window as any).mockPopup = ""));
  mock.offline = true;
  await connect(page);
  await expect(card(page, "Drive")).toContainText("non raggiungibile");
  expect(calls.some((c) => c.startsWith("POST"))).toBe(false);
  await page.context().setOffline(true);
  mock.offline = false;
  mock.calendarStatus = 403;
  await page.context().setOffline(false);
  await expect(card(page, "Calendar")).toContainText("Accesso negato");
  await expect(card(page, "Fogli")).toContainText("Verificato");
  mock.calendarStatus = 401;
  await button(page, "Riprova verifica").click();
  await expect(page.getByText(/Sessione scaduta/)).toBeVisible();
  expect(calls.filter((c) => c.startsWith("POST"))).toHaveLength(1);
  mock.calendarStatus = 200;
  await page.evaluate(() => ((window as any).duration = 1));
  await connect(page);
  await expect(button(page, "Connetti Google")).toBeEnabled();
  await expect(page.getByText(/Sessione scaduta/)).toBeVisible();
  expect(calls.filter((c) => c === "GET /gsi/client")).toHaveLength(1);
});

test("guida, ID non valido e impostazioni offline su schermo stretto", async ({
  page,
  context,
}) => {
  const { calls } = await setup(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page
    .getByText("Configurazione assistita con IA", { exact: true })
    .click();
  await expect(button(page, "Copia prompt")).toBeVisible();
  await page.getByLabel("ID client OAuth 2.0").fill("invalid");
  await button(page, "Salva configurazione").click();
  await expect(
    page.getByText(/Inserisci l’ID client web completo/),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await settings(page);
  await button(page, "Connetti Google").click();
  await expect(page.getByText(/Sei offline/)).toBeVisible();
  expect(calls).toEqual([]);
});

test("Data e ora shadcn, tastiera e giornata intera anche offline", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(new Date("2026-12-14T12:00:00Z"));
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await button(page, "Calendario").click();
  await expect(button(page, "Nuovo evento")).toBeEnabled();
  const settingsButton = page.getByRole("button", {
    name: /Gestisci Google|Configura Google/,
  });
  await expect(settingsButton).toHaveCount(0);
  await page.context().setOffline(true);
  await button(page, "Nuovo evento").click();
  const input = (name: string) => page.getByLabel(name, { exact: true });
  await input("Titolo").fill("Prova selettori");
  await button(page, "Apri calendario di inizio").click();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await expect(page.getByText(/dicembre 2026/i).last()).toBeVisible();
  await page.screenshot({ path: info.outputPath("date.png") });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await grid.getByText("16", { exact: true }).click();
  await expect(input("Data di inizio")).toHaveValue("2026-12-16");
  await expect(input("Data di fine")).toHaveValue("2026-12-16");
  await page.getByRole("combobox", { name: "Scegli orario di inizio" }).click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.screenshot({ path: info.outputPath("time.png") });
  await page.getByRole("option", { name: "11:15", exact: true }).click();
  await expect(input("Ora di fine")).toHaveValue("12:15");
  await input("Ora di inizio").fill("23:17");
  await expect(input("Ora di fine")).toHaveValue("00:17");
  await expect(input("Data di fine")).toHaveValue("2026-12-17");
  await input("Tutto il giorno").check();
  await expect(input("Ora di inizio")).toHaveCount(0);
  await expect(input("Data di fine (inclusa)")).toHaveValue("2026-12-16");
  await page.setViewportSize({ width: 320, height: 740 });
  await input("Data di fine (inclusa)").press("Alt+ArrowDown");
  await expect(grid).toBeVisible();
  await page.screenshot({ path: info.outputPath("mobile.png") });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.keyboard.press("Escape");
  await expect(grid).toHaveCount(0);
  await button(page, "Salva evento").click();
  await expect(
    page.getByRole("button", { name: /Prova selettori/ }),
  ).toBeVisible();
});

test("Calendario locale, cliente, viste, sovrapposizioni e accessibilità offline", async ({
  page,
}) => {
  const { calls } = await setup(page);
  await button(page, "Clienti").click();
  await button(page, "Aggiungi cliente").click();
  await page.getByLabel("Nome", { exact: true }).fill("Sara Bianchi");
  await button(page, "Salva cliente").click();
  await button(page, "Calendario").click();
  await button(page, "Mese successivo").click();
  await button(page, "Mese precedente").click();
  await button(page, "Oggi").click();
  expect(calls).toEqual([]);
  await page.context().setOffline(true);
  await button(page, "Nuovo evento").click();
  const input = (name: string) => page.getByLabel(name, { exact: true });
  await input("Titolo").fill("Prova allenamento");
  await input("Cliente (facoltativo)").fill("bian");
  await button(page, "Sara Bianchi").click();
  await input("Ora di inizio").fill("11:00");
  await expect(input("Ora di fine")).toHaveValue("12:00");
  await input("Ora di fine").fill("10:30");
  await button(page, "Salva evento").click();
  await expect(page.getByRole("alert")).toContainText("successiva");
  await input("Ora di fine").fill("12:00");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await button(page, "Salva evento").click();
  await expect(
    page.getByRole("button", {
      name: /Sara Bianchi — Prova allenamento · In attesa/,
    }),
  ).toBeVisible();
  await button(page, "Settimana").click();
  const track = page.locator(".agenda-track[data-today=true]");
  await track.getByRole("button", { name: /, 10:00$/ }).click();
  await expect(input("Ora di inizio")).toHaveValue("10:00");
  await input("Ora di inizio").fill("11:00");
  await input("Titolo").fill("Altra prova");
  await button(page, "Salva evento").click();
  await expect(track.locator(".agenda-event")).toHaveCount(2);
  expect(
    await track
      .locator(".agenda-event")
      .evaluateAll((els) => els.map((el) => (el as HTMLElement).style.width)),
  ).toEqual(["50%", "50%"]);
  await page.locator(".agenda-head [data-today=true] button").click();
  await expect(input("Tutto il giorno")).toBeChecked();
  await input("Titolo").fill("Giornata libera");
  await button(page, "Salva evento").click();
  await expect(
    page.getByRole("button", { name: /Giornata libera/ }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 375, height: 800 });
  await button(page, "Mese").click();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(calls).toEqual([]);
});

test("Calendario Google, coda offline, risposta persa, conflitto, scadenza, cambio account e cancellazione", async ({
  page,
}) => {
  await setup(page);
  const cal = "coach@group.calendar.google.com";
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,PATCH,DELETE",
    "access-control-allow-headers": "authorization,content-type,if-match",
  };
  let account = "coach",
    creates = 0,
    patches = 0,
    deletes = 0,
    expire = false;
  let remote: any;
  await page.route(
    /www\.googleapis\.com\/(calendar\/v3\/calendars|drive\/v3\/about)/,
    async (route) => {
      const req = route.request(),
        method = req.method();
      const path = decodeURIComponent(new URL(req.url()).pathname);
      const send = (json: object, status = 200) =>
        route.fulfill({ headers, json, status });
      if (method === "OPTIONS") return route.fulfill({ headers, status: 204 });
      expect(req.headers().authorization).toBe("Bearer " + bearer);
      if (path === "/drive/v3/about")
        return send({
          user: {
            permissionId: account,
            emailAddress: account + "@example.test",
          },
        });
      if (path === "/calendar/v3/calendars") {
        expect(req.postDataJSON()).toEqual({
          summary: "Open Coaching",
          timeZone: "Europe/Rome",
        });
        return send({ id: cal });
      }
      expect(account).toBe("coach");
      expect(path).toContain(cal + "/events");
      if (expire) {
        expire = false;
        return send({}, 401);
      }
      if (method === "POST") {
        creates++;
        const body = req.postDataJSON();
        expect(body.id).toMatch(/^[a-f0-9]{32}$/);
        expect(body).not.toHaveProperty("attendees");
        expect(body.summary).toBe("Prima prova");
        if (!remote) {
          remote = { ...body, etag: '"v1"' };
          return route.abort();
        }
        expect(body.id).toBe(remote.id);
        return send({}, 409);
      }
      expect(path.endsWith("/" + remote.id)).toBeTruthy();
      if (method === "GET") return send(remote);
      if (req.headers()["if-match"] !== remote.etag) return send({}, 412);
      if (method === "PATCH") {
        patches++;
        remote = {
          ...remote,
          ...req.postDataJSON(),
          etag: '"v' + (patches + 2) + '"',
        };
        return send(remote);
      }
      expect(method).toBe("DELETE");
      deletes++;
      return route.fulfill({ headers, status: 204 });
    },
  );
  await connect(page);
  const open = () => button(page, "Calendario").click();
  await open();
  await button(page, "Collega calendario").click();
  await button(page, "Conferma collegamento").click();
  await expect(page.getByText("Google Calendar collegato")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Gestisci Google|Configura Google/ }),
  ).toHaveCount(0);
  const title = page.getByLabel("Titolo", { exact: true });
  const event = page.locator(".agenda-event").first();
  async function save(value: string) {
    await title.fill(value);
    await button(page, "Salva evento").click();
    await expect(title).toHaveCount(0);
  }
  await page.context().setOffline(true);
  await button(page, "Nuovo evento").click();
  await save("Bozza");
  await event.click();
  await save("Prima prova");
  expect(creates).toBe(0);
  await button(page, "Clienti").click();
  await page.context().setOffline(false);
  await expect.poll(() => creates, { timeout: 10000 }).toBe(2);
  await open();
  await expect(event).toHaveAttribute("aria-label", /Sincronizzato/);
  remote.etag = '"v2"';
  remote.summary = "Cambio esterno";
  await event.click();
  await save("Seconda prova");
  await button(page, "Risolvi conflitto").click();
  expect(patches).toBe(0);
  await button(page, "Sovrascrivi su Google").click();
  await expect(event).toHaveAttribute("aria-label", /Sincronizzato/);
  expect(remote.summary).toBe("Seconda prova");
  expire = true;
  await event.click();
  await save("Dopo la scadenza");
  await expect(event).toHaveAttribute("aria-label", /Accesso richiesto/);
  await page.reload();
  account = "altro";
  await settings(page);
  await connect(page);
  await open();
  await expect(page.getByText(/Account diverso/)).toBeVisible();
  expect(patches).toBe(1);
  await settings(page);
  await button(page, "Disconnetti").click();
  account = "coach";
  await connect(page);
  await expect.poll(() => patches).toBe(2);
  await open();
  await event.click();
  await button(page, "Elimina").click();
  await button(page, "Conferma eliminazione").click();
  await expect.poll(() => deletes).toBe(1);
  await expect(page.getByText("0 in attesa")).toBeVisible();
});
