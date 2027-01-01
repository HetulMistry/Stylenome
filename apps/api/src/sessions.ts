import { createHash, randomBytes, randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import type { ActiveSession } from "@stylenome/contracts";
import { DomainError } from "@stylenome/errors";
import type { AccountStore } from "./store.js";

const issuer = "stylenome-api";
const audience = "stylenome-web";
const lifetime = 7 * 86400;
const cookieName = "stylenome_session";
export const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const schema = z.object({
  version: z.literal(1),
  key: z.string().regex(/^[a-f0-9]{64}$/),
  sessions: z.array(
    z.object({
      hash: z.string().regex(/^[a-f0-9]{64}$/),
      user: z.uuid(),
      expires: z.number().int(),
    }),
  ),
});
type Entry = z.infer<typeof schema>["sessions"][number];
const now = () => Math.floor(Date.now() / 1000);
// Use a stable public identifier without returning the stored token digest.
const sessionId = (entry: Entry) => digest("session:" + entry.hash);

function findSession(active: Entry[], user: string, id: string) {
  const target = active.find((e) => e.user === user && sessionId(e) === id);
  if (!target) throw new DomainError("NOT_FOUND", "Session not found.", 404);
  return target;
}

export function tokenFrom(cookie = "") {
  return cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
}

/** One API writer per store. Publish changes only after they are saved. */
export class Sessions {
  private writing: Promise<void> = Promise.resolve();
  private constructor(
    private readonly store: AccountStore,
    private readonly secure: boolean,
    private readonly key: Buffer,
    private entries: Entry[],
  ) {}

  static async open(store: AccountStore, secure: boolean) {
    const stored = await store.sessions();
    if (stored === undefined)
      return new Sessions(store, secure, randomBytes(32), []);
    const data = schema.parse(stored);
    return new Sessions(
      store,
      secure,
      Buffer.from(data.key, "hex"),
      data.sessions.filter((e) => e.expires > now()),
    );
  }

  private update(change: (active: Entry[]) => Entry[]) {
    const pending = this.writing.then(async () => {
      const sessions = change(this.entries.filter((e) => e.expires > now()));
      await this.store.saveSessions({
        version: 1,
        key: this.key.toString("hex"),
        sessions,
      });
      this.entries = sessions;
    });
    this.writing = pending.catch(() => {});
    return pending;
  }

  private cookie(value: string, maxAge: number) {
    return `${cookieName}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${this.secure ? "; Secure" : ""}`;
  }

  /** Keeps nine earlier sessions of the user, or none of them with `only`. */
  async issue(user: string, only = false) {
    const issued = now();
    const expires = issued + lifetime;
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(user)
      .setJti(randomUUID())
      .setIssuedAt(issued)
      .setExpirationTime(expires)
      .sign(this.key);
    await this.update((active) => [
      ...active.filter((e) => e.user !== user),
      ...(only ? [] : active.filter((e) => e.user === user).slice(-9)),
      { hash: digest(token), user, expires },
    ]);
    return this.cookie(token, lifetime);
  }

  async subject(cookie?: string) {
    const token = tokenFrom(cookie);
    if (!token || token.length > 1024) return;
    const hash = digest(token);
    const entry = this.entries.find((e) => e.hash === hash);
    if (!entry || entry.expires <= now()) return;
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ["HS256"],
        issuer,
        audience,
        typ: "JWT",
        requiredClaims: ["exp", "iat", "sub", "jti"],
        maxTokenAge: lifetime,
      });
      if (
        payload.sub === entry.user &&
        payload.exp === entry.expires &&
        this.entries.includes(entry)
      )
        return entry.user;
    } catch {
      return;
    }
  }

  async revoke(cookie?: string) {
    const hash = digest(tokenFrom(cookie) ?? "");
    if (this.entries.some((e) => e.hash === hash))
      await this.update((active) => active.filter((e) => e.hash !== hash));
    return this.cookie("", 0);
  }

  list(user: string, cookie?: string): ActiveSession[] {
    const current = digest(tokenFrom(cookie) ?? "");
    const time = now();
    return this.entries
      .filter((e) => e.user === user && e.expires > time)
      .reverse()
      .map((e) => ({
        id: sessionId(e),
        current: e.hash === current,
        createdAt: new Date((e.expires - lifetime) * 1000).toISOString(),
        expiresAt: new Date(e.expires * 1000).toISOString(),
      }));
  }

  /** Open sessions by user. */
  counts() {
    const time = now();
    const users = new Map<string, number>();
    for (const { user, expires } of this.entries)
      if (expires > time) users.set(user, (users.get(user) ?? 0) + 1);
    return users;
  }

  /** The owner can end one session or every session of this account. */
  end(user: string, id?: string) {
    return this.update((active) => {
      if (id === undefined) return active.filter((e) => e.user !== user);
      const target = findSession(active, user, id);
      return active.filter((e) => e !== target);
    });
  }

  async revokeFor(user: string, cookie: string | undefined, id: string | null) {
    const current = digest(tokenFrom(cookie) ?? "");
    await this.update((active) => {
      // Recheck the caller after any earlier writes in the queue.
      if (!active.some((e) => e.user === user && e.hash === current))
        throw new DomainError("LOGIN_REQUIRED", "Log in to continue.", 401);
      if (id === null) return active.filter((e) => e.user !== user);
      const target = findSession(active, user, id);
      if (target.hash === current)
        throw new DomainError(
          "CURRENT_SESSION",
          "Use logout for this session.",
          409,
        );
      return active.filter((e) => e !== target);
    });
    if (id === null) return this.cookie("", 0);
  }
}
