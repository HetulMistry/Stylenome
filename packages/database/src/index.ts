import { and, desc, eq } from "drizzle-orm";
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

type Scan = typeof scans.$inferSelect;
type Artifact = Omit<typeof artifacts.$inferInsert, "scanId" | "id">;
type Enqueue = (scanId: string, tx: PoolClient) => Promise<string | null>;

export class Database {
  private readonly pool: pg.Pool;
  private readonly orm;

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
    return this.pool.end();
  }

  async addProject(data: { name: string; url: string }) {
    const [project] = await this.orm.insert(projects).values(data).returning();
    if (!project) throw new Error("Missing inserted project.");
    return project;
  }

  listProjects({ limit, offset }: PageQuery) {
    return this.orm
      .select()
      .from(projects)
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
