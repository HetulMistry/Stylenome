import { expect, test } from "@playwright/test";

const clerk = `pk_test_${Buffer.from("example.clerk.accounts.dev$").toString("base64")}`;
const person = (name: string, email: string, old = false) => ({
  id: email,
  name,
  email,
  createdAt: old ? null : new Date(Date.now() - 86_400_000).toISOString(),
  lastLoginAt: old ? null : new Date().toISOString(),
  sessions: old ? 0 : 1,
  designs: old ? 0 : 3,
  ban: old ? { reason: "Spam", until: null } : null,
  warnings: [] as object[],
  note: "",
});
const users = [
  person("Ada Example", "ada@example.com"),
  person("Bo", `${"a-very-long-address-".repeat(3)}@example.com`, true),
];
const gb = 1024 ** 3;
const panel = (users: object[]) => ({
  users,
  scans: [
    {
      id: "a",
      userId: "ada@example.com",
      site: "shop.example",
      status: "failed",
      failure: "The website did not answer.",
      at: new Date().toISOString(),
      shared: false,
      link: null as string | null,
      calls: 0,
      repeats: null,
    },
    {
      id: "b",
      userId: "ada@example.com",
      site: "news.example",
      status: "completed",
      failure: null,
      at: new Date(Date.now() - 1000).toISOString(),
      shared: true,
      link: "https://stylenome.test/api/v1/share/token/DESIGN.md",
      calls: 7,
      repeats: "week",
    },
  ],
  mashups: [] as object[],
  sessions: [
    ["a", "second@example.com", false],
    ["b", "owner@example.com", true],
  ].map(([id, email, current]) => ({
    id,
    email,
    current,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 8 * 3600_000).toISOString(),
  })),
  site: {
    signUpsPaused: false,
    scansPaused: false,
    announcement: "",
    blockedSites: ["bad.example"],
  },
  calls: { [new Date().toISOString().slice(0, 10)]: { get_tokens: 7 } },
  activity: [
    { action: "ban", userId: "former", at: new Date().toISOString() },
    { action: "login", userId: null, at: new Date().toISOString() },
  ],
  totals: { designs: 3, running: 0, queued: 0, failed: 1 },
  limits: {
    accounts: 2000,
    designs: 2000,
    designsEach: 25,
    scansInLine: 20,
    minFreeBytes: 2 * gb,
  },
  server: {
    version: "1.0.0",
    uptime: 90_000,
    disk: { free: 40 * gb, total: 80 * gb },
    memory: { free: 2 * gb, total: 8 * gb },
  },
});

test("the owner logs in with Google, finds a user and logs out", async ({
  page,
}) => {
  let loggedIn = false;
  let refuse = true;
  await page.route("**/api/v1/admin**", (route) =>
    route.fulfill({
      json: { clerk, mail: true, panel: loggedIn ? panel(users) : null },
    }),
  );
  await page.route("**/api/v1/admin/login", (route) => {
    expect(route.request().postDataJSON()).toEqual({ token: "token" });
    if (refuse)
      return route.fulfill({
        status: 403,
        json: { code: "NOT_ADMIN", message: "This address cannot open it." },
      });
    loggedIn = true;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/v1/admin/logout", (route) => {
    loggedIn = false;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("https://example.clerk.accounts.dev/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.Clerk = {
        load: async () => {},
        client: { signIn: {
          firstFactorVerification: { status: "verified" },
          createdSessionId: location.search ? "known" : null,
          authenticateWithRedirect: async ({ redirectUrl }) => location.assign(redirectUrl),
        } },
        setActive: async () => {
          window.Clerk.session = { getToken: async () => "token", end: async () => {} };
        },
      };`,
    }),
  );

  await page.goto("/admin/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
  await expect(page.locator("input[type=password]")).toHaveCount(0);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This address cannot open it.",
  );
  refuse = false;
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");
  await expect(page).toHaveURL(/\/admin\/$/);
  await expect(page.getByLabel("Totals")).toContainText("Gave a result50%");
  await expect(page.getByText("1 sign-up in 30 days")).toBeVisible();
  await expect(page.getByText("2 of 2,000")).toBeVisible();
  await expect(page.getByText("40 GB free of 80 GB")).toBeVisible();
  await expect(page.getByText("running for 1 day")).toBeVisible();
  await page.getByRole("link", { name: "Designs", exact: true }).click();
  await expect(page.getByText("The website did not answer.")).toBeVisible();
  await page.getByLabel("Failed only").check();
  await expect(page.getByText("news.example")).toHaveCount(0);
  await page.getByRole("link", { name: "Users" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText(
    "2 users",
  );
  await expect(
    page.getByRole("cell", { name: "Unknown" }).first(),
  ).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  for (const tab of [
    "overview&days=90",
    "scans",
    "site",
    "activity",
    "users",
  ]) {
    await page.goto(`/admin/?tab=${tab}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      tab,
    ).toBeLessThanOrEqual(320);
  }

  const filter = page.getByRole("searchbox", { name: "Filter users" });
  await filter.fill("ADA@");
  await expect(page.getByRole("main").getByRole("status")).toHaveText(
    "1 of 2 users",
  );
  await expect(page.getByText("ada@example.com")).toBeVisible();
  await filter.fill("nobody");
  await expect(page.getByText("No user matches this search.")).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin");

  let asked: unknown;
  let proof: unknown;
  await page.route("**/api/v1/admin/link", (route) => {
    asked = route.request().postDataJSON();
    return route.fulfill({ status: 202, json: { ok: true } });
  });
  await page.route("**/api/v1/admin/login", (route) => {
    proof = route.request().postDataJSON();
    loggedIn = true;
    return route.fulfill({ json: { ok: true } });
  });
  await page.getByLabel("Email").fill("owner@example.com");
  await page.getByRole("button", { name: "Email me a login link" }).click();
  await expect(page.getByText("a link is on the way")).toBeVisible();
  expect(asked).toEqual({ email: "owner@example.com" });
  await page.goto("about:blank");
  await page.goto("/admin/#link=secret");
  const enter = page.getByRole("button", { name: "Log in", exact: true });
  await expect(enter).toBeVisible();
  expect(proof).toBeUndefined();
  await enter.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");
  expect(proof).toEqual({ link: "secret" });
  await expect(page).toHaveURL(/\/admin\/$/);
});

test("the owner warns, bans and unbans a user, and deletes one after typing their email", async ({
  page,
}) => {
  const people = [person("Ada Example", "ada@example.com")];
  const calls: [string, unknown][] = [];
  await page.route("**/api/v1/admin**", (route) =>
    route.fulfill({ json: { clerk, mail: true, panel: panel(people) } }),
  );
  await page.route("**/api/v1/admin/users/**", (route) => {
    const path = new URL(route.request().url()).pathname.split("/").at(-1)!;
    calls.push([path, route.request().postDataJSON()]);
    if (path === "delete") people.length = 0;
    else if (path === "warn")
      people[0]!.warnings = [
        {
          id: "w",
          message: "Stop it.",
          at: new Date().toISOString(),
          seen: false,
        },
      ];
    else
      people[0]!.ban = path === "ban" ? { reason: "Spam", until: null } : null;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/admin/?tab=users");
  await page.getByRole("button", { name: "Manage ada@example.com" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Warn", exact: true }).click();
  const send = dialog.getByRole("button", { name: "Send warning" });
  await expect(send).toBeDisabled();
  await dialog.getByLabel("What should this user know").fill("Stop it.");
  await send.click();
  await expect(dialog.getByRole("status")).toHaveText("Warning sent.");
  await expect(dialog.getByText("Not confirmed yet")).toBeVisible();
  await dialog.getByRole("button", { name: "Ban", exact: true }).click();
  await dialog.getByLabel("Reason, shown when").fill("Spam");
  await dialog.getByRole("combobox", { name: "How long" }).press("ArrowDown");
  await page.getByRole("option", { name: "Until I lift it" }).click();
  await dialog.getByRole("button", { name: "Ban user" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Banned and logged out.");
  await expect(dialog.getByText("Banned for good")).toBeVisible();
  await dialog.getByRole("button", { name: "Unban" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Ban lifted.");
  const remove = dialog.getByRole("button", { name: "Delete user" });
  const typed = dialog.getByRole("textbox");
  await typed.fill("someone@example.com");
  await expect(remove).toBeDisabled();
  await typed.fill("ada@example.com");
  await remove.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Nobody has signed up yet.")).toBeVisible();
  expect(calls).toEqual([
    ["warn", { message: "Stop it." }],
    ["ban", { reason: "Spam", days: null }],
    ["unban", null],
    ["delete", { email: "ada@example.com" }],
  ]);
});

test("finds failed scans, inspects a user and ends just one session", async ({
  page,
}) => {
  const ada = { ...users[0]!, id: "ada", sessions: 2 };
  const data = panel([ada]);
  data.scans[0]!.userId = ada.id;
  data.scans[1]!.failure = "Content unavailable";
  data.server.disk.free = gb;
  const sessions = ["first", "second"].map((id, i) => ({
    id,
    createdAt: new Date(Date.now() - i * 86_400_000).toISOString(),
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    current: false,
  }));
  await page.route("**/api/v1/admin", (route) =>
    route.fulfill({ json: { clerk, panel: data } }),
  );
  await page.route("**/api/v1/admin/users/ada/sessions", (route) =>
    route.fulfill({ json: sessions }),
  );
  await page.route(
    "**/api/v1/admin/users/ada/sessions/first/revoke",
    (route) => {
      expect(route.request().method()).toBe("POST");
      sessions.shift();
      ada.sessions--;
      return route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto("/admin/");
  await expect(page.getByRole("alert")).toContainText("at least 2 GB");
  await page.getByRole("link", { name: /Failed 1/ }).click();
  await expect(page.getByLabel("Failed only")).toBeChecked();
  await expect(page.getByText("news.example")).toHaveCount(0);
  await page.getByLabel("With warnings only").check();
  await expect(page.getByText("Content unavailable")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("searchbox").fill("answer");
  await page.getByRole("link", { name: "ada@example.com" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "View 2 sessions" }).click();
  const end = dialog.getByRole("button", { name: "End session" });
  await expect(end).toHaveCount(2);
  await end.first().click();
  await expect(dialog.getByRole("status")).toHaveText("Session ended.");
  await expect(end).toHaveCount(1);
  await dialog.getByRole("link", { name: "View all designs" }).click();
  await expect(page.getByText("shop.example")).toBeVisible();
  await expect(page.getByText("news.example")).toHaveCount(0);
  await page.getByRole("link", { name: "Show all designs" }).click();
  await expect(page.getByText("news.example")).toBeVisible();
});

test("pages, sorts and filters accounts and reviews recent actions", async ({
  page,
}) => {
  const people = Array.from({ length: 23 }, (_, i) => ({
    ...person(`Person ${i}`, `person${i}@example.com`),
    designs: i,
  }));
  people[1]!.ban = { reason: "Spam", until: null };
  const data = panel(people);
  await page.route("**/api/v1/admin", (route) =>
    route.fulfill({ json: { clerk, panel: data } }),
  );
  await page.goto("/admin/?tab=users");
  await expect(page.getByRole("rowheader")).toHaveCount(20);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("rowheader")).toHaveCount(3);
  await page.getByRole("combobox", { name: "Sort users" }).press("ArrowDown");
  await page.getByRole("option", { name: "Most designs" }).click();
  await expect(page.getByRole("rowheader").first()).toHaveText("Person 22");
  await page.getByLabel("Banned only").check();
  await expect(page.getByRole("rowheader")).toHaveCount(1);
  await page.getByLabel("Warned only").press("ArrowRight");
  await expect(page.getByRole("rowheader")).toHaveCount(20);
  const manage = page.getByRole("button", {
    name: "Manage person22@example.com",
  });
  await manage.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(manage).toBeFocused();
  await page.getByRole("link", { name: "Activity" }).click();
  await page.getByLabel("Account changes only").check();
  await expect(page.getByText("Admin logged in")).toHaveCount(0);
  await expect(page.getByText("Deleted account")).toBeVisible();
});

test("an admin ends another session of the panel, but not their own", async ({
  page,
}) => {
  const data = panel(users);
  await page.route("**/api/v1/admin", (route) =>
    route.fulfill({ json: { clerk, panel: data } }),
  );
  await page.route("**/api/v1/admin/sessions/a/revoke", (route) => {
    data.sessions.shift();
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/admin?tab=site");
  await expect(page.getByText("This session")).toBeVisible();
  const end = page.getByRole("button", { name: /^End session of/ });
  await expect(end).toHaveCount(1);
  await end.click();
  await expect(page.getByText("Admin session ended.")).toBeVisible();
  await expect(end).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "End all other sessions" }),
  ).toBeDisabled();
});

test("keeps the last data during refresh errors and hides it on session expiry", async ({
  page,
}) => {
  let status = 200;
  let expired = false;
  await page.route("**/api/v1/admin", (route) =>
    route.fulfill({
      status,
      json:
        status === 200
          ? { clerk, panel: expired ? null : panel(users) }
          : { code: "INVALID_REQUEST", message: "Try later." },
    }),
  );
  await page.goto("/admin/?tab=users");
  await page.getByRole("searchbox").fill("Ada");
  status = 429;
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("alert")).toContainText("Refresh failed");
  await expect(page.getByRole("rowheader")).toHaveCount(1);
  status = 200;
  expired = true;
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin");
  await expect(page.getByText("Ada Example")).toHaveCount(0);
});

test("charts a chosen time and opens the scans behind it", async ({ page }) => {
  const data = panel(users);
  const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
  data.scans.push({ ...data.scans[1]!, id: "c", site: "old.example", at: old });
  await page.route("**/api/v1/admin", (route) =>
    route.fulfill({ json: { clerk, mail: true, panel: data } }),
  );
  await page.goto("/admin/");
  const totals = page.getByLabel("Totals");
  await expect(totals).toContainText("Scans2+1 vs previous 30 days");
  await expect(
    page.getByRole("img", { name: "50% of finished scans gave a result" }),
  ).toBeVisible();
  await expect(page.getByText("7 calls in 30 days")).toBeVisible();
  await page.getByLabel("90 days").check();
  await expect(totals).toContainText("Scans3");
  await page.reload();
  await expect(page.getByLabel("90 days")).toBeChecked();

  // The chart is one tab stop, and arrow keys move between its days.
  const days = page.locator(".admin-scans ol a");
  await expect(days).toHaveCount(2);
  await expect(page.locator(".admin-scans ol a[tabindex='0']")).toHaveCount(1);
  await days.last().focus();
  await page.keyboard.press("ArrowLeft");
  await expect(days.first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("old.example")).toBeVisible();
  await expect(page.getByRole("rowheader")).toHaveCount(1);

  await page.goto("/admin/");
  await page.getByRole("link", { name: "The website did not answer." }).click();
  await expect(page.getByRole("searchbox")).toHaveValue(
    "The website did not answer.",
  );
  await expect(page.getByRole("rowheader")).toHaveCount(1);
});

test("finds a reported design by its link, moderates it and controls the site", async ({
  page,
}) => {
  const data = panel(users);
  const calls: [string, unknown][] = [];
  await page.route("**/api/v1/admin", (route) =>
    route.fulfill({ json: { clerk, mail: true, panel: data } }),
  );
  await page.route("**/api/v1/admin/designs/**", (route) => {
    const action = new URL(route.request().url()).pathname.split("/").at(-1)!;
    calls.push([action, null]);
    if (action === "unshare") data.scans[1]!.link = null;
    if (action === "remove") data.scans.splice(1, 1);
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/v1/admin/site", (route) => {
    const change = route.request().postDataJSON();
    calls.push(["site", change]);
    Object.assign(data.site, change);
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/admin/?tab=scans");
  const search = page.getByRole("searchbox");
  await search.fill("https://stylenome.test/api/v1/share/token/mcp");
  await expect(page.getByRole("rowheader")).toHaveCount(1);
  await page.getByRole("button", { name: /^Manage news.example/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("link", { name: "Open shared design" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Block website" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Website blocked.");
  await dialog.getByRole("button", { name: "Stop sharing" }).click();
  await expect(dialog).toHaveCount(1);
  await expect(dialog.getByText("Not shared")).toBeVisible();
  await dialog.getByRole("button", { name: "Delete design" }).click();
  await dialog.getByRole("button", { name: "Delete for good" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("link", { name: "Site", exact: true }).click();
  await page.getByRole("button", { name: "Pause sign-ups" }).click();
  await expect(page.getByText("Sign-ups are paused.")).toBeVisible();
  await page.getByLabel("Shown on the dashboard").fill("Maintenance tonight");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Announcement published.")).toBeVisible();
  await page.getByRole("button", { name: "Unblock bad.example" }).click();
  await expect(page.getByText("Website unblocked.")).toBeVisible();
  expect(calls).toEqual([
    ["site", { blockedSites: ["bad.example", "news.example"] }],
    ["unshare", null],
    ["remove", null],
    ["site", { signUpsPaused: true }],
    ["site", { announcement: "Maintenance tonight" }],
    ["site", { blockedSites: ["news.example"] }],
  ]);
});

test("a user reads a warning and an announcement on the dashboard", async ({
  page,
}) => {
  let warned = true;
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      json: {
        email: "ada@example.com",
        name: "Ada",
        devLogin: null,
        announcement: "Maintenance tonight",
        ...(warned && {
          warnings: [
            {
              id: "w",
              message: "Stop it.",
              at: new Date().toISOString(),
            },
          ],
        }),
      },
    }),
  );
  await page.route("**/api/v1/library", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/v1/auth/warnings/w/confirm", (route) => {
    warned = false;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/dashboard?tab=history");
  const warning = page.getByRole("region", { name: "Warning" });
  await expect(warning).toContainText("Stop it.");
  await expect(page.getByText("Maintenance tonight")).toBeVisible();
  await warning.getByRole("button", { name: "I understand" }).click();
  await expect(warning).toHaveCount(0);
  await expect(page.getByText("Maintenance tonight")).toBeVisible();
});
