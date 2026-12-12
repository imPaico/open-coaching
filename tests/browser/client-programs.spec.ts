import { startProgramDay } from "../client-navigation";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { openClient } from "../client-navigation";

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
async function create(page: Page, kind: string, name: string) {
  const direct = page.getByRole("button", {
    name: kind === "Cartella" ? "Crea cartella" : "Crea programma",
    exact: true,
  });
  if (await direct.isVisible()) await direct.click();
  else {
    await page.getByRole("button", { name: "Nuovo", exact: true }).click();
    await page.getByRole("button", { name: kind, exact: true }).click();
  }
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  if (kind === "Programma") await startProgramDay(page);
}
async function backup(page: Page, previous = false) {
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", {
      name: previous ? "Scarica backup precedente" : "Esporta backup",
      exact: true,
    })
    .click();
  return (await (await pending).path())!;
}
function sql(file: string, script: string) {
  return execFileSync(
    "python3",
    [
      "-c",
      "import sqlite3,sys,json\ndb=sqlite3.connect(sys.argv[1])\n" + script,
      file,
    ],
    { encoding: "utf8" },
  );
}

for (const width of [1487, 390, 320]) {
  test(`aggiorna il singolo programma dal menu: annulla, errore, focus e Axe ${width}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await bridge(page);
    await page.route("**/assets/db.worker-*.js", async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      const match = body.match(/([\w$]+)=new [\w$]+\.OpfsSAHPoolDb\([\w$]+\)/)!;
      expect(match).toBeTruthy();
      body = body.replace(
        match[0],
        `${match[0]},((db)=>{const original=db.exec.bind(db);let failed=false;db.exec=(o,...a)=>{const result=original(o,...a);if(o.sql?.startsWith('UPDATE programs SET calculation_data=')&&!failed){failed=true;throw new Error('refresh failed');}return result;};})(${match[1]})`,
      );
      await route.fulfill({ response, body });
    });
    await page.goto("/");
    await openClient(page);
    await create(page, "Cartella", "Cartella");
    await page
      .getByRole("button", { name: "Azioni Cartella", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Aggiorna dati di calcolo",
        exact: true,
      }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    for (const name of ["Uno", "Due"]) {
      await create(page, "Programma", name);
      await page
        .getByRole("button", { name: "Torna alla cartella", exact: true })
        .click();
    }
    const before = await request(page, "snapshot");
    await request(page, "saveClient", {
      ...before.clients[0],
      maxima: [
        {
          exercise_id: before.exercises[0].id,
          kg: 120,
          step: 2.5,
          date: "2026-10-22",
        },
      ],
    });
    const openUpdate = async () => {
      await page
        .getByRole("button", { name: "Azioni Uno", exact: true })
        .press("Enter");
      await page
        .getByRole("button", { name: "Aggiorna dati di calcolo", exact: true })
        .press("Enter");
      await expect(page.getByRole("dialog")).toHaveAccessibleName(
        "Aggiorna dati di calcolo",
      );
      await expect(page.getByRole("dialog")).toContainText(
        "Il programma “Uno”",
      );
      await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(
        0,
      );
    };
    await openUpdate();
    await expect(
      page.getByRole("button", { name: "Annulla", exact: true }),
    ).toBeFocused();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`refresh-program-${width}.png`),
      fullPage: true,
    });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Azioni Uno", exact: true }),
    ).toBeFocused();
    expect((await request(page, "snapshot")).programs).toEqual(before.programs);
    await openUpdate();
    await page.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Azioni Uno", exact: true }),
    ).toBeFocused();
    await openUpdate();
    await page
      .getByRole("button", { name: "Aggiorna programma", exact: true })
      .click();
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
      "Operazione non riuscita",
    );
    expect((await request(page, "snapshot")).programs).toEqual(before.programs);
    await page
      .getByRole("button", { name: "Aggiorna programma", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Azioni Uno", exact: true }),
    ).toBeFocused();
    await expect(page.getByRole("status")).toContainText(
      "Dati di calcolo aggiornati per “Uno”",
    );
    const after = await request(page, "snapshot");
    const one = after.programs.find((p: any) => p.name === "Uno");
    expect(one.calculation.maxima[0].kg).toBe(120);
    expect(one.weeks).toEqual(
      before.programs.find((p: any) => p.id === one.id).weeks,
    );
    expect(after.programs.find((p: any) => p.name === "Due")).toEqual(
      before.programs.find((p: any) => p.name === "Due"),
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test("cliente → cartelle → programma: massimali selettivi, isolamento e offline", async ({
  page,
  context,
}, info) => {
  await bridge(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Clienti", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Sezioni" })
      .getByRole("button", { name: "Programmi", exact: true }),
  ).toHaveCount(0);
  await openClient(page, "Anna");
  await page.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await page
    .getByRole("button", { name: "Nuova rilevazione", exact: true })
    .click();
  await page.getByLabel("Massimale (kg)").fill("100");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page
    .getByRole("button", { name: "Conferma e salva", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: "Programmi", exact: true }).click();
  await create(page, "Cartella", "Forza");
  await page.getByRole("button", { name: "Forza", exact: true }).click();
  await create(page, "Cartella", "Autunno");
  await page.getByRole("button", { name: "Autunno", exact: true }).click();
  await create(page, "Programma", "Blocco A");
  await expect(page.getByLabel("Cliente del programma")).toHaveCount(0);
  await page
    .getByLabel("Esercizio, riga 1", { exact: true })
    .fill("Barbell Full");
  await page
    .getByRole("option", { name: "Barbell Full Squat", exact: true })
    .click();
  await page.getByLabel("Intensità, riga 1", { exact: true }).fill("75%");
  await expect(page.locator(".intensity-result").first()).toHaveText("75 kg");
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Blocco A", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Azioni Blocco A", exact: true })
    .click();
  await page.getByRole("button", { name: "Duplica", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Blocco A (copia)", exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Apri dettaglio Squat" }).click();
  await page.getByRole("button", { name: /Modifica Squat 1RM del/ }).click();
  await page.getByLabel("Massimale (kg)").fill("200");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page
    .getByRole("button", { name: "Conferma e salva", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: "Programmi", exact: true }).click();
  let data = await request(page, "snapshot");
  expect(
    data.programs.every((p: any) => p.calculation.maxima[0].kg === 100),
  ).toBe(true);
  const untouched = data.programs.find((p: any) => p.name.endsWith("(copia)"));
  const selectedBefore = data.programs.find((p: any) => p.name === "Blocco A");
  await expect(
    page.getByRole("button", { name: "Aggiorna dati di calcolo", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Azioni Blocco A", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Aggiorna dati di calcolo", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Il programma “Blocco A”",
  );
  await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Aggiorna programma", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Dati di calcolo aggiornati per “Blocco A”",
  );
  await expect(
    page.getByRole("button", { name: "Azioni Blocco A", exact: true }),
  ).toBeFocused();
  data = await request(page, "snapshot");
  expect(data.programs.find((p: any) => p.id === untouched.id)).toEqual(
    untouched,
  );
  expect(
    data.programs.find((p: any) => p.id === selectedBefore.id).weeks,
  ).toEqual(selectedBefore.weeks);
  expect(
    data.programs.find((p: any) => p.name === "Blocco A").calculation.maxima[0]
      .kg,
  ).toBe(200);
  expect(
    data.programs.find((p: any) => p.name.endsWith("(copia)")).calculation
      .maxima[0].kg,
  ).toBe(100);
  const anna = data.clients[0];
  await openClient(page, "Bruno");
  await expect(
    page.getByRole("button", { name: "Forza", exact: true }),
  ).toHaveCount(0);
  await create(page, "Programma", "Bruno A");
  await page
    .getByRole("button", { name: "Torna alla cartella", exact: true })
    .click();
  data = await request(page, "snapshot");
  const bruno = data.clients.find((c: any) => c.name === "Bruno");
  const foreign = data.programs.find((p: any) => p.name === "Bruno A");
  const own = data.programs.find((p: any) => p.name === "Blocco A");
  for (const action of ["getProgram", "deleteProgram"])
    await expect(
      request(page, action, { id: own.id, clientId: bruno.id }),
    ).rejects.toThrow();
  await expect(
    request(page, "deleteFolder", {
      id: data.folders[0].id,
      clientId: bruno.id,
    }),
  ).rejects.toThrow();
  await expect(
    request(page, "saveProgram", { ...foreign, folder_id: data.folders[0].id }),
  ).rejects.toThrow();
  await expect(
    request(page, "saveFolder", { ...data.folders[0], client_id: bruno.id }),
  ).rejects.toThrow();
  await expect(
    request(page, "refreshClientPrograms", {
      clientId: anna.id,
      programIds: [own.id, foreign.id],
    }),
  ).rejects.toThrow();
  expect((await request(page, "snapshot")).programs).toEqual(data.programs);
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("cliente-mobile.png"),
    fullPage: true,
  });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await openClient(page, "Anna");
  await page.getByRole("button", { name: "Forza", exact: true }).click();
  await page.getByRole("button", { name: "Autunno", exact: true }).click();
  await page.getByRole("button", { name: "Blocco A", exact: true }).click();
  await expect(page.locator(".intensity-result").first()).toHaveText("150 kg");
});

function legacyFixture() {
  let fixture = ["001", "002", "003", "004", "005"]
    .map((n) => readFileSync(`src/migrations/${n}.sql`, "utf8"))
    .join("\n");
  for (const id of ["a", "b"])
    fixture += `INSERT INTO clients VALUES('${id}','${JSON.stringify({ id, name: id, email: "", archived: false, maxima: [] })}');`;
  fixture +=
    "INSERT INTO folders VALUES('root','Root',NULL,'2026-10-20T10:00:00.000Z'); INSERT INTO folders VALUES('nested','Nested','root','2026-10-20T10:00:00.000Z'); INSERT INTO folders VALUES('empty','Empty',NULL,'2026-10-20T10:00:00.000Z');";
  for (const [id, client] of [
    ["pa", "a"],
    ["pb", "b"],
    ["pu", null],
  ]) {
    fixture += `INSERT INTO programs VALUES('${id}','${id}','nested','2026-10-20T10:00:00.000Z',${client ? `'${client}'` : "NULL"},NULL); INSERT INTO program_weeks VALUES('w${id}','${id}','Week',0); INSERT INTO program_sessions VALUES('s${id}','w${id}','Session',0); INSERT INTO program_rows VALUES('r${id}','s${id}',0,NULL,'Free',NULL,'',NULL,3,5,'75%','keep',NULL);`;
    const record = {
      id: `e${id}`,
      programId: id,
      accountId: "coach",
      email: "coach@example.com",
      folderId: "drive-folder",
      fileId: `file-${id}`,
      createdAt: "2026-10-20T10:00:00.000Z",
      stage: "complete",
      mode: "link",
      recipient: "",
      program: null,
      sets: {},
    };
    fixture += `INSERT INTO google_exports VALUES('e${id}','${id}','${JSON.stringify(record)}');`;
  }
  return fixture;
}
for (const fail of [false, true])
  test(`migrazione v5: cartelle condivise, copia recuperabile${fail ? ", rollback e riavvio" : ""}`, async ({
    page,
  }) => {
    await bridge(page);
    let injected = false;
    await page.route("**/assets/db.worker-*.js", async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      if (!injected) {
        injected = true;
        const match = body.match(
          /([\w$]+)=new [\w$]+\.OpfsSAHPoolDb\([\w$]+\)/,
        )!;
        expect(match).toBeTruthy();
        const fault = fail
          ? "const original=db.exec.bind(db);db.exec=(o,...a)=>{const result=original(o,...a);if(o.sql?.includes('PRAGMA user_version=6'))throw new Error('migration fault');return result;};"
          : "";
        body = body.replace(
          match[0],
          `${match[0]},((db)=>{db.exec({sql:${JSON.stringify(legacyFixture())}});${fault}})(${match[1]})`,
        );
      }
      await route.fulfill({ response, body });
    });
    await page.goto("/");
    if (fail) {
      await expect(page.getByRole("alert")).toContainText("Impossibile aprire");
      await page.reload();
    }
    await expect(
      page.getByRole("heading", { name: "Clienti", exact: true }),
    ).toBeVisible();
    const data = await request(page, "snapshot");
    expect(data.programs.map((p: any) => p.id).sort()).toEqual(["pa", "pb"]);
    expect(data.folders).toHaveLength(4);
    expect(data.programs[0].folder_id).not.toBe(data.programs[1].folder_id);
    expect(data.programs[0].weeks[0].sessions[0].rows[0].notes).toBe("keep");
    const current = await backup(page);
    sql(
      current,
      "assert db.execute('pragma user_version').fetchone()[0]==13\nassert db.execute('select count(*) from google_exports').fetchone()[0]==2\nassert not db.execute('pragma foreign_key_check').fetchall()\nassert next(c for c in db.execute('pragma table_info(programs)') if c[1]=='client_id')[3]==1\nassert next(c for c in db.execute('pragma table_info(folders)') if c[1]=='client_id')[3]==1",
    );
    const previous = await backup(page, true);
    sql(
      previous,
      "assert db.execute('pragma user_version').fetchone()[0]==5\nassert db.execute('select count(*) from programs').fetchone()[0]==3\nassert db.execute('select count(*) from folders').fetchone()[0]==3\nassert db.execute('select count(*) from google_exports').fetchone()[0]==3",
    );
  });

test("backup v5: anteprima non mutante, esclusione esplicita, ripristino v13", async ({
  page,
}, info) => {
  await bridge(page);
  const file = info.outputPath("legacy.sqlite3");
  execFileSync("python3", [
    "-c",
    "import sqlite3,sys; db=sqlite3.connect(sys.argv[1]); db.executescript(sys.argv[2]); db.close()",
    file,
    legacyFixture(),
  ]);
  await page.goto("/");
  await openClient(page, "Corrente");
  await create(page, "Programma", "Da sostituire");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const before = await request(page, "snapshot");
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(file);
  await expect(
    page.getByText("Backup verificato", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(
    "1 programmi senza cliente",
  );
  expect(await request(page, "snapshot")).toEqual(before);
  await page
    .getByRole("button", { name: "Ripristina backup", exact: true })
    .click();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Ripristino completato");
  const restored = await request(page, "snapshot");
  expect(restored.programs.map((p: any) => p.id).sort()).toEqual(["pa", "pb"]);
  const current = await backup(page);
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(current);
  await expect(
    page.getByText("Backup verificato", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ripristina backup", exact: true })
    .click();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Ripristino completato");
  expect(await request(page, "snapshot")).toEqual(restored);
});

test("worker: aggiornamento multiplo atomico, errore al secondo programma e riprova", async ({
  page,
}) => {
  await bridge(page);
  await page.route("**/assets/db.worker-*.js", async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    const match = body.match(/([\w$]+)=new [\w$]+\.OpfsSAHPoolDb\([\w$]+\)/)!;
    expect(match).toBeTruthy();
    body = body.replace(
      match[0],
      `${match[0]},((db)=>{const original=db.exec.bind(db);let updates=0;db.exec=(o,...a)=>{const result=original(o,...a);if(o.sql?.startsWith('UPDATE programs SET calculation_data=')&&++updates===2)throw new Error('second update failed');return result;};})(${match[1]})`,
    );
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await openClient(page);
  for (const name of ["Uno", "Due"]) {
    await create(page, "Programma", name);
    await page
      .getByRole("button", { name: "Torna alla cartella", exact: true })
      .click();
  }
  const before = await request(page, "snapshot");
  await page
    .getByRole("button", { name: "Modifica profilo", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Aggiungi massimale", exact: true })
    .click();
  await page
    .getByLabel("Esercizio", { exact: true })
    .selectOption(before.exercises[0].id);
  await page.getByLabel("1RM (kg)").fill("120");
  await page
    .getByRole("button", { name: "Salva cliente", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const input = {
    clientId: before.clients[0].id,
    programIds: before.programs.map((p: any) => p.id),
  };
  await expect(request(page, "refreshClientPrograms", input)).rejects.toThrow(
    "Operazione non riuscita",
  );
  expect((await request(page, "snapshot")).programs).toEqual(before.programs);
  await request(page, "refreshClientPrograms", input);
  expect(
    (await request(page, "snapshot")).programs.every(
      (p: any) => p.calculation.maxima[0].kg === 120,
    ),
  ).toBe(true);
});
