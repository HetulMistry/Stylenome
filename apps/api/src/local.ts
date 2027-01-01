import { join } from "node:path";
import { aiFromEnv } from "@stylenome/ai";
import { databaseUrl, loadConfig, optionalUrls } from "@stylenome/config";
import { Database } from "@stylenome/database";
import { createLogger } from "@stylenome/logger";
import { LocalStorage } from "@stylenome/storage";
import { openAdmin } from "./admin.js";
import { createApp } from "./app.js";
import { openClerk } from "./clerk.js";
import { LocalAccounts } from "./auth.js";
import { openCounts } from "./counts.js";
import {
  DatabaseAccounts,
  DatabaseDesigns,
  DesignContent,
  openRecords,
} from "./database-store.js";
import { Library } from "./library.js";
import { openMail } from "./mail.js";
import { MemoryStore } from "./memory.js";
import { openScans } from "./scans.js";
import { publicTarget } from "./target.js";

// Local mode: no worker, and public pages are allowed. Databases are optional.
const config = loadConfig();
const logger = createLogger("api-local", config.LOG_LEVEL);
const storage = new LocalStorage(config.STORAGE_ROOT);
const stopping = new AbortController();
const ai = aiFromEnv();
const scans = openScans(
  ai,
  logger,
  stopping.signal,
  config.STYLENOME_SCANNER_URL,
);

const db = new MemoryStore(
  ({ id, url }, progress) =>
    scans.scanPage({ id, url, storage, progress, signal: stopping.signal }),
  (err, scanId) => logger.error({ err, scanId }, "Scan failed"),
);
const publicUrl =
  process.env.STYLENOME_PUBLIC_URL ??
  `http://127.0.0.1:${config.STYLENOME_API_PORT}`;
const { MONGODB_URL, REDIS_URL } = optionalUrls();
const counts = openCounts(REDIS_URL, "local", (err) =>
  logger.error({ err }, "Redis error"),
);
const libraryRoot = join(config.STORAGE_ROOT, "library");
const databases = MONGODB_URL ? await openDatabases(MONGODB_URL) : undefined;

async function openDatabases(mongodb: string) {
  const database = new Database(databaseUrl());
  const content = new DesignContent(mongodb);
  await content.connect();
  const records = await openRecords(
    database,
    "local",
    { accounts: config.STORAGE_ROOT, library: libraryRoot, content },
    (err, id) => logger.error({ err, id }, "Import skipped a design"),
  );
  return {
    accounts: new DatabaseAccounts(records),
    designs: new DatabaseDesigns(records, content),
    close: () => Promise.all([content.close(), database.close()]),
  };
}

const clerk = openClerk(
  config.CLERK_PUBLISHABLE_KEY,
  config.CLERK_SECRET_KEY,
  config.STYLENOME_WEB_ORIGIN,
);
const adminOrigin =
  config.STYLENOME_ADMIN_ORIGIN ?? config.STYLENOME_WEB_ORIGIN;
const admin = openAdmin(
  config.STYLENOME_ADMIN_EMAIL,
  adminOrigin,
  clerk,
  config.STORAGE_ROOT,
  openMail(config.RESEND_API_KEY, adminOrigin, logger),
);
const account = await LocalAccounts.open(
  databases?.accounts ?? config.STORAGE_ROOT,
  {
    secure: new URL(publicUrl).protocol === "https:",
    attempts: counts.attempts,
    mail: openMail(config.RESEND_API_KEY, config.STYLENOME_WEB_ORIGIN, logger),
    clerk,
  },
);
// A known test login for development. Never seeded in production.
if (
  process.env.NODE_ENV !== "production" &&
  process.env.STYLENOME_DEV_LOGIN !== "false"
)
  await account.seedDevLogin();
const library = await Library.open({
  root: databases?.designs ?? libraryRoot,
  hidden: (id) => account.banned(id),
  admit: (url) => account.site.requireScans(url),
  publicUrl,
  ...scans.library,
});

const app = await createApp({
  db,
  auth: { account },
  admin,
  library,
  ai,
  allowedHosts: new Set(
    [
      `127.0.0.1:${config.STYLENOME_API_PORT}`,
      `localhost:${config.STYLENOME_API_PORT}`,
      `[::1]:${config.STYLENOME_API_PORT}`,
      new URL(publicUrl).host,
    ].map((host) => host.toLowerCase()),
  ),
  enqueue: async () => null,
  origin: config.STYLENOME_WEB_ORIGIN,
  loggerInstance: logger,
  redis: counts.redis,
  trustProxy: config.STYLENOME_TRUST_PROXY === "1",
  resolveTarget: publicTarget,
  storage,
});

app.addHook("onClose", async () => {
  await counts.close();
  // Stopped scans still save their state.
  library.stopSchedules();
  if (databases) await library.idle();
  await library.saveUsage();
  if (!databases) return;
  await databases.close();
});

function shutdown() {
  stopping.abort();
  void app.close();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

// Loopback, because scans can be started without logging in. In the Compose
// stack the gateway publishes the API, also on loopback only.
await app.listen({
  host: config.STYLENOME_SCANNER_URL ? config.STYLENOME_HOST : "127.0.0.1",
  port: config.STYLENOME_API_PORT,
});
