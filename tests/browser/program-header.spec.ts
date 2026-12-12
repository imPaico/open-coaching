import { startProgramDay, addProgramWeek } from "../client-navigation";
import { openClient, editProgramName } from "../client-navigation";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const width of [1487, 390, 320]) {
  test(`header essenziale: icone, tastiera e nomi lunghi a ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1058 });
    await page.goto("/");
    await openClient(page);
    await page
      .getByRole("button", { name: "Crea programma", exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "Nome", exact: true })
      .fill("Andrea Pico");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await startProgramDay(page);
    await expect(page.locator(".week-heading")).toHaveCount(0);
    for (const name of [
      "Annulla modifica",
      "Ripristina modifica",
      "Guida della griglia",
    ]) {
      const button = page
        .locator(".program-heading")
        .getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      if (width > 700) {
        const buttonBox = (await button.boundingBox())!;
        const titleBox = (await page
          .getByLabel("Titolo programma")
          .boundingBox())!;
        expect(buttonBox.y + buttonBox.height / 2).toBeCloseTo(
          titleBox.y + titleBox.height / 2,
          0,
        );
      }
    }
    await expect(page.getByRole("tab", { selected: true })).toHaveText(
      "Settimana 1",
    );
    await expect(page.locator(".sheet-help")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Azioni settimana / }),
    ).toHaveCount(0);
    await expect(page.locator(".program-heading")).not.toContainText(
      "sessioni",
    );
    await page.screenshot({
      path: `output/playwright/program-header-default-${width}.png`,
    });
    const title = page.getByLabel("Titolo programma");
    const back = page.getByRole("button", {
      name: "Torna alla cartella",
      exact: true,
    });
    await back.focus();
    await page.keyboard.press("Tab");
    await expect(title).toBeFocused();
    await editProgramName(page);
    const name = "Programma di preparazione con un nome molto lungo "
      .repeat(3)
      .slice(0, 150)
      .trim();
    await title.fill(name);
    await expect(page.getByRole("status")).toHaveText("Salvataggio…");
    await expect(page.getByRole("status")).toHaveText(
      "Salvato sul dispositivo",
    );
    await expect(
      page.getByRole("button", { name: "Stato salvataggio", exact: true }),
    ).toHaveCount(0);
    const settings = page.getByRole("button", {
      name: "Impostazioni blocco",
      exact: true,
    });
    const gearBox = (await settings.boundingBox())!;
    const headerBox = (await page.locator(".program-heading").boundingBox())!;
    expect(gearBox.x + gearBox.width).toBeCloseTo(
      headerBox.x + headerBox.width,
      0,
    );
    const help = page.getByRole("button", {
      name: "Guida della griglia",
      exact: true,
    });
    await help.focus();
    await help.press("Enter");
    await expect(
      page.getByRole("dialog", { name: "Guida della griglia" }),
    ).toContainText("Shift + frecce");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(help).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await addProgramWeek(page);
    await expect(page.getByRole("tab", { selected: true })).toHaveText(
      "Settimana 2",
    );
    await page.getByRole("tab", { name: "Settimana 1", exact: true }).click();
    await expect(page.getByRole("tab", { selected: true })).toHaveText(
      "Settimana 1",
    );
    await page
      .getByRole("tab", {
        name: "Settimana 1",
        exact: true,
      })
      .press("Shift+F10");
    await page
      .getByRole("menuitem", { name: "Rinomina settimana", exact: true })
      .click();
    const weekName = "Settimana di preparazione " + "A".repeat(100);
    await page.getByLabel("Nome settimana").fill(weekName);
    await page.getByRole("button", { name: "Salva nome", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("tab", { selected: true })).toHaveText(
      weekName,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    for (const button of [back, settings, help]) {
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(40);
      expect(box.height).toBeGreaterThanOrEqual(40);
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: `output/playwright/program-header-${width}.png`,
    });
    await back.click();
    await page.getByRole("button", { name, exact: true }).click();
    await expect(title).toHaveText(name);
    await page.reload();
    await openClient(page);
    await page.getByRole("button", { name, exact: true }).click();
    await expect(title).toHaveText(name);
    await expect(page.getByRole("tab", { selected: true })).toHaveText(
      weekName,
    );
  });
}
