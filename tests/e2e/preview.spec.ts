import { expect, test, type Page } from "@playwright/test";
import { renderPreview } from "../../packages/dna/src/index.js";
import { siteFixture } from "../site-fixture.js";

async function open(page: Page, baseURL: string) {
  const dna = siteFixture();
  dna.color.colors = [
    { role: "background", hex: "#ffffff", uses: 1 },
    { role: "text", hex: "#1b1b3a", uses: 1 },
    { role: "accent", hex: "#294dc4", uses: 1 },
  ];
  let loads = 0;
  await page.route("**/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith("/preview.html")) {
      loads++;
      return route.fulfill({
        contentType: "text/html",
        headers: { "content-security-policy": "sandbox allow-scripts" },
        body: renderPreview(dna, { theme: "light" }),
      });
    }
    const item = {
      id: "a",
      kind: "scan",
      name: "Studio",
      url: "https://studio.example/",
      status: "completed",
      saved: true,
      palette: ["#294dc4"],
      createdAt: "2026-01-01T00:00:00.000Z",
      markdown: "# Studio",
      link: "/a/DESIGN.md",
      preview: "/api/v1/dna/a/preview.html",
      colors: dna.color.colors,
      type: [],
      pages: [],
      screenshots: [],
    };
    return route.fulfill({
      headers: {
        "access-control-allow-origin": baseURL,
        "access-control-allow-credentials": "true",
      },
      json: pathname.endsWith("/session")
        ? { name: "Reviewer", email: "fixture@example.com" }
        : pathname.endsWith("/library")
          ? [item]
          : item,
    });
  });
  await page.goto("/dashboard/a");
  const block = page.getByRole("region", { name: "Live preview" });
  const sample = page.getByTitle("Sample page in this design");
  await expect(
    sample.contentFrame().getByRole("heading").first(),
  ).toBeVisible();
  return { block, sample, inside: sample.contentFrame(), loads: () => loads };
}

test("the sample page changes theme in place and says when it is worked out", async ({
  page,
  baseURL,
}) => {
  const { block, inside, loads } = await open(page, baseURL!);
  const html = inside.locator("html");
  await expect(html).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await html.evaluate(() => scrollTo(0, 300));
  await block.getByRole("button", { name: "Dark", exact: true }).press("Enter");
  await expect(html).not.toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(html).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(block.getByRole("status")).toContainText("worked out");
  expect(await html.evaluate(() => scrollY)).toBe(300);
  expect(loads()).toBe(1);
  await block.getByRole("button", { name: "Light", exact: true }).click();
  await expect(html).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(block.getByRole("status")).not.toContainText("worked out");
});

test("the sample page is laid out for the chosen screen and fits the report", async ({
  page,
  baseURL,
}) => {
  const { block, sample, inside } = await open(page, baseURL!);
  for (const window of [1280, 320]) {
    await page.setViewportSize({ width: window, height: 800 });
    for (const [name, width] of [
      ["Desktop", 1440],
      ["Tablet", 768],
      ["Phone", 390],
    ] as const) {
      await block.getByRole("button", { name }).click();
      const html = inside.locator("html");
      await expect.poll(() => html.evaluate(() => innerWidth)).toBe(width);
      expect(
        await html.evaluate((e) => e.scrollWidth - e.clientWidth),
      ).toBeLessThanOrEqual(0);
      const [frame, box] = await Promise.all([
        sample.boundingBox(),
        page.locator(".page-frame").boundingBox(),
      ]);
      expect(frame!.width).toBeLessThanOrEqual(box!.width);
      expect(Math.abs(frame!.height - box!.height)).toBeLessThanOrEqual(3);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(window);
    }
  }
  await inside.getByText("Menu", { exact: true }).click();
  const link = inside
    .getByRole("navigation", { name: "Sample menu" })
    .getByRole("link", { name: "Plan" });
  await link.click();
  await expect(link).toBeHidden();
});
