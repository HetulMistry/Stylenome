import { PgBoss } from "pg-boss";
import { scanJob } from "@stylenome/contracts";

export const queueName = "scan.fixture";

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
      await boss.createQueue(queueName, {
        expireInSeconds: 120,
        retryLimit: 2,
        retryDelay: 5,
        retryBackoff: true,
      });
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
    ) {
      for (let index = 0; index < concurrency; index++) {
        await boss.work(queueName, { batchSize: 1 }, async ([job]) => {
          if (!job) return;
          await execute(scanJob.parse(job.data).scanId, job.signal);
        });
      }
    },
    close: () => boss.stop({ graceful: true, timeout: 50_000 }),
  };
}
