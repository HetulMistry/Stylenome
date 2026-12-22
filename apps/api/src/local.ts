import { join } from "node:path";
import { aiFromEnv, constructOrKeep, writeBrief } from "@stylenome/ai";
import { loadConfig } from "@stylenome/config";
import { fixtureUrl } from "@stylenome/contracts";
import { captureMotion, scanPage, scanSite, scrapeSite } from "@stylenome/core";
import { createLogger } from "@stylenome/logger";
import { assertPublicDestination, normalizeUrl } from "@stylenome/security";
import { LocalStorage } from "@stylenome/storage";
import { createApp } from "./app.js";
import { LocalAccounts } from "./auth.js";
import { Library } from "./library.js";
import type { WriteBrief } from "./library.js";
import { MemoryStore } from "./memory.js";

// Single-operator mode: no PostgreSQL or worker, and public pages are allowed.
const config = loadConfig();
const logger = createLogger("api-local", config.LOG_LEVEL);
const storage = new LocalStorage(config.STORAGE_ROOT);
const stopping = new AbortController();
const ai = aiFromEnv();
// Without a model there is no brief, and the design file is measurements only.
const brief: WriteBrief | undefined = ai.capabilities.text
  ? (options) => writeBrief({ ai, ...options })
  : undefined;

const db = new MemoryStore(
  ({ id, url }, progress) =>
    scanPage({ id, url, storage, progress, signal: stopping.signal }),
  (err, scanId) => logger.error({ err, scanId }, "Scan failed"),
);
const publicUrl =
  process.env.STYLENOME_PUBLIC_URL ??
  `http://127.0.0.1:${config.STYLENOME_API_PORT}`;
const account = await LocalAccounts.open(config.STORAGE_ROOT, {
  secure: new URL(publicUrl).protocol === "https:",
});
// A known test login for development. Never seeded in production.
if (
  process.env.NODE_ENV !== "production" &&
  process.env.STYLENOME_DEV_LOGIN !== "false"
)
  await account.seedDevLogin();
const library = await Library.open({
  root: join(config.STORAGE_ROOT, "library"),
  publicUrl,
  scan: async (options) => {
    const signal = AbortSignal.any([options.signal, stopping.signal]);
    const result = await scanSite({ ...options, signal });
    if (!ai.capabilities.text) return result;
    const { coverage } = result.dna;
    options.progress({
      step: "Constructing design DNA with AI",
      phase: "analysis",
      scanned: coverage.scanned,
      discovered: coverage.discovered,
      total: options.maxPages,
    });
    return {
      ...result,
      dna: await constructOrKeep(ai, result, signal, (err) =>
        logger.error({ err, url: options.url }, "AI construction failed"),
      ),
    };
  },
  scrape: (options) =>
    scrapeSite({
      ...options,
      signal: AbortSignal.any([options.signal!, stopping.signal]),
    }),
  ...(brief ? { brief } : {}),
  motion: (options) =>
    captureMotion({
      ...options,
      signal: AbortSignal.any([options.signal!, stopping.signal]),
    }),
  onError: (err, id) => logger.error({ err, id }, "Scan task failed"),
});

const app = await createApp({
  db,
  auth: { account },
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
