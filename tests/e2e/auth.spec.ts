import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const email = "owner@example.test";
const link = `/password#${new URLSearchParams({ email, token: "t".repeat(43) })}`;
const loginRequired = {
  status: 401,
  json: { code: "LOGIN_REQUIRED", message: "Log in to continue." },
};

/** Answers the API and records what the page posts to it. */
async function server(
  page: Page,
  session: object = {},
  answer: (
    path: string,
  ) => { status?: number; json: object } | undefined = () => undefined,
) {
  const posted: Record<string, unknown> = {};
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice("/api/v1".length);
    if (request.method() === "POST") posted[path] = request.postDataJSON();
    const json =
      path === "/auth/session"
        ? { email: null, name: null, devLogin: null, ...session }
        : [];
    return route.fulfill(answer(path) ?? { json });
  });
  return posted;
}

for (const path of ["/app", "/dashboard", "/dashboard/one", "/scan"])
  test(`${path} sends a visitor who is not logged in to the login page`, async ({
    page,
  }) => {
    await server(page);
    await page.goto(path);
    await expect(page).toHaveURL("/login");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Log in");
  });

test("a session that ends while a page is open leads to the login page", async ({
  page,
}) => {
  let ended = false;
  await server(page, {}, (path) => {
    if (path === "/auth/session" && !ended)
      return { json: { email, name: "Owner", devLogin: null } };
    return ended && path !== "/auth/session" ? loginRequired : undefined;
  });
  await page.goto("/scan");
  await page.getByLabel("Page address").fill("example.com");
  ended = true;
  await page.getByRole("button", { name: "Scan page" }).click();
  await expect(page).toHaveURL("/login");
});

test("sign-up with email asks for the password through a link", async ({
  page,
}) => {
  const posted = await server(page, { mail: true }, (path) =>
    path === "/auth/register"
      ? { status: 202, json: { ok: true, emailed: true } }
      : undefined,
  );
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill("Owner");
  await page.getByLabel("Email").fill(email);
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).press("Enter");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Check your inbox");
  await expect(heading).toBeFocused();
  await expect(page.getByRole("main")).toContainText(email);
  expect(posted["/auth/register"]).toEqual({ name: "Owner", email });
});

test("a forgotten password leads to a link and never reveals an account", async ({
  page,
}) => {
  const posted = await server(page, { mail: true });
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/forgot\/?$/);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Check your inbox",
  );
  await expect(page.getByRole("main")).toContainText(
    `If ${email} has an account`,
  );
  expect(posted["/auth/forgot"]).toEqual({ email });
});

test("an emailed link sets a password of at least 12 characters", async ({
  page,
}) => {
  let expired = true;
  let loggedIn = false;
  const posted = await server(page, {}, (path) => {
    if (path === "/auth/session")
      return {
        json: { email: loggedIn ? email : null, mail: true, full: true },
      };
    if (path !== "/auth/password") return;
    if (expired)
      return {
        status: 410,
        json: { code: "LINK_EXPIRED", message: "This link has expired." },
      };
    loggedIn = true;
    return { json: { ok: true } };
  });
  await page.goto(link);
  await expect(page.getByLabel("Email")).toHaveValue(email);
  const password = page.getByLabel("Password", { exact: true });
  const save = page.getByRole("button", { name: "Save password" });
  await password.fill("eleven char");
  await save.click();
  await expect(password).toBeFocused();
  expect(posted["/auth/password"]).toBeUndefined();

  await password.fill("a much newer password");
  await save.click();
  await expect(page.getByRole("alert")).toHaveText("This link has expired.");
  await expect(
    page.getByRole("link", { name: "Reset your password" }),
  ).toBeVisible();
  // This server takes no more accounts, so signing up again is no way out.
  await expect(page.getByRole("link", { name: "sign up" })).toHaveCount(0);
  expired = false;
  await save.click();
  await expect(page).toHaveURL("/app");
  expect(posted["/auth/password"]).toEqual({
    email,
    token: "t".repeat(43),
    password: "a much newer password",
  });

  await page.goto("/password");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "This link is incomplete",
  );
});

test("screens a server cannot serve lead back to the login page", async ({
  page,
}) => {
  await server(page, { full: true });
  for (const path of ["/signup", link]) {
    await page.goto(path);
    await expect(page, path).toHaveURL("/login");
  }
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create" })).toHaveCount(0);
  // Without email there is no reset, so the page says what helps instead.
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/forgot\/?$/);
  await expect(page.getByRole("main")).toContainText(
    "This server does not send email",
  );
  await expect(page.getByRole("button", { name: "Send link" })).toHaveCount(0);
});

test("a logged-in owner can change the password from the sessions dialog", async ({
  page,
}) => {
  const createdAt = new Date().toISOString();
  const current = { id: "a", current: true, createdAt, expiresAt: createdAt };
  await server(page, { email, name: "Owner", mail: true }, (path) =>
    path === "/auth/sessions" ? { json: [current] } : undefined,
  );
  await page.goto("/app");
  // A click before hydration is lost.
  await expect(
    page.locator("astro-island:has(.session-trigger)"),
  ).not.toHaveAttribute("ssr");
  await page.getByRole("button", { name: "Active sessions" }).click();
  await page.getByRole("link", { name: "Change password" }).click();
  await expect(page).toHaveURL(/\/forgot\/?$/);
  await expect(page.getByLabel("Email")).toHaveValue(email);
});
