import { randomBytes } from "node:crypto";
import { statfs } from "node:fs/promises";
import { freemem, totalmem } from "node:os";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  adminAction,
  adminDesignAction,
  adminInput,
  adminSessionParams,
  adminUserParams,
  adminWarningParams,
  banInput,
  emailInput,
  noteInput,
  sessionParams,
  siteInput,
  version,
  warningInput,
} from "@stylenome/contracts";
import type {
  AdminEvent,
  AdminPanel,
  AdminSession,
  AdminState,
  SiteSettings,
} from "@stylenome/contracts";
import { DomainError } from "@stylenome/errors";
import { MemoryAttempts } from "./attempts.js";
import type { LocalAccounts } from "./auth.js";
import type { Clerk } from "./clerk.js";
import type { Library } from "./library.js";
import { minFreeBytes } from "./limits.js";
import type { SendMail } from "./mail.js";
import { digest } from "./sessions.js";

const lifetime = 8 * 3600;
const linkLifetime = 60 * 60_000;
const cookieName = "stylenome_admin";

export interface Admin {
  /** The addresses that get in, in lower case. All may do the same. */
  emails: string[];
  origin: string;
  clerk: Clerk;
  /** A folder on the disk to watch. */
  disk: string;
  mail: SendMail | undefined;
}

/** Off without an address. */
export function openAdmin(
  emails: string[] | undefined,
  origin: string,
  clerk: Clerk | undefined,
  disk: string,
  mail?: SendMail,
): Admin | undefined {
  if (!emails?.length) return;
  if (!clerk)
    throw new Error("STYLENOME_ADMIN_EMAIL needs the two Clerk keys.");
  return { emails, origin, clerk, disk, mail };
}

/** Apart from user sessions: no account login opens it. */
export function adminRoutes(
  { emails, origin, clerk, disk, mail }: Admin,
  account: LocalAccounts,
  library?: Library,
): FastifyPluginAsync {
  /** By token hash. Kept in memory, so a restart logs out. */
  const sessions = new Map<string, { email: string; until: number }>();
  /** Kept for the log, also when the session ends during the action. */
  const actors = new WeakMap<FastifyRequest, string>();
  // A public identifier that does not give away the token hash.
  const sessionId = (hash: string) => digest("session:" + hash);
  async function record(
    request: FastifyRequest,
    action: AdminEvent["action"],
    userId: string | null = null,
    by = actors.get(request),
  ) {
    request.log.info({ user: userId, action, by }, "Admin action");
    // The action is done by now, so a log that cannot be saved must not fail it.
    await account.site
      .record({ action, userId, by, at: new Date().toISOString() })
      .catch((err: unknown) =>
        request.log.error({ err }, "Admin action not saved"),
      );
  }
  /** A newer link leaves the others valid, or strangers could cancel them. */
  const links = new Map<string, { email: string; until: number }>();
  const linksSent = new MemoryAttempts(3, linkLifetime);
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  const cookie = (value: string, maxAge: number) =>
    `${cookieName}=${value}; Path=/api/v1/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
  const hashFrom = (header = "") =>
    digest(
      new RegExp(`(?:^|;\\s*)${cookieName}=([\\w-]{43})(?:;|$)`).exec(
        header,
      )?.[1] ?? "",
    );

  const loggedIn = (request: FastifyRequest) => {
    const session = sessions.get(hashFrom(request.headers.cookie));
    if (!session || session.until <= Date.now()) return false;
    actors.set(request, session.email);
    return true;
  };
  const openSessions = ({ headers }: FastifyRequest): AdminSession[] => {
    const current = hashFrom(headers.cookie);
    return [...sessions]
      .filter(([, { until }]) => until > Date.now())
      .reverse()
      .map(([hash, { email, until }]) => ({
        id: sessionId(hash),
        email,
        current: hash === current,
        createdAt: new Date(until - lifetime * 1000).toISOString(),
        expiresAt: new Date(until).toISOString(),
      }));
  };
  const requireOwner = async (request: FastifyRequest) => {
    if (!loggedIn(request))
      throw new DomainError("ADMIN_LOGIN_REQUIRED", "Log in again.", 401);
  };
  async function panel(request: FastifyRequest): Promise<AdminPanel> {
    const { bavail, blocks, bsize } = await statfs(disk);
    const { limits } = account;
    const {
      counts,
      scans = [],
      mashups = [],
      calls = {},
      designs = 0,
      running = 0,
      queued = 0,
      failed = 0,
    } = library?.overview() ?? {};
    return {
      users: account
        .directory()
        .map((user) => ({ ...user, designs: counts?.get(user.id) ?? 0 })),
      sessions: openSessions(request),
      scans,
      mashups,
      calls,
      site: account.site.settings,
      activity: account.site.activity,
      totals: { designs, running, queued, failed },
      limits: limits
        ? {
            accounts: limits.accounts,
            designs: limits.designs,
            designsEach: limits.designsEach,
            scansInLine: limits.scansInLine,
            minFreeBytes,
          }
        : null,
      server: {
        version,
        uptime: Math.round(process.uptime()),
        disk: { free: bavail * bsize, total: blocks * bsize },
        memory: { free: freemem(), total: totalmem() },
      },
    };
  }

  return async (app) => {
    const json = (schema: z.ZodType) =>
      z.toJSONSchema(schema, { io: "input", target: "draft-7" });
    app.addHook("onRequest", async (request) => {
      const from = request.headers.origin;
      // The public site is the same site to a cookie and passes CORS, so
      // refuse its origin for reads too.
      if (from !== origin && (from !== undefined || request.method !== "GET"))
        throw new DomainError("INVALID_ORIGIN", "Origin not allowed.", 403);
    });
    app.addHook("onSend", async (_request, reply) => {
      reply.header("cache-control", "no-store");
    });

    app.get(
      "/admin",
      { schema: { hide: true } },
      async (request): Promise<AdminState> => ({
        clerk: clerk.key,
        mail: !!mail,
        panel: loggedIn(request) ? await panel(request) : null,
      }),
    );
    app.post(
      "/admin/sessions/:id/revoke",
      { onRequest: requireOwner, schema: { hide: true } },
      async (request) => {
        const { id } = sessionParams.parse(request.params);
        const hash = [...sessions.keys()].find((key) => sessionId(key) === id);
        if (!hash)
          throw new DomainError("NOT_FOUND", "Session not found.", 404);
        if (hash === hashFrom(request.headers.cookie))
          throw new DomainError(
            "CURRENT_SESSION",
            "Use logout for this session.",
            409,
          );
        sessions.delete(hash);
        await record(request, "revoke");
        return { ok: true };
      },
    );
    app.post(
      "/admin/sessions/logout",
      { onRequest: requireOwner, schema: { hide: true } },
      async (request) => {
        const current = hashFrom(request.headers.cookie);
        for (const hash of sessions.keys())
          if (hash !== current) sessions.delete(hash);
        // A link that is still in an inbox would open the panel again.
        links.clear();
        await record(request, "logout");
        return { ok: true };
      },
    );
    app.get(
      "/admin/users/:id/sessions",
      { onRequest: requireOwner, schema: { hide: true } },
      async (request) =>
        account.userSessions(adminUserParams.parse(request.params).id),
    );
    app.post(
      "/admin/users/:id/sessions/:session/revoke",
      { onRequest: requireOwner, schema: { hide: true } },
      async (request) => {
        const { id, session } = adminSessionParams.parse(request.params);
        await account.endSessions(id, session);
        await record(request, "revoke", id);
        return { ok: true };
      },
    );
    app.post(
      "/admin/users/:id/:action",
      { onRequest: requireOwner, schema: { hide: true } },
      async (request) => {
        const { id, action } = adminAction.parse(request.params);
        if (action === "logout") await account.endSessions(id);
        else await account.unban(id);
        await record(request, action, id);
        return { ok: true };
      },
    );
    app.post(
      "/admin/users/:id/ban",
      { onRequest: requireOwner, schema: { hide: true, body: json(banInput) } },
      async (request) => {
        const { id } = adminUserParams.parse(request.params);
        await account.ban(id, banInput.parse(request.body));
        library?.stopAll(id);
        await record(request, "ban", id);
        return { ok: true };
      },
    );
    app.post(
      "/admin/users/:id/warn",
      {
        onRequest: requireOwner,
        schema: { hide: true, body: json(warningInput) },
      },
      async (request) => {
        const { id } = adminUserParams.parse(request.params);
        await account.warn(id, warningInput.parse(request.body).message);
        await record(request, "warn", id);
        return { ok: true };
      },
    );
    app.post(
      "/admin/users/:id/warnings/:warning/withdraw",
      { onRequest: requireOwner, schema: { hide: true } },
      async (request) => {
        const { id, warning } = adminWarningParams.parse(request.params);
        await account.withdrawWarning(id, warning);
        await record(request, "withdraw", id);
        return { ok: true };
      },
    );
    app.post(
      "/admin/users/:id/note",
      {
        onRequest: requireOwner,
        schema: { hide: true, body: json(noteInput) },
      },
      async (request) => {
        const { id } = adminUserParams.parse(request.params);
        await account.setNote(id, noteInput.parse(request.body).note);
        await record(request, "note", id);
        return { ok: true };
      },
    );
    app.post(
      "/admin/site",
      {
        onRequest: requireOwner,
        schema: { hide: true, body: json(siteInput) },
      },
      async (request) => {
        // Left-out keys are absent after parsing, so they keep their value.
        await account.site.set(
          siteInput.parse(request.body) as Partial<SiteSettings>,
        );
        await record(request, "site");
        return { ok: true };
      },
    );
    if (library)
      app.post(
        "/admin/designs/:id/:action",
        { onRequest: requireOwner, schema: { hide: true } },
        async (request) => {
          const { id, action } = adminDesignAction.parse(request.params);
          await record(request, action, await library.moderate(id, action));
          return { ok: true };
        },
      );
    app.post(
      "/admin/users/:id/delete",
      {
        onRequest: requireOwner,
        schema: {
          hide: true,
          body: json(emailInput),
        },
      },
      async (request) => {
        const { id } = adminUserParams.parse(request.params);
        await account.removeUser(
          id,
          emailInput.parse(request.body).email,
          async (user) => library?.removeAll(user),
        );
        await record(request, "delete", id);
        return { ok: true };
      },
    );
    app.post(
      "/admin/login",
      {
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
        schema: {
          hide: true,
          body: json(adminInput),
        },
      },
      async (request, reply) => {
        const input = adminInput.parse(request.body);
        let email: string;
        if ("link" in input) {
          const hash = digest(input.link);
          const link = links.get(hash);
          links.delete(hash);
          if (!link || link.until <= Date.now())
            throw new DomainError(
              "LINK_EXPIRED",
              "This link has expired or was already used. Request a new one.",
              410,
            );
          email = link.email;
        } else {
          ({ email } = await clerk.identify(input.token, origin));
          if (!emails.includes(email)) {
            request.log.warn("Admin login refused");
            throw new DomainError(
              "NOT_ADMIN",
              "This address cannot open the admin panel.",
              403,
            );
          }
        }
        for (const [hash, { until }] of sessions)
          if (until <= Date.now()) sessions.delete(hash);
        const value = randomBytes(32).toString("base64url");
        sessions.set(digest(value), {
          email,
          until: Date.now() + lifetime * 1000,
        });
        await record(request, "login", null, email);
        return reply
          .header("set-cookie", cookie(value, lifetime))
          .send({ ok: true });
      },
    );
    if (mail)
      app.post(
        "/admin/link",
        {
          config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
          schema: {
            hide: true,
            body: json(emailInput),
          },
        },
        async (request, reply) => {
          const { email } = emailInput.parse(request.body);
          if (
            emails.includes(email) &&
            (await linksSent.reserve(email, true))
          ) {
            for (const [hash, { until }] of links)
              if (until <= Date.now()) links.delete(hash);
            const link = randomBytes(32).toString("base64url");
            links.set(digest(link), {
              email,
              until: Date.now() + linkLifetime,
            });
            // Not awaited, so the answer is the same for every address. Mail
            // logs its failures, and the fragment stays out of server logs.
            mail(email, "admin-login", `/admin#link=${link}`).catch(() => {});
          }
          return reply.code(202).send({ ok: true });
        },
      );
    app.post(
      "/admin/logout",
      { schema: { hide: true } },
      async (request, reply) => {
        if (loggedIn(request)) await record(request, "exit");
        sessions.delete(hashFrom(request.headers.cookie));
        return reply.header("set-cookie", cookie("", 0)).send({ ok: true });
      },
    );
  };
}
