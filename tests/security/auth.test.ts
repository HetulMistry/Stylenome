import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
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

async function open(seed = false) {
  const account = await LocalAccounts.open(root);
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
  await app.close();
  await rm(root, { recursive: true, force: true });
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

  // A new process keeps the accounts and starts without sessions.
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
