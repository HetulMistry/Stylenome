import { randomUUID } from "node:crypto";
import type { RecentScan } from "@stylenome/contracts";
import type { scanPage } from "@stylenome/core";
import { DomainError } from "@stylenome/errors";
import type { DatabasePort } from "./app.js";

type Project = Awaited<ReturnType<DatabasePort["addProject"]>>;
type Scan = NonNullable<Awaited<ReturnType<DatabasePort["getScan"]>>>;
type Run = (
  scan: { id: string; url: string },
  progress: NonNullable<Parameters<typeof scanPage>[0]["progress"]>,
) => ReturnType<typeof scanPage>;

/**
 * Stands in for PostgreSQL and the worker in local mode. Projects and scans
 * live in memory, and scans run one at a time in this process.
 */
export class MemoryStore implements DatabasePort {
  private readonly projects = new Map<string, Project>();
  private readonly scans = new Map<string, Scan>();
  private tail: Promise<void> = Promise.resolve();

  constructor(
    private readonly run: Run,
    private readonly onError: (error: unknown, scanId: string) => void,
  ) {}

  async ready() {}

  async addProject(data: { name: string; url: string }) {
    const project = { id: randomUUID(), createdAt: new Date(), ...data };
    this.projects.set(project.id, project);
    return project;
  }

  async listProjects({ limit, offset }: { limit: number; offset: number }) {
    return [...this.projects.values()].reverse().slice(offset, offset + limit);
  }

  async getProject(id: string) {
    return this.projects.get(id);
  }

  async createScan(projectId: string) {
    const project = this.projects.get(projectId);
    if (!project) throw new DomainError("NOT_FOUND", "Project not found.", 404);
    const now = new Date();
    const scan: Scan = {
      id: randomUUID(),
      projectId,
      status: "queued",
      failure: null,
      createdAt: now,
      updatedAt: now,
      artifacts: [],
    };
    this.scans.set(scan.id, scan);
    this.tail = this.tail.then(() => this.process(scan, project.url));
    return { ...scan };
  }

  async listScans(
    projectId: string,
    { limit, offset }: { limit: number; offset: number },
  ) {
    return [...this.scans.values()]
      .filter((scan) => scan.projectId === projectId)
      .reverse()
      .slice(offset, offset + limit);
  }

  async getScan(id: string) {
    return this.scans.get(id);
  }

  recentScans(): RecentScan[] {
    return [...this.scans.values()]
      .reverse()
      .slice(0, 50)
      .map(({ id, projectId, status, failure, createdAt }) => ({
        id,
        status,
        failure,
        url: this.projects.get(projectId)?.url ?? "",
        createdAt: createdAt.toISOString(),
      }));
  }

  private async process(scan: Scan, url: string) {
    const update = (change: Partial<Scan>) =>
      Object.assign(scan, change, { updatedAt: new Date() });
    try {
      const { artifacts } = await this.run(
        { id: scan.id, url },
        async (status) => {
          update({ status });
        },
      );
      update({
        status: "completed",
        artifacts: artifacts.map((artifact) => ({
          ...artifact,
          id: randomUUID(),
          scanId: scan.id,
        })),
      });
    } catch (error) {
      this.onError(error, scan.id);
      update({
        status: "failed",
        failure:
          error instanceof DomainError
            ? error.message
            : "The scan failed. The API log has the details.",
      });
    }
  }
}
