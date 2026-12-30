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
  await page.getByRole("button", { name: "Pluck the ribbon" }).press("Enter");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test("hero labels inspect their sample values and the export follows the palette", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  // A label only scrolls to the report until its island is ready.
  await expect(page.locator("astro-island:has(.spectrum)")).not.toHaveAttribute(
    "ssr",
  );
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
  const copy = page.getByRole("button", { name: "Copy value" });
  await copy.scrollIntoViewIfNeeded();
  // A click before hydration is lost.
  await expect(
    page.locator("astro-island").filter({ has: copy }),
  ).not.toHaveAttribute("ssr");
  await copy.click();
  await expect(page.getByRole("status")).toContainText("Select the value");
  await expect(
    page.locator("#sample").getByText(/button \{ background-color: #294dc4/),
  ).toBeVisible();
  await page.getByRole("button", { name: "#18243A" }).click();
  await expect(page.getByRole("status")).toBeEmpty();
});

test("signup requires acceptance and keeps form details while reading policies", async ({
  page,
}) => {
  let registrations = 0;
  await page.route("**/auth/*", (route) => {
    const register = route.request().url().endsWith("/register");
    if (register && route.request().method() === "POST") registrations++;
    return route.fulfill({
      headers: {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
      },
      json: register ? { ok: true } : {},
    });
  });
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill("Test User");
  await page.getByLabel("Email").fill("user@example.test");
  await page.getByLabel("Password", { exact: true }).fill("example-password");
  const accept = page.getByRole("checkbox", { name: /I accept the Terms/ });
  const create = page.getByRole("button", { name: "Create account" });
  await expect(accept).not.toBeChecked();
  await create.click();
  await expect(accept).toBeFocused();
  expect(registrations).toBe(0);

  for (const name of ["Terms and conditions", "Privacy policy"]) {
    const opened = page.waitForEvent("popup");
    await page.getByRole("link", { name }).click();
    const policy = await opened;
    await expect(policy.getByRole("heading", { level: 1 })).toHaveText(name);
    await policy.close();
  }
  await expect(accept).not.toBeChecked();
  await accept.press("Space");
  await create.click();
  await expect.poll(() => registrations).toBe(1);
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

test("sign in, explore the first scan and revisit extracted colors", async ({
  page,
  baseURL,
  context,
}) => {
  let loggedIn = false;
  let scanned = false;
  let fixtureOnly = false;
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const headers = {
      "Access-Control-Allow-Origin": baseURL!,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "content-type",
    };
    if (req.method() === "OPTIONS")
      return route.fulfill({ headers, status: 204 });
    if (req.url().endsWith("/login")) loggedIn = true;
    const json = req.url().endsWith("/library")
      ? scanned
        ? [
            {
              name: "Studio",
              id: "one",
              kind: "scan",
              link: "fixture",
              palette: ["#294dc4"],
              status: "completed",
            },
          ]
        : []
      : { email: loggedIn ? "test@example.test" : null, fixtureOnly };
    return route.fulfill({ headers, json });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/app");
  await expect(page).toHaveURL("/login");
  await page.getByLabel("Email").fill("test@example.test");
  const shuffle = page.getByRole("button", { name: /Shuffle type/ });
  for (const name of ["Persimmon", "Evergreen", "Out of ink", "Ultramarine"]) {
    await shuffle.press("Enter");
    await expect(shuffle).toContainText(name);
  }
  await expect(page.getByLabel("Email")).toHaveValue("test@example.test");
  await page.getByLabel("Password", { exact: true }).fill("fixture-user");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/app");
  const steps = page.getByText("Getting started");
  await expect(steps).toBeVisible();
  const preview = page.getByRole("region", { name: "Palette preview" });
  await preview.getByRole("button", { name: "Next palette" }).press("Enter");
  await expect(preview.getByRole("heading")).toHaveText("Fixture Studio");
  const lifted = preview.locator("[data-lifted=true]");
  await preview.locator("rect").last().hover();
  await expect(lifted).toHaveText("#ffffff");
  await preview
    .getByRole("button", { name: "Copy Fixture Studio #294dc4" })
    .focus();
  await expect(lifted).toHaveText("#294dc4");
  await preview
    .getByRole("button", { name: /Change palette shape/ })
    .press("Space");
  await expect(
    preview.getByRole("button", { name: /soundwave/ }),
  ).toBeVisible();
  await preview.getByRole("button", { name: "Previous palette" }).click();
  await expect(preview.getByRole("heading")).toHaveText("Stylenome");
  await steps.click();
  await expect(page.getByText("View sample report")).toBeHidden();
  await steps.click();
  await expect(page.getByText("View sample report")).toBeVisible();
  await page.getByRole("button", { name: "New scan" }).click();
  await expect(page.getByLabel("Website address")).toBeFocused();
  await page.keyboard.press("Escape");
  scanned = true;
  await page.reload();
  await expect(page.getByText("Recent designs")).toBeVisible();
  await expect(preview.getByRole("heading")).toHaveText("Studio");
  await expect(
    preview.getByRole("link", { name: "Open report" }),
  ).toHaveAttribute("href", "/dashboard/one");
  const sidebar = await page.locator(".dashboard-sidebar").elementHandle();
  await page.getByRole("link", { name: "Palettes" }).click();
  await expect(page).toHaveURL("/dashboard?tab=palettes");
  await page.goBack();
  await expect(preview).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Palettes" })).toBeVisible();
  expect(await sidebar!.evaluate((node) => node.isConnected)).toBe(true);
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  await page.getByRole("button", { name: "Copy Studio #294dc4" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("#294dc4");
  await page.setViewportSize({ width: 375, height: 812 });
  const menu = page.getByRole("button", { name: "Open navigation" });
  await menu.click();
  await page.getByRole("link", { name: "Home", exact: true }).press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("main")).toBeFocused();
  await expect(page.getByRole("main")).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus-visible")).toHaveCSS(
    "outline-style",
    "solid",
  );
  await preview.getByRole("button", { name: "Copy Studio #294dc4" }).click();
  await expect(preview.getByRole("status")).toHaveText("Copied");
  fixtureOnly = true;
  await page.goto("/app");
  await expect(page.getByText("Scan the bundled fixture")).toBeVisible();
  await expect(page.getByRole("link", { name: "Palettes" })).toHaveCount(0);
});

test("the header fits narrow screens and spaces its links evenly on wide ones", async ({
  page,
}) => {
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

  await page.setViewportSize({ width: 1440, height: 812 });
  const [before, after] = await page.evaluate(() => {
    const [logo, links, buttons] = [".wordmark", "nav", ".github"].map((part) =>
      document.querySelector(`header ${part}`)!.getBoundingClientRect(),
    );
    return [links!.left - logo!.right, buttons!.left - links!.right];
  });
  expect(before).toBeCloseTo(after!, 0);
});

test("the trace runs behind the numbers and lights each pass in order", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const passes = page.locator(".passes");
  await passes.evaluate((list) => {
    const top = innerHeight - (innerHeight + list.offsetHeight) * 0.4;
    window.scrollBy({
      top: list.getBoundingClientRect().top - top,
      behavior: "instant",
    });
  });

  await expect
    .poll(() =>
      passes.evaluate((list) => {
        const line = getComputedStyle(list, "::after");
        const end = parseFloat(line.width) * parseFloat(line.scale);
        const nodes = Array.from(list.querySelectorAll(".pass-node"));
        const start = nodes[0]!.getBoundingClientRect().left;
        return nodes.map((node) => {
          const { left, top, width, height } = node.getBoundingClientRect();
          return {
            reached: left - start < end,
            lit: getComputedStyle(node).borderColor === line.backgroundColor,
            visible:
              document.elementFromPoint(left + width / 2, top + height / 2) ===
              node,
          };
        });
      }),
    )
    .toEqual(
      [true, true, false, false].map((lit) => ({
        reached: lit,
        lit,
        visible: true,
      })),
    );
});

test("the strand scrolls the page and names its sections", async ({ page }) => {
  await page.goto("/");
  const strand = page.locator(".strand");
  const tag = strand.locator(".swatch-tag");
  const { width, height } = page.viewportSize()!;
  const x = width - 18;

  // Held by its lit part, the page keeps pace with the pointer.
  await page.mouse.move(x, 10);
  await expect(tag).toHaveText(".hero");
  await page.mouse.down();
  await page.mouse.move(x - 200, 10 + height / 4, { steps: 4 });
  await page.mouse.up();
  const lag = await page.evaluate(
    () => scrollY - document.documentElement.scrollHeight / 4,
  );
  expect(Math.abs(lag)).toBeLessThan(2);

  // Pressed elsewhere, it brings that part of the page into view.
  const section = page.locator("#how-it-works");
  await expect(section).not.toBeInViewport();
  let y = 0;
  do {
    y += 6;
    await page.mouse.move(x, y);
  } while (y < height && (await tag.textContent()) !== "#how-it-works");
  await page.mouse.down();
  await page.mouse.up();
  await expect(section).toBeInViewport();

  await page.getByRole("button", { name: "Change palette" }).click();
  await expect(strand).toHaveCSS("filter", "hue-rotate(155deg)");

  // A narrow window keeps the browser's scrollbar.
  await page.setViewportSize({ width: 700, height });
  await expect(strand).toBeHidden();
});

test("the hero ribbon names a swatch and ripples from it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator("astro-island:has(.spectrum)")).not.toHaveAttribute(
    "ssr",
  );
  await page.locator(".spectrum").hover();
  const tag = page.locator(".spectrum .swatch-tag");
  await expect(tag).toHaveText(/^#[0-9A-F]{6}$/);
  await expect(tag).toHaveCSS("opacity", "1");

  const ripples = () =>
    page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(({ constructor }) => constructor === Animation).length,
    );
  expect(await ripples()).toBe(0);
  await page.getByRole("button", { name: "Pluck the ribbon" }).press("Enter");
  expect(await ripples()).toBe(await page.locator(".swatch").count());
});

test("mobile menu closes on Escape and follows section links", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const main = page.getByRole("navigation", { name: "Main" });
  const menu = main.getByRole("button");
  // A click before hydration is lost.
  await expect(page.locator("astro-island:has(#menu)")).not.toHaveAttribute(
    "ssr",
  );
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
  await expect(page.locator(".account")).toHaveAttribute("href", "/app");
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

  await openMenu();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  expect(changes).toHaveLength(2);
  await page.getByRole("menuitem", { name: "Confirm delete" }).click();
  await expect
    .poll(() => changes)
    .toContainEqual(["/api/v1/library/one/delete", null]);
});

test("the color ribbon filters the library and lifts a design's colors", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const design = (name: string, palette: string[]) => ({
    id: name,
    kind: "scan",
    name,
    url: "https://" + name + "/",
    status: "completed",
    progress: null,
    failure: null,
    saved: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    palette,
    font: "Arial",
    link: "fixture",
    thumbnail: null,
  });
  const items = [
    design("blue.test", ["#ffffff", "#294dc4"]),
    design("red.test", ["#fafafa", "#c42929"]),
  ];
  await page.route("http://127.0.0.1:4000/api/v1/**", (route) =>
    route.fulfill({
      headers: {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
      },
      json: route.request().url().endsWith("/session")
        ? { email: "a@example.test", name: "A", devLogin: null }
        : items,
    }),
  );
  await page.goto("/dashboard?tab=library");
  const cards = page.locator(".cards li");
  const ribbon = page.getByRole("group", { name: "Show designs by color" });
  await expect(ribbon.getByRole("radio")).toHaveCount(3);
  await cards.filter({ hasText: "blue.test" }).hover();
  await expect(ribbon.locator("span[data-lit=true]")).toHaveCount(2);

  const red = ribbon.getByRole("radio", { name: "#c42929, 1 design" });
  await red.click();
  await expect(cards).toHaveText([/red\.test/]);
  await red.click();
  await expect(cards).toHaveCount(2);
  await ribbon.getByRole("radio", { name: "#294dc4, 1 design" }).press("Space");
  await expect(cards).toHaveText([/blue\.test/]);
  await page.getByLabel("Filter the library").fill("red");
  await expect(cards).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(cards).toHaveCount(2);
});

test("a late scan or mashup reply opens the design only on its own tab", async ({
  page,
}) => {
  const design = (id: string) => ({
    id,
    kind: "scan",
    name: id,
    url: "https://example.com/",
    status: "completed",
    progress: null,
    failure: null,
    saved: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    palette: ["#294dc4"],
    font: "Arial",
    link: "fixture",
    thumbnail: null,
  });
  const preview = {
    version: 1,
    colors: { text: "#111111", background: "#ffffff", accent: "#294dc4" },
    dark: null,
    heading: "Arial",
    body: "Arial",
    size: 48,
    mobileSize: 32,
    weight: 600,
    gap: 16,
    radius: 8,
    cardRadius: 8,
    depth: "flat",
    duration: 200,
    components: [],
    breakpoints: [],
    casing: "sentence",
    person: "you",
    warnings: [],
  };
  const items = [design("one"), design("two")];
  let reply = () => {};
  let held = Promise.resolve();
  const hold = () => {
    held = new Promise((resolve) => (reply = resolve));
  };
  await page.route("http://127.0.0.1:4000/api/v1/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = {
      "access-control-allow-origin": new URL(page.url()).origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type",
    };
    if (pathname.endsWith("/suggest"))
      return route.fulfill({ headers, status: 500, json: {} });
    let json: unknown = items;
    if (pathname.endsWith("/session"))
      json = { email: "a@example.test", name: "A", devLogin: null };
    else if (pathname.endsWith("/mashups/page")) json = { html: "" };
    else if (pathname.endsWith("/sources"))
      json = Object.fromEntries(items.map(({ id }) => [id, preview]));
    else if (request.method() === "POST") {
      await held;
      json = design("new-" + items.length);
      items.push(json as (typeof items)[number]);
    }
    await route.fulfill({ headers, json });
  });
  const startScan = async () => {
    await page.getByRole("button", { name: "New scan" }).click();
    await page.getByLabel("Website address").fill("example.com");
    const sent = page.waitForRequest(/\/library\/scans$/);
    await page.keyboard.press("Enter");
    await sent;
  };

  await page.goto("/dashboard?tab=library");
  hold();
  await startScan();
  await page.getByRole("button", { name: "Close scan form" }).click();
  await page.getByRole("link", { name: "Scan history" }).click();
  reply();
  await expect(page.getByRole("link", { name: "new-2" })).toBeVisible();
  await expect(page).toHaveURL("/dashboard?tab=history");

  await page.getByRole("link", { name: "Mashup", exact: true }).click();
  hold();
  const sent = page.waitForRequest(/\/library\/mashups$/);
  await page.getByRole("button", { name: "Create mashup" }).click();
  await sent;
  await page.getByRole("link", { name: "Scan history" }).click();
  reply();
  await expect(page.getByRole("link", { name: "new-3" })).toBeVisible();
  await expect(page).toHaveURL("/dashboard?tab=history");

  await startScan();
  await expect(page).toHaveURL("/dashboard/new-4");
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

test("switching setups keeps the panel and copy button in place", async ({
  page,
}) => {
  await page.goto("/");
  const picker = page.locator(".workflows");
  const tabs = picker.getByRole("tablist");
  const panel = picker.getByRole("tabpanel");
  const copy = panel.getByRole("button", { name: "Copy commands" });
  await picker.scrollIntoViewIfNeeded();
  await expect(
    page.locator("astro-island:has(.workflows)"),
  ).not.toHaveAttribute("ssr");

  for (const width of [1120, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await picker.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    const bounds = await panel.boundingBox();
    const button = await copy.boundingBox();
    if (width === 1120) {
      const list = await tabs.boundingBox();
      expect(bounds).toMatchObject({ y: list!.y, height: list!.height });
    }
    for (const name of [/Standalone CLI/, /Self-hosted stack/, /Local mode/]) {
      await tabs.getByRole("tab", { name }).click();
      await expect(panel).toHaveAccessibleName(name);
      expect(await panel.boundingBox()).toEqual(bounds);
      expect(await copy.boundingBox()).toEqual(button);
    }
  }
});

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
  await expect(page.locator(".workflows").getByRole("tabpanel")).toContainText(
    "node apps/cli/dist/index.js scan --out ./data",
  );
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".workflows").getByRole("tabpanel")).toContainText(
    "docker compose up -d --build",
  );
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test("connects a private design to a coding tool and shows its calls", async ({
  page,
}) => {
  const today = new Date().toISOString();
  const item = {
    id: "a",
    kind: "scan",
    name: "Studio",
    status: "completed",
    saved: true,
    palette: ["#294dc4", "#ffffff"],
    createdAt: today,
    link: "/a/DESIGN.md",
    share: null as object | null,
    usage: null as object | null,
  };
  await page.route("http://127.0.0.1:4000/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const share = {
      createdAt: today,
      link: "http://127.0.0.1:4000/api/v1/share/t/DESIGN.md",
      mcp: "http://127.0.0.1:4000/api/v1/share/t/mcp",
    };
    if (pathname.endsWith("/share")) {
      item.share = share;
      item.usage = {
        lastAt: today,
        days: { [today.slice(0, 10)]: { get_tokens: 3 } },
      };
    }
    return route.fulfill({
      headers: {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "content-type",
      },
      json: pathname.endsWith("/session")
        ? { email: "a@example.test", name: "A", devLogin: null }
        : pathname.endsWith("/share")
          ? share
          : [item],
    });
  });
  await page.goto("/app");
  await expect(page.getByText(/No calls yet/)).toBeVisible();
  await page
    .getByRole("navigation", { name: "Dashboard" })
    .getByRole("link", { name: "Agents" })
    .click();
  await page.getByRole("button", { name: "Create share link" }).click();
  await expect(page.locator(".command code")).toHaveText(
    "claude mcp add --transport http stylenome-studio http://127.0.0.1:4000/api/v1/share/t/mcp",
  );
  await page.getByRole("button", { name: "Cursor" }).click();
  await expect(page.locator(".command code")).toContainText('"mcpServers"');
  await expect(page.getByText("3 calls in 14 days")).toBeVisible();
  await page.locator(".usage-plot li").last().hover();
  await expect(page.locator(".usage-heading p")).toContainText(": 3 calls");
});

test("a design report shows its parts and follows the reader", async ({
  page,
}) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("outside.test")) outside.push(request.url());
  });
  const sent: unknown[] = [];
  const variant = {
    count: 3,
    style: { background: "var(--color-accent)", color: "#ffffff" },
    states: [
      {
        state: "hover",
        selector: "a:hover",
        declarations:
          "background: rgb(1, 2, 3); box-shadow: url(https://outside.test/a)",
      },
    ],
  };
  const item = {
    id: "a",
    kind: "scan",
    name: "Studio",
    url: "https://studio.example/",
    status: "completed",
    saved: true,
    palette: ["#294dc4", "#ffffff"],
    createdAt: "2026-01-01T00:00:00.000Z",
    markdown: "# Studio",
    link: "/a/DESIGN.md",
    colors: [
      { hex: "#294dc4", role: "accent" },
      { hex: "#ffffff", role: "background" },
      { hex: "#ffffff", role: "surface" },
    ],
    type: [{ role: "body", size: 16, weight: 400 }],
    foundations: {
      families: [{ role: "body", name: "Inter", stack: "Inter, sans-serif" }],
      spacing: [8, 16],
      radii: [8],
      shadows: [],
      breakpoints: [768],
    },
    components: {
      components: [{ kind: "button", count: 3, variants: [variant] }],
    },
    pages: [{ path: "/", sections: ["hero", "footer"] }],
    screenshots: [],
  };
  await page.route("http://127.0.0.1:4000/api/v1/**", (route) => {
    const request = route.request();
    if (request.postData()) {
      sent.push(request.postDataJSON());
      Object.assign(item, request.postDataJSON());
    }
    return route.fulfill({
      headers: {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "content-type",
      },
      json: request.url().endsWith("/session")
        ? { email: "a@example.test", name: "A", devLogin: null }
        : request.url().endsWith("/library")
          ? [item]
          : item,
    });
  });
  await page.goto("/dashboard/a");
  await expect(page.getByText("background, surface")).toBeVisible();

  await page.getByRole("button", { name: "Rename" }).click();
  await page
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Atelier");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Atelier");
  expect(sent).toEqual([{ name: "Atelier" }]);

  await page.getByLabel("Sample text").fill("Hello there");
  await expect(page.locator(".specimens")).toContainText("Hello there");

  const link = page
    .getByRole("navigation", { name: "Jump to section" })
    .getByRole("link", { name: "Components" });
  await link.click();
  await expect(link).toHaveAttribute("aria-current", "location");
  await expect(link).toBeInViewport();
  await expect
    .poll(() =>
      link.evaluate((anchor: HTMLElement) => {
        const box = getComputedStyle(anchor.parentElement!, "::before");
        return (
          parseFloat(box.translate) === anchor.offsetLeft &&
          parseFloat(box.width) === anchor.offsetWidth
        );
      }),
    )
    .toBe(true);

  // Scrolling away during a jump marks the section the reader ends up in.
  const links = page
    .getByRole("navigation", { name: "Jump to section" })
    .getByRole("link");
  await links.last().click();
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(links.first()).toHaveAttribute("aria-current", "location");

  const sample = page.locator(".sample-stage > span");
  await expect(sample).toHaveCSS("background-color", "rgb(41, 77, 196)");
  await page.getByRole("button", { name: "hover" }).click();
  await expect(sample).toHaveCSS("background-color", "rgb(1, 2, 3)");
  expect(outside).toEqual([]);

  // The other pages stay one click away, and load as documents of their own.
  await page
    .getByRole("navigation", { name: "Dashboard" })
    .getByRole("link", { name: "Agents" })
    .click();
  await expect(page).toHaveURL(/\/dashboard\?tab=agents/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Agents");
});
