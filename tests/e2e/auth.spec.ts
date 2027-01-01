import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const email = "owner@example.test";
const token = "t".repeat(43);
const link = `#${new URLSearchParams({ email, token })}`;
const lastUsed = (page: Page) =>
  page.locator(".last-used").locator("xpath=..").textContent();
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

async function openSessions(page: Page) {
  await page.goto("/app");
  // A click before hydration is lost.
  await expect(
    page.locator("astro-island:has(.session-trigger)"),
  ).not.toHaveAttribute("ssr");
  await page.getByRole("button", { name: "Active sessions" }).click();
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

test("sign-up needs no password and takes the code from the email", async ({
  page,
}) => {
  let loggedIn = false;
  const posted = await server(page, {}, (path) => {
    if (path === "/auth/session")
      return { json: { email: loggedIn ? email : null, mail: true } };
    if (path === "/auth/register")
      return { status: 202, json: { ok: true, emailed: true } };
    if (path === "/auth/login") loggedIn = true;
    return undefined;
  });
  await page.goto("/login");
  await page.getByRole("link", { name: "Create account" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Owner");
  await page.getByLabel("Email").fill(email);
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).press("Enter");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Check your inbox");
  await expect(heading).toBeFocused();
  expect(posted["/auth/register"]).toMatchObject({ name: "Owner", email });
  expect(posted["/auth/register"]).not.toHaveProperty("password");
  await page.getByLabel("Or enter the code from the email").fill("1234 5678");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/app");
  expect(posted["/auth/login"]).toEqual({ email, code: "12345678" });
});

test("a login link waits for a click and is remembered as the last way in", async ({
  page,
}) => {
  let loggedIn = false;
  const posted = await server(page, {}, (path) => {
    if (path === "/auth/session")
      return { json: { email: loggedIn ? email : null, mail: true } };
    if (path === "/auth/login") loggedIn = true;
    return undefined;
  });
  await page.goto("/login");
  await expect(page.locator(".last-used")).toHaveCount(0);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a login link" }).click();
  await expect(page.getByRole("main")).toContainText(
    `If ${email} has an account`,
  );
  expect(posted["/auth/link"]).toEqual({ email });
  // The link may land in the tab that asked for it.
  await page.evaluate((hash) => (location.hash = hash), link);
  await expect(page.getByRole("main")).toContainText(`Continue as ${email}`);
  expect(posted["/auth/login"]).toBeUndefined();
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/app");
  expect(posted["/auth/login"]).toEqual({ email, token });
  loggedIn = false;
  await page.goto("/login");
  expect(await lastUsed(page)).toContain("Email me a login link");
});

for (const method of ["email", "password"])
  test(`${method} login offers registration with an editable address`, async ({
    page,
  }) => {
    const posted = await server(page, { mail: method === "email" }, (path) =>
      path === "/auth/login"
        ? {
            status: 401,
            json: {
              code: "INVALID_LOGIN",
              message: "The email or password is incorrect.",
            },
          }
        : undefined,
    );
    await page.goto("/login");
    const address = "owner+design@example.test";
    await page.getByLabel("Email", { exact: true }).fill(address);
    if (method === "email") {
      await page.getByRole("button", { name: "Email me a login link" }).click();
      await expect(page.getByText("Check your inbox")).toBeVisible();
    } else {
      await page
        .getByLabel("Password", { exact: true })
        .fill("incorrect-password");
      await page.getByRole("button", { name: "Log in" }).click();
      await expect(
        page.getByText("Haven’t registered this email yet?"),
      ).toBeVisible();
    }
    await page.getByRole("link", { name: "Create account" }).press("Enter");
    const field = page.getByLabel("Email", { exact: true });
    await expect(field).toHaveValue(address);
    await expect(field).toBeEditable();
    expect(new URL(page.url()).search).toBe("");
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    expect(posted["/auth/register"]).toBeUndefined();
  });

for (const [mode, path, action] of [
  ["login", "/auth/link", "Email me a login link"],
  ["signup", "/auth/register", "Create account"],
  ["forgot", "/auth/forgot", "Send link"],
] as const)
  test(`${mode} resends in place and lets the user correct a long email`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 760 });
    const address = "a".repeat(64) + "@" + "b".repeat(58) + ".test";
    let requests = 0;
    const posted = await server(page, { mail: true }, (target) => {
      if (target === path && ++requests === 2)
        return {
          status: 429,
          json: { code: "TOO_MANY_LINKS", message: "Use the newest link." },
        };
      return undefined;
    });
    await page.goto("/" + mode);
    const name = page.getByLabel("Name", { exact: true });
    const field = page.getByLabel("Email", { exact: true });
    if (mode === "signup") {
      await name.fill("Reader");
      await page.getByRole("checkbox").check();
    }
    await field.fill(address);
    await page.getByRole("button", { name: action }).click();
    await expect(page.getByText("Check your inbox")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    const resend = page.getByRole("button", { name: "Send another email" });
    await resend.press("Enter");
    await expect(page.getByText("Use the newest link.")).toBeVisible();
    if (mode !== "forgot")
      await expect(
        page.getByLabel("Or enter the code from the email"),
      ).toBeEditable();
    await resend.click();
    await expect(page.getByText(/Request received/)).toBeVisible();
    expect(requests).toBe(3);
    expect(posted[path]).toEqual(
      mode === "signup"
        ? { email: address, name: "Reader" }
        : { email: address },
    );
    await page.getByRole("button", { name: "Edit email" }).press("Enter");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(address);
    if (mode === "signup") await expect(name).toHaveValue("Reader");
  });

test("invalid email links offer recovery without a credential form", async ({
  page,
}) => {
  const posted = await server(page, { mail: true });
  for (const mode of ["login", "password"]) {
    for (const fragment of [
      `token=${token}`,
      `email=${email}`,
      `email=bad&token=${token}`,
      `email=${email}&token=short`,
    ]) {
      await page.goto(`/${mode}#${fragment}`);
      await expect(page.getByText("This link is incomplete")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Request a new link" }),
      ).toHaveAttribute("href", mode === "password" ? "/forgot" : "/login");
      await expect(page.getByRole("main").locator("form")).toHaveCount(0);
    }
  }
  expect(posted).toEqual({});
});

test("a failed session refresh retries without submitting a used link", async ({
  page,
}) => {
  let logins = 0;
  let offline = true;
  await server(page, { mail: true }, (path) => {
    if (path === "/auth/login") logins++;
    if (path === "/auth/session" && logins)
      return offline
        ? { status: 503, json: { code: "UNAVAILABLE", message: "Try again" } }
        : { json: { email, mail: true, onboarding: true } };
    return undefined;
  });
  await page.goto("/login" + link);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("We couldn’t check your session")).toBeVisible();
  await expect(page).toHaveURL("/login");
  offline = false;
  await page.getByRole("button", { name: "Try again" }).press("Enter");
  await expect(page).toHaveURL(/\/welcome/);
  expect(logins).toBe(1);
});

test("Google comes back logged in, and GitHub explains an unknown address", async ({
  page,
}) => {
  let loggedIn = false;
  let known = true;
  const clerk = `pk_test_${Buffer.from("example.clerk.accounts.dev$").toString("base64")}`;
  const posted = await server(page, {}, (path) => {
    if (path === "/auth/session")
      return { json: { email: loggedIn ? email : null, mail: true, clerk } };
    if (path !== "/auth/clerk") return;
    if (!known)
      return {
        status: 404,
        json: { code: "NO_ACCOUNT", message: "No account here uses it." },
      };
    loggedIn = true;
    return { json: { ok: true } };
  });
  let loads = 0;
  // Stands in for Clerk's script and for the visit to Google.
  await page.route("https://example.clerk.accounts.dev/**", (route) => {
    loads++;
    return route.fulfill({
      contentType: "text/javascript",
      body: `window.Clerk = {
        load: async () => {},
        client: {
          signIn: {
            // Google's visitor is new to Clerk, GitHub's is known there.
            firstFactorVerification: {
              status: location.search === "?google" ? "transferable" : "verified",
            },
            createdSessionId: location.search === "?github" ? "known" : null,
            authenticateWithRedirect: async (options) => {
              sessionStorage.setItem("asked", JSON.stringify(options));
              location.assign(options.redirectUrl);
            },
          },
          signUp: {
            create: async ({ transfer }) => ({ createdSessionId: transfer ? "new" : null }),
          },
        },
        setActive: async ({ session }) => {
          window.Clerk.session = { getToken: async () => session, end: async () => {} };
        },
      };`,
    });
  });
  await page.goto("/login");
  const google = page.getByRole("button", { name: "Continue with Google" });
  await expect(google).toBeVisible();
  // Nothing of Clerk loads before someone asks for it.
  expect(loads).toBe(0);
  await google.click();
  await expect(page).toHaveURL("/app");
  expect(posted["/auth/clerk"]).toEqual({ token: "new", signup: false });
  expect(
    JSON.parse(
      (await page.evaluate(() => sessionStorage.getItem("asked"))) ?? "",
    ).strategy,
  ).toBe("oauth_google");

  loggedIn = false;
  known = false;
  await page.goto("/login");
  expect(await lastUsed(page)).toContain("Google");
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await expect(page.getByRole("alert")).toHaveText("No account here uses it.");
  await expect(page.getByText("Register to continue")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Create account" }),
  ).toHaveAttribute("href", "/signup");
  expect(posted["/auth/clerk"]).toEqual({ token: "known", signup: false });
  await expect(page).toHaveURL("/login");
  expect(await lastUsed(page)).toContain("Google");
});

test("what the browser stores is said where it happens", async ({ page }) => {
  const clerk = "pk_test_key";
  const session: Record<string, unknown> = { mail: true, clerk };
  await server(page, session);
  const cookie = page.getByText("A cookie keeps you signed in");
  const provider = page.getByText("logins use Clerk, which stores its own");
  for (const path of ["/login", "/signup"]) {
    await page.goto(path);
    await expect(cookie).toBeVisible();
    await expect(provider).toBeVisible();
  }
  await page.getByRole("button", { name: "Customize theme" }).click();
  await expect(
    page.getByText("Theme choices are saved in this browser."),
  ).toBeVisible();
  await page.goto("/login" + link);
  await expect(cookie).toBeVisible();
  await page.goto("/forgot");
  await expect(page.getByRole("button", { name: "Send link" })).toBeVisible();
  await expect(cookie).toHaveCount(0);

  delete session.clerk;
  await page.goto("/login");
  await expect(cookie).toBeVisible();
  await expect(provider).toHaveCount(0);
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
  await expect(
    page.getByRole("link", { name: "Create account" }),
  ).toBeVisible();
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
  await page.goto(`/password${link}`);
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
    page.getByRole("link", { name: "Request a new one" }),
  ).toBeVisible();
  expired = false;
  await save.click();
  await expect(page).toHaveURL("/app");
  expect(posted["/auth/password"]).toEqual({
    email,
    token,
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
  await page.goto(`/password${link}`);
  await expect(page).toHaveURL("/login");
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /link|Continue/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("link", { name: "Forgot password?" }),
  ).toHaveCount(0);
  await page.goto("/forgot");
  await expect(page.getByRole("main")).toContainText(
    "This server does not send email",
  );
  await expect(page.getByRole("button", { name: "Send link" })).toHaveCount(0);
});

for (const path of ["/login", "/signup"])
  test(`${path} retries a failed session check before offering credentials`, async ({
    page,
  }) => {
    let offline = true;
    await page.route("**/api/v1/auth/session", (route) =>
      offline
        ? route.abort()
        : route.fulfill({
            json: {
              email: null,
              name: null,
              devLogin: null,
              mail: true,
              full: true,
            },
          }),
    );
    await page.goto(path);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading")).toHaveText(
      "We couldn’t check your session",
    );
    await expect(main.locator("input")).toHaveCount(0);
    await expect(main).not.toContainText("bun run");
    offline = false;
    await main.getByRole("button", { name: "Try again" }).press("Enter");
    await expect(main.getByRole("heading")).toHaveText(
      path === "/login" ? "Log in" : "New accounts are closed",
    );
  });

test("a full server keeps login available and closes sign-up", async ({
  page,
}) => {
  await server(page, { mail: true, full: true });
  await page.goto("/login");
  await expect(page.getByText(/New accounts are closed/)).toBeVisible();
  const create = page.getByRole("link", { name: "Create account" });
  await expect(create).toHaveCount(0);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a login link" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  await expect(create).toHaveCount(0);
  await page.goto("/signup");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(
    "New accounts are closed",
  );
  await expect(main.getByRole("textbox")).toHaveCount(0);
  await expect(
    main.getByRole("link", { name: "Run your own copy" }),
  ).toHaveAttribute("href", /github\.com/);
  await main.getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/login\/?$/);
});

test("a logged-in owner can change the password from the sessions dialog", async ({
  page,
}) => {
  const createdAt = new Date().toISOString();
  const current = { id: "a", current: true, createdAt, expiresAt: createdAt };
  await server(page, { email, name: "Owner", mail: true }, (path) =>
    path === "/auth/sessions" ? { json: [current] } : undefined,
  );
  await openSessions(page);
  await page.getByRole("link", { name: "Change password" }).click();
  await expect(page).toHaveURL(/\/forgot\/?$/);
  await expect(page.getByLabel("Email")).toHaveValue(email);
});

test("deleting an account asks for proof and returns to the homepage", async ({
  page,
}) => {
  const createdAt = new Date().toISOString();
  const current = { id: "a", current: true, createdAt, expiresAt: createdAt };
  let tries = 0;
  const posted = await server(
    page,
    { email, name: "Owner", mail: true },
    (path) => {
      if (path === "/auth/sessions") return { json: [current] };
      if (path === "/auth/delete" && tries++ === 0)
        return {
          status: 401,
          json: { code: "WRONG_CODE", message: "This code is wrong." },
        };
      return undefined;
    },
  );
  await openSessions(page);
  await page.getByRole("button", { name: "Delete account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete account" });
  await expect(dialog).toContainText("It cannot be undone.");
  await dialog.getByRole("button", { name: "Email me a code" }).click();
  const code = dialog.getByLabel(`Code we sent to ${email}`);
  await expect(code).toBeFocused();
  expect(posted["/auth/delete"]).toBeUndefined();
  await code.fill("1111 1111");
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("This code is wrong.");
  await code.fill("1234 5678");
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL("/");
  expect(posted["/auth/delete"]).toEqual({ code: "12345678" });
});
