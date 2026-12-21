import { EventEmitter } from "node:events";
import type { Browser, BrowserContext } from "playwright";
import { afterEach, expect, it, vi } from "vitest";
import { SharedBrowser } from "../../packages/browser/src/shared.js";

class FakeBrowser extends EventEmitter {
  closed = false;
  contexts = 0;
  async newContext() {
    this.contexts++;
    return { close: async () => {} } as unknown as BrowserContext;
  }
  async close() {
    this.closed = true;
    this.emit("disconnected");
  }
}
function setup(options: { maxUses?: number; idleMs?: number } = {}) {
  const started: FakeBrowser[] = [];
  const shared = new SharedBrowser({
    ...options,
    launch: async () => {
      const browser = new FakeBrowser();
      started.push(browser);
      return browser as unknown as Browser;
    },
  });
  const job = (work: () => Promise<unknown> = async () => {}) =>
    shared.withContext((browser) => browser.newContext(), work);
  return { shared, started, job };
}

afterEach(() => void vi.useRealTimers());

it("runs jobs in one browser and gives each a context", async () => {
  const { shared, started, job } = setup();
  await Promise.all([job(), job(), job()]);
  await expect(
    job(async () => {
      throw new Error("job failed");
    }),
  ).rejects.toThrow("job failed");
  expect(started).toHaveLength(1);
  expect(started[0]!.contexts).toBe(4);
  await shared.close();
  expect(started[0]!.closed).toBe(true);
  await expect(job()).rejects.toThrow("closed");
});

it("replaces a browser after its last use, but not under a running job", async () => {
  const { shared, started, job } = setup({ maxUses: 2 });
  let finish = () => {};
  const long = job(() => new Promise<void>((done) => (finish = done)));
  await job();
  await job();
  expect(started).toHaveLength(2);
  expect(started[0]!.closed).toBe(false);
  finish();
  await long;
  expect(started[0]!.closed).toBe(true);
  await shared.close();
});

it("starts again after a crash and closes when idle", async () => {
  vi.useFakeTimers();
  const { started, job } = setup({ idleMs: 1_000 });
  await job();
  started[0]!.emit("disconnected");
  await job();
  expect(started).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1_001);
  expect(started[1]!.closed).toBe(true);
});

it("tries again after a failed start", async () => {
  let attempts = 0;
  const shared = new SharedBrowser({
    launch: async () => {
      if (!attempts++) throw new Error("no browser");
      return new FakeBrowser() as unknown as Browser;
    },
  });
  const job = () =>
    shared.withContext(
      (browser) => browser.newContext(),
      async () => "done",
    );
  await expect(job()).rejects.toThrow("no browser");
  await expect(job()).resolves.toBe("done");
});
