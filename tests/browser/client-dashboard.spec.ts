import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { openClient } from "../client-navigation";
import { defaultCalculator } from "../../src/intensity";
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
async function dashboard(page: Page, name = "Anna") {
  await openClient(page, name);
  await page.getByRole("tab", { name: "Dashboard", exact: true }).click();
}
async function confirm(page: Page) {
  await page
    .getByRole("button", { name: "Conferma e salva", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
async function add(page: Page, kg: string, date: string, reps = "1") {
  await page
    .getByRole("button", { name: "Nuova rilevazione", exact: true })
    .click();
  await page.getByLabel("Massimale (kg)").fill(kg);
  await page.getByLabel("Data rilevazione").fill(date);
  await page
    .getByRole("combobox", { name: "Ripetizioni", exact: true })
    .selectOption(reps);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
}

test("RM: bozza, modale unica, annulla, conferma, storico, Axe desktop/mobile e offline", async ({
  page,
  context,
}, info) => {
  await bridge(page);
  await page.goto("/");
  await dashboard(page);
  await expect(
    page.getByRole("heading", { name: "Inizia a seguire i progressi" }),
  ).toBeVisible();
  await expect(page.getByRole("figure")).toHaveCount(0);
  const before = await request(page, "snapshot");
  await page
    .getByRole("button", { name: "Nuova rilevazione", exact: true })
    .click();
  await page.getByLabel("Massimale (kg)").fill("155");
  await page.getByLabel("Data rilevazione").fill("2026-01-01");
  expect(await request(page, "snapshot")).toEqual(before);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("dialog")).toContainText(
    "Riferimento manuale: 1RM",
  );
  await expect(page.getByRole("dialog")).toHaveCSS("opacity", "1");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByLabel("Massimale (kg)")).toHaveValue("155");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await confirm(page);
  await expect(page.locator(".client-empty-state")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Nuova rilevazione", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Apri dettaglio Squat" }).click();
  const squat = page.getByRole("article", { name: "Squat", exact: true });
  await expect(page.getByRole("table")).toHaveCount(1);
  await squat.getByRole("button", { name: "Modifica", exact: true }).click();
  const first = await request(page, "snapshot");
  await page.getByLabel("Squat 7RM (kg)").fill("150");
  await page.getByLabel("Squat 8RM (kg)").fill("130");
  await page.getByLabel("Data rilevazioni").fill("2026-02-01");
  await page.getByLabel("Rilevazione di riferimento").selectOption("8");
  await squat.getByRole("button", { name: "Salva", exact: true }).click();
  const modal = page.getByRole("dialog");
  await expect(modal).toContainText("Riferimento manuale: 8RM");
  await expect(modal).toContainText("165 kg");
  expect(await request(page, "snapshot")).toEqual(first);
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({
    path: info.outputPath("rm-confirm-mobile.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Torna alla modifica" }).click();
  await squat.getByRole("button", { name: "Annulla", exact: true }).click();
  expect(await request(page, "snapshot")).toEqual(first);
  await squat.getByRole("button", { name: "Modifica", exact: true }).click();
  await page.getByLabel("Squat 8RM (kg)").fill("140");
  await page.getByLabel("Data rilevazioni").fill("2026-02-01");
  await squat.getByRole("button", { name: "Salva", exact: true }).click();
  await confirm(page);
  await expect(squat).toContainText("177,5 kg");
  await expect(squat).toContainText("Record 1RM rilevato 155 kg");
  // Wait for controls to finish fading back in after saving before checking contrast.
  await expect(
    page.getByRole("button", { name: "Dashboard", exact: true }),
  ).toHaveCSS("opacity", "1");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(page.locator(".recharts-line-dots circle")).toHaveCount(0);
  await expect(
    page.getByText("Una rilevazione", { exact: true }),
  ).toBeVisible();
  await add(page, "135", "2026-02-01", "8");
  await expect(page.getByRole("alert")).toContainText("già una rilevazione");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await page.getByRole("button", { name: /Modifica Squat 8RM/ }).click();
  await page.getByLabel("Massimale (kg)").fill("130");
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("dialog")).toContainText("Diminuzione");
  await confirm(page);
  await page.getByRole("button", { name: /Elimina Squat 8RM/ }).click();
  await expect(page.getByRole("dialog")).toContainText("155 kg");
  await page.getByRole("button", { name: "Conferma eliminazione" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.setViewportSize({ width: 1487, height: 1058 });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({
    path: info.outputPath("rm-dashboard-desktop.png"),
    fullPage: true,
  });
  await expect(
    page.getByText("Pronto anche offline", { exact: true }),
  ).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await dashboard(page);
  await page.getByRole("button", { name: "Apri dettaglio Squat" }).click();
  await expect(squat).toContainText("155 kg");
  await squat.getByRole("button", { name: "Modifica", exact: true }).click();
  await page.getByLabel("Squat 8RM (kg)").fill("140");
  await squat.getByRole("button", { name: "Salva", exact: true }).click();
  await confirm(page);
  await expect(squat).toContainText("177,5 kg");
});

test("grafici dashboard: soli 1RM reali in ordine, linea continua, rilevazione singola, assenza dati e layout", async ({
  page,
}, info) => {
  await bridge(page);
  await page.goto("/");
  await dashboard(page);
  const snapshot = await request(page, "snapshot");
  for (const [i, exercise, reps, kg, date] of [
    [1, 0, 1, 220, "2026-02-01"],
    [2, 0, 1, 210, "2026-01-01"],
    [3, 0, 8, 130, "2026-03-01"],
    [4, 1, 1, 100, "2026-01-15"],
    [5, 0, 1, 215, "2026-01-15"],
  ] as const) {
    const preview = await request(page, "prepareClientRm", {
      clientId: snapshot.clients[0].id,
      exerciseId: clientLifts[exercise].id,
      step: 2.5,
      upserts: [
        {
          editing: false,
          measurement: {
            id: `chart-${i}`,
            exercise_id: clientLifts[exercise].id,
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
  await page.reload();
  await dashboard(page);
  const squat = page.getByRole("figure", {
    name: "Andamento 1RM Squat",
    exact: true,
  });
  const bench = page.getByRole("figure", {
    name: "Andamento 1RM Panca",
    exact: true,
  });
  const deadlift = page.getByRole("figure", {
    name: "Andamento 1RM Stacco",
    exact: true,
  });
  await expect(squat.locator("li")).toHaveText([
    "01/01/2026: 210 kg",
    "15/01/2026: 215 kg",
    "01/02/2026: 220 kg",
  ]);
  await expect(squat.locator(".recharts-line-dots circle")).toHaveCount(0);
  await expect(squat.locator(".recharts-line-curve")).toHaveCount(1);
  await expect(squat.locator(".recharts-line-curve")).not.toHaveAttribute(
    "stroke-dasharray",
  );
  await expect(bench.locator(".recharts-line-dots circle")).toHaveCount(0);
  await expect(
    bench.getByText("Una rilevazione", { exact: true }),
  ).toBeVisible();
  await expect(bench.locator(".recharts-line-curve")).toHaveCount(0);
  await expect(deadlift).toContainText("Non registrato");
  await expect(deadlift.locator(".recharts-wrapper")).toHaveCount(0);
  await expect(squat.locator('[data-slot="chart"]')).toHaveCount(1);
  for (const width of [1487, 390]) {
    await page.setViewportSize({ width, height: 1058 });
    const boxes = await Promise.all(
      [squat, bench, deadlift].map((chart) => chart.boundingBox()),
    );
    if (width === 1487) {
      expect(boxes[0]!.y).toBe(boxes[1]!.y);
      expect(boxes[2]!.y).toBe(boxes[0]!.y);
    } else expect(boxes[0]!.y + boxes[0]!.height).toBeLessThan(boxes[1]!.y);
    expect(boxes[2]!.y + boxes[2]!.height).toBeLessThan(
      (await page.locator(".rm-history").boundingBox())!.y,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const positions = await squat
      .locator(".recharts-line-curve")
      .evaluate((path) =>
        (path.getAttribute("d")!.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [])
          .map(Number)
          .filter((_, i) => i % 2 === 1),
      );
    // A 10 kg change must use most of the plot, rather than a scale from zero.
    expect(positions[0] - positions[2]).toBeGreaterThan(40);
    expect(positions[0] - positions[1]).toBeCloseTo(
      positions[1] - positions[2],
      3,
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`rm-trends-${width}.png`),
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Apri dettaglio Squat" }).focus();
  await page.keyboard.press("Enter");
  const firstPoint = await squat
    .locator(".recharts-line-curve")
    .evaluate((element) => {
      const path = element as SVGPathElement;
      const point = path.getPointAtLength(0);
      const screen = new DOMPoint(point.x, point.y).matrixTransform(
        path.getScreenCTM()!,
      );
      return { x: screen.x + 1, y: screen.y };
    });
  await page.mouse.move(firstPoint.x, firstPoint.y);
  await expect(
    squat.locator(".recharts-line-dots circle, .recharts-active-dot circle"),
  ).toHaveCount(0);
  const tooltip = squat.locator(".recharts-tooltip-wrapper");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("01/01/2026");
  await expect(tooltip).toContainText("210 kg");
  await page.mouse.move(0, 0);
});

for (const [name, weights, fractions] of [
  ["diminuzioni", [220, 215, 210], [1 / 6, 1 / 2, 5 / 6]],
  ["incrementi decimali", [210, 210.1, 210.2], [5 / 6, 1 / 2, 1 / 6]],
  ["intervallo ampio", [100, 200, 300], [5 / 6, 1 / 2, 1 / 6]],
  ["valori costanti", [220, 220, 220], [1 / 2, 1 / 2, 1 / 2]],
  ["punto singolo", [220], [1 / 2]],
  ["limite zero", [1], [5 / 7]],
] as const) {
  test(`scala RM adattiva: ${name}`, async ({ page }) => {
    await bridge(page);
    await page.goto("/");
    await dashboard(page);
    const snapshot = await request(page, "snapshot");
    for (const [i, kg] of weights.entries()) {
      const preview = await request(page, "prepareClientRm", {
        clientId: snapshot.clients[0].id,
        exerciseId: clientLifts[0].id,
        step: 0.1,
        upserts: [
          {
            editing: false,
            measurement: {
              id: `scale-${i}`,
              exercise_id: clientLifts[0].id,
              reps: 1,
              kg,
              date: `2026-01-0${i + 1}`,
              step: 0.1,
            },
          },
        ],
        deleteIds: [],
      });
      await request(page, "confirmClientRm", { token: preview.token });
    }
    await page.reload();
    await dashboard(page);
    const chart = page.getByRole("figure", {
      name: "Andamento 1RM Squat",
      exact: true,
    });
    await expect(chart.locator(".recharts-line-dots circle")).toHaveCount(0);
    if (weights.length === 1) {
      await expect(
        chart.getByText("Una rilevazione", { exact: true }),
      ).toBeVisible();
      await expect(chart.locator(".recharts-line-curve")).toHaveCount(0);
      return;
    }
    await expect(chart.locator(".recharts-line-curve")).toHaveCount(1);
    const geometry = await chart.evaluate((element) => {
      const plot = element.querySelector("clipPath rect")!;
      return {
        top: Number(plot.getAttribute("y")),
        height: Number(plot.getAttribute("height")),
        positions: (
          element
            .querySelector(".recharts-line-curve")!
            .getAttribute("d")!
            .match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
        )
          .map(Number)
          .filter((_, i) => i % 2 === 1),
      };
    });
    for (const [i, position] of geometry.positions.entries()) {
      expect((position - geometry.top) / geometry.height).toBeCloseTo(
        fractions[i],
        3,
      );
      expect(position).toBeGreaterThan(geometry.top + 4);
      expect(position).toBeLessThan(geometry.top + geometry.height - 4);
    }
  });
}

test("worker: anteprima non mutante, obsolescenza, isolamento, snapshot e anagrafica protetta", async ({
  page,
}) => {
  await bridge(page);
  await page.goto("/");
  await dashboard(page);
  const original = await request(page, "snapshot"),
    client = original.clients[0];
  const input = {
    clientId: client.id,
    exerciseId: clientLifts[0].id,
    step: 2.5,
    upserts: [
      {
        editing: false,
        measurement: {
          id: "eight",
          exercise_id: clientLifts[0].id,
          reps: 8,
          kg: 140,
          date: "2026-01-01",
          step: 2.5,
        },
      },
    ],
    deleteIds: [],
  };
  const preview = await request(page, "prepareClientRm", input);
  expect(await request(page, "snapshot")).toEqual(original);
  await request(page, "saveClient", { ...client, name: "Anna modificata" });
  await expect(
    request(page, "confirmClientRm", { token: preview.token }),
  ).rejects.toThrow(/cambiati/);
  const fresh = await request(page, "prepareClientRm", input);
  await request(page, "confirmClientRm", { token: fresh.token });
  const saved = await request(page, "snapshot");
  expect(saved.clients[0].maxima[0].kg).toBe(177.5);
  await expect(
    request(page, "confirmClientRm", { token: fresh.token }),
  ).rejects.toThrow();
  await expect(
    request(page, "prepareClientRm", { ...input, clientId: "foreign" }),
  ).rejects.toThrow();
  await expect(
    request(page, "prepareClientRm", {
      ...input,
      upserts: [],
      deleteIds: ["foreign"],
    }),
  ).rejects.toThrow();
  await expect(
    request(page, "prepareClientRm", {
      ...input,
      upserts: [
        {
          ...input.upserts[0],
          measurement: { ...input.upserts[0].measurement, id: "duplicate" },
        },
      ],
    }),
  ).rejects.toThrow(/già una rilevazione/);
  await expect(
    request(page, "saveClient", { ...saved.clients[0], maxima: [] }),
  ).rejects.toThrow();
  expect(await request(page, "snapshot")).toEqual(saved);
  await page.evaluate(async () => {
    const req = (window as any).ocRequest;
    const file = await req("export");
    const inspected = await req("inspectBackup", file);
    if (inspected.version !== 14) throw new Error("wrong backup version");
    await req("restore", inspected.token);
  });
  expect(await request(page, "snapshot")).toEqual(saved);
  const update = await request(page, "prepareClientRm", {
    ...input,
    upserts: [],
  });
  const chart = defaultCalculator();
  chart.chart["8|10"] = 0.7;
  await request(page, "saveCalculator", chart);
  await expect(
    request(page, "confirmClientRm", { token: update.token }),
  ).rejects.toThrow(/cambiati/);
});

function fixture(version = 6) {
  let sql = ["001", "002", "003", "004", "005", "006"]
    .map((n) => readFileSync(`src/migrations/${n}.sql`, "utf8"))
    .join("\n");
  sql += "INSERT INTO tags VALUES('custom:test','Test','custom');";
  for (const lift of [...clientLifts, { id: "variant", name: "Variant" }]) {
    sql += `INSERT INTO exercises VALUES('${lift.id}','${lift.name}',NULL,NULL); INSERT INTO exercise_tags VALUES('${lift.id}','custom:test',NULL);`;
  }
  const client = {
    id: "legacy",
    name: "Legacy",
    email: "",
    archived: false,
    maxima: [...clientLifts, { id: "variant" }].map((lift, i) => ({
      exercise_id: lift.id,
      kg: 100 + i,
      date: "2026-01-01",
      step: 1.25,
    })),
  };
  if (version === 7)
    Object.assign(client, {
      history: client.maxima
        .filter((m) => clientLifts.some((l) => l.id === m.exercise_id))
        .map((m, i) => ({ ...m, id: `legacy-measure-${i}` })),
    });
  sql += `INSERT INTO clients VALUES('legacy','${JSON.stringify(client)}');`;
  const calculation = {
    config: defaultCalculator(),
    maxima: [
      { exercise_id: clientLifts[0].id, kg: 999, date: "2025-01-01", step: 5 },
    ],
    client_name: "Legacy",
    captured_at: "2026-01-01T00:00:00.000Z",
  };
  const quoted = JSON.stringify(calculation).replaceAll("'", "''");
  sql += `INSERT INTO programs VALUES('kept','Programma conservato',NULL,'2026-01-01T00:00:00.000Z','legacy','${quoted}'); INSERT INTO program_weeks VALUES('week','kept','Settimana 1',0); INSERT INTO program_sessions VALUES('session','week','Sessione 1',0); INSERT INTO program_rows VALUES('row','session',0,NULL,'Squat',NULL,'',NULL,3,5,'75%','contenuto conservato',NULL);`;
  return sql + (version === 7 ? "PRAGMA user_version=7;" : "");
}
for (const version of [6, 7])
  for (const fail of [false, true])
    test(`migrazione v${version} → v14, copia recuperabile${fail ? ", rollback e riavvio" : ""}`, async ({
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
          const fault = fail
            ? `const original=db.exec.bind(db);db.exec=(o,...a)=>{const result=original(o,...a);if(o.sql?.includes('PRAGMA user_version=${version === 7 ? 8 : 7}'))throw new Error('migration fault');return result;};`
            : "";
          body = body.replace(
            match[0],
            `${match[0]},((db)=>{db.exec({sql:${JSON.stringify(fixture(version))}});${fault}})(${match[1]})`,
          );
        }
        await route.fulfill({ response, body });
      });
      await page.goto("/");
      if (fail) {
        await expect(page.getByRole("alert")).toContainText(
          "Impossibile aprire",
        );
        await page.reload();
      }
      await expect(
        page.getByRole("heading", { name: "Clienti", exact: true }),
      ).toBeVisible();
      const current = await request(page, "snapshot");
      expect(current.clients[0].history).toHaveLength(3);
      expect(current.clients[0].maxima).toHaveLength(4);
      expect(current.programs[0].calculation.maxima[0].kg).toBe(999);
      expect(current.programs[0].weeks[0].sessions[0].rows[0].notes).toBe(
        "contenuto conservato",
      );
      expect(current.clients[0].history[0].kg).toBe(100);
      expect(
        current.clients[0].history.every(
          (m: any) => m.reps === 1 && Number.isInteger(m.order),
        ),
      ).toBe(true);
      if (version === 7)
        expect(current.clients[0].history[0].id).toBe("legacy-measure-0");
      expect(
        current.clients[0].history.every(
          (m: any) => m.date === "2026-01-01" && m.step === 1.25,
        ),
      ).toBe(true);
      const versions = await page.evaluate(async () => {
        const req = (window as any).ocRequest;
        const previous = await req("exportPrevious");
        const current = await req("export");
        return {
          previous: (await req("inspectBackup", previous)).version,
          current: (await req("inspectBackup", current)).version,
        };
      });
      expect(versions).toEqual({ previous: version, current: 14 });
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Clienti", exact: true }),
      ).toBeVisible();
      expect(await request(page, "snapshot")).toEqual(current);
    });

test("backup v6 convertito solo al ripristino, round trip v14, storico incoerente rifiutato", async ({
  page,
}, info) => {
  await bridge(page);
  await page.goto("/");
  await dashboard(page);
  const file = info.outputPath("v6.sqlite3");
  execFileSync("python3", [
    "-c",
    "import sqlite3,sys;db=sqlite3.connect(sys.argv[1]);db.executescript(sys.argv[2]);db.close()",
    file,
    fixture(),
  ]);
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const before = await request(page, "snapshot");
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(file);
  await expect(
    page.getByText("Backup verificato", { exact: true }),
  ).toBeVisible();
  expect(await request(page, "snapshot")).toEqual(before);
  await page
    .getByRole("button", { name: "Ripristina backup", exact: true })
    .click();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Ripristino completato");
  const restored = await request(page, "snapshot");
  expect(restored.clients[0].history).toHaveLength(3);
  await page.evaluate(async () => {
    const req = (window as any).ocRequest;
    const bytes = await req("export");
    const preview = await req("inspectBackup", bytes);
    await req("restore", preview.token);
  });
  expect(await request(page, "snapshot")).toEqual(restored);
  // A v7 archive must not silently repair inconsistent current maxima or duplicate history.
  execFileSync("python3", [
    "-c",
    "import sqlite3,sys,json;db=sqlite3.connect(sys.argv[1]);c=json.loads(db.execute('select data from clients').fetchone()[0]);c['history']=[];db.execute('update clients set data=?',(json.dumps(c),));db.execute('pragma user_version=7');db.commit();db.close()",
    file,
  ]);
  await page
    .getByLabel("Scegli un backup SQLite", { exact: false })
    .setInputFiles(file);
  await expect(page.getByRole("alert")).toContainText("non è un backup valido");
  expect(await request(page, "snapshot")).toEqual(restored);
});

test.describe("rollback senza cache del service worker", () => {
  test.use({ serviceWorkers: "block" });
  test("salvataggio RM atomico: errore dopo scrittura, bozza e conferma recuperabili", async ({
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
        `${match[0]},((db)=>{const original=db.exec.bind(db);let fail=true;db.exec=(o,...a)=>{const result=original(o,...a);if(fail&&o.sql?.startsWith('UPDATE clients SET data=')){fail=false;throw new Error('after-write fault');}return result;};})(${match[1]})`,
      );
      await route.fulfill({ response, body });
    });
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: "Aggiungi cliente", exact: true }),
    ).toBeVisible();
    await request(page, "saveClient", {
      id: "atomic-client",
      name: "Anna",
      email: "",
      archived: false,
      maxima: [
        {
          exercise_id: clientLifts[0].id,
          kg: 155,
          date: "2026-01-01",
          step: 2.5,
        },
      ],
    });
    await page.reload();
    await dashboard(page);
    const before = await request(page, "snapshot");
    await page.getByRole("button", { name: "Apri dettaglio Squat" }).click();
    const squat = page.getByRole("article", { name: "Squat", exact: true });
    await squat.getByRole("button", { name: "Modifica", exact: true }).click();
    await page.getByLabel("Squat 7RM (kg)").fill("150");
    await page.getByLabel("Squat 8RM (kg)").fill("130");
    await page.getByLabel("Rilevazione di riferimento").selectOption("8");
    await squat.getByRole("button", { name: "Salva", exact: true }).click();
    await page.getByRole("button", { name: "Conferma e salva" }).click();
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
      "Operazione non riuscita",
    );
    expect(await request(page, "snapshot")).toEqual(before);
    await page.getByRole("button", { name: "Torna alla modifica" }).click();
    await expect(page.getByLabel("Squat 7RM (kg)")).toHaveValue("150");
    await expect(page.getByLabel("Squat 8RM (kg)")).toHaveValue("130");
    await squat.getByRole("button", { name: "Salva", exact: true }).click();
    await confirm(page);
    const saved = await request(page, "snapshot");
    expect(saved.clients[0].history).toHaveLength(3);
    expect(saved.clients[0].maxima[0].kg).toBe(165);
  });
});

test("dashboard compatta: filtri inclusivi, RM parziali, focus, espansioni e modulo fisso", async ({
  page,
}, info) => {
  await bridge(page);
  // 31 March in Rome, still 30 March in UTC: 1M begins on 28 February.
  await page.clock.setFixedTime(new Date("2026-03-30T22:30:00Z"));
  await page.goto("/");
  await dashboard(page);
  const client = (await request(page, "snapshot")).clients[0];
  for (const [i, exercise, reps, kg, date] of [
    [1, 0, 1, 220, "2026-02-27"],
    [2, 0, 1, 210, "2026-02-28"],
    [3, 0, 8, 130, "2026-03-31"],
    [4, 0, 1, 200, "2026-04-01"],
    [5, 1, 3, 100, "2026-03-31"],
  ] as const) {
    const preview = await request(page, "prepareClientRm", {
      clientId: client.id,
      exerciseId: clientLifts[exercise].id,
      step: 2.5,
      upserts: [
        {
          editing: false,
          measurement: {
            id: `detail-${i}`,
            exercise_id: clientLifts[exercise].id,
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
  await page.reload();
  await dashboard(page);
  const squatCard = page.getByRole("figure", { name: "Andamento 1RM Squat" });
  const benchCard = page.getByRole("figure", { name: "Andamento 1RM Panca" });
  await expect(squatCard.locator("strong")).toHaveText("200 kg");
  await expect(benchCard).toContainText("Non registrato");
  await expect(benchCard.locator(".recharts-wrapper")).toHaveCount(0);
  const history = page.getByRole("region", {
    name: "Storico delle rilevazioni",
  });
  await history
    .getByRole("button", { name: "31/03/2026", exact: true })
    .click();
  await history
    .getByRole("button", { name: "28/02/2026", exact: true })
    .click();
  await expect(history.locator('[aria-expanded="true"]')).toHaveCount(2);
  await expect(
    history.getByRole("button", { name: /Modifica Panca 3RM/ }),
  ).toBeVisible();
  const open = page.getByRole("button", { name: "Apri dettaglio Squat" });
  await open.focus();
  const scroll = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("heading", { name: "Squat", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Tutto", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("article", { name: "Squat" })).toContainText(
    "Record 1RM rilevato 220 kg",
  );
  const values = await page.locator(".rm-values").innerText();
  await page.getByRole("button", { name: "1M", exact: true }).click();
  await expect(page.getByRole("figure").locator("li")).toHaveText([
    "28/02/2026: 210 kg",
  ]);
  await expect(
    history.getByRole("button", { name: /Modifica Squat 8RM/ }),
  ).toBeVisible();
  await expect(history.getByText("27/02/2026", { exact: true })).toHaveCount(0);
  await expect(history.getByText("01/04/2026", { exact: true })).toHaveCount(0);
  expect(await page.locator(".rm-values").innerText()).toBe(values);
  await page.screenshot({
    path: info.outputPath("rm-detail-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: /Modifica Squat 8RM/ }).click();
  await expect(page.getByRole("dialog").getByLabel("Ripetizioni")).toHaveValue(
    "8",
  );
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /Modifica Squat 8RM/ }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(open).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
  await expect(history.locator('[aria-expanded="true"]')).toHaveCount(2);
  await page.getByRole("button", { name: "Apri dettaglio Panca" }).click();
  await page.getByRole("button", { name: "1M", exact: true }).click();
  await expect(
    page.getByText("Nessun 1RM rilevato nel periodo", { exact: true }),
  ).toBeVisible();
  await expect(
    history.getByRole("button", { name: /Modifica Panca 3RM/ }),
  ).toBeVisible();
  await expect(page.getByRole("figure")).toHaveCount(0);
  for (const width of [1487, 390, 320]) {
    await page.setViewportSize({ width, height: 568 });
    await page.mouse.move(0, 0);
    await page.locator(".body-periods").evaluate(async (element) => {
      await Promise.all(
        element
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => {})),
      );
    });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page
    .getByRole("button", { name: "Nuova rilevazione", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveCSS("opacity", "1");
  await expect(
    dialog.getByRole("combobox", { name: "Alzata", exact: true }),
  ).toHaveValue(clientLifts[1].id);
  await expect(dialog.getByLabel("Data rilevazione")).toHaveValue("2026-03-31");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(
    dialog.getByRole("button", { name: "Salva", exact: true }),
  ).toBeInViewport();
  await dialog.getByLabel("Massimale (kg)").fill("102.5");
  await dialog
    .getByRole("combobox", { name: "Ripetizioni", exact: true })
    .selectOption("3");
  const before = await request(page, "snapshot");
  const save = dialog.getByRole("button", { name: "Salva", exact: true });
  const position = await save.boundingBox();
  await dialog.locator(".body-fields-scroll").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect((await save.boundingBox())!.y).toBe(position!.y);
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("già una rilevazione");
  await expect(dialog.getByRole("alert")).toBeInViewport();
  await expect(dialog.getByLabel("Massimale (kg)")).toHaveValue("102.5");
  expect(await request(page, "snapshot")).toEqual(before);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: info.outputPath("rm-entry-320.png"),
    fullPage: true,
  });
  await dialog.getByLabel("Data rilevazione").fill("2026-04-01");
  await save.click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("dialog")).toContainText(
    "Conferma aggiornamento RM",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(1);
  await expect(dialog.getByLabel("Massimale (kg)")).toHaveValue("102.5");
  await dialog.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await request(page, "snapshot")).toEqual(before);
  // Removing one observation must never delete its siblings on the same day.
  await page.getByRole("button", { name: /Elimina Panca 3RM/ }).click();
  await page
    .getByRole("button", { name: "Conferma eliminazione", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(history).toHaveCount(0);
  expect((await request(page, "snapshot")).clients[0].history).toHaveLength(4);
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Apri dettaglio Squat" }).click();
  for (const date of ["01/04/2026", "28/02/2026", "27/02/2026"]) {
    await page
      .getByRole("button", {
        name: `Elimina Squat 1RM del ${date}`,
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: "Conferma eliminazione", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
  }
  await expect(page.getByRole("figure")).toHaveCount(0);
  await expect(
    history.getByRole("button", { name: /Modifica Squat 8RM/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Elimina Squat 8RM/ }).click();
  await page
    .getByRole("button", { name: "Conferma eliminazione", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("figure")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Inizia a seguire i progressi" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Nuova rilevazione", exact: true }),
  ).toBeFocused();
  await expect(history).toHaveCount(0);
  await expect(page.locator(".recharts-wrapper")).toHaveCount(0);
});
