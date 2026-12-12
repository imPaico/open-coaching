import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { openClient } from "../client-navigation";
import { bodyFields } from "../../src/body-measurements";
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
async function measurements(page: Page, name = "Anna") {
  await openClient(page, name);
  await page.getByRole("tab", { name: "Misurazioni", exact: true }).click();
}
async function add(page: Page, date: string, values: Record<string, string>) {
  await page
    .getByRole("button", { name: "Nuova rilevazione", exact: true })
    .click();
  await page.getByLabel("Data rilevazione").fill(date);
  for (const [label, value] of Object.entries(values))
    await page.getByLabel(`${label} (cm)`, { exact: true }).fill(value);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
}

test("misurazioni: schede parziali, errori senza perdita, modifica, eliminazione, focus e offline", async ({
  page,
  context,
}, info) => {
  await bridge(page);
  await page.goto("/");
  await measurements(page);
  await expect(
    page.getByText("Nessuna rilevazione", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("figure")).toHaveCount(0);
  await add(page, "2026-02-01", { "Braccio destro": "30,5" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Nuova rilevazione", exact: true }),
  ).toBeFocused();
  const arms = page.getByRole("figure", { name: "Braccia", exact: true });
  await expect(arms.locator(".recharts-line-dots circle")).toHaveCount(1);
  await expect(arms.locator(".body-latest-values dt")).toHaveText("Destra");
  await expect(page.getByRole("figure")).toHaveCount(1);
  const before = await request(page, "snapshot");
  await add(page, "2026-02-01", { Collo: "34,2" });
  await expect(page.getByRole("alert")).toContainText(
    "Esiste già una rilevazione",
  );
  await expect(page.getByLabel("Collo (cm)")).toHaveValue("34,2");
  expect(await request(page, "snapshot")).toEqual(before);
  await expect(
    page.locator(".client-tab-list button").filter({ hasText: /^Programmi$/ }),
  ).toBeDisabled();
  await page.getByLabel("Data rilevazione").fill("2026-01-01");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".body-history time")).toHaveText([
    "01/02/2026",
    "01/01/2026",
  ]);
  await page
    .getByRole("button", {
      name: "Modifica rilevazione del 01/02/2026",
      exact: true,
    })
    .click();
  await page.getByLabel("Braccio sinistro (cm)", { exact: true }).fill("31");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(arms.locator(".recharts-line-dots circle")).toHaveCount(2);
  await expect(arms.locator(".body-latest-values dt")).toHaveText([
    "Destra",
    "Sinistra",
  ]);
  await page
    .getByRole("button", {
      name: "Modifica rilevazione del 01/02/2026",
      exact: true,
    })
    .click();
  await page.getByLabel("Braccio destro (cm)", { exact: true }).fill("999");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".body-history")).not.toContainText("999");
  await page
    .getByRole("button", {
      name: "Elimina rilevazione del 01/02/2026",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(arms).toBeVisible();
  await page
    .getByRole("button", {
      name: "Elimina rilevazione del 01/02/2026",
      exact: true,
    })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Elimina", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(arms).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Nuova rilevazione", exact: true }),
  ).toBeFocused();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await measurements(page);
  await page
    .getByRole("button", { name: "Rilevazione del 01/01/2026", exact: true })
    .click();
  await expect(page.locator(".body-history dd")).toHaveText("34,2 cm");
  await add(page, "2026-03-01", { "Braccio sinistro": "32" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(arms.locator(".body-latest-values dt")).toHaveText("Sinistra");
  await page.screenshot({
    path: info.outputPath("measurements-offline.png"),
    fullPage: true,
  });
});

test("sette grafici, sequenza temporale, tastiera e Axe desktop/mobile con modulo", async ({
  page,
}, info) => {
  await bridge(page);
  await page.clock.setFixedTime(new Date("2026-03-31T10:00:00Z"));
  await page.goto("/");
  await measurements(page);
  const client = (await request(page, "snapshot")).clients[0];
  for (const [date, value] of [
    ["2026-03-01", 30.2],
    ["2026-01-01", 30],
  ] as const) {
    await request(page, "saveBodyMeasurement", {
      clientId: client.id,
      editing: false,
      measurement: {
        id: date,
        date,
        values: Object.fromEntries(bodyFields.map((f) => [f.key, value])),
      },
    });
  }
  await page.reload();
  await measurements(page);
  await expect(page.getByRole("figure")).toHaveCount(7);
  const arms = page.getByRole("figure", { name: "Braccia", exact: true });
  await expect(arms.locator(".recharts-line-dots circle")).toHaveCount(4);
  const points = await arms
    .locator(".recharts-line-dots")
    .first()
    .locator("circle")
    .evaluateAll((dots) =>
      dots.map((d) => ({
        x: Number(d.getAttribute("cx")),
        y: Number(d.getAttribute("cy")),
      })),
    );
  expect(points[0].x).toBeLessThan(points[1].x);
  expect(points[0].y).toBeGreaterThan(points[1].y);
  await expect(arms.locator('path[stroke-dasharray="7 4"]')).toHaveCount(1);
  async function expectScale(expected: number[]) {
    const fractions = await page.getByRole("figure").evaluateAll((figures) =>
      figures.map((figure) => {
        const plot = figure.querySelector("clipPath rect")!;
        const top = Number(plot.getAttribute("y")),
          height = Number(plot.getAttribute("height"));
        return [...figure.querySelectorAll(".recharts-line-dots circle")].map(
          (dot) => (Number(dot.getAttribute("cy")) - top) / height,
        );
      }),
    );
    for (const chart of fractions) {
      expect(chart.length).toBeGreaterThan(0);
      for (const [index, value] of chart.entries())
        expect(value).toBeCloseTo(expected[index % expected.length], 3);
    }
  }
  // Even a 0.2 cm change fills two thirds of the plot, on every zone and side.
  await expectScale([5 / 6, 1 / 6]);

  for (const width of [1487, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const first = await page.getByRole("figure").nth(0).boundingBox();
    const second = await page.getByRole("figure").nth(1).boundingBox();
    if (width === 1487) expect(first!.y).toBe(second!.y);
    else expect(second!.y).toBeGreaterThan(first!.y + first!.height);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`measurements-${width}.png`),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Nuova rilevazione", exact: true })
      .focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByLabel("Data rilevazione")).toBeFocused();
    await page.getByLabel("Braccio destro (cm)", { exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(
      page.getByLabel("Braccio sinistro (cm)", { exact: true }),
    ).toBeFocused();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveCSS("opacity", "1");
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    const footer = await dialog.locator(".body-form-footer").boundingBox();
    const dialogBox = await dialog.boundingBox();
    expect(footer!.y + footer!.height).toBeLessThanOrEqual(
      dialogBox!.y + dialogBox!.height,
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`measurement-form-${width}.png`),
      fullPage: true,
    });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Nuova rilevazione", exact: true }),
    ).toBeFocused();
  }
  await page
    .getByRole("button", { name: "Apri dettaglio Braccia", exact: true })
    .click();
  await expect(
    page
      .getByRole("figure", { name: "Andamento Braccia", exact: true })
      .locator(".recharts-line-dots circle"),
  ).toHaveCount(4);
  await expectScale([5 / 6, 1 / 6]);
  await page.getByRole("button", { name: "1M", exact: true }).click();
  await expect(
    page
      .getByRole("figure", { name: "Andamento Braccia", exact: true })
      .locator(".recharts-line-dots circle"),
  ).toHaveCount(2);
  // Filtering to one observation recalculates the scale and centers the points.
  await expectScale([1 / 2]);
});

test("worker: isolamento, anagrafica/RM preservati, backup, archivi precedenti e ripristino invalido atomico", async ({
  page,
}) => {
  await bridge(page);
  await page.goto("/");
  await measurements(page);
  const original = await request(page, "snapshot");
  const a = original.clients[0];
  const oldBackup = await page.evaluate(async () =>
    Array.from(await (window as any).ocRequest("export")),
  );
  await request(page, "saveClient", { ...a, id: "b", name: "Bea" });
  const input = {
    clientId: a.id,
    editing: false,
    measurement: { id: "body-a", date: "2026-01-01", values: { neck: 35 } },
  };
  await request(page, "saveBodyMeasurement", input);
  const saved = await request(page, "snapshot");
  expect(
    saved.clients.find((c: any) => c.id === "b").bodyMeasurements,
  ).toBeUndefined();
  await expect(
    request(page, "saveBodyMeasurement", { ...input, clientId: "missing" }),
  ).rejects.toThrow();
  await expect(
    request(page, "saveBodyMeasurement", {
      ...input,
      clientId: "b",
      editing: true,
    }),
  ).rejects.toThrow();
  await expect(
    request(page, "deleteBodyMeasurement", { clientId: "b", id: "body-a" }),
  ).rejects.toThrow();
  for (const values of [
    { neck: 0 },
    { neck: -2 },
    { neck: "35" },
    {},
    { wrong: 40 },
  ]) {
    await expect(
      request(page, "saveBodyMeasurement", {
        ...input,
        measurement: { ...input.measurement, values },
        editing: true,
      }),
    ).rejects.toThrow();
  }
  expect(await request(page, "snapshot")).toEqual(saved);
  await request(page, "saveClient", { ...a, name: "Anna" }); // A stale personal-data form must preserve the latest body history.
  expect(
    (await request(page, "snapshot")).clients.find((c: any) => c.id === a.id)
      .bodyMeasurements,
  ).toEqual([input.measurement]);
  const preview = await request(page, "prepareClientRm", {
    clientId: a.id,
    exerciseId: clientLifts[0].id,
    step: 2.5,
    upserts: [
      {
        editing: false,
        measurement: {
          id: "rm",
          exercise_id: clientLifts[0].id,
          reps: 1,
          kg: 100,
          date: "2026-01-01",
          step: 2.5,
        },
      },
    ],
    deleteIds: [],
  });
  await request(page, "confirmClientRm", { token: preview.token });
  const final = await request(page, "snapshot");
  expect(
    final.clients.find((c: any) => c.id === a.id).bodyMeasurements,
  ).toEqual([input.measurement]);
  expect(final.programs).toEqual(original.programs);
  const backup = await page.evaluate(async () =>
    Array.from(await (window as any).ocRequest("export")),
  );
  const restore = (bytes: unknown) =>
    page.evaluate(async (bytes) => {
      const req = (window as any).ocRequest;
      const preview = await req(
        "inspectBackup",
        new Uint8Array(bytes as number[]),
      );
      await req("restore", preview.token);
    }, bytes);
  await restore(oldBackup);
  expect(
    (await request(page, "snapshot")).clients[0].bodyMeasurements,
  ).toBeUndefined();
  await restore(backup);
  expect(await request(page, "snapshot")).toEqual(final);
  const corrupt = JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        `import sys,json,sqlite3
c=sqlite3.connect(':memory:')
c.deserialize(bytes(json.load(sys.stdin)))
id,data=c.execute('select id,data from clients order by id').fetchone()
v=json.loads(data)
v['bodyMeasurements']=[{'id':'invalid','date':'2026-02-30','values':{'neck':35}}]
c.execute('update clients set data=? where id=?',(json.dumps(v),id))
c.commit()
print(json.dumps(list(c.serialize())))`,
      ],
      { input: JSON.stringify(backup), maxBuffer: 20 * 1024 * 1024 },
    ).toString(),
  );
  await expect(restore(corrupt)).rejects.toThrow();
  expect(await request(page, "snapshot")).toEqual(final);
});

test("errore dopo scrittura: rollback, bozza conservata e nuovo salvataggio", async ({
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
  await measurements(page);
  const before = await request(page, "snapshot");
  await add(page, "2026-01-01", {});
  await expect(page.getByRole("alert")).toContainText(
    "almeno una circonferenza",
  );
  await page.getByLabel("Bacino (cm)", { exact: true }).fill("95,5");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Operazione non riuscita",
  );
  await expect(page.getByLabel("Bacino (cm)", { exact: true })).toHaveValue(
    "95,5",
  );
  expect(await request(page, "snapshot")).toEqual(before);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".body-history")).toContainText("95,5 cm");
  await expect(page.getByRole("figure")).toHaveCount(1);
});

test("dettaglio: ultimi valori indipendenti, espansioni multiple, periodi, modifica e ritorno con focus", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(new Date("2026-03-30T22:30:00Z"));
  await bridge(page);
  await page.goto("/");
  await measurements(page);
  const client = (await request(page, "snapshot")).clients[0];
  for (const [date, values] of [
    ["2026-02-27", { armRight: 29, armLeft: 28, neck: 37 }],
    ["2026-02-28", { armRight: 30, neck: 38 }],
    ["2026-03-31", { armLeft: 31 }],
    ["2026-04-01", { neck: 39 }],
    ["2025-12-31", { armRight: 27 }],
    ["2025-09-30", { armRight: 26 }],
  ] as const) {
    await request(page, "saveBodyMeasurement", {
      clientId: client.id,
      editing: false,
      measurement: { id: date, date, values },
    });
  }
  await page.reload();
  await measurements(page);
  const arms = page.getByRole("figure", { name: "Braccia", exact: true });
  await expect(arms.locator(".body-latest-values strong")).toHaveText([
    "30 cm",
    "31 cm",
  ]);
  await expect(arms.locator(".body-latest-values time")).toHaveText([
    "28/02/2026",
    "31/03/2026",
  ]);
  await expect(page.locator(".body-history dl:visible")).toHaveCount(0);
  for (const date of ["28/02/2026", "31/03/2026"]) {
    await page
      .getByRole("button", { name: `Rilevazione del ${date}`, exact: true })
      .click();
  }
  await expect(page.locator(".body-history dl:visible")).toHaveCount(2);
  const card = page.getByRole("button", {
    name: "Apri dettaglio Braccia",
    exact: true,
  });
  await card.scrollIntoViewIfNeeded();
  await card.focus();
  const scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Braccia", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Tutto", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const history = page.locator(".body-zone-history");
  await expect(history.locator("time")).toHaveText([
    "31/03/2026",
    "28/02/2026",
    "27/02/2026",
    "31/12/2025",
    "30/09/2025",
  ]);
  await page.getByRole("button", { name: "1M", exact: true }).click();
  await expect(history.locator("time")).toHaveText([
    "31/03/2026",
    "28/02/2026",
  ]);
  await expect(
    page.locator(".body-detail-figure .recharts-line-dots circle"),
  ).toHaveCount(2);
  await page.getByRole("button", { name: "3M", exact: true }).click();
  await expect(history.locator("time")).toHaveCount(4);
  await page.getByRole("button", { name: "6M", exact: true }).click();
  await expect(history.locator("time")).toHaveCount(5);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page
    .getByRole("button", {
      name: "Modifica rilevazione del 28/02/2026",
      exact: true,
    })
    .click();
  await expect(page.getByLabel("Collo (cm)")).toHaveValue("38");
  await page.getByLabel("Braccio destro (cm)", { exact: true }).fill("32");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(history).toContainText("32 cm");
  await page.getByRole("button", { name: "Misurazioni", exact: true }).click();
  await expect(card).toBeFocused();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(scroll);
  await expect(page.locator(".body-history dl:visible")).toHaveCount(2);
  await expect(arms.locator(".body-latest-values strong")).toHaveText([
    "32 cm",
    "31 cm",
  ]);
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("button", { name: "Tutto", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 320, height: 740 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({
    path: info.outputPath("measurement-detail-320.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Misurazioni", exact: true }).click();
  await page
    .getByRole("button", { name: "Apri dettaglio Collo", exact: true })
    .click();
  await page.getByRole("button", { name: "1M", exact: true }).click();
  await expect(history.locator("time")).toHaveText(["28/02/2026"]);
  await page.clock.setFixedTime(new Date("2027-01-01T12:00:00Z"));
  await page.getByRole("button", { name: "3M", exact: true }).click();
  await expect(
    page.getByText("Nessun dato nel periodo", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".body-detail-figure")).toHaveCount(0);
  await expect(history).toHaveCount(0);
});

test("modulo a 320px: data e azioni fisse, scroll solo campi, errori visibili e cancellazione dell'ultima scheda", async ({
  page,
}, info) => {
  await bridge(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await measurements(page);
  await page
    .getByRole("button", { name: "Nuova rilevazione", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveCSS("opacity", "1");
  const fields = dialog.locator(".body-fields-scroll");
  const save = dialog.getByRole("button", { name: "Salva", exact: true });
  const before = await save.boundingBox();
  await fields.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const after = await save.boundingBox();
  expect(after!.y).toBeCloseTo(before!.y, 0);
  expect(
    await fields.evaluate(
      (element) =>
        element.scrollHeight > element.clientHeight && element.scrollTop > 0,
    ),
  ).toBe(true);
  await expect(page.getByLabel("Data rilevazione")).toBeInViewport();
  await expect(save).toBeInViewport();
  await save.click();
  await expect(dialog.getByRole("alert")).toBeInViewport();
  await page.getByLabel("Bacino (cm)", { exact: true }).fill("92,5");
  await page.getByLabel("Data rilevazione").fill("2026-01-01");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({
    path: info.outputPath("measurement-form-320-short.png"),
  });
  await save.click();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("button", { name: "Rilevazione del 01/01/2026", exact: true })
    .click();
  await expect(page.locator(".body-history dd")).toBeVisible();
  await page
    .getByRole("button", {
      name: "Elimina rilevazione del 01/01/2026",
      exact: true,
    })
    .click();
  await dialog.getByRole("button", { name: "Elimina", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("figure")).toHaveCount(0);
  await expect(page.locator(".body-history")).toHaveCount(0);
  await expect(
    page.getByText("Nessuna rilevazione", { exact: true }),
  ).toHaveCount(0);
});
