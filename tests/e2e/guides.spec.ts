import { readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const guides = readdirSync("apps/web/src/pages/guides")
  .filter((file) => file.endsWith(".md"))
  .map((file) => file.slice(0, -3));

test.use({ contextOptions: { reducedMotion: "reduce" } });

const logIn = (page: Page, baseURL: string, fixtureOnly = false) =>
  page.route("**/api/v1/**", (route) =>
    route.fulfill({
      headers: {
        "Access-Control-Allow-Origin": baseURL,
        "Access-Control-Allow-Credentials": "true",
      },
      json: route.request().url().endsWith("/session")
        ? { name: "Reviewer", email: "fixture@example.com", fixtureOnly }
        : [],
    }),
  );

test("guides open beside the sidebar without loading a page", async ({
  page,
  baseURL,
}) => {
  await logIn(page, baseURL!);
  await page.goto("/dashboard?tab=bookmarks");
  const sidebar = page.locator(".dashboard-sidebar");
  const main = page.getByRole("main");
  const tab = main.getByRole("heading", { level: 1 });
  const title = main.getByRole("heading", { level: 2 });
  await expect(tab).toHaveText("Bookmarks");
  const places = () =>
    page
      .locator(".dashboard-sidebar, .dashboard-heading h1, .new-scan")
      .evaluateAll((parts) =>
        parts.map((part) => {
          const { x, y } = part.getBoundingClientRect();
          return [x, y];
        }),
      );
  const before = await places();
  expect(before).toHaveLength(3);
  // Lost if any of the links below loads a document.
  await page.locator("html").evaluate((html) => (html.dataset.kept = ""));

  const early = page.waitForRequest("**/guides.json");
  await sidebar.getByRole("link", { name: "Bookmarks" }).hover();
  await early;
  await sidebar.getByRole("link", { name: "Guides" }).click();
  await expect(page).toHaveURL("/dashboard?tab=guides");
  await expect(tab).toHaveText("Guides");
  await expect(sidebar.locator("[aria-current]")).toHaveText("Guides");
  await expect(title).toHaveText("Extract design tokens from a website");
  expect(await places()).toEqual(before);

  const list = main.getByRole("list", { name: "All guides" });
  await main
    .getByRole("article")
    .getByRole("link", { name: "MCP server" })
    .click();
  await expect(page).toHaveURL(
    "/dashboard?tab=guides&guide=design-system-mcp-server",
  );
  await expect(title).toHaveText(
    "Give a coding agent a design system over MCP",
  );
  await expect(list.locator("[aria-current]")).toContainText("MCP server");
  await page.goBack();
  await expect(title).toHaveText("Extract design tokens from a website");

  const links = list.getByRole("link");
  await expect(links).toHaveCount(guides.length);
  for (const link of await links.all()) {
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(main.locator('a[href^="/guides/"]')).toHaveCount(0);
  }
  await sidebar.getByRole("link", { name: "Bookmarks" }).click();
  await expect(tab).toHaveText("Bookmarks");
  await expect(page.locator("html")).toHaveAttribute("data-kept", "");
});

test("a link to a guide opens it, and it fits a phone", async ({
  page,
  baseURL,
}) => {
  await logIn(page, baseURL!);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const guide of guides) {
    await page.goto(`/dashboard?tab=guides&guide=${guide}`);
    await expect(page.locator(".guide-reader [aria-current]")).toHaveAttribute(
      "href",
      `/dashboard?tab=guides&guide=${guide}`,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      guide,
    ).toBe(320);
  }
});

test("guides stay readable while the API is down", async ({ page }) => {
  await page.route("**/api/v1/**", (route) => route.abort());
  await page.goto("/dashboard?tab=guides");
  await expect(page.getByRole("article")).toBeVisible();
  await expect(page.getByRole("button", { name: "New scan" })).toHaveCount(0);
});

test("a server that only has the fixture keeps its guides", async ({
  page,
  baseURL,
}) => {
  await logIn(page, baseURL!, true);
  await page.goto("/app");
  const sidebar = page.locator(".dashboard-sidebar");
  const scan = page.getByText("Scan the bundled fixture");
  await expect(scan).toBeVisible();
  await sidebar.getByRole("link", { name: "Guides" }).click();
  await expect(page.getByRole("article")).toBeVisible();
  await expect(sidebar.locator("[aria-current]")).toHaveText("Guides");
  await expect(page.getByRole("button", { name: "New scan" })).toHaveCount(0);
  await sidebar.getByRole("link", { name: "Home" }).click();
  await expect(scan).toBeVisible();
});
