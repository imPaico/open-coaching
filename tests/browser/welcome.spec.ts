import { expect, test } from "@playwright/test";

for (const width of [320, 390, 768, 1487]) {
  test(`primo avvio a ${width}px, scorciatoie e primo cliente da tastiera`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Sezioni" });
    const add = page.getByRole("button", {
      name: "Aggiungi cliente",
      exact: true,
    });
    const quick = page.getByRole("region", { name: "Accesso rapido" });
    await expect(add).toBeVisible();
    await expect(quick.getByRole("button")).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    for (const [name, section] of [
      [/Catalogo esercizi.*876 esercizi/, "Esercizi"],
      [/Piani di abbonamento/, "Abbonamenti"],
      [/Importa un backup/, "Backup"],
    ] as const) {
      await quick.getByRole("button", { name }).press("Enter");
      await expect(
        page.getByRole("heading", { level: 1, name: section, exact: true }),
      ).toBeVisible();
      await expect(
        nav.getByRole("button", { name: section, exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await nav.getByRole("button", { name: "Clienti", exact: true }).click();
    }
    await add.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(add).toBeFocused();
    await add.press("Enter");
    await page.getByLabel("Nome", { exact: true }).fill("Sara Bianchi");
    await page.getByRole("button", { name: "Salva cliente" }).press("Enter");
    await expect(quick).toHaveCount(0);
    const client = page.getByRole("button", {
      name: "Sara Bianchi",
      exact: true,
    });
    await expect(client).toBeVisible();
    await page.reload();
    await expect(client).toBeVisible();
    await expect(quick).toHaveCount(0);
  });
}

test("menu laterale comprimibile e navigazione su telefono", async ({
  page,
}) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Sezioni" });
  const sidebar = page.getByRole("complementary", {
    name: "Navigazione principale",
  });
  const collapse = page.getByRole("button", { name: "Riduci menu" });
  await expect(collapse).toBeVisible();
  const expandedWidth = (await sidebar.boundingBox())!.width;
  await collapse.press("Enter");
  await expect(
    page.getByRole("button", { name: "Espandi menu" }),
  ).toHaveAttribute("aria-expanded", "false");
  expect((await sidebar.boundingBox())!.width).toBeLessThan(expandedWidth);
  await nav.getByRole("button", { name: "Esercizi" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Esercizi" }),
  ).toBeVisible();
  for (const width of [320, 390, 760, 768, 1024, 1140, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(nav.getByRole("button")).toHaveCount(5);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const box = (await nav.boundingBox())!;
    if (width <= 760) expect(box.y + box.height).toBeCloseTo(800, 0);
    else
      expect(box.x + box.width).toBeLessThanOrEqual(
        (await page.getByRole("main").boundingBox())!.x,
      );
  }
  await page.getByRole("button", { name: "Espandi menu" }).click();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
});
