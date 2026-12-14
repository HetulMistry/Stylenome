import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccount } from "../../apps/api/src/auth.js";
import { MemoryStore } from "../../apps/api/src/memory.js";

const origin = "http://127.0.0.1:3000";
const credentials = { email: "Owner@example.com", password: "test-password" };
let root: string;
let app: Awaited<ReturnType<typeof createApp>>;

async function open() {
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
    auth: {
      account: await LocalAccount.open(join(root, "account.json")),
      recentScans: () => db.recentScans(),
    },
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

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "stylenome-auth-"));
  app = await open();
});
afterEach(async () => {
  await app.close();
  await rm(root, { recursive: true, force: true });
});

it("creates one account, then logs in and out of it", async () => {
  expect((await get("/auth/session")).json()).toEqual({
    registered: false,
    email: null,
  });
  expect((await post("register", credentials)).statusCode).toBe(201);
  expect(
    (await post("register", { ...credentials, email: "other@example.com" }))
      .statusCode,
  ).toBe(409);
  expect(await readFile(join(root, "account.json"), "utf8")).not.toContain(
    credentials.password,
  );

  // A new process keeps the account and starts without sessions.
  await app.close();
  app = await open();
  const login = await post("login", credentials);
  const header = String(login.headers["set-cookie"]);
  expect(header).toContain("HttpOnly; SameSite=Strict");
  const cookie = header.split(";")[0];
  expect((await get("/auth/session", cookie)).json().email).toBe(
    "owner@example.com",
  );
  expect((await get("/scans", cookie)).statusCode).toBe(200);

  await post("logout", undefined, { origin, cookie });
  expect((await get("/scans", cookie)).statusCode).toBe(401);
});

it("rejects wrong credentials, foreign origins and anonymous listings", async () => {
  expect((await post("login", credentials)).statusCode).toBe(401);
  await post("register", credentials);
  for (const wrong of [
    { ...credentials, password: "wrong-password" },
    { ...credentials, email: "other@example.com" },
  ])
    expect((await post("login", wrong)).statusCode).toBe(401);
  expect(
    (await post("login", credentials, { origin: "http://127.0.0.1:9999" }))
      .statusCode,
  ).toBe(403);
  for (const path of ["/scans", "/projects"])
    expect((await get(path)).statusCode).toBe(401);
});
