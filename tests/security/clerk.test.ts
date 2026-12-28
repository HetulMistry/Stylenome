import { createSign, generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccounts } from "../../apps/api/src/auth.js";
import { openClerk } from "../../apps/api/src/clerk.js";
import { MemoryStore } from "../../apps/api/src/memory.js";

const origin = "https://design.example.com";
const issuer = "https://clerk.example.com";
const key = `pk_test_${Buffer.from("clerk.example.com$").toString("base64")}`;
const own = generateKeyPairSync("rsa", { modulusLength: 2048 });
const foreign = generateKeyPairSync("rsa", { modulusLength: 2048 });
const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

/** What Clerk knows of the user behind every token in these tests. */
let user: object;
let root: string;
let app: Awaited<ReturnType<typeof createApp>>;

const person = (status = "verified", primary = "main") => ({
  first_name: "Ada",
  last_name: "Example",
  primary_email_address_id: primary,
  email_addresses: [
    { id: "main", email_address: "Ada@Example.com", verification: { status } },
    {
      id: "other",
      email_address: "ada@other.example",
      verification: { status: "verified" },
    },
  ],
});
const sign = (
  claims: object = {},
  { signer = own.privateKey, by = issuer, age = 0 } = {},
) => {
  const iat = Math.floor(Date.now() / 1000) - age;
  const body = [
    encode({ alg: "RS256", kid: "one" }),
    encode({
      iss: by,
      sub: "user_ada",
      iat,
      exp: iat + 60,
      azp: origin,
      ...claims,
    }),
  ].join(".");
  const signature = createSign("RSA-SHA256").update(body);
  return `${body}.${signature.sign(signer, "base64url")}`;
};
async function open(singleOperator = false) {
  const account = await LocalAccounts.open(root, {
    singleOperator,
    clerk: openClerk(key, "sk_test_secret", origin),
  });
  app = await createApp({
    db: new MemoryStore(
      async () => undefined as never,
      () => undefined,
    ),
    enqueue: async () => null,
    origin,
    auth: { account },
  });
  return account;
}
const enter = async (token: string, signup = false, from = origin) =>
  app.inject({
    method: "POST",
    url: "/api/v1/auth/clerk",
    headers: { origin: from },
    payload: { token, signup },
  });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "stylenome-clerk-"));
  user = person();
  const jwk = {
    ...own.publicKey.export({ format: "jwk" }),
    kid: "one",
    alg: "RS256",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (String(url) === `${issuer}/.well-known/jwks.json`)
        return Response.json({ keys: [jwk] });
      expect(String(url)).toBe("https://api.clerk.com/v1/users/user_ada");
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer sk_test_secret",
      );
      return Response.json(user);
    }),
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await app.close();
  await rm(root, { recursive: true, force: true });
});

it("creates an account on the sign-up page only, then logs in to it", async () => {
  await open();
  const state = await app.inject({ url: "/api/v1/auth/session" });
  expect(state.json().clerk).toBe(key);
  expect((await enter(sign())).json().code).toBe("NO_ACCOUNT");
  const created = await enter(sign(), true);
  expect(created.statusCode).toBe(200);
  const cookie = String(created.headers["set-cookie"]);
  expect(cookie).toContain("HttpOnly; SameSite=Strict");
  const session = await app.inject({
    url: "/api/v1/auth/session",
    headers: { cookie: cookie.split(";")[0]! },
  });
  expect(session.json()).toMatchObject({
    email: "ada@example.com",
    name: "Ada Example",
  });
  expect((await enter(sign())).statusCode).toBe(200);
});

it("links to an existing account only by its verified main address", async () => {
  const account = await open();
  await account.register({
    email: "ada@example.com",
    name: "Owner",
    password: "a long password",
  });
  // Another verified address does not vouch for the main one.
  user = person("unverified");
  expect((await enter(sign())).json().code).toBe("EMAIL_UNVERIFIED");
  user = person("verified", "gone");
  expect((await enter(sign())).json().code).toBe("EMAIL_UNVERIFIED");
  user = person("unverified", "other");
  expect((await enter(sign())).json().code).toBe("NO_ACCOUNT");
  user = person();
  expect((await enter(sign())).statusCode).toBe(200);
});

it("refuses tokens that are forged, expired or meant for another site", async () => {
  await open();
  const refused = {
    forged: sign({}, { signer: foreign.privateKey }),
    expired: sign({}, { age: 3600 }),
    issuer: sign({}, { by: "https://clerk.other.example" }),
    site: sign({ azp: "https://other.example" }),
    nowhere: sign({ azp: undefined }),
    text: "not a token",
    unsigned: `${encode({ alg: "none" })}.${encode({ iss: issuer, sub: "user_ada", azp: origin, exp: 9e9 })}.`,
  };
  for (const [name, token] of Object.entries(refused)) {
    const response = await enter(token, true);
    expect(response.statusCode, name).toBe(401);
    expect(response.headers["set-cookie"], name).toBeUndefined();
  }
  expect((await enter(sign(), true, "https://other.example")).statusCode).toBe(
    403,
  );
  // None of them made it to a question about the user.
  expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url))).toEqual([
    `${issuer}/.well-known/jwks.json`,
  ]);
});

it("never lets a stranger claim a server with one operator", async () => {
  const account = await open(true);
  expect((await enter(sign(), true)).json().code).toBe("NO_ACCOUNT");
  await account.register({
    email: "ada@example.com",
    name: "Operator",
    password: "a long password",
  });
  expect((await enter(sign(), true)).statusCode).toBe(200);
  user = person("verified", "other");
  expect((await enter(sign(), true)).json().code).toBe("NO_ACCOUNT");
});

it("stays off without keys and refuses half a configuration", async () => {
  expect(openClerk(undefined, "", origin)).toBeUndefined();
  expect(() => openClerk(key, undefined, origin)).toThrow("Set both");
  await open();
  await app.close();
  const account = await LocalAccounts.open(root);
  app = await createApp({
    db: new MemoryStore(
      async () => undefined as never,
      () => undefined,
    ),
    enqueue: async () => null,
    origin,
    auth: { account },
  });
  expect((await enter(sign(), true)).statusCode).toBe(404);
});
