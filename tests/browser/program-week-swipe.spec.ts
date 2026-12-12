import { test, expect } from "@playwright/test";
import {
  openClient,
  startProgramDay,
  addProgramWeek,
} from "../client-navigation";
test("wheel scrolls the table without changing weeks; tabs remain available", async ({
  page,
}) => {
  await page.goto("/");
  await openClient(page);
  await page
    .getByRole("button", { name: "Crea programma", exact: true })
    .click();
  await page.getByLabel("Nome", { exact: true }).fill("Scorrimento");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await startProgramDay(page);
  await page.getByLabel("Sets, riga 1", { exact: true }).fill("4");
  await addProgramWeek(page);
  const first = page.getByRole("tab", { name: "Settimana 1", exact: true });
  await first.click();
  const region = page.getByRole("region", { name: /^Griglia/ });
  await region.hover();
  await page.mouse.wheel(450, 0);
  await expect
    .poll(() => region.evaluate((node) => node.scrollLeft))
    .toBeGreaterThan(0);
  await expect(first).toHaveAttribute("aria-selected", "true");
  const prevented = await region.evaluate((node) =>
    [
      { deltaX: 100, deltaY: 0 },
      { deltaX: 0, deltaY: 120 },
      { deltaX: 120, ctrlKey: true },
    ].map((init) => {
      const e = new WheelEvent("wheel", {
        ...init,
        bubbles: true,
        cancelable: true,
      });
      node.dispatchEvent(e);
      return e.defaultPrevented;
    }),
  );
  expect(prevented).toEqual([false, false, false]);
  await expect(page.locator(".week-panel")).toHaveCSS("transform", "none");
  await page.getByRole("tab", { name: "Settimana 2", exact: true }).click();
  await expect(first).toHaveAttribute("aria-selected", "false");
});
