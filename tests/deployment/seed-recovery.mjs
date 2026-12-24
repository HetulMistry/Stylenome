// Executed on stdin from /app/apps/api inside the disposable API image.
import { Buffer } from "node:buffer";
import { writeFile } from "node:fs/promises";
import { Database } from "@stylenome/database";
import { LocalAccounts } from "./dist/auth.js";
import {
  DatabaseAccounts,
  DatabaseDesigns,
  DesignContent,
  openRecords,
} from "./dist/database-store.js";
import { Library } from "./dist/library.js";

const db = new Database(process.env.DATABASE_URL);
const content = new DesignContent(process.env.MONGODB_URL);
try {
  await content.connect();
  const records = await openRecords(
    db,
    "operator",
    { accounts: process.env.STORAGE_ROOT },
    () => {},
  );
  const accounts = await LocalAccounts.open(new DatabaseAccounts(records));
  const cookie = await accounts.register({
    name: "Operator",
    email: "owner@example.test",
    password: "fixture-password",
  });
  const user = (await accounts.find(cookie)).id;
  const library = await Library.open({
    root: new DatabaseDesigns(records, content),
    publicUrl: process.env.STYLENOME_WEB_ORIGIN,
    scan: async () => ({
      dna: JSON.parse(process.env.DNA),
      shots: [{ file: "1-1440.jpg", bytes: Buffer.from("fixture-shot") }],
    }),
    onError: (error) => {
      throw error;
    },
  });
  const { id } = await library.createScan(user, "https://example.com/", 1);
  await library.idle();
  await library.update(user, id, { saved: true });
  await writeFile(process.env.STORAGE_ROOT + "/fixture.txt", "fixture-auth");
  process.stdout.write(JSON.stringify({ id, cookie: cookie.split(";")[0] }));
} finally {
  await content.close();
  await db.close();
}
