import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { accountInput, signupInput } from "@stylenome/contracts";
import type { SessionState } from "@stylenome/contracts";
import { DomainError } from "@stylenome/errors";

const derive = promisify<string, string, number, Buffer>(scrypt);
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const accountSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  salt: z.string(),
  hash: z.string(),
});
type Account = z.infer<typeof accountSchema>;
type Credentials = z.infer<typeof accountInput>;

export const devLogin = {
  email: "test@stylenome.local",
  password: "stylenome-dev",
};
const cookieName = "stylenome_session";
const lifetimeSeconds = 7 * 24 * 60 * 60;
const maxAccounts = 100;
const maxFailures = 5;
const lockSeconds = 5 * 60;
const maxTracked = 1000;

/**
 * The accounts of a local installation, kept in a file with salted password
 * hashes. Sessions stay in memory, so a restart logs everyone out.
 */
export class LocalAccounts {
  private accounts: Account[] = [];
  private readonly sessions = new Map<
    string,
    { userId: string; expires: number }
  >();
  /** Failed logins per email, so a guessed password costs minutes. */
  private readonly failures = new Map<
    string,
    { count: number; until: number }
  >();
  private writing: Promise<void> = Promise.resolve();
  private seeded = false;

  private constructor(
    private readonly root: string,
    private readonly secure: boolean,
  ) {}

  /** Pass `secure` when the API is served over HTTPS. */
  static async open(root: string, { secure = false } = {}) {
    const local = new LocalAccounts(root, secure);
    const read = async (name: string): Promise<unknown> => {
      try {
        return JSON.parse(await readFile(join(root, name), "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    };
    const stored = await read("accounts.json");
    if (stored) local.accounts = z.array(accountSchema).parse(stored);
    else {
      // Carries over the single account of earlier versions.
      const single = accountSchema
        .omit({ id: true, name: true })
        .nullable()
        .parse(await read("account.json"));
      if (single) {
        local.accounts = [
          {
            ...single,
            id: randomUUID(),
            name: single.email.split("@")[0]!,
          },
        ];
        await local.save();
      }
    }
    return local;
  }

  async seedDevLogin() {
    if (!this.accounts.some(({ email }) => email === devLogin.email))
      await this.add({ ...devLogin, name: "Test user" });
    this.seeded = true;
  }

  state(cookie: string | undefined): SessionState {
    const user = this.user(cookie);
    return {
      email: user?.email ?? null,
      name: user?.name ?? null,
      devLogin: this.seeded ? devLogin : null,
    };
  }

  require(cookie: string | undefined) {
    const user = this.user(cookie);
    if (!user)
      throw new DomainError("LOGIN_REQUIRED", "Log in to continue.", 401);
    return user;
  }

  async register(input: z.infer<typeof signupInput>) {
    const account = await this.add(input);
    return this.openSession(account.id);
  }

  async login({ email, password }: Credentials) {
    const now = Date.now();
    const failed = this.failures.get(email);
    if (failed && failed.until > now)
      throw new DomainError(
        "TOO_MANY_ATTEMPTS",
        "Too many failed logins. Try again in a few minutes.",
        429,
      );
    const account = this.accounts.find((item) => item.email === email);
    // Hashing for unknown emails too keeps the two failures alike.
    const hash = await derive(password, account?.salt ?? "none", 64);
    if (!account || !timingSafeEqual(hash, Buffer.from(account.hash, "hex"))) {
      this.fail(email, now);
      throw new DomainError(
        "INVALID_LOGIN",
        "The email or password is incorrect.",
        401,
      );
    }
    this.failures.delete(email);
    return this.openSession(account.id);
  }

  private fail(email: string, now: number) {
    for (const [key, { until }] of this.failures)
      if (until && until <= now) this.failures.delete(key);
    if (!this.failures.has(email) && this.failures.size >= maxTracked) return;
    const count = (this.failures.get(email)?.count ?? 0) + 1;
    this.failures.set(
      email,
      count >= maxFailures
        ? { count: 0, until: now + lockSeconds * 1000 }
        : { count, until: 0 },
    );
  }

  logout(cookie: string | undefined) {
    this.sessions.delete(this.key(cookie));
    return this.cookie("", 0);
  }

  private async add({ email, password, name }: z.infer<typeof signupInput>) {
    const salt = randomBytes(16).toString("hex");
    const hash = (await derive(password, salt, 64)).toString("hex");
    // Checked after hashing, with no await before the push.
    if (this.accounts.some((item) => item.email === email))
      throw new DomainError(
        "ACCOUNT_EXISTS",
        "An account with this email already exists. Log in instead.",
        409,
      );
    if (this.accounts.length >= maxAccounts)
      throw new DomainError(
        "ACCOUNT_LIMIT",
        "This installation cannot take more accounts.",
        409,
      );
    const account = { id: randomUUID(), email, name, salt, hash };
    this.accounts.push(account);
    await this.save();
    return account;
  }

  private save() {
    this.writing = this.writing.then(async () => {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      const temporary = join(this.root, `.${randomUUID()}.tmp`);
      await writeFile(temporary, JSON.stringify(this.accounts), {
        mode: 0o600,
      });
      await rename(temporary, join(this.root, "accounts.json"));
    });
    return this.writing;
  }

  private openSession(userId: string) {
    const now = Date.now();
    for (const [key, { expires }] of this.sessions)
      if (expires <= now) this.sessions.delete(key);
    const token = randomBytes(32).toString("base64url");
    this.sessions.set(digest(token), {
      userId,
      expires: now + lifetimeSeconds * 1000,
    });
    return this.cookie(token, lifetimeSeconds);
  }

  private user(cookie: string | undefined) {
    const session = this.sessions.get(this.key(cookie));
    if (!session || session.expires <= Date.now()) return undefined;
    return this.accounts.find(({ id }) => id === session.userId);
  }

  private key(cookie = "") {
    const pair = cookie
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${cookieName}=`));
    return digest(pair?.slice(cookieName.length + 1) ?? "");
  }

  private cookie(value: string, maxAge: number) {
    return `${cookieName}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${this.secure ? "; Secure" : ""}`;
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
          .header("set-cookie", account.logout(request.headers.cookie))
          .send({ ok: true }),
    );
  };
}
