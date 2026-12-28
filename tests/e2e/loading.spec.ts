import { gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

function scripts(page: Page) {
  const found = new Map<string, Promise<Buffer>>();
  page.on("response", (response) => {
    if (response.request().resourceType() === "script")
      found.set(response.url(), response.body());
  });
  return {
    async text() {
      return (await Promise.all(found.values())).join("\n");
    },
    async gzipKb() {
      const bodies = await Promise.all(found.values());
      return (
        bodies.reduce((sum, body) => sum + gzipSync(body).length, 0) / 1000
      );
    },
  };
}

async function answer(page: Page, email: string | null) {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/session"))
      return route.fulfill({ json: { email, name: email, devLogin: null } });
    if (path.endsWith("/library")) return route.fulfill({ json: [] });
    return route.fulfill({ status: 404, json: { message: "None." } });
  });
}

// `bun run benchmark:web` prints the current sizes. Each budget leaves a little
// room above them, so a new dependency on first load has to be a decision.
for (const [path, email, budgetKb] of [
  ["/", null, 110],
  ["/login", null, 108],
  ["/welcome", "fixture@example.test", 107],
  ["/scan", "fixture@example.test", 109],
  ["/dashboard", "fixture@example.test", 115],
] as const)
  test(`first load of ${path} stays within its script budget`, async ({
    page,
  }) => {
    const loaded = scripts(page);
    await answer(page, email);
    await page.goto(path, { waitUntil: "networkidle" });
    expect(await loaded.gzipKb()).toBeLessThan(budgetKb);
    // The validation library belongs to the API.
    expect(await loaded.text()).not.toContain("ZodError");
  });

test("the scan form loads its dropdown when it opens", async ({ page }) => {
  await answer(page, "fixture@example.test");
  await page.goto("/dashboard", { waitUntil: "networkidle" });
  await expect(page.locator("#pages")).toHaveCount(0);
  await page.getByRole("button", { name: "New scan" }).click();
  const pages = page.getByRole("combobox", { name: "Pages to read" });
  await pages.press("ArrowDown");
  await page.getByRole("option", { name: "Up to 12 pages" }).click();
  await expect(page.locator(".site-form .select")).toContainText(
    "Up to 12 pages",
  );
});

test("a theme switch works with its effect and without it", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({
    colorScheme: "light",
    reducedMotion: "no-preference",
  });
  await answer(page, null);
  const root = page.locator("html");
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(root).toHaveAttribute("data-theme", "dark");

  // The effects are a separate download. The switch must not depend on it.
  await page.evaluate(() => localStorage.clear());
  await page.route(/\/players\.[\w-]+\.js/, (route) => route.abort());
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(root).toHaveAttribute("data-theme", "dark");
  expect(errors).toEqual([]);
});
