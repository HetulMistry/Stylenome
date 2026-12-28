import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { accountInput, sessionParams, signupInput } from "@stylenome/contracts";
import type { SessionState } from "@stylenome/contracts";
import { Sessions } from "./sessions.js";
import { DomainError } from "@stylenome/errors";
import { MemoryAttempts } from "./attempts.js";
import type { Attempts } from "./attempts.js";
import { accountSchema, FileAccounts } from "./store.js";
import type { Account, AccountStore } from "./store.js";

const derive = promisify<string, string, number, Buffer>(scrypt);
type Credentials = z.infer<typeof accountInput>;

export const devLogin = {
  email: "test@stylenome.local",
  password: "stylenome-dev",
};
const maxAccounts = 100;

export class LocalAccounts {
  private accounts: Account[] = [];
  private writing: Promise<void> = Promise.resolve();
  private seeded = false;

  private constructor(
    private readonly store: AccountStore,
    private readonly sessions: Sessions,
    readonly singleOperator: boolean,
    /** Tells the web app that this server scans only the bundled fixture. */
    private readonly fixtureOnly: boolean,
    private readonly attempts: Attempts,
  ) {}

  static async open(
    root: string | AccountStore,
    {
      secure = false,
      singleOperator = false,
      fixtureOnly = singleOperator,
      attempts = new MemoryAttempts(),
    }: {
      secure?: boolean;
      singleOperator?: boolean;
      fixtureOnly?: boolean;
      attempts?: Attempts;
    } = {},
  ) {
    const store = typeof root === "string" ? new FileAccounts(root) : root;
    const local = new LocalAccounts(
      store,
      await Sessions.open(store, secure),
      singleOperator,
      fixtureOnly,
      attempts,
    );
    local.accounts = accountSchema.array().parse(await store.accounts());
    if (
      singleOperator &&
      (local.accounts.length > 1 || local.accounts[0]?.email === devLogin.email)
    )
      throw new Error("Use a dedicated single-operator account directory.");
    return local;
  }

  async seedDevLogin() {
    if (this.singleOperator)
      throw new Error("The operator API cannot seed a development login.");
    if (!this.accounts.some(({ email }) => email === devLogin.email))
      await this.add({ ...devLogin, name: "Test user" });
    this.seeded = true;
  }

  async state(cookie: string | undefined): Promise<SessionState> {
    const user = await this.find(cookie);
    return {
      ...(this.fixtureOnly ? { fixtureOnly: true } : {}),
      ...(user?.onboarding ? { onboarding: true } : {}),
      email: user?.email ?? null,
      name: user?.name ?? null,
      devLogin: this.seeded ? devLogin : null,
    };
  }

  async require(cookie: string | undefined) {
    const user = await this.find(cookie);
    if (!user)
      throw new DomainError("LOGIN_REQUIRED", "Log in to continue.", 401);
    return user;
  }

  async register(input: z.infer<typeof signupInput>) {
    if (input.email === devLogin.email)
      throw new DomainError("ACCOUNT_EXISTS", "This email is reserved.", 409);
    const account = await this.add(input);
    return this.sessions.issue(account.id);
  }

  async login({ email, password }: Credentials) {
    const account = this.accounts.find((item) => item.email === email);
    if (!(await this.attempts.reserve(email, account !== undefined)))
      throw new DomainError(
        "TOO_MANY_ATTEMPTS",
        "Too many failed logins. Try again in a few minutes.",
        429,
      );
    // Hashing for unknown emails too keeps the two failures alike.
    const hash = await derive(password, account?.salt ?? "none", 64);
    if (
      !account ||
      (!this.seeded && account.email === devLogin.email) ||
      !timingSafeEqual(hash, Buffer.from(account.hash, "hex"))
    )
      throw new DomainError(
        "INVALID_LOGIN",
        "The email or password is incorrect.",
        401,
      );
    await this.attempts.clear(email);
    return this.sessions.issue(account.id);
  }

  logout(cookie: string | undefined) {
    return this.sessions.revoke(cookie);
  }

  async listSessions(cookie: string | undefined) {
    return this.sessions.list((await this.require(cookie)).id, cookie);
  }

  async revokeSessions(cookie: string | undefined, id: string | null) {
    return this.sessions.revokeFor((await this.require(cookie)).id, cookie, id);
  }

  /** The introduction is offered once. Finishing and skipping both end it. */
  async finishOnboarding(cookie: string | undefined) {
    const { id } = await this.require(cookie);
    await this.change(async () => {
      const known = this.accounts.find((account) => account.id === id);
      if (!known?.onboarding) return;
      const account = { ...known, onboarding: false };
      const next = this.accounts.map((a) => (a === known ? account : a));
      await this.store.saveAccount(account, next);
      this.accounts = next;
    });
  }

  private async add({ email, password, name }: z.infer<typeof signupInput>) {
    const salt = randomBytes(16).toString("hex");
    const hash = (await derive(password, salt, 64)).toString("hex");
    const id = randomUUID();
    const account = { id, email, name, salt, hash, onboarding: true };
    await this.change(async () => {
      if (this.accounts.some((item) => item.email === email))
        throw new DomainError(
          "ACCOUNT_EXISTS",
          "An account with this email already exists. Log in instead.",
          409,
        );
      if (this.accounts.length >= (this.singleOperator ? 1 : maxAccounts))
        throw new DomainError(
          "ACCOUNT_LIMIT",
          "This installation cannot take more accounts.",
          409,
        );
      const next = [...this.accounts, account];
      await this.store.saveAccount(account, next);
      this.accounts = next;
    });
    return account;
  }

  /** Serializes admission and persistence. Readers see committed accounts. */
  private change(work: () => Promise<void>) {
    const pending = this.writing.then(work);
    this.writing = pending.catch(() => {});
    return pending;
  }

  async find(cookie: string | undefined) {
    const subject = await this.sessions.subject(cookie);
    return this.accounts.find(
      ({ id, email }) =>
        id === subject && (this.seeded || email !== devLogin.email),
    );
  }
}

export interface AuthOptions {
  account: LocalAccounts;
}

/** SameSite treats every local port as one site, so check the exact origin. */
export const sameOrigin =
  (origin: string) => async (request: FastifyRequest) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      request.headers.origin !== origin
    )
      throw new DomainError("INVALID_ORIGIN", "Origin not allowed.", 403);
  };

export function authRoutes(
  { account }: AuthOptions,
  origin: string,
): FastifyPluginAsync {
  return async (app) => {
    const json = (schema: z.ZodType) =>
      z.toJSONSchema(schema, { io: "input", target: "draft-7" });
    const config = { rateLimit: { max: 10, timeWindow: "1 minute" } };

    app.addHook("onRequest", sameOrigin(origin));
    // Responses carry sessions and credentials hints, so nothing may cache them.
    app.addHook("onSend", async (_request, reply) => {
      reply.header("cache-control", "no-store");
    });

    app.get(
      "/auth/session",
      { schema: { summary: "Get the current session" } },
      async (request) => account.state(request.headers.cookie),
    );
    app.post(
      "/auth/register",
      {
        config,
        schema: { summary: "Sign up", body: json(signupInput) },
      },
      async (request, reply) => {
        const cookie = await account.register(signupInput.parse(request.body));
        return reply.code(201).header("set-cookie", cookie).send({ ok: true });
      },
    );
    app.post(
      "/auth/login",
      { config, schema: { summary: "Log in", body: json(accountInput) } },
      async (request, reply) => {
        const cookie = await account.login(accountInput.parse(request.body));
        return reply.header("set-cookie", cookie).send({ ok: true });
      },
    );
    app.post(
      "/auth/logout",
      { schema: { summary: "Log out" } },
      async (request, reply) =>
        reply
          .header("set-cookie", await account.logout(request.headers.cookie))
          .send({ ok: true }),
    );
    app.post(
      "/auth/onboarded",
      { schema: { summary: "Finish or skip the introduction" } },
      async (request) => {
        await account.finishOnboarding(request.headers.cookie);
        return { ok: true };
      },
    );
    app.get(
      "/auth/sessions",
      { schema: { summary: "List your active sessions" } },
      async (request) => account.listSessions(request.headers.cookie),
    );
    app.post(
      "/auth/sessions/:id/revoke",
      {
        schema: { summary: "End another session", params: json(sessionParams) },
      },
      async (request) => {
        await account.revokeSessions(
          request.headers.cookie,
          sessionParams.parse(request.params).id,
        );
        return { ok: true };
      },
    );
    app.post(
      "/auth/logout-all",
      { schema: { summary: "Log out of every session on your account" } },
      async (request, reply) =>
        reply
          .header(
            "set-cookie",
            await account.revokeSessions(request.headers.cookie, null),
          )
          .send({ ok: true }),
    );
  };
}
