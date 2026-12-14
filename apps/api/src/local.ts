import { join } from "node:path";
import { loadConfig } from "@stylenome/config";
import { fixtureUrl } from "@stylenome/contracts";
import { scanPage } from "@stylenome/core";
import { createLogger } from "@stylenome/logger";
import { assertPublicDestination, normalizeUrl } from "@stylenome/security";
import { LocalStorage } from "@stylenome/storage";
import { createApp } from "./app.js";
import { LocalAccount } from "./auth.js";
import { MemoryStore } from "./memory.js";

// Single-operator mode: no PostgreSQL or worker, and public pages are allowed.
const config = loadConfig();
const logger = createLogger("api-local", config.LOG_LEVEL);
const storage = new LocalStorage(config.STORAGE_ROOT);
const stopping = new AbortController();

const db = new MemoryStore(
  ({ id, url }, progress) =>
    scanPage({ id, url, storage, progress, signal: stopping.signal }),
  (err, scanId) => logger.error({ err, scanId }, "Scan failed"),
);
const app = await createApp({
  db,
  auth: {
    account: await LocalAccount.open(join(config.STORAGE_ROOT, "account.json")),
    recentScans: () => db.recentScans(),
  },
  enqueue: async () => null,
  origin: config.STYLENOME_WEB_ORIGIN,
  loggerInstance: logger,
  resolveTarget: async (input) => {
    const { href } = normalizeUrl(input);
    if (href !== fixtureUrl) await assertPublicDestination(href);
    return href;
  },
  storage,
});

function shutdown() {
  stopping.abort();
  void app.close();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

// Always loopback: scans can be started without logging in.
await app.listen({ host: "127.0.0.1", port: config.STYLENOME_API_PORT });
