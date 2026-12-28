import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccounts } from "../../apps/api/src/auth.js";
import {
  DatabaseAccounts,
  openRecords,
} from "../../apps/api/src/database-store.js";
import { fixtureUrl } from "@stylenome/contracts";
import { Database } from "@stylenome/database";
import { openQueue } from "@stylenome/queue";

it("creates a real API scan, delivers it to the worker and persists its results", async () => {
  const url = process.env.DATABASE_URL;
  if (!url)
    throw new Error("Set DATABASE_URL to a migrated integration database.");
  const storage = await mkdtemp(join(tmpdir(), "stylenome-worker-"));
  const db = new Database(url);
  const queue = openQueue(url, console.error);
  const app = await createApp({
    db,
    enqueue: queue.send,
    origin: "http://127.0.0.1:3000",
  });
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  const endpoint = "http://127.0.0.1:" + address.port;
  listener.close();
  await once(listener, "close");
  const worker = spawn(process.execPath, ["dist/index.js"], {
    cwd: resolve("apps/worker"),
    env: {
      ...process.env,
      STORAGE_ROOT: storage,
      WORKER_HEALTH_PORT: String(address.port),
    },
    stdio: "inherit",
  });
  const stopped = once(worker, "exit");
  try {
    await queue.start();
    await expect
      .poll(
        async () => {
          const response = await fetch(endpoint + "/ready").catch(
            () => undefined,
          );
          return response?.status;
        },
        { timeout: 15000 },
      )
      .toBe(200);
    expect((await fetch(endpoint + "/")).status).toBe(404);
    expect((await app.inject("/health")).statusCode).toBe(200);
    expect((await app.inject("/ready")).statusCode).toBe(200);
    const invalid = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { name: "External", url: "https://example.com" },
    });
    expect(invalid.json()).toMatchObject({ code: "FIXTURE_ONLY" });
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { name: "Integration fixture", url: fixtureUrl },
    });
    expect(created.statusCode).toBe(201);
    const projectId = created.json().id;
    const queued = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/scans`,
      payload: { mode: "single-page" },
    });
    expect(queued.statusCode).toBe(202);
    const scanId = queued.json().id;
    await expect
      .poll(
        async () => {
          const response = await app.inject(`/api/v1/scans/${scanId}`);
          return response.json().status;
        },
        { timeout: 35_000, interval: 250 },
      )
      .toBe("completed");
    const found = await app.inject(`/api/v1/scans/${scanId}`);
    expect((await fetch(endpoint + "/ready")).status).toBe(200);
    expect(found.json().artifacts).toHaveLength(3);
    expect((await stat(join(storage, `${scanId}.json`))).size).toBeGreaterThan(
      0,
    );
  } finally {
    if (worker.exitCode === null) worker.kill();
    await stopped;
    await app.close();
    await queue.close();
    await db.close();
    await rm(storage, { recursive: true, force: true });
  }
});

it("closes a scan whose worker stopped on every attempt", async () => {
  const url = process.env.DATABASE_URL;
  if (!url)
    throw new Error("Set DATABASE_URL to a migrated integration database.");
  const db = new Database(url);
  const queue = openQueue(url, console.error);
  try {
    await queue.start();
    const project = await db.addProject({ name: "Crash", url: fixtureUrl });
    const { id } = await db.createScan(project.id, queue.send);
    let attempts = 0;
    expect(queue.workerReady(1)).toBe(false);
    await queue.work(
      1,
      (scan) =>
        db.processScan(scan, async (job) => {
          attempts++;
          await job.stage("rendering");
          throw new Error("Worker crashed");
        }),
      (scan) => db.processScan(scan, (job) => job.fail("Abandoned")),
    );
    await expect.poll(() => queue.workerReady(1)).toBe(true);
    expect(queue.workerReady(2)).toBe(false);
    expect(queue.workerReady(1, Date.now() + 150_000)).toBe(false);
    await expect
      .poll(async () => (await db.getScan(id))?.status, {
        timeout: 80_000,
        interval: 500,
      })
      .toBe("failed");
    expect(attempts).toBe(3);
  } finally {
    await queue.close();
    await db.close();
  }
}, 100_000);

it("lists page scans by account and erases them with it", async () => {
  const url = process.env.DATABASE_URL;
  if (!url)
    throw new Error("Set DATABASE_URL to a migrated integration database.");
  const db = new Database(url);
  const empty = await mkdtemp(join(tmpdir(), "stylenome-accounts-"));
  try {
    const records = await openRecords(
      db,
      `pages-${randomUUID()}`,
      { accounts: empty },
      () => {},
    );
    const accounts = await LocalAccounts.open(new DatabaseAccounts(records));
    const password = "a long password";
    const join = async (name: string) => {
      const email = `${name}@example.com`;
      const cookie = await accounts.register({ name, email, password });
      const { id: userId } = await accounts.require(cookie);
      const project = await db.addProject({ name, url: fixtureUrl, userId });
      const scan = await db.createScan(project.id, async () => "queued");
      await db.processScan(scan.id, async ({ stage, finish }) => {
        for (const step of ["rendering", "extracting", "analyzing"] as const)
          await stage(step);
        await finish(
          {
            id: randomUUID(),
            sourceUrl: fixtureUrl,
            capturedAt: new Date().toISOString(),
            metadata: {},
            observations: [],
          } as never,
          [
            {
              key: `${scan.id}.json`,
              contentType: "application/json",
              bytes: 1,
              sha256: "0",
            },
          ],
        );
      });
      return { cookie, userId, project: project.id, scan: scan.id };
    };
    const ada = await join("ada");
    const bob = await join("bob");
    const page = { limit: 10, offset: 0 };
    expect(await db.listProjects(page, ada.userId)).toMatchObject([
      { id: ada.project },
    ]);

    await accounts.remove(ada.cookie, { password }, async () => {});
    expect(await db.getProject(ada.project)).toBeUndefined();
    expect(await db.getScan(ada.scan)).toBeUndefined();
    // A file that cannot be erased yet stays listed for the next round.
    await expect(
      db.eraseFiles(async () => {
        throw new Error("busy");
      }),
    ).rejects.toThrow("busy");
    const erased: string[] = [];
    await db.eraseFiles(async (key) => void erased.push(key));
    expect(erased).toEqual([`${ada.scan}.json`]);
    await db.eraseFiles(async (key) => void erased.push(key));
    expect(erased).toHaveLength(1);
    expect((await db.getScan(bob.scan))?.artifacts).toHaveLength(1);
  } finally {
    await db.close();
    await rm(empty, { recursive: true, force: true });
  }
});
