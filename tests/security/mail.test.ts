import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { devLogin, LocalAccounts } from "../../apps/api/src/auth.js";
import { openMail } from "../../apps/api/src/mail.js";
import { MemoryStore } from "../../apps/api/src/memory.js";
import { Sessions } from "../../apps/api/src/sessions.js";

const origin = "https://design.example.com";
const owner = { name: "Owner", email: "owner+test@example.com" };
const oldLogin = { email: owner.email, password: "older-password" };
const password = "a much newer password";
const logger = { info: vi.fn(), error: vi.fn() };

/** Stands in for the Resend API. The real SDK talks to it. */
interface Sent {
  to: string;
  template: {
    id: string;
    variables: { SITE: string; LINK: string; CODE?: string };
  };
  key: string | undefined;
}
let resend: Server;
let sent: Sent[];
/** Statuses to answer with before accepting emails. */
let refusals: number[];

let root: string;
let app: Awaited<ReturnType<typeof createApp>>;
let account: LocalAccounts;

async function open({ mail = true, singleOperator = false } = {}) {
  account = await LocalAccounts.open(root, {
    singleOperator,
    ...(mail ? { mail: openMail("re_test", origin, logger) } : {}),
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
}
const post = (path: string, payload: object, from = origin) =>
  app.inject({
    method: "POST",
    url: `/api/v1/auth/${path}`,
    headers: { origin: from },
    payload,
  });
const cookieOf = (response: Awaited<ReturnType<typeof post>>) =>
  String(response.headers["set-cookie"]).split(";")[0]!;
const session = async (cookie: string) =>
  (
    await app.inject({ url: "/api/v1/auth/session", headers: { cookie } })
  ).json();
const linkIn = (email: Sent) => {
  const url = new URL(email.template.variables.LINK);
  return Object.fromEntries(new URLSearchParams(url.hash.slice(1))) as {
    email: string;
    token: string;
  };
};
const arrived = (count: number) =>
  vi.waitFor(() => expect(sent).toHaveLength(count));

beforeEach(async () => {
  sent = [];
  refusals = [];
  resend = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const status =
      request.headers.authorization === "Bearer re_test"
        ? (refusals.shift() ?? 200)
        : 401;
    sent.push({
      ...JSON.parse(body),
      key: request.headers["idempotency-key"] as string,
    });
    response.writeHead(status, { "content-type": "application/json" });
    response.end(
      JSON.stringify(
        status === 200
          ? { id: randomUUID() }
          : { name: "refused", message: "Refused", statusCode: status },
      ),
    );
  });
  await new Promise<void>((done) => resend.listen(0, "127.0.0.1", done));
  const { port } = resend.address() as AddressInfo;
  vi.stubEnv("RESEND_BASE_URL", `http://127.0.0.1:${port}`);
  root = await mkdtemp(join(tmpdir(), "stylenome-mail-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await app.close();
  resend.close();
  await rm(root, { recursive: true, force: true });
});

/** An account from before email was turned on. */
async function withAccount() {
  await open({ mail: false });
  const cookie = await account.register({ ...owner, ...oldLogin });
  await app.close();
  await open();
  return cookie!.split(";")[0]!;
}

it("creates an account without a password once its emailed link was used", async () => {
  await open();
  expect(await session("")).toMatchObject({ mail: true });
  const response = await post("register", owner);
  expect(response.statusCode).toBe(202);
  expect(response.json()).toEqual({ ok: true, emailed: true });
  expect(response.headers["set-cookie"]).toBeUndefined();

  expect(sent).toHaveLength(1);
  const [email] = sent as [Sent];
  expect(email.to).toBe(owner.email);
  expect(email.template.id).toBe("stylenome-sign-up");
  expect(email.template.variables.SITE).toBe("design.example.com");
  expect(email.template.variables.LINK).toMatch(
    /^https:\/\/design\.example\.com\/login#/,
  );
  const link = linkIn(email);
  expect(link.email).toBe(owner.email);
  // Neither the address nor its proofs may reach the logs.
  expect(JSON.stringify(logger.info.mock.calls)).not.toMatch(
    new RegExp(`${link.token}|${email.template.variables.CODE}|owner`),
  );

  const wrong = { ...link, token: "x".repeat(43) };
  expect((await post("login", wrong)).statusCode).toBe(410);
  expect((await post("login", link, "https://other.test")).statusCode).toBe(
    403,
  );
  expect((await post("login", { ...link, password })).statusCode).toBe(400);
  // Parallel requests cannot share the link either.
  const used = await Promise.all([1, 2].map(() => post("login", link)));
  expect(used.map((r) => r.statusCode).sort()).toEqual([200, 410]);
  const cookie = cookieOf(used.find((r) => r.statusCode === 200)!);
  expect(await session(cookie)).toMatchObject(owner);
  // Without a password, only another email opens the account.
  expect(
    (await post("login", { email: owner.email, password })).statusCode,
  ).toBe(401);
  expect(sent).toHaveLength(1);
});

it("logs in with the code of an email and tells no one who has an account", async () => {
  await withAccount();
  const answers = await Promise.all(
    [owner.email, "nobody@example.com"].map((email) => post("link", { email })),
  );
  expect(new Set(answers.map((r) => `${r.statusCode} ${r.body}`)).size).toBe(1);
  expect(answers[0]!.statusCode).toBe(202);
  await arrived(2);
  const login = sent.find(({ to }) => to === owner.email)!;
  const { id, variables } = login.template;
  expect(id).toBe("stylenome-login");
  expect(sent.find(({ to }) => to === "nobody@example.com")?.template).toEqual({
    id: "stylenome-register",
    variables: {
      SITE: "design.example.com",
      LINK: `${origin}/signup#email=nobody%40example.com`,
    },
  });
  expect(variables.CODE).toMatch(/^\d{4} \d{4}$/);
  const code = variables.CODE!.replace(" ", "");
  const answer = (email: string, value = code) =>
    post("login", { email, code: value });
  const unknown = await answer("nobody@example.com");
  expect(unknown.statusCode).toBe(401);
  const right = await answer(owner.email);
  expect(right.statusCode).toBe(200);
  expect(await session(cookieOf(right))).toMatchObject(owner);
  // The code and the link are one proof, so using either ends both.
  const again = await answer(owner.email);
  expect(again.statusCode).toBe(401);
  expect(again.json().message).toBe(unknown.json().message);
  expect((await post("login", linkIn(login))).statusCode).toBe(410);
  // The password still works next to it.
  expect((await post("login", oldLogin)).statusCode).toBe(200);
});

it("sends one reminder without granting access or replacing a pending sign-up", async () => {
  await open();
  const { email } = owner;
  for (const address of [email.toUpperCase(), email, devLogin.email])
    expect((await post("link", { email: address })).statusCode).toBe(202);
  await arrived(1);
  expect(sent[0]!.template.id).toBe("stylenome-register");
  expect((await post("login", { email, code: "00000000" })).statusCode).toBe(
    401,
  );
  expect((await post("register", owner)).statusCode).toBe(202);
  expect(sent[1]!.template.id).toBe("stylenome-sign-up");
  await post("link", { email });
  refusals = [422];
  expect((await post("register", owner)).statusCode).toBe(502);
  const loggedIn = await post("login", linkIn(sent[1]!));
  expect(await session(cookieOf(loggedIn))).toMatchObject(owner);
  expect(sent).toHaveLength(3);
});

it("ends a code after five wrong tries and keeps its link", async () => {
  await withAccount();
  await post("link", { email: owner.email });
  await arrived(1);
  const code = sent[0]!.template.variables.CODE!.replace(" ", "");
  const wrong = String((Number(code) + 1) % 10 ** 8).padStart(8, "0");
  for (let i = 0; i < 5; i++)
    await expect(
      account.login({ email: owner.email, code: wrong }),
    ).rejects.toMatchObject({ code: "WRONG_CODE" });
  await expect(
    account.login({ email: owner.email, code }),
  ).rejects.toMatchObject({ code: "WRONG_CODE" });
  expect((await post("login", linkIn(sent[0]!))).statusCode).toBe(200);
});

it("resets a password, ends every other session and tells the owner", async () => {
  const older = await withAccount();
  expect((await session(older)).email).toBe(owner.email);
  for (let i = 0; i < 5; i++)
    await post("login", { ...oldLogin, password: "wrong-password" });
  expect((await post("login", oldLogin)).statusCode).toBe(429);

  // The answer is the same for an unknown address, which gets no email.
  await account.seedDevLogin();
  const answers = await Promise.all(
    [owner.email, "nobody@example.com", devLogin.email].map((email) =>
      post("forgot", { email }),
    ),
  );
  expect(new Set(answers.map((r) => `${r.statusCode} ${r.body}`)).size).toBe(1);
  expect(answers[0]!.statusCode).toBe(202);
  await arrived(1);
  expect(sent[0]).toMatchObject({
    to: owner.email,
    template: { id: "stylenome-password-reset" },
  });

  const changed = await post("password", { ...linkIn(sent[0]!), password });
  expect(changed.statusCode).toBe(200);
  expect(await session(cookieOf(changed))).toMatchObject(owner);
  expect((await session(older)).email).toBeNull();
  expect((await post("login", oldLogin)).statusCode).toBe(401);
  // The lock from the failed logins is gone too.
  expect((await post("login", { ...oldLogin, password })).statusCode).toBe(200);
  await arrived(2);
  expect(sent[1]!.template).toEqual({
    id: "stylenome-password-changed",
    variables: { SITE: "design.example.com", LINK: `${origin}/forgot` },
  });

  await app.close();
  await open();
  expect((await post("login", { ...oldLogin, password })).statusCode).toBe(200);
});

it("deletes an account with an emailed code instead of a password", async () => {
  const cookie = await withAccount();
  const erase = vi.fn(async () => {});
  await post("link", { email: owner.email });
  await arrived(1);
  const code = sent[0]!.template.variables.CODE!.replace(" ", "");
  const wrong = code.startsWith("0")
    ? "1" + code.slice(1)
    : "0" + code.slice(1);
  await expect(
    account.remove(cookie, { code: wrong }, erase),
  ).rejects.toMatchObject({ code: "WRONG_CODE" });
  expect(erase).not.toHaveBeenCalled();
  expect(await account.remove(cookie, { code }, erase)).toContain("Max-Age=0");
  expect(erase).toHaveBeenCalledOnce();
  expect((await session(cookie)).email).toBeNull();
  expect((await post("login", oldLogin)).statusCode).toBe(401);
});

it("ends an emailed link together with the account it was sent for", async () => {
  const cookie = await withAccount();
  await post("forgot", { email: owner.email });
  await arrived(1);
  const link = linkIn(sent[0]!);
  await account.remove(cookie, { password: oldLogin.password }, async () => {});
  expect((await post("password", { ...link, password })).statusCode).toBe(410);
  expect((await post("login", link)).statusCode).toBe(410);
});

it("replaces older links, limits them to three and ends them after an hour", async () => {
  await withAccount();
  vi.useFakeTimers({ toFake: ["Date"] });
  for (let count = 1; count <= 3; count++) {
    await post("forgot", { email: owner.email });
    await arrived(count);
  }
  expect((await post("forgot", { email: owner.email })).statusCode).toBe(202);
  const [first, , newest] = sent.map(linkIn);
  expect((await post("password", { ...first!, password })).statusCode).toBe(
    410,
  );
  vi.setSystemTime(Date.now() + 60 * 60_000);
  expect((await post("password", { ...newest!, password })).statusCode).toBe(
    410,
  );
  await post("forgot", { email: owner.email });
  await arrived(4);
  // Signing up with a known address emails its owner a login link.
  expect((await post("register", owner)).statusCode).toBe(202);
  expect(sent.map(({ template }) => template.id).slice(3)).toEqual([
    "stylenome-password-reset",
    "stylenome-login",
  ]);
});

it.each(["link", "forgot"])(
  "limits sign-ups alike for every address, whatever %s requests came before",
  async (path) => {
    await withAccount();
    for (const email of [owner.email, "new@example.com"]) {
      for (let i = 0; i < 3; i++) await post(path, { email });
      const answers = [];
      for (let i = 0; i < 4; i++)
        answers.push((await post("register", { ...owner, email })).statusCode);
      expect(answers).toEqual([202, 202, 202, 429]);
    }
  },
);

it("counts parallel sign-ups, but no failed ones, for an hour", async () => {
  await open();
  vi.useFakeTimers({ toFake: ["Date"] });
  const signUp = async () => (await post("register", owner)).statusCode;
  refusals = [422];
  expect(await signUp()).toBe(502);
  expect([await signUp(), await signUp()]).toEqual([202, 202]);
  expect((await Promise.all([signUp(), signUp()])).sort()).toEqual([202, 429]);
  vi.setSystemTime(Date.now() + 60 * 60_000);
  expect(await signUp()).toBe(202);
});

it("does not leave a session behind for a password that was just replaced", async () => {
  await withAccount();
  await post("forgot", { email: owner.email });
  await arrived(1);
  // The old password was right, but its session is issued after the reset.
  const issue = Sessions.prototype.issue;
  const started = Promise.withResolvers<void>();
  const reset = Promise.withResolvers<void>();
  vi.spyOn(Sessions.prototype, "issue").mockImplementationOnce(async function (
    this: Sessions,
    user,
  ) {
    started.resolve();
    await reset.promise;
    return issue.call(this, user);
  });
  const late = account.login(oldLogin);
  await started.promise;
  const cookie = await account.setPassword({ ...linkIn(sent[0]!), password });
  reset.resolve();
  await expect(late).rejects.toMatchObject({ code: "INVALID_LOGIN" });
  expect(await account.listSessions(cookie)).toHaveLength(1);
});

it("retries a busy mail service with one key and reports a refusal", async () => {
  await open();
  refusals = [503];
  expect((await post("register", owner)).statusCode).toBe(202);
  expect(sent).toHaveLength(2);
  expect(sent[0]!.key).toMatch(/^[\w-]{36}$/);
  expect(sent[1]!.key).toBe(sent[0]!.key);

  const other = { ...owner, email: "other@example.com" };
  for (let i = 0; i < 4; i++) {
    refusals = [422];
    const refused = await post("register", other);
    expect(refused.statusCode).toBe(502);
    expect(refused.json().code).toBe("MAIL_FAILED");
  }
  expect(sent).toHaveLength(6);
  expect(logger.error).toHaveBeenCalledWith(
    expect.objectContaining({ status: 422, reason: "Refused" }),
    "Email not sent",
  );
  // Emails that never left do not count towards the limit.
  expect((await post("register", other)).statusCode).toBe(202);
});

it("claims an operator server through a link and refuses everyone after", async () => {
  await open({ singleOperator: true });
  await post("link", { email: "second@example.com" });
  await post("register", owner);
  expect((await post("login", linkIn(sent[0]!))).statusCode).toBe(200);
  for (const email of [owner.email, "second@example.com"])
    expect((await post("register", { ...owner, email })).statusCode).toBe(409);
  // Nobody else can turn a login or a forgotten password into an account.
  for (const path of ["link", "forgot"])
    await post(path, { email: "second@example.com" });
  expect(sent).toHaveLength(1);
});

it("works without email and asks for a longer password", async () => {
  await open({ mail: false });
  expect(await session("")).not.toHaveProperty("mail");
  for (const path of ["link", "forgot", "password"])
    expect((await post(path, { email: owner.email })).statusCode).toBe(404);
  expect((await post("register", owner)).statusCode).toBe(400);
  expect(
    (await post("register", { ...owner, password: "elevenchars" })).statusCode,
  ).toBe(400);
  expect((await post("register", { ...owner, password })).statusCode).toBe(201);
  expect(sent).toHaveLength(0);
});
