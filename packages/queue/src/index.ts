import { PgBoss } from "pg-boss";
import { scanJob } from "@stylenome/contracts";

export const queueName = "scan.fixture";
/** Jobs that failed every attempt, so that their scans can be closed. */
const deadQueue = "scan.fixture.dead";
const jobTimeoutSeconds = 120;

interface TransactionConnection {
  query(
    text: string,
    values: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}

export function openQueue(url: string, onError: (error: Error) => void) {
  const boss = new PgBoss({ connectionString: url, schema: "pgboss" });
  boss.on("error", onError);

  return {
    async start() {
      await boss.start();
      await boss.createQueue(deadQueue);
      const options = {
        expireInSeconds: jobTimeoutSeconds,
        retryLimit: 2,
        retryDelay: 5,
        retryBackoff: true,
        deadLetter: deadQueue,
      };
      await boss.createQueue(queueName, options);
      // An existing queue keeps its old options when it is created again.
      await boss.updateQueue(queueName, options);
    },
    async send(scanId: string, transaction: TransactionConnection) {
      const payload = scanJob.parse({ scanId });
      return boss.send(queueName, payload, {
        db: {
          executeSql: (sql, parameters) =>
            transaction.query(sql, parameters ?? []),
        },
      });
    },
    async work(
      concurrency: number,
      execute: (scanId: string, signal: AbortSignal) => Promise<void>,
      abandon: (scanId: string) => Promise<void>,
    ) {
      await boss.work(deadQueue, { batchSize: 1 }, async ([job]) => {
        if (job) await abandon(scanJob.parse(job.data).scanId);
      });
      for (let index = 0; index < concurrency; index++) {
        await boss.work(queueName, { batchSize: 1 }, async ([job]) => {
          if (!job) return;
          await execute(scanJob.parse(job.data).scanId, job.signal);
        });
      }
    },
    workerReady(concurrency: number, now = Date.now()) {
      const workers = boss.getWipData();
      // An occupied consumer does not poll again until its job finishes.
      const healthy = workers.filter(
        (worker) =>
          worker.state === "active" &&
          worker.lastFetchedOn !== null &&
          now - worker.lastFetchedOn <
            (worker.count ? jobTimeoutSeconds + 10 : 30) * 1000,
      );
      return (
        healthy.some((worker) => worker.name === deadQueue) &&
        healthy.filter((worker) => worker.name === queueName).length ===
          concurrency
      );
    },
    close: () => boss.stop({ graceful: true, timeout: 50_000 }),
  };
}
