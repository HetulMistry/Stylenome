import { chromium } from "playwright";
import type { Browser, BrowserContext } from "playwright";

export const launchBrowser = () =>
  chromium.launch({ chromiumSandbox: true, timeout: 15_000 });

interface Running {
  browser: Promise<Browser>;
  users: number;
  uses: number;
}

/**
 * One browser for the fixture jobs of a long-lived process. Every job still gets
 * a context of its own. The browser starts with the first job, closes when it
 * has been idle, and is replaced after `maxUses` jobs or a crash.
 *
 * Public websites never use it: each of those keeps a browser to itself.
 */
export class SharedBrowser {
  private current: Running | undefined;
  private readonly running = new Set<Running>();
  private idle: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  constructor(
    private readonly options: {
      maxUses?: number;
      idleMs?: number;
      launch?: () => Promise<Browser>;
    } = {},
  ) {}

  async withContext<T>(
    open: (browser: Browser) => Promise<BrowserContext>,
    use: (context: BrowserContext) => Promise<T>,
  ): Promise<T> {
    if (this.closed) throw new Error("The shared browser is closed.");
    clearTimeout(this.idle);
    const mine = (this.current ??= this.start());
    mine.users++;
    if (++mine.uses >= (this.options.maxUses ?? 100)) this.current = undefined;
    try {
      const context = await open(await mine.browser);
      try {
        return await use(context);
      } finally {
        // A browser that cannot close a context gets no further jobs.
        if (!(await closes(context))) this.retire(mine);
      }
    } finally {
      mine.users--;
      if (!mine.users) {
        if (this.current !== mine) await this.stop(mine);
        else this.waitIdle(mine);
      }
    }
  }

  /** Closes the browser, ending jobs that still run in it. */
  async close() {
    this.closed = true;
    clearTimeout(this.idle);
    this.current = undefined;
    await Promise.all([...this.running].map((entry) => this.stop(entry)));
  }

  private start(): Running {
    const launch = this.options.launch ?? launchBrowser;
    const entry: Running = { browser: launch(), users: 0, uses: 0 };
    this.running.add(entry);
    entry.browser.then(
      (browser) =>
        browser.once("disconnected", () => {
          this.running.delete(entry);
          this.retire(entry);
        }),
      () => {
        this.running.delete(entry);
        this.retire(entry);
      },
    );
    return entry;
  }

  private retire(entry: Running) {
    if (this.current === entry) this.current = undefined;
  }

  private waitIdle(entry: Running) {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      if (entry.users) return;
      this.retire(entry);
      void this.stop(entry);
    }, this.options.idleMs ?? 60_000);
    this.idle.unref();
  }

  private async stop(entry: Running) {
    this.running.delete(entry);
    await entry.browser.then((browser) => browser.close()).catch(() => {});
  }
}

async function closes(context: BrowserContext) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((done) => {
    timer = setTimeout(() => done(false), 5_000);
  });
  const closed = context.close().then(
    () => true,
    () => false,
  );
  try {
    return await Promise.race([closed, late]);
  } finally {
    clearTimeout(timer);
  }
}
