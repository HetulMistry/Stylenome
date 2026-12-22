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

test("the header and feature grid fit narrow screens", async ({ page }) => {
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      headers: {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
      },
      json: { email: "a@example.test", name: "A" },
    }),
  );
  await page.goto("/");
  await expect(page.locator(".account")).toHaveText("Dashboard");
  for (const width of [320, 440, 560, 800]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(
      page.getByRole("button", { name: "Open navigation" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
});

test("mobile menu closes on Escape and follows section links", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const main = page.getByRole("navigation", { name: "Main" });
  const menu = main.getByRole("button");
  await menu.click();
  await page.keyboard.press("Tab");
  const how = main.getByRole("link", { name: "How it works" });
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
  await expect(
    page.getByRole("heading", { name: "Measure", level: 3 }),
  ).toBeVisible();
  await expect(
    page.getByText("button { background-color: #294dc4 }"),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
});

test("a right click opens page actions", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const menu = page.getByRole("menu", { name: "Page actions" });
  const right = { button: "right" } as const;

  // The listener is attached on hydration, which can trail the page load.
  await expect(async () => {
    await page.mouse.click(8, 300, right);
    await expect(menu).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(page.getByRole("menuitem", { name: "Home" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(
    page.getByRole("menuitem", { name: "Back to top" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await page.mouse.click(8, 300, right);
  await page.mouse.click(8, 600);
  await expect(menu).toBeHidden();

  // A left click does nothing, and a link adds its own actions.
  await page.mouse.click(8, 300);
  await expect(menu).toBeHidden();
  await page.getByRole("link", { name: "View sample report" }).click(right);
  await expect(
    page.getByRole("menuitem", { name: "Open link in new tab" }),
  ).toBeFocused();
});

test("a library card opens actions for its design", async ({ page }) => {
  // A smooth scroll still running would close the menu.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const item = {
    id: "one",
    kind: "scan",
    name: "example.com",
    url: "https://example.com/",
    status: "completed",
    progress: null,
    failure: null,
    saved: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    palette: ["#294dc4"],
    font: "Arial",
    link: "http://127.0.0.1:4000/d/one/DESIGN.md",
    thumbnail: null,
  };
  const changes: unknown[] = [];
  // Answers for the API, so this needs no server behind the web app.
  await page.route("http://127.0.0.1:4000/api/v1/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = {
      "access-control-allow-origin": new URL(page.url()).origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type",
    };
    if (request.method() === "POST")
      changes.push([pathname, request.postDataJSON()]);
    const json = pathname.endsWith("/session")
      ? { email: "a@example.test", name: "A", devLogin: null }
      : pathname.endsWith("/library")
        ? [item]
        : item;
    await route.fulfill({ headers, json });
  });
  await page.goto("/");
  await expect(page.locator(".account")).toHaveAttribute("href", "/dashboard");
  await page.goto("/dashboard?tab=library");
  await page.getByRole("button", { name: "New scan" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  const card = page.getByRole("link", { name: /example\.com/ });
  const menu = page.getByRole("menu", { name: "Actions for example.com" });
  const actions = page.getByRole("button", {
    name: "More actions for example.com",
  });
  await actions.press("Enter");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actions).toBeFocused();
  const search = page.getByRole("searchbox", { name: "Filter the library" });
  await search.fill("no-such-design");
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toBeFocused();
  await expect(card).toBeVisible();

  // Scrolling closes the menu, so let the page settle before opening it.
  const openMenu = async () => {
    // Retried, because a late scroll after a tab change closes the menu.
    await expect(async () => {
      await card.scrollIntoViewIfNeeded();
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
      await card.click({ button: "right" });
      await expect(menu).toBeVisible({ timeout: 500 });
    }).toPass();
  };

  const kit = menu.getByRole("menuitem", { name: "Download brand kit" });
  await openMenu();
  await expect(kit).toHaveAttribute("href", /\/library\/one\/brand-kit\.zip$/);
  await expect(menu).toBeVisible();
  await expect(page.getByRole("menu")).toHaveCount(1);
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Design name" }).fill("Renamed");
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect
    .poll(() => changes)
    .toContainEqual(["/api/v1/library/one", { name: "Renamed" }]);

  await openMenu();
  await page.getByRole("menuitem", { name: "Rescan website" }).click();
  await expect(menu).toBeHidden();
  await expect
    .poll(() => changes)
    .toContainEqual(["/api/v1/library/one/rescan", null]);

  // A history row, its link included, opens the same actions.
  await page.getByRole("link", { name: "Scan history" }).click();
  await page.getByRole("link", { name: "example.com" }).click({
    button: "right",
  });
  await expect(page.getByRole("menu")).toHaveCount(1);
  await expect(kit).toHaveAttribute("href", /\/library\/one\/brand-kit\.zip$/);
  await expect(
    page.getByRole("menuitem", { name: "Rescan website" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Library" }).click();
  await expect(
    page.getByRole("searchbox", { name: "Filter the library" }),
  ).toBeVisible();

  // Deleting takes a second click.
  await openMenu();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  expect(changes).toHaveLength(2);
  await page.getByRole("menuitem", { name: "Confirm delete" }).click();
  await expect
    .poll(() => changes)
    .toContainEqual(["/api/v1/library/one/delete", null]);
});

for (const width of [375, 1280]) {
  test("bookmarks a page without scanning at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const saved = {
      id: "link",
      url: "https://example.test/pricing#plans",
      createdAt: "2026-01-01T00:00:00Z",
    };
    let entries: (typeof saved)[] = [];
    const writes: string[] = [];
    await page.route("http://127.0.0.1:4000/api/v1/**", async (route) => {
      const req = route.request();
      const { pathname } = new URL(req.url());
      const headers = {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "content-type",
      };
      if (req.method() === "POST") {
        writes.push(pathname);
        entries = pathname.endsWith("/delete") ? [] : [saved];
        return route.fulfill({
          headers,
          json: entries[0] ?? { deleted: true },
        });
      }
      return route.fulfill({
        headers,
        json: pathname.endsWith("/session")
          ? { email: "a@example.test", name: "A", devLogin: null }
          : entries,
      });
    });
    await page.goto("/dashboard?tab=bookmarks");
    await expect(page.getByText("No bookmarks yet")).toBeVisible();
    const input = page.getByLabel("Page address");
    await input.fill("javascript:alert(1)");
    await input.press("Enter");
    await expect(page.getByText(/without credentials/)).toBeVisible();
    await input.fill("example.test/pricing#plans");
    await input.press("Enter");
    const link = page.getByRole("link", { name: /example.test/ });
    await expect(link).toHaveAttribute("href", saved.url);
    await page.getByRole("button", { name: `Scan ${saved.url}` }).click();
    await expect(page.getByLabel("Website address")).toHaveValue(saved.url);
    await page.keyboard.press("Escape");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.getByRole("button", { name: /^Delete / }).click();
    await page.getByRole("button", { name: /Confirm deleting/ }).click();
    await expect(link).toHaveCount(0);
    expect(writes).toEqual([
      "/api/v1/bookmarks",
      "/api/v1/bookmarks/link/delete",
    ]);
  });
}

test("the MCP terminal and the setup picker switch with the keyboard", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const tools = page.getByRole("tablist", { name: "MCP tools" });
  await tools.scrollIntoViewIfNeeded();
  // The islands hydrate as they near the screen.
  await expect(page.locator("astro-island:has(.terminal)")).not.toHaveAttribute(
    "ssr",
  );
  const tokens = tools.getByRole("tab", { name: "get_tokens" });
  await expect(tokens).toHaveAttribute("aria-selected", "true");
  await tokens.focus();
  await page.keyboard.press("ArrowRight");
  const check = tools.getByRole("tab", { name: "check_css" });
  await expect(check).toBeFocused();
  await expect(check).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".terminal-body")).toContainText(
    "2 values are outside the design",
  );

  const setups = page.getByRole("tablist", { name: "Ways to run Stylenome" });
  await setups.scrollIntoViewIfNeeded();
  await expect(
    page.locator("astro-island:has(.workflows)"),
  ).not.toHaveAttribute("ssr");
  const local = setups.getByRole("tab", { name: /Local mode/ });
  await local.focus();
  await page.keyboard.press("ArrowDown");
  await expect(
    setups.getByRole("tab", { name: /Standalone CLI/ }),
  ).toBeFocused();
  await expect(page.locator(".workflow-panel")).toContainText(
    "node apps/cli/dist/index.js scan --out ./data",
  );
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".workflow-panel")).toContainText(
    "docker compose up -d --build",
  );
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});
