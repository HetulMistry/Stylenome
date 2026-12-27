import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import type { ScryptOptions } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  accountInput,
  forgotInput,
  passwordInput,
  sessionParams,
  signupInput,
} from "@stylenome/contracts";
import type { SessionState } from "@stylenome/contracts";
import { digest, Sessions } from "./sessions.js";
import { DomainError } from "@stylenome/errors";
import { MemoryAttempts } from "./attempts.js";
import type { Attempts } from "./attempts.js";
import type { SendMail } from "./mail.js";
import { accountSchema, FileAccounts } from "./store.js";
import type { Account, AccountStore } from "./store.js";

const scryptKey = promisify<string, string, number, ScryptOptions, Buffer>(
  scrypt,
);
/** Salts with this mark use OWASP's minimum work for scrypt, older ones a fifth. */
const strong = "p5:";
async function derive(password: string, salt: string) {
  const p = salt.startsWith(strong) ? 5 : 1;
  const hash = await scryptKey(password, salt, 64, { p });
  // The same work for an older salt, so that the time reveals no account.
  if (p === 1) await scryptKey(password, salt, 64, { p: 4 });
  return hash;
}
type Credentials = z.infer<typeof accountInput>;

export const devLogin = {
  email: "test@stylenome.local",
  password: "stylenome-dev",
};
const maxAccounts = 100;
const linkLifetime = 60 * 60_000;
const maxLinks = 3;
const invalidLogin = () =>
  new DomainError("INVALID_LOGIN", "The email or password is incorrect.", 401);

export class LocalAccounts {
  private accounts: Account[] = [];
  private writing: Promise<void> = Promise.resolve();
  private seeded = false;
  /**
   * Emailed links by address. A newer link replaces the older one.
   * shortcut: a restart ends them, move them to Redis if the API runs twice.
   */
  private readonly links = new Map<
    string,
    { hash: string; name: string; until: number; sent: number }
  >();

  private constructor(
    private readonly store: AccountStore,
    private readonly sessions: Sessions,
    readonly singleOperator: boolean,
    /** Tells the web app that this server scans only the bundled fixture. */
    private readonly fixtureOnly: boolean,
    private readonly attempts: Attempts,
    readonly mail: SendMail | undefined,
  ) {}

  static async open(
    root: string | AccountStore,
    {
      secure = false,
      singleOperator = false,
      fixtureOnly = singleOperator,
      attempts = new MemoryAttempts(),
      mail,
    }: {
      secure?: boolean;
      singleOperator?: boolean;
      fixtureOnly?: boolean;
      attempts?: Attempts;
      mail?: SendMail | undefined;
    } = {},
  ) {
    const store = typeof root === "string" ? new FileAccounts(root) : root;
    const local = new LocalAccounts(
      store,
      await Sessions.open(store, secure),
      singleOperator,
      fixtureOnly,
      attempts,
      mail,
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
      await this.save({ ...devLogin, name: "Test user" });
    this.seeded = true;
  }

  async state(cookie: string | undefined): Promise<SessionState> {
    const user = await this.find(cookie);
    return {
      ...(this.fixtureOnly ? { fixtureOnly: true } : {}),
      ...(this.mail ? { mail: true } : {}),
      ...(this.full ? { full: true } : {}),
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

  /** Returns a cookie, or nothing when the new owner has to open a link first. */
  async register({ email, name, password }: z.infer<typeof signupInput>) {
    if (email === devLogin.email)
      throw new DomainError("ACCOUNT_EXISTS", "This email is reserved.", 409);
    if (this.mail) {
      // A known address gets a reset link, so the answer does not reveal it.
      this.requireRoom();
      await this.sendLink(this.mail, email, name);
      return;
    }
    if (!password)
      throw new DomainError("INVALID_REQUEST", "Choose a password.");
    const { account } = await this.save({ email, name, password });
    return this.sessions.issue(account.id);
  }

  /** Sends in the background, so the answer is the same for every address. */
  forgot(email: string) {
    const account = this.accounts.find((item) => item.email === email);
    if (this.mail && account && email !== devLogin.email)
      // The sender logs its own failures.
      this.sendLink(this.mail, email, account.name).catch(() => {});
  }

  /** Uses up a link. A new password ends every other session of the account. */
  async setPassword({ email, token, password }: z.infer<typeof passwordInput>) {
    const link = this.links.get(email);
    if (!link || link.until <= Date.now() || link.hash !== digest(token))
      throw new DomainError(
        "LINK_EXPIRED",
        "This link has expired or was already used. Request a new one.",
        410,
      );
    // Before the first await, so that parallel requests cannot share a link.
    this.links.delete(email);
    const { account, known } = await this.save(
      { email, name: link.name, password },
      true,
    );
    await this.attempts.clear(email);
    const cookie = await this.sessions.issue(account.id, true);
    if (known)
      this.mail?.(email, "password-changed", "/forgot").catch(() => {});
    return cookie;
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
    const hash = await derive(password, account?.salt ?? strong);
    if (
      !account ||
      (!this.seeded && account.email === devLogin.email) ||
      !timingSafeEqual(hash, Buffer.from(account.hash, "hex"))
    )
      throw invalidLogin();
    await this.attempts.clear(email);
    const cookie = await this.sessions.issue(account.id);
    // A password that was replaced meanwhile must not leave a session behind.
    if (!this.accounts.includes(account)) {
      await this.sessions.revoke(cookie);
      throw invalidLogin();
    }
    return cookie;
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

  private get full() {
    return this.accounts.length >= (this.singleOperator ? 1 : maxAccounts);
  }

  private requireRoom() {
    if (this.full)
      throw new DomainError(
        "ACCOUNT_LIMIT",
        "This installation cannot take more accounts.",
        409,
      );
  }

  private async sendLink(mail: SendMail, email: string, name: string) {
    const now = Date.now();
    for (const [key, { until }] of this.links)
      if (until <= now) this.links.delete(key);
    const sent = this.links.get(email)?.sent ?? 0;
    if (sent >= maxLinks)
      throw new DomainError(
        "TOO_MANY_LINKS",
        "This address already got three links. Use the newest one, or try again in an hour.",
        429,
      );
    const token = randomBytes(32).toString("base64url");
    const link = {
      hash: digest(token),
      name,
      until: now + linkLifetime,
      sent: sent + 1,
    };
    this.links.set(email, link);
    const known = this.accounts.some((item) => item.email === email);
    try {
      // A fragment stays in the browser, out of server logs and referrers.
      await mail(
        email,
        known ? "password-reset" : "sign-up",
        `/password#${new URLSearchParams({ email, token })}`,
      );
    } catch (error) {
      if (this.links.get(email) === link) this.links.delete(email);
      throw error;
    }
  }

  /** Adds an account, or with `replace` gives a known one a new password. */
  private async save(
    { email, password, name }: Credentials & { name: string },
    replace = false,
  ) {
    const salt = strong + randomBytes(16).toString("hex");
    const hash = (await derive(password, salt)).toString("hex");
    // Serialize admission and persistence. Readers see only committed accounts.
    const pending = this.writing.then(async () => {
      const known = this.accounts.find((item) => item.email === email);
      if (known && !replace)
        throw new DomainError(
          "ACCOUNT_EXISTS",
          "An account with this email already exists. Log in instead.",
          409,
        );
      if (!known) this.requireRoom();
      const account = { id: randomUUID(), email, name, ...known, salt, hash };
      const next = [...this.accounts.filter((a) => a !== known), account];
      await this.store.saveAccount(account, next);
      this.accounts = next;
      return { account, known: known !== undefined };
    });
    this.writing = pending.then(
      () => {},
      () => {},
    );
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
        return cookie
          ? reply.code(201).header("set-cookie", cookie).send({ ok: true })
          : reply.code(202).send({ ok: true, emailed: true });
      },
    );
    if (account.mail) {
      app.post(
        "/auth/forgot",
        {
          config,
          schema: {
            summary: "Email a link that sets a new password",
            body: json(forgotInput),
          },
        },
        async (request, reply) => {
          account.forgot(forgotInput.parse(request.body).email);
          return reply.code(202).send({ ok: true });
        },
      );
      app.post(
        "/auth/password",
        {
          config,
          schema: {
            summary: "Set a password with an emailed link",
            body: json(passwordInput),
          },
        },
        async (request, reply) => {
          const cookie = await account.setPassword(
            passwordInput.parse(request.body),
          );
          return reply.header("set-cookie", cookie).send({ ok: true });
        },
      );
    }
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
