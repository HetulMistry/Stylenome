import { expect, test } from "@playwright/test";

for (const width of [1280, 390]) {
  test(
    "compares component rules and offers design files at " + width,
    async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const group = (value: string) => ({
        kind: "button",
        count: 1,
        variants: [
          {
            count: 1,
            style: { padding: value },
            states: [
              {
                state: "hover",
                selector: ".primary:hover",
                declarations: "padding: " + value,
              },
            ],
          },
        ],
      });
      await page.route("**/api/v1/**", (route) =>
        route.fulfill({
          headers: {
            "Access-Control-Allow-Origin": baseURL!,
            "Access-Control-Allow-Credentials": "true",
          },
          json: route.request().url().endsWith("/session")
            ? { email: "fixture@example.com" }
            : route.request().url().endsWith("/library")
              ? []
              : {
                  id: "fixture",
                  name: "Example",
                  createdAt: "2026-01-01",
                  kind: "scan",
                  status: "completed",
                  markdown: "Design",
                  link: "https://example.com/DESIGN.md",
                  palette: [],
                  colors: [],
                  type: [],
                  screenshots: [],
                  pages: [],
                  brand: {
                    assets: [
                      {
                        kind: "logo",
                        url: "https://example.com/logo.svg",
                        file: "logo.png",
                      },
                    ],
                  },
                  desktopWidth: 1440,
                  components: {
                    components: [group("16px")],
                    breakpoints: [{ width: 390, components: [group("8px")] }],
                  },
                },
        }),
      );
      await page.goto("/dashboard/fixture");
      for (const [name, file] of [
        ["DTCG JSON", "tokens.json"],
        ["CSS variables", "tokens.css"],
        ["Brand kit ZIP", "brand-kit.zip"],
      ] as const)
        expect(
          await page.getByRole("link", { name }).getAttribute("href"),
        ).toContain("/library/fixture/" + file);
      const kit = page.getByRole("link", { name: "Download brand kit" });
      await expect(kit).toBeVisible();
      await expect(kit).toHaveAttribute(
        "href",
        /\/library\/fixture\/brand-kit\.zip$/,
      );
      await page
        .getByRole("heading", { name: "Example", exact: true })
        .click({ button: "right" });
      await expect(
        page.getByRole("menuitem", { name: "Download brand kit" }),
      ).toHaveAttribute("href", (await kit.getAttribute("href"))!);
      await page.keyboard.press("Escape");
      const assets = page.getByText(/Brand assets/);
      const details = assets.locator("..");
      await assets.click();
      await expect(
        page.getByText("https://example.com/logo.svg"),
      ).toBeVisible();
      await assets.press("Enter");
      await expect(details).not.toHaveAttribute("open");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      for (const open of [true, false]) {
        await assets.press("Enter");
        await expect
          .poll(() =>
            details.evaluate(
              (el) => getComputedStyle(el, "::details-content").opacity,
            ),
          )
          .toBe(open ? "1" : "0");
        await expect(assets).toBeFocused();
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      const toggle = page.locator("summary").filter({ hasText: "button" });
      await toggle.focus();
      await toggle.press("Enter");
      await expect(toggle).toBeFocused();
      for (const value of ["16px", "8px"])
        await expect(
          page.getByText("padding: " + value, { exact: false }),
        ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    },
  );
}
