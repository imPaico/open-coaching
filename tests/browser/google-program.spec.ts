import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { startProgramDay } from "../client-navigation";
import { applyBatch, emptyBook } from "../google-program-mock";
import { slots } from "../../src/google-program-layout";
import {
  readResults,
  lockTime,
  lockRequests,
} from "../../src/google-program-sheet";
import type { DriveItem } from "../../src/google-program-drive";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function setup(page: Page) {
  const files: DriveItem[] = [];
  const book = emptyBook();
  const permissions: object[] = [];
  const state = {
    writes: 0,
    failInvite: false,
    expired: false,
    failWrite: false,
    invites: 0,
    files,
    book,
  };
  await page
    .context()
    .route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/, async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        method = req.method();
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET,POST,PATCH",
        "access-control-allow-headers": "authorization,content-type",
      };
      const respond = (json: object, status = 200) =>
        route.fulfill({ json, headers, status });
      if (method === "OPTIONS") return route.fulfill({ headers, status: 204 });
      if (url.pathname === "/gsi/client")
        return route.fulfill({
          contentType: "application/javascript",
          body: `
      window.google={accounts:{oauth2:{initTokenClient(o){return {requestAccessToken(){
        o.callback({access_token:"test-only",expires_in:3600,scope:"https://www.googleapis.com/auth/drive.file"});
      }}}}}};`,
        });
      expect(req.headers().authorization).toBe("Bearer test-only");
      const path = url.pathname;
      if (path === "/drive/v3/about")
        return respond({
          user: { emailAddress: "coach@example.test", permissionId: "account" },
        });
      if (path === "/v4/spreadsheets" || path === "/v4/spreadsheets/probe")
        return respond({ spreadsheetId: "probe" });
      if (path === "/drive/v3/files/probe") return respond({ trashed: true });
      if (path === "/drive/v3/files") {
        if (method === "GET") {
          expect(url.searchParams.get("q")).toContain("appProperties");
          return respond({
            files: [
              ...files,
              {
                name: "Luca Rossi",
                id: "other",
                mimeType: "application/vnd.google-apps.folder",
                appProperties: { ocClient: "other" },
              },
            ],
          });
        }
        const file = { ...req.postDataJSON(), id: "file" + files.length };
        files.push(file);
        return respond(file);
      }
      if (path === "/drive/v3/files/file2" && method === "PATCH") {
        Object.assign(files[2].appProperties, req.postDataJSON().appProperties);
        return respond(files[2]);
      }
      if (path === "/v4/spreadsheets/file2") return respond(book);
      if (path === "/v4/spreadsheets/file2:batchUpdate") {
        const { requests } = req.postDataJSON();
        if (requests.some((r: any) => r.updateCells)) {
          if (state.failWrite) return respond({}, 500);
          state.writes++;
        }
        applyBatch(book, requests);
        return respond({ spreadsheetId: "file2" });
      }
      if (path === "/drive/v3/files/file2/permissions") {
        if (method === "GET") return respond({ permissions });
        state.invites++;
        expect(req.postDataJSON()).toEqual({
          role: "writer",
          type: "user",
          emailAddress: "luca@example.test",
        });
        expect(url.searchParams.get("sendNotificationEmail")).toBe("true");
        if (state.expired) return respond({}, 401);
        if (state.failInvite) return respond({}, 403);
        permissions.push({ ...req.postDataJSON(), id: "recipient" });
        return respond({ id: "recipient" });
      }
      throw Error("Richiesta inattesa " + path);
    });
  await page.goto("/");
  await button(page, "Impostazioni").click();
  await page.getByRole("tab", { name: "Integrazioni" }).click();
  await page
    .getByLabel("ID client OAuth 2.0")
    .fill("123456-coach.apps.googleusercontent.com");
  await button(page, "Salva configurazione").click();
  await button(page, "Connetti Google").click();
  await expect(button(page, "Disconnetti")).toBeEnabled();
  await button(page, "Clienti").click();
  await button(page, "Aggiungi cliente").click();
  await page.getByLabel("Nome", { exact: true }).fill("Luca Rossi");
  await page.getByLabel("Email (facoltativa)").fill("luca@example.test");
  await button(page, "Salva cliente").click();
  await button(page, "Luca Rossi").click();
  await button(page, "Nuova rilevazione").click();
  await page
    .getByRole("combobox", { name: "Alzata", exact: true })
    .selectOption({ label: "Squat" });
  await page.getByLabel("Massimale (kg)").fill("160");
  await button(page, "Salva").click();
  await button(page, "Conferma e salva").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: "Programmi", exact: true }).click();
  await button(page, "Crea programma").click();
  await page.getByLabel("Nome", { exact: true }).fill("Forza · Blocco 1");
  await button(page, "Salva").click();
  await startProgramDay(page);
  await page
    .getByLabel("Esercizio, riga 1", { exact: true })
    .fill("Barbell Full");
  await page
    .getByRole("option", { name: "Barbell Full Squat", exact: true })
    .click();
  for (const [name, value] of [
    ["Sets", "4"],
    ["Reps", "5"],
    ["Intensità", "75%"],
    ["Note", "Pausa di 2 secondi"],
  ])
    await page.getByLabel(name + ", riga 1", { exact: true }).fill(value);
  await button(page, "Torna alla cartella").click();
  await page.locator(".library-table").screenshot({
    path: test.info().outputPath("tabella-genera.png"),
  });
  await button(page, "Genera foglio").click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Genera foglio" }),
  ).toBeEnabled();
  return state;
}
test("Fogli: anteprime, cartelle, invito esplicito, retry e cambio formato sullo stesso ID", async ({
  page,
}, info) => {
  const state = await setup(page);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio")).toHaveCount(3);
  await expect(dialog.getByRole("radio", { name: "Panoramica" })).toBeChecked();
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await expect(dialog.locator(".gs-mini").first()).toContainText(
    "Barbell Full Squat",
  );
  await expect(dialog.locator(".gs-mini").first()).toContainText("120 kg");
  await dialog.screenshot({ path: info.outputPath("anteprime.png") });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await button(page, "Ingrandisci Schede").click();
  await expect(dialog.getByText("Carico eseguito")).toBeVisible();
  await dialog.screenshot({ path: info.outputPath("schede.png") });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await button(page, "Scegli Schede").click();
  await expect(dialog.getByRole("radio", { name: "Schede" })).toBeChecked();
  await dialog.getByRole("radio", { name: "Schede" }).press("ArrowRight");
  await expect(dialog.getByRole("radio", { name: "Diario" })).toBeChecked();
  for (const [label, filename] of [
    ["Diario", "diario"],
    ["Panoramica", "panoramica"],
  ]) {
    await button(page, "Ingrandisci " + label).click();
    await dialog.screenshot({ path: info.outputPath(filename + ".png") });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await button(page, "Indietro").click();
    await expect(button(page, "Ingrandisci " + label)).toBeFocused();
  }
  await dialog.getByRole("checkbox").check();
  await button(page, "Genera e invita").click();
  expect(state.files).toHaveLength(0);
  await expect(dialog).toContainText("luca@example.test");
  state.failInvite = true;
  await button(page, "Conferma e invita").click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Invito non confermato",
  );
  expect(state.files.map((f) => [f.name, f.parents])).toEqual([
    ["Open Coaching", ["root"]],
    ["Luca Rossi", ["file0"]],
    ["Forza · Blocco 1", ["file1"]],
  ]);
  state.failInvite = false;
  await button(page, "Riprova invito").click();
  await expect(dialog).toContainText("Invito inviato");
  expect(state.writes).toBe(1);
  await button(page, "Chiudi").last().click();
  await expect(
    page.getByRole("link", { name: "Apri", exact: true }),
  ).toHaveAttribute(
    "href",
    "https://docs.google.com/spreadsheets/d/file2/edit",
  );
  const actions = page.locator(".library-google");
  await expect(actions.getByRole("button", { name: "Aggiorna" })).toBeVisible();
  await expect
    .poll(() => actions.evaluate((el) => el.scrollWidth <= el.clientWidth))
    .toBe(true);
  await page.locator(".library-table").screenshot({
    path: info.outputPath("tabella-aggiorna.png"),
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const { ocProgram, ocClient } = state.files[2].appProperties;
  const read = () => readResults(state.book, ocProgram!, ocClient!);
  const old = await read();
  const b = [...old.results.values()][0].block;
  const slot = slots(b, "B")[0];
  state.book.sheets[0].data![0].rowData![slot.y].values![
    slot.x
  ].userEnteredValue = { numberValue: 115 };
  await button(page, "Aggiorna").click();
  await expect(dialog.getByRole("radio", { name: "Diario" })).toBeChecked();
  await dialog.getByRole("radio", { name: "Schede" }).check();
  await dialog.getByRole("checkbox").check();
  await button(page, "Aggiorna e invita").click();
  await button(page, "Conferma e invita").click();
  await expect(dialog).toContainText("già accesso");
  expect(state.invites).toBe(2);
  expect(state.files).toHaveLength(3);
  expect((await read()).format).toBe("A");
  expect((await read()).results.get(b.id)!.values.get("1:kg")).toEqual({
    numberValue: 115,
  });
});

test("Fogli: ripristino delle protezioni dopo errore e blocco riduzione serie compilate", async ({
  page,
}) => {
  const state = await setup(page);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Genera foglio" }).click();
  await expect(dialog).toContainText("Foglio generato");
  await button(page, "Chiudi").last().click();
  await button(page, "Aggiorna").click();
  state.failWrite = true;
  await button(page, "Aggiorna foglio").click();
  await expect(dialog.getByRole("alert")).toContainText("500");
  expect(lockTime(state.book)).toBe(0);
  await button(page, "Annulla").click();
  state.failWrite = false;
  const { ocProgram, ocClient } = state.files[2].appProperties;
  const old = await readResults(state.book, ocProgram!, ocClient!);
  const slot = slots([...old.results.values()][0].block, "C")[9];
  state.book.sheets[0].data![0].rowData![slot.y].values![
    slot.x
  ].userEnteredValue = { numberValue: 120 };
  await button(page, "Forza · Blocco 1").click();
  await page.getByLabel("Sets, riga 1", { exact: true }).fill("3");
  await button(page, "Torna alla cartella").click();
  await button(page, "Aggiorna").click();
  await button(page, "Aggiorna foglio").click();
  await expect(dialog.getByRole("alert")).toContainText("Serie 4");
  expect(state.writes).toBe(1);
  expect(state.invites).toBe(0);
});

test("Fogli: scadenza durante l’invito, interruzione e protezione dopo modifiche manuali", async ({
  page,
}) => {
  const state = await setup(page);
  const dialog = page.getByRole("dialog");
  state.expired = true;
  await dialog.getByRole("checkbox").check();
  await button(page, "Genera e invita").click();
  await button(page, "Conferma e invita").click();
  await expect(button(page, "Riprova invito")).toBeDisabled();
  state.expired = false;
  await button(page, "Connetti Google").click();
  await button(page, "Riprova invito").click();
  await expect(dialog).toContainText("Invito inviato");
  await button(page, "Chiudi").last().click();
  applyBatch(state.book, lockRequests(state.book, "123/test"));
  state.files[1].shared = true;
  await button(page, "Aggiorna").click();
  await expect(dialog).toContainText("Cartella condivisa");
  await expect(button(page, "Aggiorna foglio")).toBeDisabled();
  await button(page, "Ripristina celle").click();
  await expect(button(page, "Aggiorna foglio")).toBeEnabled();
  expect(lockTime(state.book)).toBe(0);
  state.book.sheets[0].data![0].rowData![0].values![0].userEnteredValue = {
    stringValue: "modifica manuale",
  };
  await button(page, "Aggiorna foglio").click();
  await expect(dialog).toContainText("Struttura del foglio modificata");
  expect(state.writes).toBe(1);
});

test("Fogli: serie mancanti, cartella riutilizzata e file eliminato durante la conferma", async ({
  page,
}) => {
  const state = await setup(page);
  const dialog = page.getByRole("dialog");
  await button(page, "Annulla").click();
  await button(page, "Forza · Blocco 1").click();
  await page.getByLabel("Sets, riga 1", { exact: true }).fill("");
  await button(page, "Torna alla cartella").click();
  await button(page, "Genera foglio").click();
  const publish = dialog.getByRole("button", { name: "Genera foglio" });
  const count = dialog.getByRole("spinbutton");
  await expect(count).toBeVisible();
  await expect(publish).toBeDisabled();
  await count.fill("101");
  await expect(publish).toBeDisabled();
  await count.fill("3");
  await publish.click();
  await expect(dialog).toContainText("Foglio generato");
  await button(page, "Chiudi").last().click();
  await button(page, "Aggiorna").click();
  await expect(count).toHaveValue("3");
  state.files.pop();
  await button(page, "Aggiorna foglio").click();
  await expect(dialog.getByRole("alert")).toContainText(
    "destinazione su Drive è cambiata",
  );
  expect(state.writes).toBe(1);
  expect(state.files).toHaveLength(2);
});
