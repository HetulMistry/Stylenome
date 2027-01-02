import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openAdmin } from "../../apps/api/src/admin.js";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccounts } from "../../apps/api/src/auth.js";
import type { Clerk } from "../../apps/api/src/clerk.js";
import { Library } from "../../apps/api/src/library.js";
import { MemoryStore } from "../../apps/api/src/memory.js";
import { loadConfig } from "@stylenome/config";
import { siteFixture } from "../site-fixture.js";

const site = "https://stylenome.test";
const origin = "https://admin.stylenome.test";
const owner = "owner@example.com";
const second = "second@example.com";
/** Tokens name the person here. The checks on real ones are in clerk.test.ts. */
const clerk: Clerk = {
  key: "pk_test_key",
  identify: vi.fn(async (token: string) => ({ email: token, name: "Ada" })),
};
let root: string;
let app: Awaited<ReturnType<typeof createApp>>;
let account: LocalAccounts;
let library: Library;
/** Holds a scan until it is stopped. */
let slow = false;
let sent: string[][];

async function open(emails: string[] | undefined = [owner, second]) {
  account = await LocalAccounts.open(root, { secure: true, clerk });
  library = await Library.open({
    root: join(root, "library"),
    publicUrl: site,
    hidden: (id) => account.banned(id),
    admit: (url) => account.site.requireScans(url),
    scan: async ({ signal }) => {
      if (slow)
        await new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(new Error("closed"))),
        );
      return { dna: siteFixture(), shots: [] };
    },
    onError: () => undefined,
  });
  app = await createApp({
    library,
    db: new MemoryStore(
      async () => undefined as never,
      () => undefined,
    ),
    enqueue: async () => null,
    origin: site,
    auth: { account },
    admin: openAdmin(emails, origin, clerk, root, async (...mail) => {
      sent.push(mail as string[]);
    }),
  });
}
const login = (token: string, from: string | undefined = origin) =>
  app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    headers: from ? { origin: from } : {},
    payload: { token },
  });
const read = (headers: Record<string, string> = {}) =>
  app.inject({ url: "/api/v1/admin", headers });
const cookieOf = (response: Awaited<ReturnType<typeof login>>) =>
  String(response.headers["set-cookie"]).split(";")[0]!;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "stylenome-admin-"));
  sent = [];
  slow = false;
  await open();
});
afterEach(async () => {
  vi.useRealTimers();
  await app.close();
  await rm(root, { recursive: true, force: true });
});

it("shows the owner every account, without any secret", async () => {
  await account.register({ email: "one@example.com", name: "One", password });
  const response = await login(owner);
  expect(clerk.identify).toHaveBeenLastCalledWith(owner, origin);
  expect(String(response.headers["set-cookie"])).toMatch(
    /^stylenome_admin=[\w-]{43}; Path=\/api\/v1\/admin; HttpOnly; SameSite=Strict; Max-Age=28800; Secure$/,
  );
  const list = await read({ cookie: cookieOf(response) });
  expect(list.headers["cache-control"]).toBe("no-store");
  expect(list.json().panel.users).toEqual([
    {
      id: expect.any(String),
      email: "one@example.com",
      name: "One",
      createdAt: expect.any(String),
      lastLoginAt: expect.any(String),
      sessions: 1,
      designs: 0,
      ban: null,
      warnings: [],
      note: "",
    },
  ]);
  // The date survives a restart.
  await app.close();
  await open();
  expect(account.directory()[0]!.createdAt).toBe(
    list.json().panel.users[0].createdAt,
  );
  expect(await readFile(join(root, "accounts.json"), "utf8")).toContain("hash");
});

it("keeps out everyone else, also with an account of the same address", async () => {
  expect((await read()).json().panel).toBeNull();
  const refused = await login("someone@example.com");
  expect(refused.statusCode).toBe(403);
  expect(refused.headers["set-cookie"]).toBeUndefined();
  const user = await account.register({
    email: owner,
    name: "Password login",
    password: "a long password",
  });
  for (const cookie of [
    user!.split(";")[0]!,
    user!.split(";")[0]!.replace("stylenome_session", "stylenome_admin"),
    "stylenome_admin=",
    `stylenome_admin=${"a".repeat(43)}`,
  ])
    expect((await read({ cookie })).json().panel, cookie).toBeNull();
});

it("answers no other origin, not even the public site", async () => {
  const cookie = cookieOf(await login(owner));
  for (const from of [site, "https://other.example", "null"]) {
    expect((await login(owner, from)).statusCode, from).toBe(403);
    const response = await read({ cookie, origin: from });
    expect(response.statusCode, from).toBe(403);
    expect(response.body).not.toContain("panel");
  }
  const silent = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    payload: { token: owner },
  });
  expect(silent.statusCode).toBe(403);
});

const password = "a long password";
const signUp = async (email: string) =>
  (await account.register({ email, name: "User", password }))!.split(";")[0]!;
const act = (path: string, cookie?: string, payload?: object, from = origin) =>
  post(`users/${path}`, cookie, payload, from);
const post = (path: string, cookie?: string, payload?: object, from = origin) =>
  app.inject({
    method: "POST",
    url: `/api/v1/admin/${path}`,
    headers: { origin: from, ...(cookie ? { cookie } : {}) },
    ...(payload ? { payload } : {}),
  });

it("shows and ends single sessions only for the owner and the specified account", async () => {
  const first = await signUp("one@example.com");
  const second = await account.login({ email: "one@example.com", password });
  const other = await signUp("two@example.com");
  const { id } = (await account.find(first))!;
  const otherId = (await account.find(other))!.id;
  const cookie = cookieOf(await login(owner));
  const list = (as: string, from = origin) =>
    app.inject({
      url: `/api/v1/admin/users/${id}/sessions`,
      headers: { cookie: as, origin: from },
    });
  expect((await list(first)).statusCode).toBe(401);
  expect((await list(cookie, site)).statusCode).toBe(403);
  const response = await list(cookie);
  expect(response.headers["cache-control"]).toBe("no-store");
  const sessions = response.json();
  expect(sessions).toHaveLength(2);
  expect(sessions[0]).toEqual({
    id: expect.stringMatching(/^[a-f0-9]{64}$/),
    createdAt: expect.any(String),
    expiresAt: expect.any(String),
    current: false,
  });
  const path = `sessions/${sessions[0].id}/revoke`;
  expect((await act(`${id}/${path}`, first)).statusCode).toBe(401);
  expect((await act(`${id}/${path}`, cookie, undefined, site)).statusCode).toBe(
    403,
  );
  expect((await act(`${otherId}/${path}`, cookie)).statusCode).toBe(404);
  expect((await act(`${id}/sessions/invalid/revoke`, cookie)).statusCode).toBe(
    400,
  );
  expect((await account.find(second))?.id).toBe(id);
  expect((await act(`${id}/${path}`, cookie)).statusCode).toBe(200);
  expect((await act(`${id}/${path}`, cookie)).statusCode).toBe(404);
  expect(await account.find(second)).toBeUndefined();
  expect((await account.find(first))?.id).toBe(id);
  expect((await account.find(other))?.id).toBe(otherId);
  const panel = (await read({ cookie })).json().panel;
  expect(panel.users).toContainEqual(
    expect.objectContaining({ id, sessions: 1 }),
  );
  expect(panel.activity).toEqual([
    { action: "revoke", userId: id, by: owner, at: expect.any(String) },
    { action: "login", userId: null, by: owner, at: expect.any(String) },
  ]);
});

it("keeps recent successful owner actions, also after a restart", async () => {
  const session = await signUp("one@example.com");
  const { id } = (await account.find(session))!;
  const cookie = cookieOf(await login(owner));
  for (let i = 0; i < 3; i++)
    expect((await act(`${id}/logout`, cookie)).statusCode).toBe(200);
  await act(`${id}/ban`, cookie, { reason: "", days: null });
  await act(`${id}/delete`, cookie, { email: "one@example.com" });
  const { activity } = (await read({ cookie })).json().panel;
  expect(activity).toHaveLength(6);
  expect(activity.slice(0, 3)).toMatchObject([
    { action: "delete", userId: id },
    { action: "ban", userId: id },
    { action: "logout", userId: id },
  ]);
  expect(JSON.stringify(activity)).not.toContain("one@example.com");
  await app.close();
  await open();
  expect((await read({ cookie })).json().panel).toBeNull();
  expect(
    (await read({ cookie: cookieOf(await login(owner)) })).json().panel
      .activity,
  ).toHaveLength(7);
});

it("bans a user out of every login until unbanned", async () => {
  const session = await signUp("one@example.com");
  const other = await signUp("two@example.com");
  const { id } = (await account.find(session))!;
  const cookie = cookieOf(await login(owner));
  const ban = { reason: "Spam", days: null };
  expect((await act(`${id}/ban`, cookie, ban)).statusCode).toBe(200);
  expect(await account.find(session)).toBeUndefined();
  expect(await account.find(other)).toBeDefined();
  const banned = {
    code: "ACCOUNT_BANNED",
    message: expect.stringContaining("Reason: Spam"),
  };
  const byPassword = () =>
    account.login({ email: "one@example.com", password });
  await expect(byPassword()).rejects.toMatchObject(banned);
  await expect(
    account.loginByClerk(clerk, { token: "one@example.com", signup: true }),
  ).rejects.toMatchObject(banned);
  // A wrong password does not reveal the ban.
  await expect(
    account.login({ email: "one@example.com", password: "wrong password" }),
  ).rejects.toMatchObject({ code: "INVALID_LOGIN" });
  expect((await read({ cookie })).json().panel.users).toContainEqual(
    expect.objectContaining({
      id,
      ban: { reason: "Spam", until: null },
      // It outlives the sessions.
      lastLoginAt: expect.any(String),
      sessions: 0,
    }),
  );
  await app.close();
  await open();
  await expect(byPassword()).rejects.toMatchObject(banned);
  const again = cookieOf(await login(owner));
  expect((await act(`${id}/unban`, again)).statusCode).toBe(200);
  const back = (await byPassword()).split(";")[0]!;
  expect(await account.find(back)).toBeDefined();
  expect((await act(`${id}/logout`, again)).statusCode).toBe(200);
  expect(await account.find(back)).toBeUndefined();
});

it("deletes a user only with their address", async () => {
  const session = await signUp("one@example.com");
  const { id } = (await account.find(session))!;
  await signUp("two@example.com");
  const cookie = cookieOf(await login(owner));
  const wrong = await act(`${id}/delete`, cookie, { email: "two@example.com" });
  expect(wrong.json().code).toBe("WRONG_EMAIL");
  const right = { email: "One@example.com" };
  expect((await act(`${id}/delete`, cookie, right)).statusCode).toBe(200);
  expect(await account.find(session)).toBeUndefined();
  expect(account.directory().map(({ email }) => email)).toEqual([
    "two@example.com",
  ]);
  expect((await act(`${id}/delete`, cookie, right)).statusCode).toBe(404);
});

it("ends a ban by itself after its days", async () => {
  const { id } = (await account.find(await signUp("one@example.com")))!;
  await account.ban(id, { reason: "", days: 1 });
  const enter = () => account.login({ email: "one@example.com", password });
  await expect(enter()).rejects.toMatchObject({
    message: expect.stringMatching(/^This account is banned until .+ UTC\./),
  });
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 86_400_001 });
  expect(await account.find(await enter())).toBeDefined();
  expect(account.directory()[0]!.ban).toBeNull();
});

it("warns a user until they confirm, and never shows them a note", async () => {
  const session = await signUp("one@example.com");
  const other = await signUp("two@example.com");
  const { id } = (await account.find(session))!;
  const cookie = cookieOf(await login(owner));
  const message = "Stop sharing copies of other websites.";
  expect((await act(`${id}/warn`, cookie, { message: " " })).statusCode).toBe(
    400,
  );
  await act(`${id}/warn`, cookie, { message });
  await act(`${id}/note`, cookie, { note: "Complaint by mail" });
  const state = await account.state(session);
  expect(state.warnings).toMatchObject([{ message }]);
  expect(JSON.stringify(state)).not.toContain("Complaint");
  expect(await account.state(other)).not.toHaveProperty("warnings");
  const confirm = (as: string) =>
    app.inject({
      method: "POST",
      url: `/api/v1/auth/warnings/${state.warnings![0]!.id}/confirm`,
      headers: { origin: site, cookie: as },
    });
  await confirm(other);
  expect((await account.state(session)).warnings).toHaveLength(1);
  expect((await confirm(session)).statusCode).toBe(200);
  expect(await account.state(session)).not.toHaveProperty("warnings");
  const find = () => account.directory().find((user) => user.id === id)!;
  expect(find()).toMatchObject({
    note: "Complaint by mail",
    warnings: [{ message, seen: true }],
  });
  await act(`${id}/warnings/${state.warnings![0]!.id}/withdraw`, cookie);
  expect(find().warnings).toEqual([]);
});

const scan = async (userId: string) => {
  const { id } = await library.createScan(userId, "https://shop.example/", 1);
  return id;
};

it("moderates designs, and hides what a banned user shared", async () => {
  const { id } = (await account.find(await signUp("one@example.com")))!;
  const cookie = cookieOf(await login(owner));
  const design = await scan(id);
  await library.idle();
  const path = new URL((await library.share(id, design)).link).pathname;
  const status = async () => (await app.inject({ url: path })).statusCode;
  const [listed] = (await read({ cookie })).json().panel.scans;
  expect(new URL(listed.link).pathname).toBe(path);
  expect(await status()).toBe(200);
  await act(`${id}/ban`, cookie, { reason: "", days: null });
  expect(await status()).toBe(404);
  await act(`${id}/unban`, cookie);
  expect(await status()).toBe(200);

  await library.schedule(id, design, "day");
  await post(`designs/${design}/unrepeat`, cookie);
  expect(library.detail(id, design).schedule).toBeNull();
  await post(`designs/${design}/unshare`, cookie);
  expect(await status()).toBe(404);
  expect((await post(`designs/${design}/stop`, cookie)).statusCode).toBe(409);
  expect((await post(`designs/${design}/remove`)).statusCode).toBe(401);
  expect((await post(`designs/${design}/remove`, cookie)).statusCode).toBe(200);
  expect(library.list(id)).toEqual([]);
  expect((await post(`designs/${design}/remove`, cookie)).statusCode).toBe(404);
});

it("stops scans that run or wait, one by one and with a ban", async () => {
  slow = true;
  const { id } = (await account.find(await signUp("one@example.com")))!;
  const cookie = cookieOf(await login(owner));
  const first = await scan(id);
  await vi.waitFor(() =>
    expect(library.detail(id, first).status).toBe("scanning"),
  );
  const second = await scan(id);
  const third = await scan(id);
  await post(`designs/${second}/stop`, cookie);
  await post(`designs/${first}/stop`, cookie);
  await vi.waitFor(() =>
    expect(library.detail(id, third).status).toBe("scanning"),
  );
  await act(`${id}/ban`, cookie, { reason: "", days: null });
  await library.idle();
  expect(library.list(id)).toHaveLength(3);
  for (const item of library.list(id))
    expect(item).toMatchObject({
      status: "failed",
      failure: "The owner of this site stopped it.",
    });
});

it("pauses sign-ups and scans, blocks websites and announces", async () => {
  const session = await signUp("one@example.com");
  const { id } = (await account.find(session))!;
  const cookie = cookieOf(await login(owner));
  expect((await post("site", session, {})).statusCode).toBe(401);
  expect(
    (await post("site", cookie, { blockedSites: ["nonsense"] })).statusCode,
  ).toBe(400);
  await post("site", cookie, {
    signUpsPaused: true,
    scansPaused: true,
    announcement: "Maintenance tonight",
  });
  await post("site", cookie, {
    blockedSites: ["https://www.Shop.example/page"],
  });
  await app.close();
  await open();
  expect(await account.state(session)).toMatchObject({
    announcement: "Maintenance tonight",
    full: true,
  });
  expect(await account.state(undefined)).not.toHaveProperty("announcement");
  await expect(signUp("two@example.com")).rejects.toMatchObject({
    code: "SIGN_UP_PAUSED",
  });
  await expect(scan(id)).rejects.toMatchObject({ code: "SCANS_PAUSED" });
  await account.site.set({ scansPaused: false });
  for (const url of ["https://shop.example/", "https://a.shop.example./x"])
    await expect(library.createScan(id, url, 1)).rejects.toMatchObject({
      code: "SITE_BLOCKED",
    });
  await library.createScan(id, "https://myshop.example/", 1);
  await library.idle();
});

it("lets nobody but the owner act on users", async () => {
  const session = await signUp(owner);
  const { id } = (await account.find(session))!;
  const cookie = cookieOf(await login(owner));
  for (const path of ["logout", "ban", "unban", "warn", "note", "delete"]) {
    const payload = path === "delete" ? { email: owner } : undefined;
    for (const as of [undefined, session])
      expect((await act(`${id}/${path}`, as, payload)).statusCode).toBe(401);
    expect((await act(`${id}/${path}`, cookie, payload, site)).statusCode).toBe(
      403,
    );
  }
  expect(await account.find(session)).toMatchObject({ email: owner });
  expect((await act(`${id}/promote`, cookie)).statusCode).toBe(400);
});

it("emails the owner a link that works once, for an hour", async () => {
  const post = (path: string, payload: object) =>
    app.inject({
      method: "POST",
      url: `/api/v1/admin/${path}`,
      headers: { origin },
      payload,
    });
  const ask = (email: string) => post("link", { email });
  const stranger = await ask("someone@example.com");
  expect(sent).toEqual([]);
  const answer = await ask("Owner@Example.com");
  expect([answer.statusCode, answer.body]).toEqual([202, stranger.body]);
  await ask(owner);
  await ask(owner);
  await ask(owner);
  expect(sent).toHaveLength(3);
  expect(sent[0]!.slice(0, 2)).toEqual([owner, "admin-login"]);
  const [first, second, third] = sent.map(
    ([, , path]) => /^\/admin#link=([\w-]{43})$/.exec(path!)![1]!,
  );
  // Later requests leave the first link valid.
  const response = await post("login", { link: first });
  const cookie = cookieOf(response);
  expect((await read({ cookie })).json().panel.users).toEqual([]);
  expect((await post("login", { link: first })).statusCode).toBe(410);
  expect((await post("login", { link: "a".repeat(43) })).statusCode).toBe(410);
  expect((await post("login", { link: second, token: owner })).statusCode).toBe(
    400,
  );
  const used = await Promise.all([
    post("login", { link: second }),
    post("login", { link: second }),
  ]);
  expect(used.map(({ statusCode }) => statusCode).sort()).toEqual([200, 410]);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3600_000 + 1000 });
  expect((await post("login", { link: third })).statusCode).toBe(410);
});

it("ends after eight hours, at logout and when the server restarts", async () => {
  const cookie = cookieOf(await login(owner));
  const users = async () =>
    (await read({ cookie })).json().panel?.users ?? null;
  expect(await users()).toEqual([]);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 8 * 3600_000 + 1000 });
  expect(await users()).toBeNull();
  vi.useRealTimers();
  expect(await users()).toEqual([]);
  await app.inject({
    method: "POST",
    url: "/api/v1/admin/logout",
    headers: { cookie, origin },
  });
  expect(await users()).toBeNull();
});

it("does not exist without an address and needs Clerk with one", async () => {
  await app.close();
  await open(loadConfig({ STYLENOME_ADMIN_EMAIL: "" }).STYLENOME_ADMIN_EMAIL);
  expect((await read()).statusCode).toBe(404);
  expect((await login(owner)).statusCode).toBe(404);
  expect(() => openAdmin([owner], origin, undefined, root)).toThrow("Clerk");
  expect(
    loadConfig({
      STYLENOME_ADMIN_EMAIL: "Owner@Example.com, second@example.com",
    }).STYLENOME_ADMIN_EMAIL,
  ).toEqual([owner, second]);
});

it("lets each admin see and end the sessions of the panel", async () => {
  const mine = cookieOf(await login(owner));
  const theirs = cookieOf(await login(second));
  const panel = async (cookie: string) => (await read({ cookie })).json().panel;
  const { sessions } = await panel(mine);
  expect(sessions).toMatchObject([
    { email: second, current: false },
    { email: owner, current: true },
  ]);
  const [other, own] = sessions;
  const end = async (path: string, cookie?: string) =>
    (await post(`sessions/${path}`, cookie)).statusCode;
  expect(await end(`${other.id}/revoke`)).toBe(401);
  expect(await end("logout")).toBe(401);
  expect(await end(`${own.id}/revoke`, mine)).toBe(409);
  expect(await end(`${other.id}/revoke`, mine)).toBe(200);
  expect(await end(`${other.id}/revoke`, mine)).toBe(404);
  expect(await panel(theirs)).toBeNull();

  const again = cookieOf(await login(second));
  await post("link", undefined, { email: owner });
  const link = /#link=(.+)$/.exec(sent.at(-1)![2]!)![1];
  expect(await end("logout", again)).toBe(200);
  expect(await panel(mine)).toBeNull();
  expect((await post("login", undefined, { link })).statusCode).toBe(410);
  const { sessions: left, activity } = await panel(again);
  expect(left).toHaveLength(1);
  expect(activity[0]).toMatchObject({
    action: "logout",
    userId: null,
    by: second,
  });
});
