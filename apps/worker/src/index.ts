import { once } from "node:events";
import { createServer } from "node:http";
import { databaseUrl, loadConfig } from "@stylenome/config";
import { remoteScanner, scanFixture, SharedBrowser } from "@stylenome/core";
import { fixtureUrl } from "@stylenome/contracts";
import { Database } from "@stylenome/database";
import { DomainError } from "@stylenome/errors";
import { createLogger } from "@stylenome/logger";
import { openQueue } from "@stylenome/queue";
import { LocalStorage } from "@stylenome/storage";

const config = loadConfig();
const logger = createLogger("worker", config.LOG_LEVEL);
const url = databaseUrl();
const db = new Database(url);
const queue = openQueue(url, (error) =>
  logger.error({ err: error }, "Queue error"),
);
const storage = new LocalStorage(config.STORAGE_ROOT);
const browser = new SharedBrowser();
// Public pages are read by the scanner container, never by this one.
const scanner = config.STYLENOME_SCANNER_URL
  ? remoteScanner(config.STYLENOME_SCANNER_URL)
  : undefined;
let closing: Promise<void> | undefined;
const health = createServer((request, response) => {
  if (request.method !== "GET" || request.url !== "/ready")
    return response.writeHead(404).end();
  const ready = !closing && queue.workerReady(config.WORKER_CONCURRENCY);
  response.writeHead(ready ? 200 : 503, { "Cache-Control": "no-store" }).end();
});

function shutdown() {
  health.close();
  closing ??= queue
    .close()
    .finally(() => browser.close())
    .finally(() => db.close());
  void closing.catch((error: unknown) => {
    logger.error({ err: error }, "Worker shutdown failed");
    process.exitCode = 1;
  });
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

try {
  await db.ready();
  await queue.start();
  const execute = async (id: string, signal: AbortSignal) => {
    await db.processScan(id, async (job) => {
      let outcome: Awaited<ReturnType<typeof scanFixture>>;
      try {
        const options = {
          id,
          url: job.url,
          storage,
          progress: job.stage,
          signal,
        };
        outcome =
          scanner && job.url !== fixtureUrl
            ? await scanner.scanPage(options)
            : await scanFixture({ ...options, browser });
      } catch (error) {
        logger.error({ err: error, scanId: id }, "Scan failed");
        if (signal.aborted) throw error;
        await job.fail(
          error instanceof DomainError
            ? error.message
            : "The scan failed. Try again in a few minutes.",
        );
        return;
      }
      signal.throwIfAborted();
      try {
        await job.finish(outcome.system.snapshot, outcome.artifacts);
      } catch (error) {
        // Its account may be gone. Nothing would list these files, so none may stay.
        for (const { key } of outcome.artifacts) await storage.delete(key);
        throw error;
      }
      logger.info({ scanId: id }, "Scan completed");
    });
  };
  // A worker that crashed or timed out on every attempt never closed the scan.
  const abandon = (id: string) =>
    db.processScan(id, async (job) => {
      logger.error({ scanId: id }, "Scan abandoned");
      await job.fail("The scan stopped on every attempt.");
    });
  await queue.work(config.WORKER_CONCURRENCY, execute, abandon);
  // Only the worker may write to the volume, so it erases for the API.
  const erase = () =>
    db
      .eraseFiles((key) => storage.delete(key))
      .catch((err: unknown) => logger.error({ err }, "Files not erased"));
  void erase();
  setInterval(() => void erase(), 5 * 60_000).unref();
  if (config.WORKER_HEALTH_PORT && !closing) {
    health.listen(config.WORKER_HEALTH_PORT, "127.0.0.1");
    await once(health, "listening");
  }
  logger.info("Worker ready");
} catch (error) {
  logger.error({ err: error }, "Worker startup failed");
  process.exitCode = 1;
  shutdown();
}
