import { expect, test } from "@playwright/test";

test("renders the workspace placeholder", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Stylenome" })).toBeVisible();
});
