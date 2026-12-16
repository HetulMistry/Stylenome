import { join } from "node:path";
import { LocalStorage } from "@stylenome/storage";
import { LocalAccounts } from "./auth.js";
import { databaseUrl, loadConfig } from "@stylenome/config";
import { Database } from "@stylenome/database";
import { createLogger } from "@stylenome/logger";
import { openQueue } from "@stylenome/queue";
import { createApp } from "./app.js";

const config = loadConfig();
const logger = createLogger("api", config.LOG_LEVEL);
const url = databaseUrl();
const db = new Database(url);
const queue = openQueue(url, (error) =>
  logger.error({ err: error }, "Queue error"),
);
const account = await LocalAccounts.open(
  join(config.STORAGE_ROOT, "operator"),
  {
    secure: new URL(config.STYLENOME_WEB_ORIGIN).protocol === "https:",
    singleOperator: true,
  },
);
const app = await createApp({
  auth: { account },
  storage: new LocalStorage(
    process.env.STYLENOME_ARTIFACT_ROOT ?? config.STORAGE_ROOT,
  ),
  db,
  enqueue: queue.send,
  origin: config.STYLENOME_WEB_ORIGIN,
  loggerInstance: logger,
});

app.addHook("onClose", async () => {
  try {
    await queue.close();
  } finally {
    await db.close();
  }
});

function shutdown() {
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
