import { join } from "node:path";
import { aiFromEnv } from "@stylenome/ai";
import { LocalStorage } from "@stylenome/storage";
import { LocalAccounts } from "./auth.js";
import { databaseUrl, loadConfig, optionalUrls } from "@stylenome/config";
import { Database } from "@stylenome/database";
import { createLogger } from "@stylenome/logger";
import { openQueue } from "@stylenome/queue";
import { openAdmin } from "./admin.js";
import { createApp } from "./app.js";
import { openClerk } from "./clerk.js";
import { openCounts } from "./counts.js";
import {
  DatabaseAccounts,
  DatabaseDesigns,
  DesignContent,
  openRecords,
} from "./database-store.js";
import { Library } from "./library.js";
import { sharedLimits } from "./limits.js";
import { openMail } from "./mail.js";
import { openScans } from "./scans.js";
import { publicTarget } from "./target.js";

const config = loadConfig();
const logger = createLogger("api", config.LOG_LEVEL);
const url = databaseUrl();
const db = new Database(url);
const queue = openQueue(url, (error) =>
  logger.error({ err: error }, "Queue error"),
);
const { MONGODB_URL, REDIS_URL } = optionalUrls();
const counts = openCounts(REDIS_URL, "operator", (error) =>
  logger.error({ err: error }, "Redis error"),
);
const operatorRoot = join(config.STORAGE_ROOT, "operator");
const { STYLENOME_SCANNER_URL: scannerUrl } = config;
// Public scans need the scanner container. The API never opens a page itself.
const content =
  scannerUrl && MONGODB_URL ? new DesignContent(MONGODB_URL) : undefined;
await content?.connect();
const records = await openRecords(
  db,
  "operator",
  {
    accounts: operatorRoot,
    ...(content ? { library: join(operatorRoot, "library"), content } : {}),
  },
  (err, id) => logger.error({ err, id }, "Import skipped a design"),
);
const openSignup = config.STYLENOME_OPEN_SIGNUP === "1";
if (openSignup && !config.RESEND_API_KEY)
  throw new Error(
    "Open sign-up needs RESEND_API_KEY, so that every address is confirmed.",
  );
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
const account = await LocalAccounts.open(new DatabaseAccounts(records), {
  secure: new URL(config.STYLENOME_WEB_ORIGIN).protocol === "https:",
  singleOperator: !openSignup,
  limits: { ...sharedLimits, disk: config.STORAGE_ROOT },
  fixtureOnly: !content,
  attempts: counts.attempts,
  mail: openMail(config.RESEND_API_KEY, config.STYLENOME_WEB_ORIGIN, logger),
  clerk,
});
const publicUrl =
  process.env.STYLENOME_PUBLIC_URL || config.STYLENOME_WEB_ORIGIN;
const stopping = new AbortController();
const ai = content ? aiFromEnv() : undefined;
const library =
  content && ai
    ? await Library.open({
        root: new DatabaseDesigns(records, content),
        publicUrl,
        limits: () => account.limits,
        hidden: (id) => account.banned(id),
        admit: (url) => account.site.requireScans(url),
        ...openScans(ai, logger, stopping.signal, scannerUrl).library,
      })
    : undefined;
const app = await createApp({
  auth: { account },
  admin,
  storage: new LocalStorage(
    process.env.STYLENOME_ARTIFACT_ROOT ?? config.STORAGE_ROOT,
  ),
  db,
  enqueue: queue.send,
  origin: config.STYLENOME_WEB_ORIGIN,
  loggerInstance: logger,
  redis: counts.redis,
  trustProxy: config.STYLENOME_TRUST_PROXY === "1",
  ...(library && ai
    ? {
        library,
        ai,
        allowedHosts: new Set([new URL(publicUrl).host.toLowerCase()]),
        resolveTarget: publicTarget,
      }
    : {}),
});

app.addHook("onClose", async () => {
  try {
    // Stopped scans still save their state.
    library?.stopSchedules();
    await library?.idle();
    await library?.saveUsage();
    await content?.close();
    await queue.close();
  } finally {
    await counts.close();
    await db.close();
  }
});

function shutdown() {
  stopping.abort();
  void app.close().catch((error: unknown) => {
    logger.error({ err: error }, "API shutdown failed");
    process.exitCode = 1;
  });
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

try {
  await queue.start();
  await app.listen({
    host: config.STYLENOME_HOST,
    port: config.STYLENOME_API_PORT,
  });
} catch (error) {
  logger.error({ err: error }, "API startup failed");
  process.exitCode = 1;
  shutdown();
}
