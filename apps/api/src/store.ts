import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { warningSchema } from "@stylenome/contracts";
import type { Bookmark } from "@stylenome/contracts";
import { writeFileAtomic } from "@stylenome/storage";

export const accountSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  salt: z.string().min(1),
  hash: z.string().regex(/^[a-f0-9]{128}$/),
  /** Set until a new account finishes or skips the introduction. */
  onboarding: z.boolean().optional(),
  /** Set by the owner. It cannot log in, and its repeated scans wait. */
  blocked: z.boolean().optional(),
  banReason: z.string().nullish(),
  /** Null when the ban does not end by itself. */
  bannedUntil: z.coerce.date().nullish(),
  /** From the owner, newest first. */
  warnings: z.array(warningSchema).optional(),
  /** The owner's own, which the user never sees. */
  note: z.string().nullish(),
  /** Null until the first login since this is recorded. */
  lastLoginAt: z.coerce.date().nullish(),
  /** Missing from older accounts that are kept in a file. */
  createdAt: z.coerce.date().optional(),
});
export type Account = z.infer<typeof accountSchema>;
export interface SessionFile {
  version: 1;
  key: string;
  sessions: { hash: string; user: string; expires: number }[];
}

/** Where accounts and sessions are kept. Callers validate what they read. */
export interface AccountStore {
  accounts(): Promise<unknown>;
  /** Adds the account, or replaces the one with the same id. */
  saveAccount(account: Account, all: Account[]): Promise<void>;
  deleteAccount(id: string, rest: Account[]): Promise<void>;
  sessions(): Promise<unknown>;
  saveSessions(data: SessionFile): Promise<void>;
  /** Nothing until the owner changed or did something. */
  site(): Promise<unknown>;
  saveSite(site: object): Promise<void>;
}

/** Where designs are kept. Paths are `<result folder>/<file>`. */
export interface DesignStore {
  ids(): Promise<string[]>;
  item(id: string): Promise<unknown>;
  save(item: { id: string; userId: string }): Promise<void>;
  discard(id: string): Promise<void>;
  read(id: string, path: string): Promise<Buffer>;
  write(id: string, path: string, data: string | Uint8Array): Promise<void>;
  copy(id: string, from: string, to: string): Promise<void>;
  /** Deletes the files of every result folder that is not kept. */
  prune(id: string, kept: ReadonlySet<string>): Promise<void>;
  bookmarks(userId: string): Promise<unknown>;
  saveBookmarks(userId: string, entries: Bookmark[]): Promise<void>;
}

async function optionalJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export class FileAccounts implements AccountStore {
  constructor(private readonly root: string) {}

  async accounts() {
    const stored = await optionalJson(join(this.root, "accounts.json"));
    if (stored !== undefined)
      return z.array(accountSchema).min(1).parse(stored);
    // Carries over the single account of earlier versions.
    const single = accountSchema
      .omit({ id: true, name: true })
      .optional()
      .parse(await optionalJson(join(this.root, "account.json")));
    if (!single) return [];
    const accounts = [
      { ...single, id: randomUUID(), name: single.email.split("@")[0]! },
    ];
    await this.save(accounts);
    return accounts;
  }

  saveAccount(_account: Account, all: Account[]) {
    return this.save(all);
  }

  async deleteAccount(_id: string, rest: Account[]) {
    if (rest.length) return this.save(rest);
    // An empty list reads as damage, and the older file would bring one back.
    for (const name of ["accounts.json", "account.json"])
      await rm(join(this.root, name), { force: true });
  }

  async sessions() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    return optionalJson(join(this.root, "sessions.json"));
  }

  saveSessions(data: SessionFile) {
    return writeFileAtomic(
      join(this.root, "sessions.json"),
      JSON.stringify(data),
    );
  }

  site() {
    return optionalJson(join(this.root, "site.json"));
  }

  saveSite(site: object) {
    return writeFileAtomic(join(this.root, "site.json"), JSON.stringify(site));
  }

  private save(accounts: Account[]) {
    return writeFileAtomic(
      join(this.root, "accounts.json"),
      JSON.stringify(accounts),
    );
  }
}

export class FileDesigns implements DesignStore {
  constructor(private readonly root: string) {}

  async ids() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    return (await readdir(this.root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => name);
  }

  async item(id: string): Promise<unknown> {
    return JSON.parse((await this.read(id, "item.json")).toString("utf8"));
  }

  save(item: { id: string }) {
    return this.write(item.id, "item.json", JSON.stringify(item));
  }

  discard(id: string) {
    return this.erase(join(this.root, id));
  }

  read(id: string, path: string) {
    return readFile(join(this.root, id, path));
  }

  async write(id: string, path: string, data: string | Uint8Array) {
    await writeFileAtomic(await this.target(id, path), data);
  }

  async copy(id: string, from: string, to: string) {
    await copyFile(join(this.root, id, from), await this.target(id, to));
  }

  async files(id: string, folder: string) {
    const entries = await readdir(join(this.root, id, folder), {
      withFileTypes: true,
    }).catch((error: NodeJS.ErrnoException) => {
      // A design that never finished has no result yet.
      if (error.code === "ENOENT") return [];
      throw error;
    });
    return entries
      .filter((entry) => entry.isFile() && entry.name !== "item.json")
      .map(({ name }) => name);
  }

  async prune(id: string, kept: ReadonlySet<string>) {
    const names = (...folder: string[]) =>
      readdir(join(this.root, id, ...folder)).catch(() => []);
    const unused = [
      ...(await names())
        .filter((name) => !["item.json", "results"].includes(name))
        // The files of an older scan are next to item.json.
        .filter((name) =>
          name === "previous" || name.startsWith("previous.")
            ? !kept.has(name)
            : !kept.has("."),
        ),
      ...(await names("results"))
        .map((name) => `results/${name}`)
        .filter((name) => !kept.has(name)),
    ];
    const erased = await Promise.allSettled(
      unused.map((name) => this.erase(join(this.root, id, name))),
    );
    const failed = erased.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
  }

  async bookmarks(userId: string) {
    return (await optionalJson(this.bookmarkPath(userId))) ?? [];
  }

  saveBookmarks(userId: string, entries: Bookmark[]) {
    return writeFileAtomic(this.bookmarkPath(userId), JSON.stringify(entries));
  }

  private bookmarkPath(userId: string) {
    return join(this.root, `bookmarks-${z.uuid().parse(userId)}.json`);
  }

  private async target(id: string, path: string) {
    const target = join(this.root, id, path);
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    return target;
  }

  private erase(path: string) {
    // On Windows a file that is being read cannot be deleted at that moment.
    return rm(path, { recursive: true, force: true, maxRetries: 4 });
  }
}
