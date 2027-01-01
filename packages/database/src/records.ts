import { and, asc, desc, eq, inArray, notInArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Bookmark } from "@stylenome/contracts";
import {
  accounts,
  bookmarks,
  designs,
  installations,
  sessions,
} from "./schema.js";

export type AccountRow = Omit<typeof accounts.$inferInsert, "installation">;
type SessionRow = { hash: string; user: string; expires: number };
export type DesignItem = { id: string; userId: string };
export interface Imported {
  accounts: AccountRow[];
  bookmarks: { userId: string; entries: Bookmark[] }[];
  designs: DesignItem[];
}

const bookmarkRows = (userId: string, entries: Bookmark[]) =>
  entries.map(({ id, url, createdAt }) => ({
    id,
    userId,
    url,
    createdAt: new Date(createdAt),
  }));

export class Records {
  constructor(
    private readonly orm: NodePgDatabase,
    private readonly installation: string,
  ) {}

  /** Runs `read` once per installation. A failed import leaves nothing behind. */
  async prepare(sessionKey: string, read: () => Promise<Imported>) {
    const [found] = await this.orm
      .select()
      .from(installations)
      .where(eq(installations.name, this.installation));
    if (found) return;
    const data = await read();
    await this.orm.transaction(async (tx) => {
      await tx
        .insert(installations)
        .values({ name: this.installation, sessionKey });
      if (data.accounts.length)
        await tx.insert(accounts).values(
          data.accounts.map((account) => ({
            ...account,
            installation: this.installation,
          })),
        );
      for (const { userId, entries } of data.bookmarks)
        if (entries.length)
          await tx.insert(bookmarks).values(bookmarkRows(userId, entries));
      for (const item of data.designs)
        await tx
          .insert(designs)
          .values({ id: item.id, userId: item.userId, item });
    });
  }

  accounts() {
    return this.orm
      .select()
      .from(accounts)
      .where(eq(accounts.installation, this.installation))
      .orderBy(asc(accounts.createdAt));
  }

  async saveAccount(account: AccountRow) {
    const { salt, hash, onboarding = false, blocked = false } = account;
    const { banReason = null, bannedUntil = null } = account;
    const { warnings = [], note = null, lastLoginAt = null } = account;
    await this.orm
      .insert(accounts)
      .values({ ...account, installation: this.installation })
      .onConflictDoUpdate({
        target: accounts.id,
        set: {
          salt,
          hash,
          onboarding,
          blocked,
          banReason,
          bannedUntil,
          warnings,
          note,
          lastLoginAt,
        },
      });
  }

  /** Its sessions, bookmarks and design records go with it. */
  async deleteAccount(id: string) {
    await this.orm
      .delete(accounts)
      .where(
        and(eq(accounts.id, id), eq(accounts.installation, this.installation)),
      );
  }

  async site() {
    const [found] = await this.orm
      .select({ site: installations.site })
      .from(installations)
      .where(eq(installations.name, this.installation));
    return found?.site;
  }

  async saveSite(site: object) {
    await this.orm
      .update(installations)
      .set({ site })
      .where(eq(installations.name, this.installation));
  }

  private users() {
    return this.orm
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.installation, this.installation));
  }

  async sessions() {
    const [installation] = await this.orm
      .select()
      .from(installations)
      .where(eq(installations.name, this.installation));
    if (!installation) throw new Error("The installation is not prepared.");
    return {
      key: installation.sessionKey,
      sessions: await this.orm
        .select({
          hash: sessions.hash,
          user: sessions.userId,
          expires: sessions.expires,
        })
        .from(sessions)
        .where(inArray(sessions.userId, this.users()))
        .orderBy(asc(sessions.position)),
    };
  }

  async saveSessions(active: SessionRow[]) {
    await this.orm.transaction(async (tx) => {
      await tx.delete(sessions).where(
        and(
          inArray(sessions.userId, this.users()),
          notInArray(
            sessions.hash,
            active.map(({ hash }) => hash),
          ),
        ),
      );
      if (active.length)
        await tx
          .insert(sessions)
          .values(
            active.map(({ hash, user, expires }) => ({
              hash,
              userId: user,
              expires,
            })),
          )
          .onConflictDoNothing({ target: sessions.hash });
    });
  }

  async bookmarks(userId: string) {
    const rows = await this.orm
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.userId, userId))
      .orderBy(desc(bookmarks.createdAt));
    return rows.map(({ id, url, createdAt }) => ({
      id,
      url,
      createdAt: createdAt.toISOString(),
    }));
  }

  async saveBookmarks(userId: string, entries: Bookmark[]) {
    await this.orm.transaction(async (tx) => {
      await tx.delete(bookmarks).where(
        and(
          eq(bookmarks.userId, userId),
          notInArray(
            bookmarks.id,
            entries.map(({ id }) => id),
          ),
        ),
      );
      if (entries.length)
        await tx
          .insert(bookmarks)
          .values(bookmarkRows(userId, entries))
          .onConflictDoNothing({ target: bookmarks.id });
    });
  }

  async designIds() {
    const rows = await this.orm
      .select({ id: designs.id })
      .from(designs)
      .where(inArray(designs.userId, this.users()));
    return rows.map(({ id }) => id);
  }

  async design(id: string): Promise<unknown> {
    const [row] = await this.orm
      .select({ item: designs.item })
      .from(designs)
      .where(eq(designs.id, id));
    return row?.item;
  }

  async saveDesign(item: DesignItem) {
    await this.orm
      .insert(designs)
      .values({ id: item.id, userId: item.userId, item })
      .onConflictDoUpdate({ target: designs.id, set: { item } });
  }

  async deleteDesign(id: string) {
    await this.orm.delete(designs).where(eq(designs.id, id));
  }
}
