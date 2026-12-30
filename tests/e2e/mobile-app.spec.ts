import { expect, test } from "@playwright/test";

const design = {
  id: "fixture",
  name: "A design with a long name that has to wrap",
  url: "https://example.com/",
  createdAt: "2026-01-01T00:00:00Z",
  kind: "scan",
  status: "completed",
  saved: true,
  link: "https://example.com/DESIGN.md",
  palette: ["#132432", "#335566", "#ffffff"],
  stats: { pages: 6, screenshots: 9, components: 87, typeSteps: 6 },
};
const measure = { count: 40, pages: 4 };
const principle = {
  name: "Color carries identity",
  rule: "Use several hues with clear jobs.",
  evidence: "3 saturated colors among 16 measured.",
};
const report = {
  ...design,
  markdown: "# Design",
  colors: [],
  type: [],
  screenshots: [],
  pages: [],
  principles: { summary: "Calm.", design: [principle], ux: [principle] },
  audit: {
    checkedPages: 1,
    pagesWithProblems: 0,
    pages: [
      {
        path: "/pricing/enterprise/plans-and-comparison",
        contrast: { checked: 40, failed: 0, unmeasured: 0, failures: [] },
        focus: { stops: 7, visible: 7, missing: [] },
        images: 4,
        imagesMissingAlt: 0,
        unnamedButtons: 0,
      },
    ],
  },
  layout: {
    pages: 6,
    width: 1440,
    grids: [],
    pairs: [
      { from: "heading", to: "text", gap: 8, share: 0.27, ...measure },
      { from: "text", to: "text", gap: 16, share: 0.44, ...measure },
    ],
  },
};

const screens = [
  "/app",
  "/dashboard?tab=library",
  "/dashboard?tab=history",
  "/dashboard?tab=palettes",
  "/dashboard?tab=bookmarks",
  "/dashboard?tab=agents",
  "/dashboard/fixture",
];

for (const width of [320, 390])
  test.describe(`on a ${width} pixel touch screen`, () => {
    test.use({
      viewport: { width, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    } as Parameters<typeof test.use>[0]);

    test.beforeEach(async ({ page, baseURL }) => {
      await page.route("**/api/v1/**", (route) => {
        const { pathname } = new URL(route.request().url());
        return route.fulfill({
          headers: {
            "Access-Control-Allow-Origin": baseURL!,
            "Access-Control-Allow-Credentials": "true",
          },
          json: pathname.endsWith("/session")
            ? { name: "Reviewer", email: "fixture@example.com" }
            : pathname.endsWith("/library")
              ? [design]
              : pathname.endsWith("/bookmarks")
                ? []
                : report,
        });
      });
    });

    for (const path of screens)
      test(`${path} fits and its buttons suit a finger`, async ({ page }) => {
        await page.goto(path);
        await expect(
          page
            .getByRole("main")
            .getByText(
              path.includes("bookmarks") ? "Page address" : design.name,
            )
            .first(),
        ).toBeVisible();
        const { spilled, small } = await page.evaluate(() => {
          const shown = (element: Element) =>
            element.checkVisibility({ visibilityProperty: true });
          const name = (element: Element) =>
            `${element.className} ${element.textContent}`.slice(0, 80);
          return {
            spilled: [...document.querySelectorAll("main .block, main article")]
              .filter((e) => shown(e) && e.scrollWidth > e.clientWidth + 1)
              .map(name),
            small: [
              ...document.querySelectorAll(
                ".dashboard-shell :is([data-slot=button], .mobile-nav-toggle)",
              ),
            ]
              .filter((e) => shown(e) && e.getBoundingClientRect().height < 44)
              .map(name),
          };
        });
        expect(spilled).toEqual([]);
        expect(small).toEqual([]);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
      });

    test("report labels span the row above side-by-side measurements", async ({
      page,
    }) => {
      await page.goto("/dashboard/fixture");
      for (const name of ["Accessibility", "Layout relationships"]) {
        const row = page
          .getByRole("region", { name })
          .locator("tbody tr")
          .first();
        const label = (await row.locator("th").boundingBox())!;
        expect(label.width, name).toBe((await row.boundingBox())!.width);

        const cells = row.locator("td");
        const first = (await cells.first().boundingBox())!;
        const last = (await cells.last().boundingBox())!;
        expect(first.y).toBeGreaterThanOrEqual(label.y + label.height);
        expect(last.x).toBeGreaterThan(first.x);
        expect(last.y).toBe(first.y);
      }
    });
  });
