import { z } from "zod";
import { adminEventSchema, siteSettings } from "@stylenome/contracts";
import type { AdminEvent, SiteSettings } from "@stylenome/contracts";
import { DomainError } from "@stylenome/errors";
import type { AccountStore } from "./store.js";

const schema = siteSettings.extend({
  activity: z.array(adminEventSchema).default([]),
});
type Stored = z.infer<typeof schema>;
const maxActivity = 500;

/** What the owner set for the whole site, and the log of the admin panel. */
export class Site {
  private writing: Promise<void> = Promise.resolve();
  private constructor(
    private readonly store: AccountStore,
    private current: Stored,
  ) {}

  static async open(store: AccountStore) {
    return new Site(store, schema.parse((await store.site()) ?? {}));
  }

  get settings(): SiteSettings {
    return siteSettings.parse(this.current);
  }

  /** Newest first. */
  get activity() {
    return this.current.activity;
  }

  set(change: Partial<SiteSettings>) {
    return this.update(() => change);
  }

  record(event: AdminEvent) {
    return this.update(({ activity }) => ({
      activity: [event, ...activity].slice(0, maxActivity),
    }));
  }

  requireScans(address: string) {
    const { scansPaused, blockedSites } = this.current;
    if (scansPaused)
      throw new DomainError(
        "SCANS_PAUSED",
        "New scans are paused right now. Try again later.",
        503,
      );
    const host = new URL(address).hostname.replace(/\.$/, "");
    if (blockedSites.some((site) => host === site || host.endsWith(`.${site}`)))
      throw new DomainError(
        "SITE_BLOCKED",
        "This website cannot be scanned here.",
        403,
      );
  }

  private update(change: (current: Stored) => Partial<Stored>) {
    const pending = this.writing.then(async () => {
      const next = { ...this.current, ...change(this.current) };
      await this.store.saveSite(next);
      this.current = next;
    });
    this.writing = pending.catch(() => {});
    return pending;
  }
}
