import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import * as storage from "@stylenome/storage";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { devLogin, LocalAccounts } from "../../apps/api/src/auth.js";
import { MemoryStore } from "../../apps/api/src/memory.js";

const origin = "http://127.0.0.1:3000";
const credentials = {
  name: "Owner",
  email: "Owner@example.com",
  password: "test-password",
};
const login = { email: credentials.email, password: credentials.password };
let root: string;
let app: Awaited<ReturnType<typeof createApp>>;

async function open(seed = false, singleOperator = false) {
  const account = await LocalAccounts.open(root, { singleOperator });
  if (seed) await account.seedDevLogin();
  const db = new MemoryStore(
    async () => {
      throw new Error("No scans run in this test.");
    },
    () => undefined,
  );
  return createApp({
    db,
    enqueue: async () => null,
    origin,
    auth: { account },
  });
}
const post = (path: string, payload?: object, headers: object = { origin }) =>
  app.inject({
    method: "POST",
    url: `/api/v1/auth/${path}`,
    headers: { ...headers },
    ...(payload ? { payload } : {}),
  });
const get = (path: string, cookie = "") =>
  app.inject({ url: `/api/v1${path}`, headers: { cookie } });
const cookieOf = (response: Awaited<ReturnType<typeof post>>) =>
  String(response.headers["set-cookie"]).split(";")[0]!;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "stylenome-auth-"));
  app = await open();
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await app.close();
  await rm(root, { recursive: true, force: true });
});

it("keeps a pending signup private and allows retry after storage failure", async () => {
  const account = await LocalAccounts.open(root, { singleOperator: true });
  const writing = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  vi.spyOn(storage, "writeFileAtomic").mockImplementationOnce(() => {
    started.resolve();
    return writing.promise;
  });
  const signup = account.register(credentials);
  await started.promise;
  await expect(account.login(login)).rejects.toMatchObject({
    code: "INVALID_LOGIN",
  });
  writing.reject(new Error("Storage unavailable"));
  await expect(signup).rejects.toThrow("Storage unavailable");
  await account.register(credentials);
  const reopened = await LocalAccounts.open(root, { singleOperator: true });
  await expect(reopened.login(login)).resolves.toContain("stylenome_session=");
});

it("admits exactly one concurrent operator signup across restarts", async () => {
  await app.close();
  app = await open(false, true);
  const responses = await Promise.all(
    [credentials.email, "second@example.com"].map((email) =>
      post("register", { ...credentials, email }),
    ),
  );
  expect(responses.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  const cookie = cookieOf(responses.find((r) => r.statusCode === 201)!);
  await app.close();
  app = await open(false, true);
  expect((await get("/projects", cookie)).statusCode).toBe(200);
});

it.each(["null", "[]", "false"])(
  "refuses to reopen signup with an invalid account store (%s)",
  async (data) => {
    await writeFile(join(root, "accounts.json"), data);
    await expect(
      LocalAccounts.open(root, { singleOperator: true }),
    ).rejects.toThrow();
    expect(await readFile(join(root, "accounts.json"), "utf8")).toBe(data);
  },
);

it("rejects development seeding and development storage in operator mode", async () => {
  const operator = await LocalAccounts.open(root, { singleOperator: true });
  await expect(operator.seedDevLogin()).rejects.toThrow("development login");
  await (await LocalAccounts.open(root)).seedDevLogin();
  await expect(
    LocalAccounts.open(root, { singleOperator: true }),
  ).rejects.toThrow("dedicated");
});

it("expires partial failure counts and unlocks five minutes after a burst", async () => {
  const account = await LocalAccounts.open(root);
  await account.register(credentials);
  const wrong = { ...login, password: "wrong-password" };
  vi.useFakeTimers({ toFake: ["Date"] });
  const fail = () =>
    expect(account.login(wrong)).rejects.toMatchObject({
      code: "INVALID_LOGIN",
    });
  await fail();
  vi.setSystemTime(Date.now() + 300_000);
  for (let i = 0; i < 5; i++) await fail();
  await expect(account.login(login)).rejects.toMatchObject({
    code: "TOO_MANY_ATTEMPTS",
  });
  vi.setSystemTime(Date.now() + 300_000);
  await expect(account.login(login)).resolves.toContain("stylenome_session=");
});

it("signs up separate accounts, then logs in and out", async () => {
  expect((await get("/auth/session")).json()).toEqual({
    email: null,
    name: null,
    devLogin: null,
  });
  expect((await post("register", credentials)).statusCode).toBe(201);
  expect((await post("register", credentials)).statusCode).toBe(409);
  expect(
    (await post("register", { ...credentials, email: "other@example.com" }))
      .statusCode,
  ).toBe(201);
  expect(await readFile(join(root, "accounts.json"), "utf8")).not.toContain(
    credentials.password,
  );

  // A new process keeps the accounts available for a fresh login.
  await app.close();
  app = await open();
  const response = await post("login", login);
  expect(String(response.headers["set-cookie"])).toContain(
    "HttpOnly; SameSite=Strict",
  );
  const cookie = cookieOf(response);
  expect((await get("/auth/session", cookie)).json()).toMatchObject({
    email: "owner@example.com",
    name: "Owner",
  });
  await post("logout", undefined, { origin, cookie });
  expect((await get("/auth/session", cookie)).json().email).toBeNull();
});

it("rejects wrong credentials, foreign origins and anonymous listings", async () => {
  expect((await post("login", login)).statusCode).toBe(401);
  await post("register", credentials);
  for (const wrong of [
    { ...login, password: "wrong-password" },
    { ...login, email: "nobody@example.com" },
  ])
    expect((await post("login", wrong)).statusCode).toBe(401);
  expect(
    (await post("login", login, { origin: "http://127.0.0.1:9999" }))
      .statusCode,
  ).toBe(403);
  expect((await get("/projects")).statusCode).toBe(401);
});

it("offers the test login only when it was seeded", async () => {
  await app.close();
  app = await open(true);
  expect((await get("/auth/session")).json().devLogin).toEqual(devLogin);
  expect((await post("login", devLogin)).statusCode).toBe(200);
});

it("locks an email after repeated failed logins, even with the right password", async () => {
  await post("register", credentials);
  for (let attempt = 0; attempt < 5; attempt += 1)
    expect(
      (await post("login", { ...login, password: "wrong-password" }))
        .statusCode,
    ).toBe(401);
  expect((await post("login", login)).statusCode).toBe(429);
  // Other accounts are not affected.
  await post("register", { ...credentials, email: "other@example.com" });
  expect(
    (await post("login", { ...login, email: "other@example.com" })).statusCode,
  ).toBe(200);
});

it("marks cookies Secure over HTTPS, and never caches auth responses", async () => {
  const plain = await post("register", credentials);
  expect(String(plain.headers["set-cookie"])).not.toContain("Secure");
  expect(plain.headers["cache-control"]).toBe("no-store");
  expect(plain.headers["x-content-type-options"]).toBe("nosniff");

  await app.close();
  await rm(root, { recursive: true, force: true });
  root = await mkdtemp(join(tmpdir(), "stylenome-auth-"));
  const account = await LocalAccounts.open(root, { secure: true });
  app = await createApp({
    db: new MemoryStore(
      async () => undefined as never,
      () => undefined,
    ),
    enqueue: async () => null,
    origin,
    auth: { account },
  });
  const secure = await post("register", credentials);
  expect(String(secure.headers["set-cookie"])).toContain("; Secure");
});

it("keeps independent JWTs across restarts, revokes on logout and rejects tampering", async () => {
  const first = cookieOf(await post("register", credentials));
  const second = cookieOf(await post("login", login));
  expect(first).not.toBe(second);
  const token = first.split("=")[1]!;
  expect(token.split(".")).toHaveLength(3);
  expect(await readFile(join(root, "sessions.json"), "utf8")).not.toContain(
    token,
  );
  await app.close();
  app = await open();
  const email = async (cookie: string) =>
    (await get("/auth/session", cookie)).json().email;
  expect(await email(first)).toBe("owner@example.com");
  expect(await email(first + "x")).toBeNull();
  await post("logout", undefined, { origin, cookie: first });
  await app.close();
  app = await open();
  expect(await email(first)).toBeNull();
  expect(await email(second)).toBe("owner@example.com");
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.now() + 7 * 86400_000);
    expect(await email(second)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("disables old test credentials and cookies when seeding is off", async () => {
  await app.close();
  app = await open(true);
  const cookie = cookieOf(await post("login", devLogin));
  await app.close();
  app = await open();
  expect((await get("/auth/session", cookie)).json().email).toBeNull();
  expect((await post("login", devLogin)).statusCode).toBe(401);
});

it("keeps the operator account but invalidates restored cookies after session reset", async () => {
  await app.close();
  app = await open(false, true);
  const cookie = cookieOf(await post("register", credentials));
  const path = join(root, "sessions.json");
  const backup = await readFile(path);
  await post("logout", undefined, { origin, cookie });
  await app.close();

  // Restore an older backup and discard its session state before startup.
  await writeFile(path, backup);
  await rm(path);
  app = await open(false, true);
  expect((await get("/projects", cookie)).statusCode).toBe(401);
  const fresh = cookieOf(await post("login", login));
  expect((await get("/projects", fresh)).statusCode).toBe(200);
  expect((await get("/projects", cookie)).statusCode).toBe(401);
});

it("limits the private worker deployment to one operator and protects scan routes", async () => {
  await app.close();
  app = await open(false, true);
  expect((await post("register", credentials)).statusCode).toBe(201);
  expect(
    (await post("register", { ...credentials, email: "second@example.com" }))
      .statusCode,
  ).toBe(409);
  expect(
    (await get("/scans/00000000-0000-4000-8000-000000000000")).statusCode,
  ).toBe(401);
  const cookie = cookieOf(await post("login", login));
  expect((await get("/projects", cookie)).statusCode).toBe(200);
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        headers: { cookie, origin: "https://other.test" },
      })
    ).statusCode,
  ).toBe(403);
});
