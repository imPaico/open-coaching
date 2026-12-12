import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openClient, startProgramDay } from "../client-navigation";
import { clientLifts } from "../../src/client-history";
import { copyProgram } from "../../src/programs";

const request = (page: Page, action: string, input?: unknown) =>
  page.evaluate(([a, i]) => (window as any).ocRequest(a, i), [action, input]);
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

for (const width of [1487, 390, 320]) {
  test(`massimali fotografati: dati, cambio blocco e accessibilità a ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1058 });
    await bridge(page);
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await openClient(page);
    await page
      .getByRole("button", { name: "Crea programma", exact: true })
      .click();
    await page.getByLabel("Nome", { exact: true }).fill("Blocco forza");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    const panel = page.getByRole("region", {
      name: "Massimali di riferimento",
    });
    await expect(
      panel.getByText("Non disponibile", { exact: true }),
    ).toHaveCount(3);
    await startProgramDay(page);
    await page
      .getByRole("button", { name: "Torna alla cartella", exact: true })
      .click();
    const data = await request(page, "snapshot");
    expect(data.clients[0].maxima).toEqual([]);
    const program = data.programs[0];
    const maxima = clientLifts.map((lift, index) => ({
      exercise_id: lift.id,
      kg: [180, 102.5, 220][index],
      date: `2026-10-0${index + 1}`,
      step: 2.5,
    }));
    program.calculation.maxima = maxima;
    const row = program.weeks[0].sessions[0].rows[0];
    row.exercise_id = clientLifts[0].id;
    row.exercise_name = "Squat";
    row.intensity = "75%";
    await request(page, "saveProgram", program);
    const other = copyProgram(structuredClone(program));
    other.name = "Altro blocco";
    other.calculation!.maxima = [
      { ...maxima[0], kg: 200 },
      {
        ...maxima[1],
        exercise_id: data.exercises.find(
          (exercise: { id: string }) =>
            !clientLifts.some((lift) => lift.id === exercise.id),
        ).id,
        kg: 9999,
      },
    ];
    await request(page, "saveProgram", other);
    await page.reload();
    await openClient(page);
    await page
      .getByRole("button", { name: "Blocco forza", exact: true })
      .click();
    await expect(panel.locator("dt")).toHaveText(["Squat", "Panca", "Stacco"]);
    await expect(panel.locator(".program-reference-weight")).toHaveText([
      "180 kg",
      "102,5 kg",
      "220 kg",
    ]);
    await expect(panel.locator("time")).toHaveText([
      "01/10/2026",
      "02/10/2026",
      "03/10/2026",
    ]);
    await expect(page.locator(".intensity-result")).toHaveText("135 kg");
    expect(await panel.locator("button, input").count()).toBe(0);
    await expect
      .poll(() =>
        panel.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return (
            box.left >= 0 &&
            box.right <= innerWidth &&
            document.documentElement.scrollWidth <= innerWidth
          );
        }),
      )
      .toBe(true);
    await expect(
      page
        .locator(".program-heading")
        .getByRole("region", { name: "Massimali di riferimento" }),
    ).toBeVisible();
    const headerBox = (await page.locator(".program-heading").boundingBox())!;
    const panelBox = (await panel.boundingBox())!;
    expect(headerBox.height).toBeLessThanOrEqual(width > 700 ? 44 : 148);
    if (width > 700) {
      expect(panelBox.y + panelBox.height / 2).toBeCloseTo(
        headerBox.y + headerBox.height / 2,
        0,
      );
    }
    await expect(panel.locator(".program-reference-weight").first()).toHaveCSS(
      "font-size",
      "15px",
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`program-maxima-${width}.png`),
      fullPage: true,
    });
    await page
      .getByLabel("Note, riga 1", { exact: true })
      .fill("Riferimenti conservati");
    await page
      .getByRole("button", { name: "Titolo programma", exact: true })
      .click();
    await page.getByRole("menuitemradio", { name: /Altro blocco/ }).click();
    await expect(panel.locator(".program-reference-weight")).toHaveText([
      "200 kg",
      "—",
      "—",
    ]);
    await expect(
      panel.getByText("Non disponibile", { exact: true }),
    ).toHaveCount(2);
    await expect(panel).not.toContainText("9999");
    await expect(page.locator(".intensity-result")).toHaveText("150 kg");
    await page
      .getByRole("button", { name: "Titolo programma", exact: true })
      .click();
    await page.getByRole("menuitemradio", { name: /Blocco forza/ }).click();
    await expect(panel.locator(".program-reference-weight")).toHaveText([
      "180 kg",
      "102,5 kg",
      "220 kg",
    ]);
    const saved = await request(page, "getProgram", {
      id: program.id,
      clientId: program.client_id,
    });
    expect(saved.calculation).toEqual(program.calculation);
    expect(saved.weeks[0].sessions[0].rows[0].notes).toBe(
      "Riferimenti conservati",
    );
    expect((await request(page, "snapshot")).clients[0].maxima).toEqual([]);
  });
}
