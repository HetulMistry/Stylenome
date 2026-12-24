import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { accountInput, signupInput } from "@stylenome/contracts";
import type { SessionState } from "@stylenome/contracts";
import { Sessions } from "./sessions.js";
import { DomainError } from "@stylenome/errors";
import { writeFileAtomic } from "@stylenome/storage";

const derive = promisify<string, string, number, Buffer>(scrypt);
const accountSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  salt: z.string().min(1),
  hash: z.string().regex(/^[a-f0-9]{128}$/),
});
type Account = z.infer<typeof accountSchema>;
type Credentials = z.infer<typeof accountInput>;

export const devLogin = {
  email: "test@stylenome.local",
  password: "stylenome-dev",
};
const maxAccounts = 100;
const maxFailures = 5;
const failureWindow = 5 * 60_000;
const maxTracked = 1000;

export class LocalAccounts {
  private accounts: Account[] = [];
  private readonly failures = new Map<
    string,
    { count: number; until: number }
  >();
  private writing: Promise<void> = Promise.resolve();
  private seeded = false;

  private constructor(
    private readonly root: string,
    private readonly sessions: Sessions,
    readonly singleOperator: boolean,
  ) {}

  /** Pass `secure` when the API is served over HTTPS. */
  static async open(
    root: string,
    { secure = false, singleOperator = false } = {},
  ) {
    const local = new LocalAccounts(
      root,
      await Sessions.open(root, secure),
      singleOperator,
    );
    const read = async (name: string): Promise<unknown> => {
      try {
        return JSON.parse(await readFile(join(root, name), "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
          return undefined;
        throw error;
      }
    };
    const stored = await read("accounts.json");
    if (stored !== undefined)
      local.accounts = z.array(accountSchema).min(1).parse(stored);
    else {
      // Carries over the single account of earlier versions.
      const single = accountSchema
        .omit({ id: true, name: true })
        .optional()
        .parse(await read("account.json"));
      if (single) {
        local.accounts = [
          {
            ...single,
            id: randomUUID(),
            name: single.email.split("@")[0]!,
          },
        ];
        await local.save(local.accounts);
      }
    }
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
      ...(this.singleOperator ? { fixtureOnly: true } : {}),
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

  private checkLock(email: string) {
    const failed = this.failures.get(email);
    if (failed && failed.count >= maxFailures && failed.until > Date.now())
      throw new DomainError(
        "TOO_MANY_ATTEMPTS",
        "Too many failed logins. Try again in a few minutes.",
        429,
      );
  }

  async login({ email, password }: Credentials) {
    this.checkLock(email);
    const account = this.accounts.find((item) => item.email === email);
    // Hashing for unknown emails too keeps the two failures alike.
    const hash = await derive(password, account?.salt ?? "none", 64);
    // Another request may have locked this email while scrypt was running.
    this.checkLock(email);
    if (
      !account ||
      (!this.seeded && account.email === devLogin.email) ||
      !timingSafeEqual(hash, Buffer.from(account.hash, "hex"))
    ) {
      this.fail(email, Date.now());
      throw new DomainError(
        "INVALID_LOGIN",
        "The email or password is incorrect.",
        401,
      );
    }
    this.failures.delete(email);
    return this.sessions.issue(account.id);
  }

  private fail(email: string, now: number) {
    for (const [key, { until }] of this.failures)
      if (until <= now) this.failures.delete(key);
    // Reserve room for all registered accounts even during unknown-email traffic.
    if (
      !this.failures.has(email) &&
      this.failures.size >= maxTracked &&
      !this.accounts.some((account) => account.email === email)
    )
      return;
    const count = (this.failures.get(email)?.count ?? 0) + 1;
    this.failures.set(email, { count, until: now + failureWindow });
  }

  logout(cookie: string | undefined) {
    return this.sessions.revoke(cookie);
  }

  private async add({ email, password, name }: z.infer<typeof signupInput>) {
    const salt = randomBytes(16).toString("hex");
    const hash = (await derive(password, salt, 64)).toString("hex");
    const account = { id: randomUUID(), email, name, salt, hash };
    // Serialize admission and persistence. Readers see only committed accounts.
    const pending = this.writing.then(async () => {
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
      await this.save(next);
      this.accounts = next;
    });
    this.writing = pending.catch(() => {});
    await pending;
    return account;
  }

  private save(accounts: Account[]) {
    return writeFileAtomic(
      join(this.root, "accounts.json"),
      JSON.stringify(accounts),
    );
  }

  /** The account of a session, or nothing without a valid one. */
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
  };
}
