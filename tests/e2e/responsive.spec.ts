import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 320, height: 640 },
  isMobile: true,
  hasTouch: true,
  reducedMotion: "reduce",
});

test.describe("static pages", () => {
  test.use({ javaScriptEnabled: false });

  test("public navigation and reading pages fit a phone without JavaScript", async ({
    page,
  }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(
      nav.getByRole("link", { name: "Sample report" }),
    ).toBeVisible();
    const guides = await page
      .locator('footer a[href^="/guides/"]')
      .evaluateAll((links: HTMLAnchorElement[]) =>
        links.map((link) => link.pathname),
      );
    expect(guides.length).toBeGreaterThan(0);
    for (const path of [
      "/",
      "/guides/",
      ...guides,
      "/privacy/",
      "/terms/",
      "/missing",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        path,
      ).toBe(320);
    }
  });
});

test("landing controls stay reachable across phone and tablet layouts", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 375, 761, 901, 1001]) {
    await page.setViewportSize({ width, height: 640 });
    const clipped = await page
      .locator(".doc-tabs, .mixdemo, .install, .terminal-tabs")
      .evaluateAll((rows) =>
        rows
          .filter((row) => row.scrollWidth > row.clientWidth)
          .map((row) => row.className),
      );
    expect(clipped, `at ${width}px`).toEqual([]);
    const sample = await page.locator('.intro a[href="#sample"]').boundingBox();
    const label = await page.locator(".hex-label").boundingBox();
    expect(
      sample!.x + sample!.width <= label!.x ||
        sample!.y + sample!.height <= label!.y,
      `sample link overlaps the ribbon at ${width}px`,
    ).toBe(true);
  }

  await page.setViewportSize({ width: 320, height: 640 });
  await page
    .getByRole("link", { name: "Inspect Arial in the sample report" })
    .tap();
  await expect(page.locator(".source code")).toHaveText(
    "body { font-family: Arial, sans-serif; }",
  );
  const tools = page.getByRole("tablist", { name: "MCP tools" });
  await tools.scrollIntoViewIfNeeded();
  await expect(page.locator("astro-island:has(.terminal)")).not.toHaveAttribute(
    "ssr",
  );
  await tools.getByRole("tab", { name: "get_design_brief" }).tap();
  await expect(page.locator(".terminal-body")).toContainText(
    "Design philosophy",
  );
});
