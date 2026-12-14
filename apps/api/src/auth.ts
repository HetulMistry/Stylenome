import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { accountInput } from "@stylenome/contracts";
import type { RecentScan, SessionState } from "@stylenome/contracts";
import { DomainError } from "@stylenome/errors";

const derive = promisify<string, string, number, Buffer>(scrypt);
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const accountFile = z.object({
  email: z.string(),
  salt: z.string(),
  hash: z.string(),
});
type Account = z.infer<typeof accountFile>;
type Credentials = z.infer<typeof accountInput>;

const cookieName = "stylenome_session";
const lifetimeSeconds = 7 * 24 * 60 * 60;

/**
 * The single account of a local installation. The salted password hash is kept
 * in a file. Sessions stay in memory, so a restart logs the operator out.
 */
export class LocalAccount {
  private account: Account | undefined;
  private readonly sessions = new Map<string, number>();

  private constructor(private readonly file: string) {}

  static async open(file: string) {
    const local = new LocalAccount(file);
    try {
      local.account = accountFile.parse(
        JSON.parse(await readFile(file, "utf8")),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return local;
  }

  state(cookie: string | undefined): SessionState {
    return {
      registered: this.account !== undefined,
      email: this.valid(cookie) ? (this.account?.email ?? null) : null,
    };
  }

  require(cookie: string | undefined) {
    if (!this.valid(cookie))
      throw new DomainError("LOGIN_REQUIRED", "Log in to continue.", 401);
  }

  async register({ email, password }: Credentials) {
    const salt = randomBytes(16).toString("hex");
    const hash = (await derive(password, salt, 64)).toString("hex");
    const account = { email, salt, hash };
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    try {
      // "wx" keeps an existing account from ever being replaced.
      await writeFile(this.file, JSON.stringify(account), {
        flag: "wx",
        mode: 0o600,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      throw new DomainError(
        "ACCOUNT_EXISTS",
        "This installation already has an account. Log in instead.",
        409,
      );
    }
    this.account = account;
    return this.openSession();
  }

  async login({ email, password }: Credentials) {
    const { account } = this;
    const hash = await derive(password, account?.salt ?? "none", 64);
    if (
      !account ||
      account.email !== email ||
      !timingSafeEqual(hash, Buffer.from(account.hash, "hex"))
    )
      throw new DomainError(
        "INVALID_LOGIN",
        "The email or password is incorrect.",
        401,
      );
    return this.openSession();
  }

  logout(cookie: string | undefined) {
    this.sessions.delete(this.key(cookie));
    return this.cookie("", 0);
  }

  private openSession() {
    const now = Date.now();
    for (const [key, expires] of this.sessions)
      if (expires <= now) this.sessions.delete(key);
    const token = randomBytes(32).toString("base64url");
    this.sessions.set(digest(token), now + lifetimeSeconds * 1000);
    return this.cookie(token, lifetimeSeconds);
  }

  private valid(cookie: string | undefined) {
    return (this.sessions.get(this.key(cookie)) ?? 0) > Date.now();
  }

  private key(cookie = "") {
    const pair = cookie
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${cookieName}=`));
    return digest(pair?.slice(cookieName.length + 1) ?? "");
  }

  private cookie(value: string, maxAge: number) {
    return `${cookieName}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
  }
}

export interface AuthOptions {
  account: LocalAccount;
  recentScans: () => RecentScan[];
}

export function authRoutes(
  { account, recentScans }: AuthOptions,
  origin: string,
): FastifyPluginAsync {
  return async (app) => {
    const body = z.toJSONSchema(accountInput, {
      io: "input",
      target: "draft-7",
    });
    const config = { rateLimit: { max: 10, timeWindow: "1 minute" } };

    // SameSite treats every local port as one site, so check the exact origin.
    app.addHook("onRequest", async (request) => {
      if (request.method === "POST" && request.headers.origin !== origin)
        throw new DomainError("INVALID_ORIGIN", "Origin not allowed.", 403);
    });

    app.get(
      "/auth/session",
      { schema: { summary: "Get the current session" } },
      async (request) => account.state(request.headers.cookie),
    );
    app.post(
      "/auth/register",
      { config, schema: { summary: "Create the local account", body } },
      async (request, reply) => {
        const cookie = await account.register(accountInput.parse(request.body));
        return reply.code(201).header("set-cookie", cookie).send({ ok: true });
      },
    );
    app.post(
      "/auth/login",
      { config, schema: { summary: "Log in", body } },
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
    app.get(
      "/scans",
      { schema: { summary: "List recent scans" } },
      async (request) => {
        account.require(request.headers.cookie);
        return recentScans();
      },
    );
  };
}
