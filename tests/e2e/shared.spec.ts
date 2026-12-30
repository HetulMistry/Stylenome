import { expect, test } from "@playwright/test";

const hosted = process.env.PUBLIC_STYLENOME_OPEN_SIGNUP === "1";
const createdAt = new Date().toISOString();
const item = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "scan",
  name: "example.com",
  url: "https://example.com/",
  status: "queued",
  failure: null,
  saved: false,
  createdAt,
  progress: null,
  ahead: 3,
  palette: [],
  font: null,
  link: null,
  share: null,
  thumbnail: null,
  rescannedAt: null,
  schedule: null,
  changes: null,
  stats: null,
  usage: null,
};

test("a shared server offers smaller scans and shows the line", async ({
  page,
}) => {
  let asked: unknown;
  let limit = false;
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice("/api/v1".length);
    if (path === "/library/scans") {
      asked = request.postDataJSON();
      if (limit)
        return route.fulfill({
          status: 429,
          json: {
            code: "DAILY_LIMIT",
            message: "You have used your 10 scans.",
          },
        });
      return route.fulfill({ status: 202, json: item });
    }
    if (path === `/library/${item.id}`) return route.fulfill({ json: item });
    return route.fulfill({
      json:
        path === "/auth/session"
          ? {
              email: "ada@example.com",
              name: "Ada",
              devLogin: null,
              maxPages: 30,
            }
          : path === "/library"
            ? [item]
            : [],
    });
  });
  await page.goto("/dashboard?tab=history");
  await expect(page.getByText("Waiting behind 3 scans")).toBeVisible();
  await page.getByRole("button", { name: "New scan" }).click();
  await page.getByLabel("Website address").fill("example.com");
  const pages = page.getByRole("combobox", { name: "Pages to read" });
  await expect(page.locator(".site-form .select")).toContainText(
    "Up to 12 pages",
  );
  await pages.press("ArrowDown");
  await expect(page.getByRole("option")).toHaveText([
    "1 page",
    "Up to 6 pages",
    "Up to 12 pages",
    "Up to 20 pages",
    "Up to 30 pages",
  ]);
  await page.keyboard.press("Escape");
  const send = page.getByRole("button", { name: "Scan website" });
  limit = true;
  await send.click();
  await expect(page.getByRole("dialog")).toContainText(
    "You have used your 10 scans.",
  );
  limit = false;
  await send.click();
  await expect(page).toHaveURL(`/dashboard/${item.id}`);
  expect(asked).toMatchObject({ maxPages: 12, fullText: false });
  await expect(page.getByRole("main")).toContainText(
    "3 scans will start before yours.",
  );
});

test("the theme buttons stay together in every header", async ({ page }) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ json: { email: null, name: null, devLogin: null } }),
  );
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", "/login", "/guides/", "/privacy/"]) {
      await page.goto(path);
      const toggle = await page
        .locator(".masthead .theme-toggle")
        .boundingBox();
      const palette = await page
        .locator(".masthead .theme-palette")
        .boundingBox();
      expect(palette!.x - toggle!.x - toggle!.width, path).toBeLessThan(13);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        path,
      ).toBeLessThanOrEqual(width);
    }
  }
});

test.describe("hosted build", () => {
  test.skip(!hosted, "Requires a build with PUBLIC_STYLENOME_OPEN_SIGNUP=1");
  test("the public pages describe a site that anyone can join", async ({
    page,
  }) => {
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({ json: { email: null, name: null, devLogin: null } }),
    );
    await page.goto("/privacy/");
    const text = page.getByRole("article");
    await expect(text).toContainText("This policy covers");
    await expect(text).toContainText("Server logs record the IP address");
    await expect(text).toContainText("Clerk then stores cookies");
    await expect(text).toContainText("Google Gemini");
    await expect(text).toContainText("Your rights");
    await expect(text).not.toContainText("your installation");
    await expect(text.getByRole("link", { name: /^contact@/ })).toHaveAttribute(
      "href",
      /^mailto:contact@/,
    );
    await page.goto("/terms/");
    await expect(page.getByRole("article")).toContainText("is a free beta");
    await expect(page.locator("#website-owners")).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("main")).not.toContainText(
      "no account with us",
    );
    await page.getByRole("link", { name: "Create free account" }).click();
    await expect(page).toHaveURL(/\/signup\/?$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Create your account",
    );
  });
});
