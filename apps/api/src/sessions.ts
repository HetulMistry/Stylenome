import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

const issuer = "stylenome-api";
const audience = "stylenome-web";
const lifetime = 7 * 86400;
const cookieName = "stylenome_session";
const digest = (token: string) =>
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

function tokenFrom(cookie = "") {
  return cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
}

/** One API writer per storage root. Publish changes only after the atomic rename. */
export class Sessions {
  private writing: Promise<void> = Promise.resolve();
  private constructor(
    private readonly path: string,
    private readonly secure: boolean,
    private readonly key: Buffer,
    private entries: Entry[],
  ) {}

  static async open(root: string, secure: boolean) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const path = join(root, "sessions.json");
    try {
      const data = schema.parse(JSON.parse(await readFile(path, "utf8")));
      return new Sessions(
        path,
        secure,
        Buffer.from(data.key, "hex"),
        data.sessions.filter((e) => e.expires > now()),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return new Sessions(path, secure, randomBytes(32), []);
    }
  }

  private update(change: (active: Entry[]) => Entry[]) {
    const pending = this.writing.then(async () => {
      const sessions = change(this.entries.filter((e) => e.expires > now()));
      const temporary = this.path + "." + randomUUID() + ".tmp";
      await writeFile(
        temporary,
        JSON.stringify({ version: 1, key: this.key.toString("hex"), sessions }),
        { mode: 0o600, flag: "wx" },
      );
      await rename(temporary, this.path);
      this.entries = sessions;
    });
    this.writing = pending.catch(() => {});
    return pending;
  }

  private cookie(value: string, maxAge: number) {
    return `${cookieName}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${this.secure ? "; Secure" : ""}`;
  }

  async issue(user: string) {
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
      ...active.filter((e) => e.user === user).slice(-9),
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
}
