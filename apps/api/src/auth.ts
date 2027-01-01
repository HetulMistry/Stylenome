import {
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type { ScryptOptions } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  adminUserParams,
  clerkInput,
  deletionInput,
  emailInput,
  loginInput,
  passwordInput,
  sessionParams,
  signupInput,
} from "@stylenome/contracts";
import type { Ban, SessionState } from "@stylenome/contracts";
import { digest, Sessions } from "./sessions.js";
import { Site } from "./site.js";
import { DomainError } from "@stylenome/errors";
import { MemoryAttempts } from "./attempts.js";
import type { Attempts } from "./attempts.js";
import type { Clerk } from "./clerk.js";
import type { Library } from "./library.js";
import type { Limits } from "./limits.js";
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

export const devLogin = {
  email: "test@stylenome.local",
  password: "stylenome-dev",
};
const banEnd = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});
const maxAccounts = 100;
const linkLifetime = 60 * 60_000;
const maxLinks = 3;
/** For each code of eight digits, so that guessing one stays out of reach. */
const maxTries = 5;
const ended = ({ bannedUntil }: Account) =>
  !!bannedUntil && bannedUntil.getTime() <= Date.now();
const isBanned = (account: Account) => !!account.blocked && !ended(account);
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
    {
      proof?: { hash: string; code: string; tries: number; name: string };
      until: number;
      sent: number;
    }
  >();
  /** Their limit shows, so it counts no other emails and treats all addresses alike. */
  private readonly signUps = new MemoryAttempts(maxLinks, linkLifetime);

  private constructor(
    private readonly store: AccountStore,
    private readonly sessions: Sessions,
    readonly site: Site,
    /** Only the first signup gets an account. */
    readonly singleOperator: boolean,
    private readonly shared: Limits | undefined,
    /** Tells the web app that this server scans only the bundled fixture. */
    private readonly fixtureOnly: boolean,
    private readonly attempts: Attempts,
    readonly mail: SendMail | undefined,
    readonly clerk: Clerk | undefined,
  ) {}

  static async open(
    root: string | AccountStore,
    {
      secure = false,
      singleOperator = false,
      limits,
      fixtureOnly = singleOperator,
      attempts = new MemoryAttempts(),
      mail,
      clerk,
    }: {
      secure?: boolean;
      singleOperator?: boolean;
      /** For a server. Local mode has none. */
      limits?: Limits;
      fixtureOnly?: boolean;
      attempts?: Attempts;
      mail?: SendMail | undefined;
      clerk?: Clerk | undefined;
    } = {},
  ) {
    const store = typeof root === "string" ? new FileAccounts(root) : root;
    const local = new LocalAccounts(
      store,
      await Sessions.open(store, secure),
      await Site.open(store),
      singleOperator,
      limits,
      fixtureOnly,
      attempts,
      mail,
      clerk,
    );
    local.accounts = accountSchema.array().parse(await store.accounts());
    if (
      (singleOperator || limits) &&
      local.accounts.some(({ email }) => email === devLogin.email)
    )
      throw new Error("Use a dedicated account directory for a server.");
    return local;
  }

  /** They stay in place when a server that others joined closes its sign-up. */
  get limits() {
    return this.singleOperator && this.accounts.length < 2
      ? undefined
      : this.shared;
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
    const { announcement } = this.site.settings;
    const unseen = user?.warnings?.filter(({ seen }) => !seen) ?? [];
    return {
      ...(this.fixtureOnly ? { fixtureOnly: true } : {}),
      ...(this.mail ? { mail: true } : {}),
      ...(this.clerk ? { clerk: this.clerk.key } : {}),
      ...(this.full ? { full: true } : {}),
      ...(this.limits ? { maxPages: this.limits.pages } : {}),
      ...(user?.onboarding ? { onboarding: true } : {}),
      ...(user && announcement ? { announcement } : {}),
      ...(unseen.length
        ? {
            warnings: unseen.map(({ id, message, at }) => ({
              id,
              message,
              at,
            })),
          }
        : {}),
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

  /** Returns a cookie, or nothing when the new owner gets an email first. */
  async register({ email, name, password }: z.infer<typeof signupInput>) {
    if (email === devLogin.email)
      throw new DomainError("ACCOUNT_EXISTS", "This email is reserved.", 409);
    if (this.mail) {
      // A known address gets a login link, so the answer does not reveal it.
      this.requireRoom();
      if (!(await this.signUps.reserve(email, true)))
        throw new DomainError(
          "TOO_MANY_LINKS",
          "This address already got three links. Use the newest one, or try again in an hour.",
          429,
        );
      const known = this.accounts.some((item) => item.email === email);
      try {
        await this.sendLink(
          this.mail,
          known ? "login" : "sign-up",
          email,
          name,
        );
      } catch (error) {
        // shortcut: this forgets delivered emails too, count down if sending often fails.
        await this.signUps.clear(email);
        throw error;
      }
      return;
    }
    if (!password)
      throw new DomainError("INVALID_REQUEST", "Choose a password.");
    const { account } = await this.save({ email, name, password });
    return this.issue(account);
  }

  /** Sends in the background, so the answer is the same for every address. */
  emailLink(kind: "login" | "password-reset", email: string) {
    if (!this.mail || email === devLogin.email) return;
    const account = this.accounts.find((item) => item.email === email);
    if (!account && (kind !== "login" || this.singleOperator || this.full))
      return;
    const link = this.links.get(email);
    if (link && link.sent >= maxLinks && link.until > Date.now()) return;
    // Only the inbox owner learns whether to register. Mail logs its own failures.
    this.sendLink(
      this.mail,
      account ? kind : "register",
      email,
      account?.name ?? "",
    ).catch(() => {});
  }

  /** Uses up the email sent to an address, by its link or its code. */
  private redeem(email: string, proof: { token: string } | { code: string }) {
    const link = this.links.get(email);
    if (link?.proof && link.until > Date.now()) {
      const right =
        "token" in proof
          ? link.proof.hash === digest(proof.token)
          : ++link.proof.tries <= maxTries &&
            link.proof.code === digest(proof.code);
      if (right) {
        // Before anything waits, so that parallel requests cannot share it.
        this.links.delete(email);
        return link.proof;
      }
    }
    throw "token" in proof
      ? new DomainError(
          "LINK_EXPIRED",
          "This link has expired or was already used. Request a new one.",
          410,
        )
      : new DomainError(
          "WRONG_CODE",
          "This code is wrong or has expired. Open the link in the email, or request a new one.",
          401,
        );
  }

  /** Uses up a link. A new password ends every other session of the account. */
  async setPassword({ email, token, password }: z.infer<typeof passwordInput>) {
    const { name } = this.redeem(email, { token });
    const { account, known } = await this.save({ email, name, password }, true);
    await this.attempts.clear(email);
    const cookie = await this.issue(account, true);
    if (known)
      this.mail?.(email, "password-changed", "/forgot").catch(() => {});
    return cookie;
  }

  /** Logs in the owner of a proven address. The first time creates the account. */
  private async enter(email: string, name: string) {
    const account =
      this.accounts.find((item) => item.email === email) ??
      (await this.save({ email, name })).account;
    await this.attempts.clear(email);
    return this.issue(account);
  }

  async loginByClerk(
    clerk: Clerk,
    { token, signup }: z.infer<typeof clerkInput>,
  ) {
    const { email, name } = await clerk.identify(token);
    const known = this.accounts.some((item) => item.email === email);
    // Nobody may claim a server with one operator from the public domain.
    if (!known && (!signup || this.singleOperator))
      throw new DomainError(
        "NO_ACCOUNT",
        `No account here uses ${email}.`,
        404,
      );
    return this.enter(email, name);
  }

  async login(input: z.infer<typeof loginInput>) {
    const { email } = input;
    if (!("password" in input))
      return this.enter(email, this.redeem(email, input).name);
    const account = await this.checkPassword(email, input.password);
    const cookie = await this.issue(account);
    // A password that was replaced meanwhile must not leave a session behind.
    if (!this.accounts.some(({ hash }) => hash === account.hash)) {
      await this.sessions.revoke(cookie);
      throw invalidLogin();
    }
    return cookie;
  }

  private async checkPassword(email: string, password: string) {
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
    return account;
  }

  /** A session alone is not enough, because nothing brings an account back. */
  async remove(
    cookie: string | undefined,
    proof: z.infer<typeof deletionInput>,
    erase: (userId: string) => Promise<void>,
  ) {
    const { id, email } = await this.require(cookie);
    if ("code" in proof) this.redeem(email, proof);
    else await this.checkPassword(email, proof.password);
    // Logged out first, so that nothing new is saved while the rest goes.
    const cleared = await this.sessions.revokeFor(id, cookie, null);
    await this.discard({ id, email }, erase);
    return cleared;
  }

  private async discard(
    { id, email }: Pick<Account, "id" | "email">,
    erase: (userId: string) => Promise<void>,
  ) {
    await erase(id);
    await this.change(async () => {
      const rest = this.accounts.filter((account) => account.id !== id);
      await this.store.deleteAccount(id, rest);
      this.accounts = rest;
    });
    // An open link would bring the account back.
    this.links.delete(email);
  }

  /** Every new login passes here, whichever way it was proven. */
  private async issue({ id }: Account, only = false) {
    this.requireActive(id);
    const cookie = await this.sessions.issue(id, only);
    await this.edit(id, () => ({ lastLoginAt: new Date() }));
    return cookie;
  }

  requireActive(id: string) {
    const account = this.accounts.find((account) => account.id === id);
    if (!account || !isBanned(account)) return;
    const { banReason, bannedUntil } = account;
    throw new DomainError(
      "ACCOUNT_BANNED",
      [
        `This account is banned${bannedUntil ? ` until ${banEnd.format(bannedUntil)}` : ""}.`,
        banReason && `Reason: ${banReason}`,
        "Questions? Contact whoever runs this site.",
      ]
        .filter(Boolean)
        .join(" "),
      403,
    );
  }

  /** What a banned account shared stays hidden until the ban ends. */
  banned(id: string) {
    return this.accounts.some((item) => item.id === id && isBanned(item));
  }

  // For the admin panel only, whose routes check the owner's login.

  private known(id: string) {
    const account = this.accounts.find((item) => item.id === id);
    if (!account) throw new DomainError("NOT_FOUND", "User not found.", 404);
    return account;
  }

  userSessions(id: string) {
    return this.sessions.list(this.known(id).id);
  }

  async endSessions(id: string, session?: string) {
    await this.sessions.end(this.known(id).id, session);
  }

  async ban(id: string, { reason, days }: Ban) {
    await this.edit(id, () => ({
      blocked: true,
      banReason: reason || null,
      bannedUntil: days ? new Date(Date.now() + days * 86_400_000) : null,
    }));
    await this.sessions.end(id);
  }

  unban(id: string) {
    return this.edit(id, () => ({
      blocked: false,
      banReason: null,
      bannedUntil: null,
    }));
  }

  warn(id: string, message: string) {
    return this.edit(id, ({ warnings = [] }) => ({
      warnings: [
        {
          id: randomUUID(),
          message,
          at: new Date().toISOString(),
          seen: false,
        },
        ...warnings,
      ],
    }));
  }

  async withdrawWarning(id: string, warning: string) {
    await this.edit(id, ({ warnings = [] }) => ({
      warnings: warnings.filter((item) => item.id !== warning),
    }));
  }

  setNote(id: string, note: string) {
    return this.edit(id, () => ({ note: note || null }));
  }

  private edit(id: string, patch: (known: Account) => Partial<Account>) {
    return this.change(async () => {
      const known = this.known(id);
      const account = { ...known, ...patch(known) };
      const next = this.accounts.map((a) => (a === known ? account : a));
      await this.store.saveAccount(account, next);
      this.accounts = next;
    });
  }

  /** The address repeats which account is meant. */
  async removeUser(
    id: string,
    email: string,
    erase: (userId: string) => Promise<void>,
  ) {
    const account = this.known(id);
    if (account.email !== email)
      throw new DomainError("WRONG_EMAIL", "This is not the user's address.");
    await this.sessions.end(id);
    await this.discard(account, erase);
  }

  /** Newest first. Never add a salt or hash to it. */
  directory() {
    const sessions = this.sessions.counts();
    return this.accounts
      .map((account) => ({
        id: account.id,
        email: account.email,
        name: account.name,
        ban: isBanned(account)
          ? {
              reason: account.banReason ?? null,
              until: account.bannedUntil?.toISOString() ?? null,
            }
          : null,
        warnings: account.warnings ?? [],
        note: account.note ?? "",
        createdAt: account.createdAt?.toISOString() ?? null,
        lastLoginAt: account.lastLoginAt?.toISOString() ?? null,
        sessions: sessions.get(account.id) ?? 0,
      }))
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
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
    const { id, onboarding } = await this.require(cookie);
    if (onboarding) await this.edit(id, () => ({ onboarding: false }));
  }

  async confirmWarning(cookie: string | undefined, warning: string) {
    const { id } = await this.require(cookie);
    await this.edit(id, ({ warnings = [] }) => ({
      warnings: warnings.map((item) =>
        item.id === warning ? { ...item, seen: true } : item,
      ),
    }));
  }

  private get full() {
    return (
      this.site.settings.signUpsPaused ||
      this.accounts.length >=
        (this.singleOperator ? 1 : (this.shared?.accounts ?? maxAccounts))
    );
  }

  private requireRoom() {
    if (this.site.settings.signUpsPaused)
      throw new DomainError(
        "SIGN_UP_PAUSED",
        "New accounts are paused right now. Try again later.",
        503,
      );
    if (this.full)
      throw new DomainError(
        "ACCOUNT_LIMIT",
        "This installation cannot take more accounts.",
        409,
      );
  }

  private async sendLink(
    mail: SendMail,
    kind: "login" | "register" | "sign-up" | "password-reset",
    email: string,
    name: string,
  ) {
    const now = Date.now();
    for (const [key, { until }] of this.links)
      if (until <= now) this.links.delete(key);
    const previous = this.links.get(email);
    // One reminder per hour, and never displace a pending sign-up.
    if (kind === "register" && previous) return;
    const token =
      kind === "register" ? undefined : randomBytes(32).toString("base64url");
    // For whoever reads the email on another device than the one logging in.
    const code =
      kind === "password-reset" || !token
        ? undefined
        : String(randomInt(10 ** 8)).padStart(8, "0");
    const link = {
      ...(token && {
        proof: {
          hash: digest(token),
          code: code ? digest(code) : "",
          tries: 0,
          name,
        },
      }),
      until: now + linkLifetime,
      sent: (previous?.sent ?? 0) + 1,
    };
    this.links.set(email, link);
    try {
      // A fragment stays in the browser, out of server logs and referrers.
      await mail(
        email,
        kind,
        token
          ? `/${kind === "password-reset" ? "password" : "login"}#${new URLSearchParams({ email, token })}`
          : `/signup#${new URLSearchParams({ email })}`,
        code?.replace(/^\d{4}/, "$& "),
      );
    } catch (error) {
      if (this.links.get(email) === link) {
        if (previous) this.links.set(email, previous);
        else this.links.delete(email);
      }
      throw error;
    }
  }

  /** Adds an account, or with `replace` gives a known one a new password. */
  private async save(
    {
      email,
      password,
      name,
    }: { email: string; name: string; password?: string },
    replace = false,
  ) {
    const salt = strong + randomBytes(16).toString("hex");
    // No password matches random bytes, so such an account opens by email.
    const bytes = password ? await derive(password, salt) : randomBytes(64);
    const hash = bytes.toString("hex");
    return this.change(async () => {
      const known = this.accounts.find((item) => item.email === email);
      if (known && !replace)
        throw new DomainError(
          "ACCOUNT_EXISTS",
          "An account with this email already exists. Log in instead.",
          409,
        );
      if (!known) this.requireRoom();
      const account = {
        ...(known ?? {
          id: randomUUID(),
          email,
          name,
          onboarding: true,
          createdAt: new Date(),
        }),
        salt,
        hash,
      };
      const next = [...this.accounts.filter((a) => a !== known), account];
      await this.store.saveAccount(account, next);
      this.accounts = next;
      return { account, known: known !== undefined };
    });
  }

  /** Serializes admission and persistence. Readers see committed accounts. */
  private change<T>(work: () => Promise<T>) {
    const pending = this.writing.then(work);
    this.writing = pending.then(
      () => {},
      () => {},
    );
    return pending;
  }

  async find(cookie: string | undefined) {
    const subject = await this.sessions.subject(cookie);
    return this.accounts.find(
      (account) =>
        account.id === subject &&
        !isBanned(account) &&
        (this.seeded || account.email !== devLogin.email),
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
  library?: Library,
): FastifyPluginAsync {
  return async (app) => {
    const json = (schema: z.ZodType) =>
      z.toJSONSchema(schema, { io: "input", target: "draft-7" });
    const config = { rateLimit: { max: 10, timeWindow: "1 minute" } };
    // Each of these sends an email, and a mail plan has a daily limit.
    const mailing = account.limits
      ? { rateLimit: { max: 10, timeWindow: "1 hour" } }
      : config;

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
        config: mailing,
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
      for (const [path, kind, summary] of [
        ["link", "login", "Email a one-time login link and code"],
        ["forgot", "password-reset", "Email a link that sets a new password"],
      ] as const)
        app.post(
          `/auth/${path}`,
          { config: mailing, schema: { summary, body: json(emailInput) } },
          async (request, reply) => {
            account.emailLink(kind, emailInput.parse(request.body).email);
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
    const { clerk } = account;
    if (clerk)
      app.post(
        "/auth/clerk",
        {
          config,
          schema: {
            summary: "Log in with Google or GitHub, through Clerk",
            body: json(clerkInput),
          },
        },
        async (request, reply) => {
          const input = clerkInput.parse(request.body);
          const cookie = await account.loginByClerk(clerk, input);
          return reply.header("set-cookie", cookie).send({ ok: true });
        },
      );
    app.post(
      "/auth/login",
      { config, schema: { summary: "Log in", body: json(loginInput) } },
      async (request, reply) => {
        const cookie = await account.login(loginInput.parse(request.body));
        return reply.header("set-cookie", cookie).send({ ok: true });
      },
    );
    app.post(
      "/auth/delete",
      {
        config,
        schema: {
          summary: "Delete your account and everything it saved",
          body: json(deletionInput),
        },
      },
      async (request, reply) => {
        const cleared = await account.remove(
          request.headers.cookie,
          deletionInput.parse(request.body),
          async (id) => library?.removeAll(id),
        );
        return reply.header("set-cookie", cleared).send({ ok: true });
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
    app.post(
      "/auth/warnings/:id/confirm",
      {
        schema: {
          summary: "Confirm reading a warning from the site's owner",
          params: json(adminUserParams),
        },
      },
      async (request) => {
        await account.confirmWarning(
          request.headers.cookie,
          adminUserParams.parse(request.params).id,
        );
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
