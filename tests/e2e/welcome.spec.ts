import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const email = "new@example.test";
const visitor = { email: null, name: null, devLogin: null };
/** The step that leaves stays in view for a moment, but can't be used. */
const heading = (page: Page) =>
  page.locator(":not([inert]) > h1:visible, .dashboard-heading h1");

/** Answers for a new account, and a record of what the page posts. */
async function serve(
  page: Page,
  session: object = {},
  answer: (path: string) => object | undefined = () => undefined,
) {
  const posted: [string, unknown][] = [];
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice("/api/v1".length);
    if (request.method() === "POST")
      posted.push([path, request.postDataJSON()]);
    return route.fulfill(
      answer(path) ?? {
        json:
          path === "/auth/session"
            ? {
                email,
                name: "New",
                devLogin: null,
                onboarding: true,
                ...session,
              }
            : [],
      },
    );
  });
  return posted;
}

/** Opens the introduction once it answers to clicks. */
async function open(
  page: Page,
  hash = "",
  ...answers: [session?: object, answer?: Parameters<typeof serve>[2]]
) {
  const posted = await serve(page, ...answers);
  await page.goto("/welcome" + hash);
  await expect(page.locator("astro-island:has(.stage)")).not.toHaveAttribute(
    "ssr",
  );
  return posted;
}

test("a new account goes from sign-up to its first scan", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let registered = false;
  const posted = await serve(page, {}, (path) => {
    if (path === "/auth/register") registered = true;
    if (path === "/auth/session" && !registered) return { json: visitor };
    return path === "/library/scans" ? { json: { id: "first" } } : undefined;
  });
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill("New");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("a long password");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL("/welcome");
  await expect(heading(page)).toHaveText("Take a page apart");
  await page.getByRole("link", { name: "Continue" }).press("Enter");
  await expect(heading(page)).toHaveText("Choose a theme");
  await expect(heading(page)).toBeFocused();
  await page.getByRole("button", { name: "Nord" }).click();
  const nord = "rgb(46, 52, 64)";
  await expect(page.locator("body")).toHaveCSS("background-color", nord);
  await page.getByRole("link", { name: "Continue" }).click();

  await expect(heading(page)).toHaveText("Scan your first website");
  const address = page.getByLabel("Website address");
  await page.getByRole("button", { name: "Start scan" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Enter a website address, such as example.com",
  );
  await expect(address).toHaveAttribute("aria-invalid", "true");
  await address.fill("example.com");
  await expect(page.locator(".sheet-name")).toHaveText("example.com");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/dashboard/first");
  expect(posted.slice(1)).toEqual([
    [
      "/library/scans",
      {
        url: "https://example.com",
        maxPages: 12,
        fullText: false,
        motion: true,
      },
    ],
    ["/auth/onboarded", null],
  ]);
  // The theme holds in the rest of the app.
  await expect(page.locator("body")).toHaveCSS("background-color", nord);
});

for (const hash of ["#page", "#theme", "#scan"])
  test(`${hash} can be skipped, even when that cannot be saved`, async ({
    page,
  }) => {
    const posted = await open(page, hash, {}, (path) =>
      path === "/auth/onboarded"
        ? { status: 500, json: { code: "INTERNAL_ERROR", message: "Failed." } }
        : undefined,
    );
    await page.getByRole("link", { name: "Skip to dashboard" }).click();
    await expect(page).toHaveURL("/app");
    await expect(heading(page)).toHaveText("Home");
    expect(posted).toEqual([["/auth/onboarded", null]]);
  });

test("logging in offers the introduction only while it is unfinished", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/login");
  await expect(page).toHaveURL("/welcome");
  await serve(page, { onboarding: undefined });
  await page.goto("/login");
  await expect(page).toHaveURL("/app");
});

test("an emailed link leads a new account to the introduction", async ({
  page,
}) => {
  let ready = false;
  await serve(page, { mail: true }, (path) => {
    if (path === "/auth/login") ready = true;
    return path === "/auth/session" && !ready
      ? { json: { ...visitor, mail: true } }
      : undefined;
  });
  await page.goto(
    `/login#${new URLSearchParams({ email, token: "t".repeat(43) })}`,
  );
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/welcome");
});

test("Back, Forward and a reload keep the step and what was typed", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const progress = page.locator(".welcome-progress");
  await page.getByRole("link", { name: "Continue" }).click();
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(progress).toHaveText("Step 3 of 3");
  await page.getByLabel("Website address").fill("example.com/pricing");
  await page.goBack();
  await expect(heading(page)).toHaveText("Choose a theme");
  await expect(progress).toHaveText("Step 2 of 3");
  await page.goForward();
  await expect(page.getByLabel("Website address")).toHaveValue(
    "example.com/pricing",
  );
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(heading(page)).toHaveText("Choose a theme");
  await page.reload();
  await expect(heading(page)).toHaveText("Choose a theme");
  // Only the step on screen can be reached or read out.
  await expect(page.getByLabel("Website address")).toHaveCount(1);
  await expect(page.getByLabel("Website address")).toBeHidden();
  await expect(page.locator(".beam")).toHaveAttribute("inert");
});

test("the beam reads the sample page with the keyboard and the pointer", async ({
  page,
}) => {
  await open(page);
  const beam = page.getByRole("slider", { name: "Scan position" });
  const note = page.locator(".stage-note");
  await expect(note).toHaveText("Drag the beam to read the page");
  await beam.focus();
  await page.keyboard.press("Home");
  await expect(note).toHaveText("body › background: #f4f6fb");
  await expect(beam).toHaveAttribute(
    "aria-valuetext",
    "body › background: #f4f6fb",
  );
  const box = (await beam.boundingBox())!;
  await page.mouse.move(box.x + 22, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 24, box.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect(note).toHaveText("article › border-radius: 8px");
});

for (const width of [375, 1280])
  test(`a swatch in the deck applies its theme and every button stays put at ${width}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 812 });
    await open(page);
    // What the beam has read covers the page, and must not cover the deck.
    await page.getByRole("slider", { name: "Scan position" }).press("End");
    const next = page.locator(".welcome .actions > :first-child");
    const place = (await next.boundingBox())!;
    await page.getByRole("link", { name: "Continue" }).click();
    await expect(page.getByRole("button", { name: "Light" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await next.boundingBox()).toEqual(place);
    const back = page.getByRole("link", { name: "Back", exact: true });
    const beside = await back.boundingBox();
    const stage = (await page.locator(".stage").boundingBox())!;
    for (const [name, x, y] of [
      ["Nord", 0.563, 0.225],
      ["Dark", 0.689, 0.41],
    ] as const) {
      await page.mouse.click(
        stage.x + stage.width * x,
        stage.y + stage.width * y,
      );
      await expect(page.getByRole("button", { name })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    }
    await page.getByRole("button", { name: "All themes" }).click();
    await expect(
      page.getByRole("dialog", { name: "Theme settings" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Continue" }).click();
    await expect(next).toHaveText("Start scan");
    expect(await next.boundingBox()).toEqual(place);
    expect(await back.boundingBox()).toEqual(beside);
  });

test("a server without public scans offers its sample page", async ({
  page,
}) => {
  const posted = await open(page, "#scan", { fixtureOnly: true }, (path) =>
    path.startsWith("/projects") ? { json: { id: "sample" } } : undefined,
  );
  await expect(heading(page)).toHaveText("Scan the sample page");
  await expect(page.getByLabel("Website address")).toHaveValue(
    "https://stylenome.test/",
  );
  await page.getByRole("button", { name: "Start scan" }).click();
  await expect(page).toHaveURL("/scan?id=sample");
  expect(posted.map(([path]) => path)).toEqual([
    "/projects",
    "/projects/sample/scans",
    "/auth/onboarded",
  ]);
});

test("a refused scan says why and can be tried again", async ({ page }) => {
  let refused = true;
  const posted = await open(page, "#scan", {}, (path) =>
    path === "/library/scans"
      ? refused
        ? {
            status: 400,
            json: { code: "PRIVATE_ADDRESS", message: "Not a public website." },
          }
        : { json: { id: "first" } }
      : undefined,
  );
  await page.getByLabel("Website address").fill("localhost");
  await page.getByRole("button", { name: "Start scan" }).click();
  await expect(page.getByRole("status")).toHaveText("Not a public website.");
  // It is not over until a scan runs.
  expect(posted.map(([path]) => path)).toEqual(["/library/scans"]);
  refused = false;
  await page.getByLabel("Website address").fill("example.com");
  await page.getByRole("button", { name: "Start scan" }).click();
  await expect(page).toHaveURL("/dashboard/first");
});

test("a scan starts once, and Back brings the form back to life", async ({
  page,
}) => {
  const posted = await open(page, "#scan", {}, (path) =>
    path === "/library/scans" ? { json: { id: "first" } } : undefined,
  );
  // An answer without content leaves the browser where it is.
  await page.route("**/dashboard/first", (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.getByLabel("Website address").fill("example.com");
  const scan = page.getByRole("button", { name: "Start scan" });
  await scan.dblclick();
  await expect.poll(() => posted.length).toBe(2);
  await page.getByLabel("Website address").press("Enter");
  await expect(scan).toHaveAttribute("aria-busy", "true");
  expect(posted.map(([path]) => path)).toEqual([
    "/library/scans",
    "/auth/onboarded",
  ]);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow")),
  );
  await expect(scan).toHaveAttribute("aria-busy", "false");
});

test("a visitor who is not logged in is sent to the login page", async ({
  page,
}) => {
  await serve(page, { ...visitor, onboarding: undefined });
  await page.goto("/welcome#scan");
  await expect(page).toHaveURL("/login");
});

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [820, 1180],
  [1280, 720],
] as const)
  test(`every step fits a screen of ${width} by ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    for (const hash of ["page", "theme", "scan"]) {
      await page.goto("/welcome#" + hash);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      // The way on is in view without scrolling, and covers nothing in focus.
      const next = page.locator(".welcome .actions > :first-child");
      await expect(next).toBeInViewport({ ratio: 1 });
      for (const control of await page
        .locator(".welcome-step:not([inert])")
        .locator("button, input")
        .all()) {
        await control.focus();
        const box = (await control.boundingBox())!;
        const bar = (await next.boundingBox())!;
        expect(box.y + box.height).toBeLessThan(bar.y);
      }
    }
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  });

test("the way on works while a theme is still sweeping in", async ({
  page,
}) => {
  await page.emulateMedia({
    colorScheme: "light",
    reducedMotion: "no-preference",
  });
  await open(page, "#theme");
  const next = (await page
    .getByRole("link", { name: "Continue" })
    .boundingBox())!;
  await page.getByRole("button", { name: "Nord" }).click();
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .some(({ effect }) =>
        (effect as KeyframeEffect).pseudoElement?.startsWith(
          "::view-transition",
        ),
      ),
  );
  await page.mouse.click(next.x + 20, next.y + 20);
  await expect(page).toHaveURL("/welcome#scan");
  await expect(heading(page)).toHaveText("Scan your first website");
});

test("quick steps back and forth settle where they end", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page);
  const deck = page.locator(".blade").first();
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => (location.hash = "theme"));
    await page.waitForTimeout(90);
    await page.evaluate(() => (location.hash = "page"));
    await page.waitForTimeout(90);
  }
  await expect(deck).toHaveCSS("rotate", "none");
  await expect(heading(page)).toHaveText("Take a page apart");
  await page.evaluate(() => (location.hash = "theme"));
  await expect(deck).toHaveCSS("rotate", "-42deg");
  await expect(heading(page)).toBeFocused();
});
