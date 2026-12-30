import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const down = "matrix(1, 0, 0, 1, 0, 2)";

async function openSample(page: Page) {
  await page.goto("/");
  const report = page.locator(".report");
  await report.scrollIntoViewIfNeeded();
  // A press before hydration is lost.
  await expect(page.locator("astro-island:has(.report)")).not.toHaveAttribute(
    "ssr",
  );
  return report;
}

test("presses move the control and still count at its very edge", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const report = await openSample(page);
  const toggle = report.locator(".scheme");
  const box = (await toggle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 1);
  await page.mouse.down();
  await expect(toggle).toHaveCSS("transform", down);
  await page.mouse.up();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveCSS("transform", down);
  // The second press lands while the first is still settling.
  await page.mouse.down();
  await page.mouse.up();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toHaveCSS("transform", "none");

  const swatch = report.locator(".palette button").first();
  const chip = (await swatch.boundingBox())!;
  await page.mouse.move(chip.x + 1, chip.y + chip.height / 2);
  await page.mouse.down();
  await expect(swatch).toHaveCSS("scale", "0.97");
  await page.mouse.up();
  await expect(swatch).toHaveAttribute("aria-pressed", "true");
});

test("reduced motion shows a press without moving anything", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const report = await openSample(page);
  const toggle = report.locator(".scheme");
  const shadow = () =>
    toggle.evaluate((button) => getComputedStyle(button).boxShadow);
  await toggle.hover();
  const rest = await shadow();
  await page.mouse.down();
  expect(await shadow()).not.toBe(rest);
  await expect(toggle).toHaveCSS("transform", "none");
  await expect(toggle).toHaveCSS("scale", "none");
  await page.mouse.up();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
});
