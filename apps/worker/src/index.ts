import { databaseUrl, loadConfig } from "@stylenome/config";
import { scanFixture, SharedBrowser } from "@stylenome/core";
import { Database } from "@stylenome/database";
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
let closing: Promise<void> | undefined;

function shutdown() {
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
        outcome = await scanFixture({
          id,
          url: job.url,
          storage,
          progress: job.stage,
          signal,
          browser,
        });
      } catch (error) {
        logger.error({ err: error, scanId: id }, "Fixture scan failed");
        if (signal.aborted) throw error;
        await job.fail("Fixture scan failed. Review worker logs for details.");
        return;
      }
      signal.throwIfAborted();
      await job.finish(outcome.system.snapshot, outcome.artifacts);
      logger.info({ scanId: id }, "Fixture scan completed");
    });
  };
  // A worker that crashed or timed out on every attempt never closed the scan.
  const abandon = (id: string) =>
    db.processScan(id, async (job) => {
      logger.error({ scanId: id }, "Fixture scan abandoned");
      await job.fail("The scan stopped on every attempt.");
    });
  await queue.work(config.WORKER_CONCURRENCY, execute, abandon);
  logger.info("Worker ready");
} catch (error) {
  logger.error({ err: error }, "Worker startup failed");
  process.exitCode = 1;
  shutdown();
}
