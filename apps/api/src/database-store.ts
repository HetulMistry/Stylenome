import { randomBytes } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { GridFSBucket, MongoClient } from "mongodb";
import { z } from "zod";
import { bookmarkSchema } from "@stylenome/contracts";
import type { Bookmark } from "@stylenome/contracts";
import type { Database, Imported, Records } from "@stylenome/database";
import { storedSchema } from "./library.js";
import { accountSchema, FileAccounts, FileDesigns } from "./store.js";
import type {
  Account,
  AccountStore,
  DesignStore,
  SessionFile,
} from "./store.js";

export class DatabaseAccounts implements AccountStore {
  constructor(private readonly records: Records) {}

  accounts() {
    return this.records.accounts();
  }

  saveAccount(account: Account) {
    return this.records.saveAccount(account);
  }

  deleteAccount(id: string) {
    return this.records.deleteAccount(id);
  }

  site() {
    return this.records.site();
  }

  saveSite(site: object) {
    return this.records.saveSite(site);
  }

  async sessions() {
    return { version: 1, ...(await this.records.sessions()) };
  }

  saveSessions({ sessions }: SessionFile) {
    return this.records.saveSessions(sessions);
  }
}

/** The files of designs. GridFS has no size limit per file and keeps bytes exact. */
export class DesignContent {
  private readonly client: MongoClient;
  private readonly bucket: GridFSBucket;

  constructor(url: string) {
    this.client = new MongoClient(url, {
      serverSelectionTimeoutMS: 5000,
      // A design becomes current only after its files are on disk.
      writeConcern: { w: "majority", journal: true },
    });
    this.bucket = new GridFSBucket(this.client.db(), { bucketName: "designs" });
  }

  async connect() {
    await this.client.connect();
    await this.client.db().command({ ping: 1 });
  }

  close() {
    return this.client.close();
  }

  async read(id: string, path: string) {
    const chunks: Buffer[] = [];
    for await (const chunk of this.bucket.openDownloadStreamByName(
      `${id}/${path}`,
    ))
      chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }

  async write(id: string, path: string, data: string | Uint8Array) {
    const name = `${id}/${path}`;
    const upload = this.bucket.openUploadStream(name);
    await pipeline(Readable.from([Buffer.from(data)]), upload);
    // Readers get the newest copy, so the older ones can go afterwards.
    for await (const file of this.bucket.find({ filename: name }))
      if (!file._id.equals(upload.id)) await this.bucket.delete(file._id);
  }

  async prune(id: string, kept: ReadonlySet<string> = new Set()) {
    const prefix = `${z.uuid().parse(id)}/`;
    for await (const file of this.bucket.find({
      filename: { $regex: `^${prefix}` },
    })) {
      const path = file.filename.slice(prefix.length);
      if (!kept.has(path.slice(0, path.lastIndexOf("/"))))
        await this.bucket.delete(file._id);
    }
  }
}

/** Design records in PostgreSQL, their files in MongoDB. */
export class DatabaseDesigns implements DesignStore {
  constructor(
    private readonly records: Records,
    private readonly content: DesignContent,
  ) {}

  ids() {
    return this.records.designIds();
  }

  item(id: string) {
    return this.records.design(id);
  }

  save(item: { id: string; userId: string }) {
    return this.records.saveDesign(item);
  }

  async discard(id: string) {
    await this.records.deleteDesign(id);
    await this.content.prune(id);
  }

  read(id: string, path: string) {
    return this.content.read(id, path);
  }

  write(id: string, path: string, data: string | Uint8Array) {
    return this.content.write(id, path, data);
  }

  async copy(id: string, from: string, to: string) {
    await this.content.write(id, to, await this.content.read(id, from));
  }

  prune(id: string, kept: ReadonlySet<string>) {
    return this.content.prune(id, kept);
  }

  bookmarks(userId: string) {
    return this.records.bookmarks(userId);
  }

  saveBookmarks(userId: string, entries: Bookmark[]) {
    return this.records.saveBookmarks(userId, entries);
  }
}

/**
 * Opens the records of an installation. The first time, it copies what earlier
 * versions kept in files and leaves those files as they are. Sessions are not
 * copied, so everyone logs in again.
 */
export async function openRecords(
  db: Database,
  installation: string,
  files: { accounts: string; library?: string; content?: DesignContent },
  onError: (error: unknown, id: string) => void,
) {
  const records = await db.records(installation);
  await records.prepare(randomBytes(32).toString("hex"), async () => {
    const accounts = accountSchema
      .array()
      .parse(await new FileAccounts(files.accounts).accounts());
    const data: Imported = { accounts, bookmarks: [], designs: [] };
    const { library, content } = files;
    if (!library || !content) return data;
    const source = new FileDesigns(library);
    for (const { id } of accounts)
      data.bookmarks.push({
        userId: id,
        entries: bookmarkSchema.array().parse(await source.bookmarks(id)),
      });
    for (const id of await source.ids()) {
      let item: z.infer<typeof storedSchema>;
      try {
        item = storedSchema.parse(await source.item(id));
        if (item.id !== id || !accounts.some((a) => a.id === item.userId))
          throw new Error("This design belongs to no account.");
      } catch (error) {
        // One damaged folder must not block the rest. Its files stay on disk.
        onError(error, id);
        continue;
      }
      const folders = [
        item.result,
        ...(item.previousAt ? [item.previous] : []),
        ...item.history.map(({ result }) => result),
      ];
      for (const folder of folders)
        for (const name of await source.files(id, folder)) {
          const path = `${folder}/${name}`;
          await content.write(id, path, await source.read(id, path));
        }
      data.designs.push(item);
    }
    return data;
  });
  return records;
}
