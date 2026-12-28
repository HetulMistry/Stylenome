import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { PoolClient } from "pg";
import { canTransition } from "@stylenome/contracts";
import type { PageQuery, ScanStatus } from "@stylenome/contracts";
import type { Snapshot } from "@stylenome/design-schema";
import {
  artifacts,
  observations,
  pages,
  projects,
  scanEvents,
  scans,
} from "./schema.js";
import { Records } from "./records.js";

type Scan = typeof scans.$inferSelect;
type Artifact = Omit<typeof artifacts.$inferInsert, "scanId" | "id">;
type Enqueue = (scanId: string, tx: PoolClient) => Promise<string | null>;

const writerLock = (installation: string) => `stylenome-api:${installation}`;

export class Database {
  private readonly pool: pg.Pool;
  private readonly orm;
  private lock: PoolClient | undefined;

  constructor(url: string) {
    this.pool = new pg.Pool({
      connectionString: url,
      max: 10,
      connectionTimeoutMillis: 4000,
    });
    this.orm = drizzle(this.pool);
  }

  async ready() {
    await this.orm.select({ id: scans.id }).from(scans).limit(1);
  }

  close() {
    this.lock?.release(true);
    this.lock = undefined;
    return this.pool.end();
  }

  /** The API keeps these records in memory, so only one process may open them. */
  async records(installation: string) {
    const client = await this.pool.connect();
    const { rows } = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
      [writerLock(installation)],
    );
    if (!rows[0]?.locked) {
      client.release();
      throw new Error("Another Stylenome API is using this database.");
    }
    // Losing this connection loses the lock. Its unhandled error stops the API.
    this.lock = client;
    return new Records(this.orm, installation);
  }

  /** Offline recovery only. Keep the lock and both changes on one connection. */
  async resetSessions(installation: string) {
    await this.orm.transaction(async (tx) => {
      const lock = await tx.execute(sql`
        SELECT pg_try_advisory_xact_lock(hashtextextended(${writerLock(installation)}, 0)) AS locked
      `);
      if (!lock.rows[0]?.locked)
        throw new Error("Stop the Stylenome API before resetting sessions.");
      const changed = await tx.execute(sql`
        UPDATE installations SET session_key = ${randomBytes(32).toString("hex")}
        WHERE name = ${installation}
      `);
      if (!changed.rowCount) throw new Error("Unknown installation.");
      await tx.execute(sql`
        DELETE FROM sessions USING accounts
        WHERE sessions.user_id = accounts.id AND accounts.installation = ${installation}
      `);
    });
  }

  async addProject(data: { name: string; url: string; userId: string | null }) {
    const [project] = await this.orm.insert(projects).values(data).returning();
    if (!project) throw new Error("Missing inserted project.");
    return project;
  }

  /** Those of one account, or all of them. */
  listProjects({ limit, offset }: PageQuery, userId?: string) {
    return this.orm
      .select()
      .from(projects)
      .where(userId ? eq(projects.userId, userId) : undefined)
      .orderBy(desc(projects.createdAt), desc(projects.id))
      .limit(limit)
      .offset(offset);
  }

  async getProject(id: string) {
    const [project] = await this.orm
      .select()
      .from(projects)
      .where(eq(projects.id, id));
    return project;
  }

  async createScan(projectId: string, enqueue: Enqueue) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const orm = drizzle(client);
      const [scan] = await orm
        .insert(scans)
        .values({ projectId, status: "queued" })
        .returning();
      if (!scan) throw new Error("Missing inserted scan.");
      await orm
        .insert(scanEvents)
        .values({ scanId: scan.id, status: "queued" });
      if (!(await enqueue(scan.id, client)))
        throw new Error("Queue rejected the new scan.");
      await client.query("COMMIT");
      return scan;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  listScans(projectId: string, { limit, offset }: PageQuery) {
    return this.orm
      .select()
      .from(scans)
      .where(eq(scans.projectId, projectId))
      .orderBy(desc(scans.createdAt), desc(scans.id))
      .limit(limit)
      .offset(offset);
  }

  async getScan(id: string) {
    const [scan] = await this.orm.select().from(scans).where(eq(scans.id, id));
    if (!scan) return undefined;
    return {
      ...scan,
      artifacts: await this.orm
        .select()
        .from(artifacts)
        .where(eq(artifacts.scanId, id)),
    };
  }

  /** Goes through the files of deleted accounts. `erase` removes one. */
  async eraseFiles(erase: (key: string) => Promise<void>) {
    const files = await this.orm
      .select({ id: artifacts.id, key: artifacts.key })
      .from(artifacts)
      .where(isNull(artifacts.scanId));
    for (const { id, key } of files) {
      await erase(key);
      await this.orm.delete(artifacts).where(eq(artifacts.id, id));
    }
  }

  async processScan(
    id: string,
    run: (job: {
      url: string;
      stage: (
        status: "rendering" | "extracting" | "analyzing",
      ) => Promise<void>;
      finish: (snapshot: Snapshot, files: Artifact[]) => Promise<void>;
      fail: (message: string) => Promise<void>;
    }) => Promise<void>,
  ) {
    const client = await this.pool.connect();
    try {
      // Session lock prevents redelivery from writing the same artifacts concurrently.
      await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [
        id,
      ]);
      const orm = drizzle(client);
      const [entry] = await orm
        .select({ scan: scans, url: projects.url })
        .from(scans)
        .innerJoin(projects, eq(scans.projectId, projects.id))
        .where(eq(scans.id, id));
      if (
        !entry ||
        entry.scan.status === "completed" ||
        entry.scan.status === "failed"
      )
        return;
      let current: ScanStatus = entry.scan.status;
      type Transaction = Parameters<Parameters<typeof orm.transaction>[0]>[0];
      const record = async (
        tx: Transaction,
        next: ScanStatus,
        failure: string | null = null,
      ) => {
        const restarting =
          next === "rendering" &&
          ["rendering", "extracting", "analyzing"].includes(current);
        if (!restarting && !canTransition(current, next))
          throw new Error("Invalid scan transition.");
        const [updated] = await tx
          .update(scans)
          .set({ status: next, failure, updatedAt: new Date() })
          .where(and(eq(scans.id, id), eq(scans.status, current)))
          .returning();
        if (!updated) throw new Error("Scan state changed during execution.");
        await tx.insert(scanEvents).values({ scanId: id, status: next });
      };
      const stage = async (next: "rendering" | "extracting" | "analyzing") => {
        await orm.transaction((tx) => record(tx, next));
        current = next;
      };
      const finish = async (snapshot: Snapshot, files: Artifact[]) => {
        await orm.transaction(async (tx) => {
          await record(tx, "completed");
          await tx.insert(pages).values({
            id: snapshot.id,
            scanId: id,
            url: snapshot.sourceUrl,
            metadata: snapshot.metadata,
            capturedAt: new Date(snapshot.capturedAt),
          });
          if (snapshot.observations.length) {
            await tx.insert(observations).values(
              snapshot.observations.map((evidence) => ({
                pageId: snapshot.id,
                evidence,
              })),
            );
          }
          if (files.length)
            await tx
              .insert(artifacts)
              .values(files.map((file) => ({ ...file, scanId: id })));
        });
        current = "completed";
      };
      const fail = async (message: string) => {
        await orm.transaction((tx) => record(tx, "failed", message));
        current = "failed";
      };
      await run({ url: entry.url, stage, finish, fail });
    } finally {
      try {
        await client.query(
          "SELECT pg_advisory_unlock(hashtextextended($1, 0))",
          [id],
        );
        client.release();
      } catch {
        client.release(true);
      }
    }
  }
}
export type ScanRecord = Scan;
export type { Imported, Records } from "./records.js";
