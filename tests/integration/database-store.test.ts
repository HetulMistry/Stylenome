import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Database } from "@stylenome/database";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccounts } from "../../apps/api/src/auth.js";
import { openCounts } from "../../apps/api/src/counts.js";
import {
  DatabaseAccounts,
  DatabaseDesigns,
  DesignContent,
  openRecords,
} from "../../apps/api/src/database-store.js";
import { Library } from "../../apps/api/src/library.js";
import { MemoryStore } from "../../apps/api/src/memory.js";
import { siteFixture } from "../site-fixture.js";

const needed = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} to a disposable test service.`);
  return value;
};
const login = { email: "owner@example.com", password: "a long password" };
const shot = { file: "1-1440.jpg", path: "/", width: 1440 };
let root: string;
let runs = 0;
const closing: (() => Promise<unknown>)[] = [];

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "stylenome-import-"));
});
afterAll(async () => {
  for (const close of closing) await close();
  await rm(root, { recursive: true, force: true });
});

const openLibrary = (store: Parameters<typeof Library.open>[0]["root"]) =>
  Library.open({
    root: store,
    publicUrl: "http://127.0.0.1:4000",
    scan: async () => ({
      dna: siteFixture([shot]),
      shots: [{ file: shot.file, bytes: Buffer.from(`image ${++runs}`) }],
    }),
    onError: (error) => {
      throw error;
    },
  });

it("resets only the offline installation after restoring old sessions", async () => {
  const installation = `restore-${randomUUID()}`;
  const reset = (name: string) =>
    promisify(execFile)(process.execPath, [
      "packages/database/dist/reset-sessions.js",
      name,
    ]);
  const open = async (name: string) => {
    const db = new Database(needed("DATABASE_URL"));
    let closed = false;
    const close = async () => {
      if (!closed) await db.close();
      closed = true;
    };
    closing.push(close);
    const records = await openRecords(
      db,
      name,
      { accounts: join(root, name) },
      () => {},
    );
    const accounts = await LocalAccounts.open(new DatabaseAccounts(records));
    return { accounts, records, close };
  };
  const other = await open(installation + "-other");
  const otherCookie = await other.accounts.register({
    ...login,
    name: "Other",
  });
  const otherState = await other.records.sessions();
  const first = await open(installation);
  const cookie = await first.accounts.register({ ...login, name: "Owner" });
  const backup = await first.records.sessions();
  await expect(reset(installation)).rejects.toThrow("Stop the Stylenome API");
  expect(await first.records.sessions()).toEqual(backup);
  await first.accounts.logout(cookie);
  expect((await first.records.sessions()).sessions).toHaveLength(0);
  await first.records.saveSessions(backup.sessions);
  await first.close();

  await expect(reset(installation + "-unknown")).rejects.toThrow(
    "Unknown installation",
  );
  await reset(installation);
  const restored = await open(installation);
  const state = await restored.records.sessions();
  expect(state.key).not.toBe(backup.key);
  expect(state.sessions).toHaveLength(0);
  expect(await restored.accounts.find(cookie)).toBeUndefined();
  const fresh = await restored.accounts.login(login);
  expect((await restored.accounts.find(fresh))?.email).toBe(login.email);
  expect(await other.records.sessions()).toEqual(otherState);
  expect(await other.accounts.find(otherCookie)).toBeDefined();
});

it("replaces a password and ends its sessions in the database", async () => {
  const db = new Database(needed("DATABASE_URL"));
  closing.push(() => db.close());
  const records = await openRecords(
    db,
    `password-${randomUUID()}`,
    { accounts: join(root, "password") },
    () => {},
  );
  const links: string[] = [];
  const open = () =>
    LocalAccounts.open(new DatabaseAccounts(records), {
      mail: async (_to, _name, path) => void links.push(path),
    });
  const accounts = await open();
  const follow = (password: string) => {
    const link = new URLSearchParams(links.at(-1)!.split("#")[1]);
    return accounts.setPassword({
      email: link.get("email")!,
      token: link.get("token")!,
      password,
    });
  };
  await accounts.register({ email: login.email, name: "Owner" });
  const cookie = await follow(login.password);
  const owner = await accounts.find(cookie);
  accounts.emailLink("password-reset", login.email);
  const password = "another long password";
  await follow(password);

  const reopened = await open();
  expect(await reopened.find(cookie)).toBeUndefined();
  await expect(reopened.login(login)).rejects.toMatchObject({
    code: "INVALID_LOGIN",
  });
  await reopened.ban(owner!.id, { reason: "Spam", days: 7 });
  await reopened.warn(owner!.id, "Stop that.");
  await reopened.setNote(owner!.id, "Wrote twice.");
  await reopened.site.set({ blockedSites: ["bad.example"] });
  const locked = await open();
  await expect(locked.login({ ...login, password })).rejects.toMatchObject({
    code: "ACCOUNT_BANNED",
  });
  expect(locked.directory()).toMatchObject([
    {
      ban: { reason: "Spam", until: expect.any(String) },
      warnings: [{ message: "Stop that.", seen: false }],
      note: "Wrote twice.",
      lastLoginAt: expect.any(String),
      sessions: 0,
    },
  ]);
  expect(locked.site.settings.blockedSites).toEqual(["bad.example"]);
  await reopened.unban(owner!.id);
  const fresh = await reopened.login({ ...login, password });
  expect(await reopened.find(fresh)).toMatchObject({
    id: owner!.id,
    email: login.email,
    name: "Owner",
  });
  expect(reopened.directory()).toMatchObject([
    {
      createdAt: owner!.createdAt!.toISOString(),
      lastLoginAt: expect.any(String),
    },
  ]);

  const saved = { id: randomUUID(), url: "https://example.com/" };
  await records.saveBookmarks(owner!.id, [
    { ...saved, createdAt: new Date().toISOString() },
  ]);
  await reopened.remove(fresh, { password }, async () => {});
  expect(await records.accounts()).toHaveLength(0);
  expect((await records.sessions()).sessions).toHaveLength(0);
  expect(await records.bookmarks(owner!.id)).toHaveLength(0);
});

it("offers the introduction to new accounts in the database only once", async () => {
  const files = join(root, "onboarding");
  // One earlier account without the field, imported from a file.
  const imported = await LocalAccounts.open(files);
  await imported.register({ ...login, name: "Earlier" });
  const path = join(files, "accounts.json");
  const [{ onboarding, ...earlier }] = JSON.parse(await readFile(path, "utf8"));
  expect(onboarding).toBe(true);
  await writeFile(path, JSON.stringify([earlier]));

  const db = new Database(needed("DATABASE_URL"));
  closing.push(() => db.close());
  const records = await openRecords(
    db,
    `onboarding-${randomUUID()}`,
    { accounts: files },
    () => {},
  );
  const open = () => LocalAccounts.open(new DatabaseAccounts(records));
  const accounts = await open();
  const old = await accounts.login(login);
  const cookie = await accounts.register({
    ...login,
    email: "new@example.com",
    name: "New",
  });
  expect(await accounts.state(old)).not.toHaveProperty("onboarding");
  expect(await accounts.state(cookie)).toHaveProperty("onboarding", true);
  expect(await (await open()).state(cookie)).toHaveProperty("onboarding", true);
  await accounts.finishOnboarding(cookie);
  expect(await (await open()).state(cookie)).not.toHaveProperty("onboarding");
});

it("imports files once, then keeps everything in the databases", async () => {
  const installation = `test-${randomUUID()}`;
  const library = join(root, "library");
  const cookie = await (
    await LocalAccounts.open(root)
  ).register({ ...login, name: "Owner" });
  const user = (await (await LocalAccounts.open(root)).find(cookie))!.id;
  const files = await openLibrary(library);
  const { id } = await files.createScan(user, "https://example.com/", 1);
  await files.idle();
  await files.changeBookmark(user, { url: "https://example.com/saved" });
  await mkdir(join(library, "damaged"));
  await writeFile(join(library, "damaged", "item.json"), "{");
  const before = await readFile(join(library, id, "item.json"), "utf8");

  const skipped: string[] = [];
  const open = async () => {
    const db = new Database(needed("DATABASE_URL"));
    const content = new DesignContent(needed("MONGODB_URL"));
    const close = async () => {
      await content.close();
      await db.close();
    };
    try {
      const records = await openRecords(
        db,
        installation,
        { accounts: root, library, content },
        (_error, folder) => skipped.push(folder),
      );
      return {
        accounts: await LocalAccounts.open(new DatabaseAccounts(records)),
        library: await openLibrary(new DatabaseDesigns(records, content)),
        content,
        close,
      };
    } catch (error) {
      await close();
      throw error;
    }
  };

  const first = await open();
  expect(skipped).toEqual(["damaged"]);
  // The API holds these records in memory, so a second one is refused.
  await expect(open()).rejects.toThrow("Another Stylenome API");
  expect(await first.accounts.find(cookie)).toBeUndefined();
  const session = await first.accounts.login(login);
  expect((await first.accounts.find(session))?.id).toBe(user);
  expect(await first.library.bookmarks(user)).toMatchObject([
    { url: "https://example.com/saved" },
  ]);
  expect(first.library.markdown(id)).toBe(files.markdown(id));
  expect(String(await first.library.screenshot(id, shot.file))).toBe("image 1");

  await first.library.rescan(user, id);
  await first.library.idle();
  await first.library.rescan(user, id);
  await first.library.idle();
  await first.library.changeBookmark(user, { url: "https://example.com/new" });
  await first.close();

  const second = await open();
  expect((await second.accounts.find(session))?.id).toBe(user);
  expect((await second.library.bookmarks(user)).map(({ url }) => url)).toEqual([
    "https://example.com/new",
    "https://example.com/saved",
  ]);
  expect(String(await second.library.screenshot(id, shot.file))).toBe(
    "image 3",
  );
  expect(
    String(await second.library.screenshot(id, shot.file, "previous")),
  ).toBe("image 2");
  await second.accounts.logout(session);
  await second.library.remove(user, id);
  await second.close();

  const third = await open();
  closing.push(third.close);
  expect(await third.accounts.find(session)).toBeUndefined();
  // Deleted designs do not come back from the files, which were not touched.
  expect(third.library.list(user)).toEqual([]);
  await expect(third.content.read(id, "results")).rejects.toThrow();
  expect(await readFile(join(library, id, "item.json"), "utf8")).toBe(before);
});

it("shares login and request counts between processes", async () => {
  const installation = `test-${randomUUID()}`;
  const open = () => {
    const counts = openCounts(needed("REDIS_URL"), installation, console.error);
    closing.push(counts.close);
    return counts;
  };
  const [one, two] = [open(), open()];
  const allowed = await Promise.all(
    Array.from({ length: 12 }, (_, index) =>
      (index % 2 ? one : two).attempts.reserve(login.email, true),
    ),
  );
  expect(allowed.filter(Boolean)).toHaveLength(5);
  await one.attempts.clear(login.email);
  expect(await two.attempts.reserve(login.email, true)).toBe(true);

  const apps = await Promise.all(
    [one, two].map((counts) =>
      createApp({
        db: new MemoryStore(
          async () => Promise.reject(new Error()),
          () => {},
        ),
        enqueue: async () => null,
        origin: "http://127.0.0.1:3000",
        redis: counts.redis,
      }),
    ),
  );
  const remaining = [];
  for (const app of apps)
    remaining.push(
      Number((await app.inject("/health")).headers["x-ratelimit-remaining"]),
    );
  expect(remaining).toEqual([119, 118]);
});
