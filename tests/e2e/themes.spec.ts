import { expect, test } from "@playwright/test";
import { readThemes } from "../../packages/core/src/themes.js";

test("reads the colors a slow theme fade ends on", async ({ page }) => {
  await page.setContent(`<style>
    * { transition: color 1s, background-color 1s; }
    html { color: #111111; background: #ffffff; }
    html[data-theme="dark"] { color: #eeeeee; background: #101010; }
  </style>
  <main><section><p>Some text that inherits its color.</p></section></main>
  <script>
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) =>
      setTimeout(() => {
        document.documentElement.dataset.theme = e.matches ? "dark" : "light";
      }, 5));
  </script>`);
  const { result } = await readThemes(
    page,
    "/",
    "",
    100,
    new AbortController().signal,
  );
  expect(result.variants[1]!.colors.map(({ hex }) => hex)).toEqual(
    expect.arrayContaining(["#101010", "#eeeeee"]),
  );
});

test("compares theme evidence and motion in a saved design", async ({
  page,
}) => {
  const css = `:root {--brand:#112233} body{background:white;color:black;transition:background-color 1.5s ease-in-out 50ms}
 @media(prefers-color-scheme:dark){body{background:#222;color:white}}
 [data-theme="ocean"] {--brand:#005599}
 [data-theme="ocean"] button{border-radius:15px;animation:rise 2s infinite}
 @keyframes rise{from{transform:translateY(8px)}to{transform:translateY(0)}}
 @media(prefers-reduced-motion: reduce){button{animation:none!important}}
 .dark .missing{color:red}`;
  await page.setContent(
    "<style>" + css + "</style><p>Example</p><button>Save</button>",
  );
  const { result } = await readThemes(
    page,
    "/",
    css,
    50,
    new AbortController().signal,
  );
  expect(result.variants.map((v) => v.name)).toEqual([
    "Default",
    "System dark",
    "ocean",
  ]);
  expect(result.variants[1]?.transitions["body · background-color"]).toContain(
    "1500ms",
  );
  expect(result.variants[2]?.motion["button · rise frames"]).toContain(
    "translateY",
  );
  expect(Object.keys(result.variants[2]!.reduced)).toEqual([
    "body · transition",
  ]);
  expect(await page.locator("html").getAttribute("data-theme")).toBeNull();
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: { email: "fixture@example.test" } }),
  );
  await page.route("**/api/v1/library/fixture", (route) =>
    route.fulfill({
      json: {
        id: "fixture",
        name: "Test design",
        createdAt: "2026-01-01",
        markdown: "Example",
        link: "https://example.test/DESIGN.md",
        palette: [],
        colors: [],
        type: [],
        pages: [],
        screenshots: [],
        themes: {
          version: 1,
          pages: [
            result,
            {
              path: "/plain",
              variants: result.variants.slice(0, 1),
              notes: [],
            },
          ],
        },
      },
    }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard/fixture");
  const panel = page.getByRole("region", { name: "Themes" });
  const ocean = panel.getByRole("button", { name: "ocean" });
  await ocean.focus();
  await ocean.press("Enter");
  await expect(ocean).toBeFocused();
  await expect(ocean).toHaveAttribute("aria-pressed", "true");
  await panel.getByText(/^Style changes/).click();
  await expect(
    panel.getByText("#005599", { exact: true }).first(),
  ).toBeVisible();
  await panel.getByText(/^Animations and transitions/).click();
  await expect(panel.getByText("button · rise frames").first()).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 });
    expect(
      await panel.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
  }
  await panel.getByRole("combobox").press("ArrowDown");
  await page.getByRole("option", { name: "/plain" }).click();
  await expect(panel.getByText(/No alternate theme/)).toBeVisible();
});
