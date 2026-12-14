import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("the spectrum can pause, resume and switch to reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const swatch = page.locator(".spectrum .swatch").first();
  await expect(swatch).not.toHaveCSS("animation-name", "none");
  await expect(swatch).toHaveCSS("animation-iteration-count", "1");
  await expect(page.locator(".size-label")).toHaveCSS("opacity", "1");
  const twist = page.locator(".twist").first();
  await expect(twist).toHaveCSS("animation-iteration-count", "infinite");
  await page.getByRole("button", { name: "Pause spectrum animation" }).click();
  await expect(twist).toHaveCSS("animation-play-state", "paused");
  await expect(page.locator(".signals use").first()).toHaveCSS(
    "animation-play-state",
    "paused",
  );
  await page.getByRole("button", { name: "Play spectrum animation" }).click();
  await expect(twist).toHaveCSS("animation-play-state", "running");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(twist).toHaveCSS("animation-name", "none");
  await expect(page.locator(".motion-control")).toBeHidden();
  await expect(swatch).toHaveCSS("animation-name", "none");
  await expect(swatch).toHaveCSS("opacity", "1");
  await expect(page.locator(".size-label")).toHaveCSS("animation-name", "none");
  await expect(page.locator(".size-label")).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "#18243A" }).click();
  await expect(page.locator(".source code")).toContainText("#18243a");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test("hero labels inspect their sample values and the export follows the palette", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  for (const [label, rule] of [
    ["Arial", "body { font-family: Arial, sans-serif; }"],
    ["16px", "body { font-size: 16px; }"],
    ["#294dc4", "button { background-color: #294dc4; }"],
  ] as const) {
    await page
      .getByRole("link", { name: `Inspect ${label} in the sample report` })
      .click();
    await expect(page).toHaveURL(/#sample$/);
    await expect(page.locator(".source code")).toHaveText(rule);
  }
  await page.getByRole("button", { name: "#FFFFFF" }).click();
  await page.getByRole("button", { name: "Dark sample palette" }).click();
  await expect(page.getByRole("button", { name: "#202E49" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".source code")).toHaveText(
    "article { background-color: #202e49; }",
  );
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSS" }).click();
  const css = await readFile(await (await download).path(), "utf8");
  expect(css).toContain("--observed-color-202e49: #202e49;");
  expect(css).not.toContain("#ffffff");
});

test("inspects sample styles and exports the palette without an API", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "design DNA",
  );
  await page.getByRole("link", { name: "View sample report" }).click();
  await expect(page).toHaveURL(/#sample$/);
  const sample = page.getByRole("region", { name: "Sample report" });
  const paper = sample.getByRole("button", { name: "#F4F6FB" });
  await paper.focus();
  await page.keyboard.press("Space");
  await expect(paper).toHaveAttribute("aria-pressed", "true");
  await expect(sample).toContainText("body { background-color: #f4f6fb; }");

  await sample.getByRole("button", { name: /h1/ }).click();
  await expect(sample).toContainText("h1 { font-size: 32px; }");
  await expect(paper).toHaveAttribute("aria-pressed", "false");
  await sample.getByRole("button", { name: /Arial/ }).click();
  await expect(sample).toContainText(
    "body { font-family: Arial, sans-serif; }",
  );

  const download = page.waitForEvent("download");
  await sample.getByRole("link", { name: "Export CSS" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("stylenome-palette.css");
  const css = await readFile(await file.path(), "utf8");
  for (const hex of ["18243a", "294dc4", "f4f6fb", "ffffff"]) {
    expect(css).toContain(`--observed-color-${hex}: #${hex};`);
  }
});

test("offers manual copying when clipboard access is denied", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Copy value" }).click();
  await expect(page.getByRole("status")).toContainText("Select the value");
  await expect(
    page.locator("#sample").getByText(/button \{ background-color: #294dc4/),
  ).toBeVisible();
  await page.getByRole("button", { name: "#18243A" }).click();
  await expect(page.getByRole("status")).toBeEmpty();
});

test("mobile menu closes on Escape and follows section links", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const menu = page.getByRole("navigation").getByRole("button");
  await menu.click();
  await page.keyboard.press("Tab");
  const how = page.getByRole("link", { name: "How it works" });
  await expect(how).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(how).toBeHidden();
  await menu.click();
  await how.click();
  await expect(page).toHaveURL(/#how-it-works$/);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByRole("heading", { name: "How it works" }),
  ).toBeInViewport();
  const readStyles = page
    .locator("summary")
    .filter({ hasText: "Read the styles" });
  await readStyles.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Computed style")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
});
