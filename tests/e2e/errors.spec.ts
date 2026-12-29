import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const file = readFileSync("apps/web/app/50x.html", "utf8");

/** Answers an address like a gateway whose app is away, until it is back. */
async function away(page: Page, status: number) {
  const state = { back: false, tries: 0 };
  await page.route("**/guides/", (route) => {
    if (route.request().method() === "HEAD") state.tries++;
    return state.back
      ? route.continue()
      : route.fulfill({ status, contentType: "text/html", body: file });
  });
  return state;
}

test("a page opens by itself once the server is back", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const site = await away(page, 502);
  await page.goto("/guides/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Stylenome is not answering",
  );
  await expect(page.getByText(/^502 at \d\d:\d\d:\d\d UTC$/)).toBeVisible();
  await expect(page.getByText("/guides/", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(
    "Refilling the ink. Next try in 4 seconds",
  );
  // Nothing else could be loaded while the server is away.
  expect(new Set(requests).size).toBe(1);
  site.back = true;
  await expect(page).toHaveTitle(
    "Website design extraction guides - Stylenome",
    { timeout: 10_000 },
  );
});

test("a server that stays away is asked less and less often", async ({
  page,
}) => {
  const site = await away(page, 504);
  await page.goto("/guides/");
  const note = page.getByRole("status");
  const again = page.getByRole("link", { name: "Try again" });
  for (const wait of [8, 16, 30]) {
    await again.press("Enter");
    await expect(note).toHaveText(
      `Still no answer. Next try in ${wait} seconds`,
    );
  }
  expect(site.tries).toBe(3);
  site.back = true;
  await again.click();
  await expect(page).toHaveTitle(
    "Website design extraction guides - Stylenome",
  );
});

test("a page that broke waits for the visitor", async ({ page }) => {
  const site = await away(page, 500);
  await page.goto("/guides/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "This page broke on our side",
  );
  await expect(page.getByRole("status")).not.toContainText("Next try");
  expect(site.tries).toBe(0);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByRole("status")).toHaveText("The same error came back");
  await page.getByRole("link", { name: "home page" }).click();
  await expect(page).toHaveURL("/");
});

test("the error page works without scripts and wears the saved theme", async ({
  browser,
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("stylenome-theme", "dark"));
  await away(page, 503);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/guides/");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(18, 18, 21)",
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);

  const plain = await browser.newPage({ javaScriptEnabled: false });
  await away(plain, 502);
  await plain.goto("/guides/");
  await expect(plain.getByText("50x", { exact: true })).toBeVisible();
  await expect(plain.getByRole("link", { name: "Try again" })).toBeVisible();
  await expect(plain.locator('meta[http-equiv="refresh"]')).toHaveCount(1);
  await plain.close();
});

type Answer = { status?: number; json?: unknown; body?: string };

/** Answers the API, and counts what each path was asked. */
async function serve(page: Page, answers: Record<string, Answer>) {
  const asked: Record<string, number> = {};
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname.slice(7);
    asked[path] = (asked[path] ?? 0) + 1;
    return route.fulfill(answers[path] ?? { json: [] });
  });
  return asked;
}
const session = {
  json: { email: "a@example.test", name: "A", devLogin: null },
};
const gateway = { status: 502, body: "<html><h1>502 Bad Gateway</h1></html>" };

test("designs that did not load can be asked for again", async ({ page }) => {
  await page.clock.install();
  const answers: Record<string, Answer> = {
    "/auth/session": session,
    "/library": gateway,
  };
  const asked = await serve(page, answers);
  await page.goto("/dashboard?tab=library");
  const alert = page.getByRole("alert");
  // The app waits a little longer before each of its own tries.
  await expect(async () => {
    await page.clock.runFor(1000);
    await expect(alert).toBeVisible({ timeout: 100 });
  }).toPass();
  await expect(alert).toContainText("Your designs did not load");
  await expect(alert).toContainText("Stylenome is not answering.");
  expect(asked["/library"]).toBe(4);

  answers["/library"] = { json: [] };
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Library");
});

test("a design that is gone says so at once", async ({ page }) => {
  const asked = await serve(page, {
    "/auth/session": session,
    "/library/gone": {
      status: 404,
      json: { code: "NOT_FOUND", message: "Design not found.", requestId: "1" },
    },
  });
  await page.goto("/dashboard/gone");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Design not found");
  await expect(alert.getByRole("link", { name: "All designs" })).toBeVisible();
  expect(asked["/library/gone"]).toBe(1);
});

test("a report explains a session that cannot be checked", async ({ page }) => {
  await serve(page, { "/auth/session": gateway });
  await page.goto("/dashboard/fixture");
  await expect(page.getByRole("alert")).toContainText(
    "This design did not load",
  );
});

test("a screen that breaks leaves a way to go on", async ({ page }) => {
  await serve(page, { "/auth/session": session, "/library": { json: [{}] } });
  await page.goto("/dashboard?tab=palettes");
  await expect(page.getByRole("alert")).toContainText(
    "This page stopped working",
  );
  await page.getByRole("link", { name: "Go to the home page" }).click();
  await expect(page).toHaveURL("/");
});
