import { brandKit, brandFile } from "./brand-kit.js";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  bookmarkSchema,
  maxSitePages,
  maxVersions,
  shareToken,
} from "@stylenome/contracts";
import type {
  AdminDesignAction,
  DesignComparison,
  DesignShare,
  DesignStats,
  DesignUsage,
  LibraryItem,
  ScanChanges,
  ScanSchedule,
  mashupInput,
} from "@stylenome/contracts";
import {
  contentNotice,
  describeExperience,
  motionFileNames,
  motionFiles,
  renderPage,
  renderReport,
  sceneFileNames,
  triggers,
} from "@stylenome/core";
import type {
  captureMotion,
  MotionFile,
  SceneFile,
  scanSite,
  scrapeSite,
} from "@stylenome/core";
import {
  aspects,
  briefSchema,
  compareDna,
  mashup,
  principles,
  renderDeveloperDocs,
  renderDna,
  renderGuidelines,
  renderPreview,
  siteDnaSchema,
} from "@stylenome/dna";
import type { Brief, SiteDna } from "@stylenome/dna";
import { DomainError } from "@stylenome/errors";
import type { Limits } from "./limits.js";
import { FileDesigns } from "./store.js";
import type { DesignStore } from "./store.js";

/** Older scans keep their files next to item.json, and in `previous`. */
const resultFolder = z
  .string()
  .regex(/^(\.|previous|results\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/);
export const storedSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  kind: z.enum(["scan", "mashup"]),
  name: z.string(),
  url: z.string().nullable(),
  status: z.enum(["queued", "scanning", "completed", "failed"]),
  failure: z.string().nullable(),
  saved: z.boolean(),
  createdAt: z.string(),
  content: z.boolean().default(false),
  maxPages: z.number().default(12),
  /** Set while an existing result is being replaced. */
  rescanning: z.boolean().default(false),
  rescannedAt: z.string().optional(),
  previousAt: z.string().nullable().default(null),
  result: resultFolder.default("."),
  /** The one that the last rescan replaced, the "before" of a comparison. */
  previous: resultFolder.default("previous"),
  /** Results older than `previous`, newest first. */
  history: z
    .array(z.object({ result: resultFolder, capturedAt: z.string() }))
    .default([]),
  schedule: z
    .object({ every: z.enum(["day", "week"]), nextAt: z.iso.datetime() })
    .nullable()
    .default(null),
  /** What the latest rescan found different. */
  changes: z
    .object({
      tokens: z.number(),
      screenshots: z.number(),
      compared: z.number(),
    })
    .nullable()
    .default(null),
  /** Lets anyone who has the token read this design. Null once revoked. */
  share: z
    .object({ token: shareToken, createdAt: z.string() })
    .nullable()
    .default(null),
  /** Tool names and counts only. Nothing identifies the caller. */
  usage: z
    .object({
      lastAt: z.string(),
      days: z.record(z.string(), z.record(z.string(), z.number())),
    })
    .nullable()
    .default(null),
  motion: z.boolean().default(false),
  /** What the motion capture found. Null when it was skipped or failed. */
  motionSummary: z
    .object({
      counts: z.record(z.string(), z.number()),
      libraries: z.array(z.string()),
      notes: z.array(z.string()),
      /** Set when the page had a 3D scene. */
      scene: z
        .object({
          summary: z.string(),
          replay: z.boolean(),
          preview: z.boolean().optional(),
        })
        .optional(),
    })
    .nullable()
    .default(null),
});
type Stored = z.infer<typeof storedSchema>;
type AnyMotionFile = MotionFile | SceneFile;
const motionNames = (summary: NonNullable<Stored["motionSummary"]>) => [
  ...motionFileNames,
  ...sceneFileNames.filter((name) =>
    name === "scene.html"
      ? summary.scene?.replay || summary.scene?.preview
      : summary.scene,
  ),
];
interface Entry {
  item: Stored;
  dna: SiteDna | null;
  brief: Brief | null;
  briefing: string | null;
  briefFailure: string | null;
  progress: LibraryItem["progress"];
  abort?: AbortController;
  /** Set while a scan runs that nobody asked for just now. */
  scheduled?: boolean;
}

type Scan = (options: {
  url: string;
  maxPages: number;
  signal: AbortSignal;
  progress: NonNullable<Parameters<typeof scanSite>[0]["progress"]>;
}) => ReturnType<typeof scanSite>;

type Scrape = (
  options: Pick<
    Parameters<typeof scrapeSite>[0],
    "url" | "signal" | "onPage" | "progress" | "maxPages" | "timeoutMs"
  >,
) => ReturnType<typeof scrapeSite>;

export type WriteBrief = (input: {
  markdown: string;
  text: string | undefined;
  shots: { path: string; width: number; bytes: Uint8Array }[];
  progress: (step: string) => void;
  signal: AbortSignal;
  onError: (error: unknown, part: string) => void;
}) => Promise<Brief>;

type Motion = (
  options: Pick<
    Parameters<typeof captureMotion>[0],
    "url" | "signal" | "progress"
  >,
) => ReturnType<typeof captureMotion>;

const contentFile = "content.md";
const briefFile = "brief.json";
const shotPattern = /^\d{1,2}-\d{3,4}(-p\d{1,2})?\.jpg$/;
const activePerUser = 3;
const usageDays = 30;
const usageDelayMs = 5_000;
const dayMs = 24 * 60 * 60_000;
/** The folder of an older result, as the ID that addresses it. */
const versionOf = (folder: string) => folder.replace("results/", "");

/** Differences worth a look: token drift, and pictures that changed. */
function describeChanges(before: SiteDna, after: SiteDna): ScanChanges {
  const { changes, visual } = compareDna(before, after);
  return {
    tokens: changes.filter(({ drift }) => drift).length,
    // Below this, a carousel or an animation caught at another moment.
    screenshots: visual.filter(({ changed }) => changed >= 0.01).length,
    compared: visual.length,
  };
}

/** Works through designs in the order they came, `atOnce` at a time. */
class Line {
  private readonly waiting: { entry: Entry; signal: AbortSignal }[] = [];
  private readonly running = new Set<Promise<void>>();

  constructor(
    private readonly work: (entry: Entry, signal: AbortSignal) => Promise<void>,
    private readonly onError: (error: unknown, id: string) => void,
    private readonly atOnce = 1,
  ) {}

  add(entry: Entry) {
    entry.abort = new AbortController();
    this.waiting.push({ entry, signal: entry.abort.signal });
    this.next();
  }

  private next() {
    while (this.running.size < this.atOnce && this.waiting.length) {
      const { entry, signal } = this.waiting.shift()!;
      const run = Promise.resolve()
        .then(() => this.work(entry, signal))
        .catch((error: unknown) => this.onError(error, entry.item.id))
        .finally(() => {
          this.running.delete(run);
          this.next();
        });
      this.running.add(run);
    }
  }

  /** How many start before this one. */
  ahead(entry: Entry) {
    return Math.max(
      0,
      this.waiting.findIndex((job) => job.entry === entry),
    );
  }

  get idle() {
    return this.running.size === 0;
  }

  settle() {
    return Promise.all(this.running);
  }
}

/**
 * Saved site scans and mashups, one folder each. Every scan writes its files to
 * a new folder in `results`, and saving item.json is what makes them current. A
 * crash at any moment leaves the earlier result or the new one, both complete.
 * Scans run one at a time in this process, or a few on a shared server. Writing
 * briefs has a line of its own, because it mostly waits for the model.
 */
export class Library {
  private readonly entries = new Map<string, Entry>();
  private readonly scans: Line;
  private readonly briefs: Line;
  private saves: Promise<void> = Promise.resolve();
  private readonly store: DesignStore;

  private constructor(
    private readonly options: {
      root: string | DesignStore;
      publicUrl: string;
      scan: Scan;
      scrape?: Scrape;
      motion?: Motion;
      brief?: WriteBrief;
      /** Asked for each time, because they start with the second account. */
      limits?: () => Limits | undefined;
      /** Hides what an account shared, while it is banned. */
      hidden?: (userId: string) => boolean;
      /** Refuses a website, or every scan for now. */
      admit?: (url: string) => void;
      onError: (error: unknown, id: string) => void;
    },
  ) {
    const { root, onError } = options;
    this.store = typeof root === "string" ? new FileDesigns(root) : root;
    this.scans = new Line(
      (entry, signal) => this.run(entry, signal),
      onError,
      options.limits?.()?.scansAtOnce,
    );
    this.briefs = new Line(
      (entry, signal) => this.runBrief(entry, signal),
      onError,
    );
  }

  static async open(options: Library["options"]) {
    const library = new Library(options);
    const { store } = library;
    for (const id of await store.ids()) {
      const read = async (folder: string, name: string) =>
        JSON.parse(
          (await store.read(id, `${folder}/${name}`)).toString("utf8"),
        ) as unknown;
      try {
        const item = storedSchema.parse(await store.item(id));
        const entry: Entry = {
          item,
          dna: null,
          brief: null,
          briefing: null,
          briefFailure: null,
          progress: null,
        };
        library.entries.set(item.id, entry);
        const interrupted =
          item.status === "queued" || item.status === "scanning";
        if (interrupted) {
          item.status = item.rescanning ? "completed" : "failed";
          item.failure = item.rescanning
            ? "Stylenome stopped before the rescan finished. The earlier result is kept."
            : "Stylenome stopped before this scan finished.";
          item.rescanning = false;
        }
        let damaged = false;
        if (item.status === "completed") {
          const load = async (result: string) =>
            siteDnaSchema.parse(await read(result, "dna.json"));
          try {
            entry.dna = await load(item.result);
          } catch (error) {
            damaged = true;
            options.onError(error, item.id);
            entry.dna = item.previousAt
              ? await load(item.previous).catch(() => null)
              : null;
            if (entry.dna) {
              item.result = item.previous;
              item.previousAt = null;
              item.failure =
                "The latest result could not be read. The earlier one is shown.";
            } else {
              item.status = "failed";
              item.failure = "The saved result could not be read.";
            }
          }
        }
        if (entry.dna)
          entry.brief = await read(item.result, briefFile)
            .then((value) => briefSchema.parse(value))
            .catch(() => null);
        // Files that could not be read stay as they are, for a repair.
        if (damaged) continue;
        if (interrupted) await library.save(item);
        await library.clean(item);
      } catch (error) {
        // One damaged folder must not hide the rest of the library.
        options.onError(error, id);
      }
    }
    return library;
  }

  private clock: ReturnType<typeof setInterval> | undefined;
  private countScan?: (userId: string) => Promise<void>;

  startSchedules(countScan: (userId: string) => Promise<void>) {
    this.stopSchedules();
    this.countScan = countScan;
    this.clock = setInterval(
      () =>
        void this.runDue().catch((error) => this.options.onError(error, "")),
      60_000,
    ).unref();
  }

  /** No repeated scan starts after this. Those that run are not stopped. */
  stopSchedules() {
    clearInterval(this.clock);
  }

  async schedule(
    userId: string,
    id: string,
    every: ScanSchedule["every"] | null,
  ) {
    const entry = this.owned(userId, id);
    const { item } = entry;
    if (item.kind !== "scan")
      throw new DomainError("NOT_A_SCAN", "A mashup has no website.", 409);
    const most = this.options.limits?.()?.repeatsEach;
    if (
      every &&
      !item.schedule &&
      most !== undefined &&
      this.of(userId).filter(({ item }) => item.schedule).length >= most
    )
      throw new DomainError(
        "REPEAT_LIMIT",
        `You can repeat ${most} scans. Stop repeating one of them first.`,
        409,
      );
    item.schedule = every && {
      every,
      nextAt: new Date(
        Date.now() + (every === "day" ? 1 : 7) * dayMs,
      ).toISOString(),
    };
    await this.save(item);
    return this.summary(entry);
  }

  /**
   * Starts every repeated scan whose time has come. Times that passed while
   * Stylenome was off count once.
   */
  async runDue(now = Date.now()) {
    for (const entry of this.entries.values()) {
      const { item } = entry;
      const { schedule } = item;
      if (!schedule || Date.parse(schedule.nextAt) > now) continue;
      if (item.status === "queued" || item.status === "scanning") continue;
      const step = (schedule.every === "day" ? 1 : 7) * dayMs;
      const missed = Math.floor((now - Date.parse(schedule.nextAt)) / step);
      const nextAt = Date.parse(schedule.nextAt) + (missed + 1) * step;
      try {
        this.requireTurn(item.userId, item.url);
        await this.countScan?.(item.userId);
        if (item.schedule !== schedule || !this.entries.has(item.id)) continue;
        await this.rescan(item.userId, item.id, true);
        // Saved with the scan's own next save. Until then it is still due.
        if (item.schedule === schedule)
          item.schedule = {
            every: schedule.every,
            nextAt: new Date(nextAt).toISOString(),
          };
      } catch (error) {
        // The account or the server is busy, so try again later.
        if (
          error instanceof DomainError &&
          [
            "SCAN_LIMIT",
            "SERVER_BUSY",
            "SERVER_FULL",
            "DAILY_LIMIT",
            "ACCOUNT_BANNED",
            "SCANS_PAUSED",
            "SITE_BLOCKED",
          ].includes(error.code)
        )
          continue;
        this.options.onError(error, item.id);
      }
    }
  }

  // Serialize bookmark updates so concurrent saves cannot lose a URL.
  private bookmarkWrites: Promise<void> = Promise.resolve();
  async bookmarks(userId: string) {
    return bookmarkSchema.array().parse(await this.store.bookmarks(userId));
  }

  changeBookmark(userId: string, change: { url: string } | { id: string }) {
    const operation = this.bookmarkWrites.then(async () => {
      const entries = await this.bookmarks(userId);
      let entry;
      if ("url" in change) {
        const url = new URL(change.url).href;
        const existing = entries.find((item) => item.url === url);
        if (existing) return existing;
        if (entries.length >= 1000)
          throw new DomainError(
            "BOOKMARK_LIMIT",
            "Remove a bookmark before saving another.",
            409,
          );
        entry = bookmarkSchema.parse({
          id: randomUUID(),
          url,
          createdAt: new Date().toISOString(),
        });
        entries.unshift(entry);
      } else {
        const index = entries.findIndex((item) => item.id === change.id);
        if (index < 0)
          throw new DomainError("NOT_FOUND", "Bookmark not found.", 404);
        entry = entries.splice(index, 1)[0]!;
      }
      await this.store.saveBookmarks(userId, entries);
      return entry;
    });
    this.bookmarkWrites = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

  /** For the admin panel. Names the website of a scan, and nothing it found. */
  overview() {
    const items = [...this.entries.values()].map(({ item }) => item);
    const all = items
      .map((item) => ({
        id: item.id,
        userId: item.userId,
        kind: item.kind,
        site: item.url ? new URL(item.url).hostname : "",
        status: item.status,
        failure: item.failure,
        at: item.rescannedAt ?? item.createdAt,
        shared: !!(item.share || item.usage),
        link: this.shareOf(item)?.link ?? null,
        calls: Object.values(item.usage?.days ?? {})
          .flatMap((tools) => Object.values(tools))
          .reduce((sum, count) => sum + count, 0),
        repeats: item.schedule?.every ?? null,
      }))
      .sort((a, b) => b.at.localeCompare(a.at));
    const ofKind = (wanted: Stored["kind"]) =>
      all.flatMap(({ kind, ...rest }) => (kind === wanted ? rest : []));
    const scans = ofKind("scan");
    const counts = new Map<string, number>();
    for (const { userId } of items)
      counts.set(userId, (counts.get(userId) ?? 0) + 1);
    const calls: DesignUsage["days"] = {};
    for (const { usage } of items)
      for (const [day, tools] of Object.entries(usage?.days ?? {})) {
        const sums = (calls[day] ??= {});
        for (const [tool, count] of Object.entries(tools))
          sums[tool] = (sums[tool] ?? 0) + count;
      }
    return {
      counts,
      calls,
      designs: items.length,
      running: scans.filter((s) => s.status === "scanning").length,
      queued: scans.filter((s) => s.status === "queued").length,
      failed: scans.filter((s) => s.status === "failed").length,
      scans,
      mashups: ofKind("mashup"),
    };
  }

  /** For the admin panel, on any account's design. Returns whose it was. */
  async moderate(id: string, action: AdminDesignAction) {
    const entry = this.entries.get(id);
    if (!entry) throw new DomainError("NOT_FOUND", "Design not found.", 404);
    const { userId } = entry.item;
    if (action === "remove") await this.remove(userId, id);
    else if (action === "unshare") await this.revokeShare(userId, id);
    else if (action === "unrepeat") await this.schedule(userId, id, null);
    else if (!this.stop(entry))
      throw new DomainError("NOT_RUNNING", "This scan is not running.", 409);
    return userId;
  }

  stopAll(userId: string) {
    for (const entry of this.of(userId)) this.stop(entry);
  }

  /** The run itself saves the design as failed, or keeps its earlier result. */
  private stop(entry: Entry) {
    const { status } = entry.item;
    if (status !== "queued" && status !== "scanning") return false;
    entry.abort?.abort(
      new DomainError("SCAN_STOPPED", "The owner of this site stopped it."),
    );
    return true;
  }

  list(userId: string): LibraryItem[] {
    return [...this.entries.values()]
      .filter((entry) => entry.item.userId === userId)
      .sort((a, b) => b.item.createdAt.localeCompare(a.item.createdAt))
      .map((entry) => this.summary(entry));
  }

  detail(userId: string, id: string) {
    const entry = this.owned(userId, id);
    const { dna } = entry;
    return {
      ...this.summary(entry),
      content: entry.item.content && dna ? `${this.base(id)}/CONTENT.md` : null,
      markdown: dna && this.markdown(id),
      preview: dna && `${this.base(id)}/preview.html`,
      previousAt: entry.item.previousAt,
      versions: this.versions(entry.item).map(({ id, capturedAt }) => ({
        id,
        capturedAt,
      })),
      audit: dna?.accessibility.audit ?? null,
      layout: dna?.layout ?? null,
      themes: dna?.themes,
      brand: dna?.brand,
      components: dna?.components,
      desktopWidth: dna?.responsive.viewports[0]?.width,
      principles: dna && principles(dna),
      colors: dna?.color.colors.map(({ hex, role }) => ({ hex, role })) ?? [],
      type:
        dna?.typography.scale.map(({ role, size, weight }) => ({
          role,
          size,
          weight,
        })) ?? [],
      foundations: dna && {
        families: dna.typography.families,
        spacing: dna.spacing.scale,
        radii: dna.shape.radii,
        shadows: dna.shape.shadows,
        breakpoints: dna.responsive.breakpoints,
      },
      pages: dna?.pages.map(({ path, sections }) => ({ path, sections })) ?? [],
      screenshots:
        dna?.screenshots.map(({ file, path, width }) => ({
          url: this.shot(entry.item, file),
          path,
          width,
        })) ?? [],
      motion:
        entry.item.motion && dna
          ? {
              summary: entry.item.motionSummary,
              experience: dna.experience ?? null,
              files: entry.item.motionSummary
                ? motionNames(entry.item.motionSummary).map((name) => ({
                    name,
                    url: `${this.base(id)}/motion/${name}`,
                  }))
                : [],
            }
          : null,
      coverage: dna?.coverage ?? null,
      provenance: dna?.provenance ?? null,
      brief:
        dna && entry.item.kind === "scan"
          ? {
              available: Boolean(this.options.brief),
              status: entry.briefing
                ? ("writing" as const)
                : entry.briefFailure
                  ? ("failed" as const)
                  : entry.brief
                    ? ("ready" as const)
                    : ("none" as const),
              step: entry.briefing,
              failure: entry.briefFailure,
              model: entry.brief?.model ?? null,
              writtenAt: entry.brief?.writtenAt ?? null,
              skipped: entry.brief?.skipped ?? [],
              sections: entry.brief?.sections ?? [],
            }
          : null,
    };
  }

  async writeBrief(userId: string, id: string) {
    const entry = this.owned(userId, id);
    if (!this.options.brief)
      throw new DomainError("AI_DISABLED", "No AI model is connected.", 503);
    if (!entry.dna || entry.item.kind !== "scan")
      throw new DomainError(
        "NOT_READY",
        "Only a finished scan has a brief.",
        409,
      );
    if (entry.briefing)
      throw new DomainError(
        "BRIEF_RUNNING",
        "The brief is being written.",
        409,
      );
    this.enqueueBrief(entry);
    return this.detail(userId, id).brief;
  }

  async createScan(
    userId: string,
    url: string,
    maxPages: number,
    fullText = false,
    motion = false,
  ) {
    this.requireTurn(userId, url);
    const limits = this.options.limits?.();
    const entry = await this.create(userId, {
      kind: "scan",
      name: new URL(url).hostname.replace(/^www\./, "").slice(0, 100),
      url,
      status: "queued",
      saved: false,
      content: fullText && Boolean(this.options.scrape),
      motion: motion && Boolean(this.options.motion),
      maxPages: Math.min(maxPages, limits?.pages ?? maxPages),
    });
    this.scans.add(entry);
    return this.summary(entry);
  }

  /**
   * Scans a website again with its earlier settings. The design keeps its id,
   * name and links, and its earlier result stays until the new one is ready.
   */
  async rescan(userId: string, id: string, scheduled = false) {
    const entry = this.owned(userId, id);
    const { item } = entry;
    if (item.kind !== "scan")
      throw new DomainError("NOT_A_SCAN", "A mashup has no website.", 409);
    if (item.status === "queued" || item.status === "scanning")
      throw new DomainError("SCAN_RUNNING", "This scan is still running.", 409);
    this.requireTurn(userId, item.url);
    // Changed before the first await, so that a second request is refused.
    item.status = "queued";
    const limits = this.options.limits?.();
    if (limits) item.maxPages = Math.min(item.maxPages, limits.pages);
    item.failure = null;
    item.rescanning = entry.dna !== null;
    entry.scheduled = scheduled;
    await this.save(item);
    this.scans.add(entry);
    return this.summary(entry);
  }

  async downloadKit(userId: string, id: string) {
    const { item, dna } = this.owned(userId, id);
    if (item.kind !== "scan" || !dna)
      throw new DomainError("NOT_FOUND", "Brand kit unavailable.", 404);
    const shot = !dna.brand && dna.screenshots[0];
    const preview = shot
      ? await this.screenshot(id, shot.file).catch(() => null)
      : null;
    return brandKit(
      dna,
      (file) => this.file(id, file).catch(() => null),
      preview,
    );
  }
  mashupSource(userId: string, id: string) {
    const { item, dna } = this.owned(userId, id);
    if (!dna)
      throw new DomainError(
        "NOT_READY",
        "A chosen source has no finished design yet.",
        409,
      );
    return { name: item.name, dna };
  }

  composeMashup(userId: string, input: z.infer<typeof mashupInput>) {
    const sources = Object.fromEntries(
      aspects.map((aspect) => {
        return [aspect, this.mashupSource(userId, input.sources[aspect])];
      }),
    ) as Parameters<typeof mashup>[0]["sources"];
    return mashup({
      ...input,
      name:
        input.name.replace(/[^\p{L}\p{N} .,'&()-]/gu, "").trim() || "Mashup",
      sources,
    });
  }

  async createMashup(userId: string, input: z.infer<typeof mashupInput>) {
    const dna = this.composeMashup(userId, input);
    const entry = await this.create(
      userId,
      {
        kind: "mashup",
        name: input.name,
        url: null,
        status: "completed",
        saved: true,
        content: false,
        motion: false,
        maxPages: 1,
      },
      dna,
    );
    return this.summary(entry);
  }

  async update(
    userId: string,
    id: string,
    change: { name?: string | undefined; saved?: boolean | undefined },
  ) {
    const entry = this.owned(userId, id);
    if (change.name !== undefined) entry.item.name = change.name;
    if (change.saved !== undefined) entry.item.saved = change.saved;
    await this.save(entry.item);
    return this.summary(entry);
  }

  async remove(userId: string, id: string) {
    const entry = this.owned(userId, id);
    entry.abort?.abort();
    this.entries.delete(id);
    // After any save that is under way, so that none can bring the item back.
    await this.inOrder(() => this.store.discard(entry.item.id));
  }

  /** Deletes all that an account saved, with its files and share links. */
  async removeAll(userId: string) {
    for (const { id } of this.list(userId)) await this.remove(userId, id);
    await this.bookmarkWrites;
    await this.store.saveBookmarks(userId, []);
  }

  requireOwner(userId: string, id: string) {
    return this.owned(userId, id).item.id;
  }

  // shortcut: a crash loses the last seconds of counts, write each call if
  // they ever decide something.
  private readonly unsavedUsage = new Set<Stored>();
  private usageTimer: ReturnType<typeof setTimeout> | undefined;

  /** Counts one use through the share link, and saves a burst of them once. */
  recordUse(id: string, tool: string) {
    const item = this.entries.get(id)?.item;
    if (!item) return;
    const lastAt = new Date().toISOString();
    const day = lastAt.slice(0, 10);
    const days = item.usage?.days ?? {};
    item.usage = {
      lastAt,
      days: Object.fromEntries(
        Object.entries({
          ...days,
          [day]: { ...days[day], [tool]: (days[day]?.[tool] ?? 0) + 1 },
        })
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(-usageDays),
      ),
    };
    this.unsavedUsage.add(item);
    this.usageTimer ??= setTimeout(
      () => void this.saveUsage(),
      usageDelayMs,
    ).unref();
  }

  async saveUsage() {
    clearTimeout(this.usageTimer);
    this.usageTimer = undefined;
    const items = [...this.unsavedUsage];
    this.unsavedUsage.clear();
    for (const item of items)
      await this.save(item).catch((error: unknown) =>
        this.options.onError(error, item.id),
      );
  }

  /** The design a share link opens. A revoked link looks like a missing one. */
  shared(token: string) {
    for (const { item, dna } of this.entries.values())
      if (
        dna &&
        item.share?.token === token &&
        !this.options.hidden?.(item.userId)
      )
        return item.id;
    throw new DomainError("NOT_FOUND", "Design not found.", 404);
  }

  async share(userId: string, id: string): Promise<DesignShare> {
    const { item, dna } = this.owned(userId, id);
    if (!dna)
      throw new DomainError(
        "NOT_READY",
        "Only a finished design can be shared.",
        409,
      );
    if (!item.share) {
      const share = {
        token: randomBytes(32).toString("base64url"),
        createdAt: new Date().toISOString(),
      };
      item.share = share;
      try {
        await this.save(item);
      } catch (error) {
        if (item.share === share) item.share = null;
        throw error;
      }
    }
    const link = this.shareOf(item);
    if (!link)
      throw new DomainError("SHARE_REVOKED", "The link was revoked.", 409);
    return link;
  }

  /** Stops the link at once. Sharing again makes a different one. */
  async revokeShare(userId: string, id: string) {
    const { item } = this.owned(userId, id);
    item.share = null;
    await this.save(item);
  }

  async compare(
    userId: string,
    id: string,
    earlier: string,
  ): Promise<DesignComparison> {
    const finished = (scan: string) => {
      const entry = this.owned(userId, scan);
      if (entry.item.kind !== "scan")
        throw new DomainError("NOT_A_SCAN", "Only scans can be compared.", 409);
      if (!entry.dna)
        throw new DomainError("NOT_READY", "This scan has no result yet.", 409);
      return { item: entry.item, dna: entry.dna };
    };
    if (earlier === id)
      throw new DomainError("SAME_SCAN", "Choose two different scans.", 400);
    const after = finished(id);
    const isVersion =
      earlier === "previous" ||
      after.item.history.some(({ result }) => versionOf(result) === earlier);
    const before = isVersion
      ? { item: after.item, dna: await this.version(id, earlier) }
      : finished(earlier);
    const side = (
      { item, dna }: { item: Stored; dna: SiteDna },
      shot: (file: string) => string,
    ) => ({
      id: item.id,
      name: item.name,
      url: dna.sourceUrl,
      capturedAt: dna.capturedAt,
      pages: dna.coverage.scanned,
      screenshots: dna.screenshots.map(({ file, path, width }) => ({
        url: shot(file),
        path,
        width,
      })),
    });
    return {
      version: 1,
      before: side(before, (file) =>
        isVersion
          ? `${this.base(id)}/${earlier}/shots/${file}?v=${Date.parse(before.dna.capturedAt)}`
          : this.shot(before.item, file),
      ),
      after: side(after, (file) => this.shot(after.item, file)),
      ...compareDna(before.dna, after.dna),
    };
  }

  /** The earlier results of a scan, newest first. */
  private versions({ previous, previousAt, history }: Stored) {
    return [
      ...(previousAt
        ? [{ id: "previous", folder: previous, capturedAt: previousAt }]
        : []),
      ...history.map(({ result, capturedAt }) => ({
        id: versionOf(result),
        folder: result,
        capturedAt,
      })),
    ];
  }

  private async version(id: string, version: string) {
    try {
      const text = await this.file(id, "dna.json", version);
      return siteDnaSchema.parse(JSON.parse(text.toString("utf8")));
    } catch {
      throw new DomainError(
        "NOT_FOUND",
        "This scan has no earlier result.",
        404,
      );
    }
  }

  /** The design file. Its screenshot links open for whoever `base` is for. */
  markdown(id: string, base = this.publicUrl(this.base(id))) {
    const dna = this.entries.get(id)?.dna;
    if (!dna) throw new DomainError("NOT_FOUND", "Design not found.", 404);
    return renderDna(dna, {
      screenshotBase: `${base}/shots`,
      brief: this.entries.get(id)?.brief ?? null,
    });
  }

  handbook(id: string, file: "GUIDELINES.md" | "DEVELOPER.md") {
    const dna = this.entries.get(id)?.dna;
    if (!dna) throw new DomainError("NOT_FOUND", "Design not found.", 404);
    return file === "GUIDELINES.md"
      ? renderGuidelines(dna)
      : renderDeveloperDocs(dna);
  }

  design(token: string) {
    const id = this.shared(token);
    const markdown = this.markdown(id, this.shareBase(token));
    const { item, dna, brief } = this.entries.get(id)!;
    return {
      name: item.name,
      dna: dna!,
      markdown,
      ...(brief ? { brief } : {}),
      screenshot: (file: string) => this.screenshot(id, file),
      ...(item.content
        ? { text: async () => (await this.content(id)).toString("utf8") }
        : {}),
      ...(item.motionSummary
        ? {
            motion: async (file: AnyMotionFile) =>
              (await this.motionFile(id, file)).toString("utf8"),
          }
        : {}),
    };
  }

  async content(id: string) {
    const entry = this.entries.get(id);
    const missing = () =>
      new DomainError("NOT_FOUND", "Website text not found.", 404);
    if (!entry?.item.content || !entry.dna) throw missing();
    return this.file(id, contentFile).catch(() => {
      throw missing();
    });
  }

  preview(id: string, theme?: "light" | "dark") {
    const dna = this.entries.get(id)?.dna;
    if (!dna)
      throw new DomainError("NOT_READY", "The design is not ready yet.", 409);
    return renderPreview(dna, { theme });
  }

  async screenshot(id: string, file: string, version?: string) {
    const entry = this.entries.get(id);
    if (!entry || !shotPattern.test(file))
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    const dna = version ? await this.version(id, version) : entry.dna;
    if (
      !dna?.screenshots.some(
        (shot) => shot.file === file || shot.tiles?.includes(file),
      )
    )
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    return this.file(id, file, version).catch(() => {
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    });
  }

  async motionFile(id: string, file: AnyMotionFile) {
    const entry = this.entries.get(id);
    const missing = () =>
      new DomainError("NOT_FOUND", "Motion file not found.", 404);
    if (!entry?.item.motionSummary || !entry.dna) throw missing();
    return this.file(id, file).catch(() => {
      throw missing();
    });
  }

  async idle() {
    // A finished scan can still ask for its brief.
    while (!this.scans.idle || !this.briefs.idle)
      await Promise.all([this.scans.settle(), this.briefs.settle()]);
  }

  /**
   * Where the owner's browser finds the files of a design. A path, because the
   * session cookie belongs to the API address that the web app uses, which can
   * differ from the public address in share links.
   */
  private base(id: string) {
    return `/api/v1/dna/${id}`;
  }

  shareBase(token: string) {
    return this.publicUrl(`/api/v1/share/${token}`);
  }

  private publicUrl(path: string) {
    return this.options.publicUrl.replace(/\/$/, "") + path;
  }

  private shareOf({ share }: Stored): DesignShare | null {
    if (!share) return null;
    const base = this.shareBase(share.token);
    return {
      createdAt: share.createdAt,
      link: `${base}/DESIGN.md`,
      mcp: `${base}/mcp`,
    };
  }

  private of(userId: string) {
    return [...this.entries.values()].filter(
      ({ item }) => item.userId === userId,
    );
  }

  /** Refuses a scan while the account, or a shared server, has enough running. */
  requireTurn(userId: string, url: string | null) {
    if (url) this.options.admit?.(url);
    const limits = this.options.limits?.();
    const active = [...this.entries.values()].filter(
      ({ item }) => item.status === "queued" || item.status === "scanning",
    );
    const own = active.filter(({ item }) => item.userId === userId);
    if (own.length >= (limits?.scansEach ?? activePerUser))
      throw new DomainError(
        "SCAN_LIMIT",
        "Wait for one of your running scans to finish.",
        429,
      );
    if (limits && active.length >= limits.scansInLine)
      throw new DomainError(
        "SERVER_BUSY",
        "Many scans are waiting right now. Try again in a few minutes.",
        503,
      );
  }

  /** Refuses a new design when a shared server has no room for it. */
  requireRoom(userId: string) {
    const limits = this.options.limits?.();
    if (!limits) return;
    if (this.of(userId).length >= limits.designsEach)
      throw new DomainError(
        "DESIGN_LIMIT",
        `You can keep ${limits.designsEach} designs. Delete one to make room.`,
        409,
      );
    if (this.entries.size >= limits.designs)
      throw new DomainError(
        "SERVER_FULL",
        "Stylenome is out of space right now. Try again later.",
        503,
      );
  }

  /** A rescan reuses file names, so its images need a new address. */
  private shot({ id, rescannedAt }: Stored, file: string) {
    const version = rescannedAt ? `?v=${Date.parse(rescannedAt)}` : "";
    return `${this.base(id)}/shots/${file}${version}`;
  }

  private owned(userId: string, id: string) {
    const entry = this.entries.get(id);
    // Another account's item looks the same as a missing one.
    if (!entry || entry.item.userId !== userId)
      throw new DomainError("NOT_FOUND", "Design not found.", 404);
    return entry;
  }

  private stats({ item, dna, brief }: Entry): DesignStats | null {
    if (!dna) return null;
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    return {
      // A mashup reads no pages of its own.
      pages: item.kind === "scan" ? dna.coverage.scanned : 0,
      screenshots: dna.screenshots.length,
      components: sum(dna.components.components.map(({ count }) => count)),
      typeSteps: dna.typography.scale.length,
      motions: sum(Object.values(item.motionSummary?.counts ?? {})),
      contrastChecked: dna.accessibility.contrastChecked,
      contrastFailures: dna.accessibility.contrastFailures,
      brief: brief !== null,
    };
  }

  private summary(entry: Entry): LibraryItem {
    const { item, dna, progress } = entry;
    const { id, kind, name, url, status, failure, saved, createdAt } = item;
    const shot = dna?.screenshots[0];
    return {
      id,
      kind,
      name,
      url,
      status,
      failure,
      saved,
      createdAt,
      progress,
      ahead: this.scans.ahead(entry),
      // One color can have several roles.
      palette: [
        ...new Set(
          dna?.color.colors.filter((c) => c.role !== "other").map((c) => c.hex),
        ),
      ],
      font: dna?.typography.families[0]?.name ?? null,
      link: dna ? `${this.base(item.id)}/DESIGN.md` : null,
      share: dna ? this.shareOf(item) : null,
      thumbnail: shot ? this.shot(item, shot.file) : null,
      rescannedAt: item.rescannedAt ?? null,
      schedule: item.schedule,
      changes: item.changes,
      stats: this.stats(entry),
      usage: item.usage,
    };
  }

  private async create(
    userId: string,
    item: Pick<
      Stored,
      | "kind"
      | "name"
      | "url"
      | "status"
      | "saved"
      | "content"
      | "motion"
      | "maxPages"
    >,
    dna: SiteDna | null = null,
  ) {
    this.requireRoom(userId);
    const entry: Entry = {
      brief: null,
      briefing: null,
      briefFailure: null,
      item: {
        ...item,
        id: randomUUID(),
        userId,
        failure: null,
        rescanning: false,
        previousAt: null,
        result: `results/${randomUUID()}`,
        previous: "previous",
        history: [],
        schedule: null,
        changes: null,
        share: null,
        usage: null,
        motionSummary: null,
        createdAt: new Date().toISOString(),
      },
      dna,
      progress: null,
    };
    const { id, result } = entry.item;
    try {
      // Counted before the first wait, so that parallel requests stay in the limit.
      this.entries.set(id, entry);
      if (dna)
        await this.store.write(id, `${result}/dna.json`, JSON.stringify(dna));
      await this.save(entry.item);
    } catch (error) {
      this.entries.delete(id);
      await this.store.discard(id).catch(() => {});
      throw error;
    }
    return entry;
  }

  private async run(entry: Entry, signal: AbortSignal) {
    const { item } = entry;
    const live = () => this.entries.has(item.id);
    if (!live()) return;
    const result = `results/${randomUUID()}`;
    try {
      signal.throwIfAborted();
      item.status = "scanning";
      await this.save(item);
      const {
        dna,
        shots,
        brandFiles = [],
      } = await this.options.scan({
        url: item.url!,
        maxPages: item.maxPages,
        signal,
        progress: (progress) => {
          entry.progress = progress;
        },
      });
      if (!live()) return;
      entry.progress = {
        ...entry.progress,
        scanned: dna.coverage.scanned,
        discovered: dna.coverage.discovered,
        total: item.maxPages,
        step: "Saving the design",
      };
      const write = (file: string, data: string | Uint8Array) =>
        this.store.write(item.id, `${result}/${file}`, data);
      for (const { file, bytes } of [...brandFiles, ...shots])
        if (brandFile.test(file) || shotPattern.test(file))
          await write(file, bytes);
      await write("dna.json", JSON.stringify(dna));
      // The earlier brief stays until a new one is written.
      if (entry.brief) await write(briefFile, JSON.stringify(entry.brief));
      const problems = [
        item.content && (await this.saveContent(entry, result, signal)),
      ].filter((problem) => typeof problem === "string");
      const motion = item.motion
        ? await this.saveMotion(entry, result, signal)
        : { summary: null };
      if (motion.problem) problems.push(motion.problem);
      if (motion.experience) {
        dna.experience = motion.experience;
        await write("dna.json", JSON.stringify(dna));
      }
      if (!live()) return await this.store.discard(item.id);
      signal.throwIfAborted();
      await this.commit(entry, dna, {
        result,
        status: "completed",
        failure: problems.join(" ") || null,
        motionSummary: motion.summary,
        ...(entry.dna
          ? {
              rescannedAt: new Date().toISOString(),
              previous: item.result,
              previousAt: entry.dna.capturedAt,
              history: [
                // Files next to item.json, from older versions, have no ID.
                ...(item.previousAt && item.previous.startsWith("results/")
                  ? [{ result: item.previous, capturedAt: item.previousAt }]
                  : []),
                ...item.history,
              ].slice(0, maxVersions - 1),
              changes: describeChanges(entry.dna, dna),
            }
          : {}),
      });
    } catch (cause) {
      if (!live()) return await this.store.discard(item.id);
      // A scanner can report a stop in its own words.
      const error: unknown = signal.aborted ? signal.reason : cause;
      this.options.onError(error, item.id);
      const reason =
        error instanceof DomainError
          ? error.message
          : "The scan failed. Try again in a few minutes.";
      item.status = item.rescanning ? "completed" : "failed";
      item.failure = item.rescanning
        ? `${reason} The earlier result is kept.`
        : reason;
      item.rescanning = false;
      await this.save(item).catch((error: unknown) =>
        this.options.onError(error, item.id),
      );
    }
    entry.progress = null;
    // Deleted while files were being written: clean up what was left behind.
    if (!live()) return await this.store.discard(item.id);
    await this.clean(item);
    // The design is usable now; the brief arrives when the model is done.
    // A repeated scan keeps its brief, so that no model runs unasked.
    if (
      item.result === result &&
      !item.failure &&
      !entry.scheduled &&
      this.options.brief
    )
      this.enqueueBrief(entry);
  }

  /** Makes a finished scan current. When that cannot be saved, nothing changes. */
  private async commit(entry: Entry, dna: SiteDna, change: Partial<Stored>) {
    const { item } = entry;
    const before = { ...item };
    const earlier = entry.dna;
    Object.assign(item, change, { rescanning: false });
    entry.dna = dna;
    try {
      await this.save(item);
    } catch (error) {
      for (const key of [
        ...(Object.keys(change) as (keyof Stored)[]),
        "rescanning" as const,
      ])
        Object.assign(item, { [key]: before[key] });
      entry.dna = earlier;
      throw error;
    }
  }

  private enqueueBrief(entry: Entry) {
    entry.briefing = "Waiting for the model";
    entry.briefFailure = null;
    this.briefs.add(entry);
  }

  /** The earlier brief is kept when a new one cannot be written. */
  private async runBrief(entry: Entry, signal: AbortSignal) {
    const { item, dna } = entry;
    const { result } = item;
    // A rescan that finished meanwhile replaced what this brief describes.
    const live = () =>
      this.entries.get(item.id) === entry && item.result === result;
    try {
      if (!dna || !live()) return;
      const shots = (
        await Promise.all(
          dna.screenshots.map(({ file, path, width, tiles }) =>
            this.screenshot(item.id, tiles?.[0] ?? file).then(
              (bytes) => ({ path, width, bytes }),
              () => null,
            ),
          ),
        )
      ).filter((shot) => shot !== null);
      const text = item.content
        ? (await this.file(item.id, contentFile).catch(() => null))
            ?.toString("utf8")
            .slice(0, 20_000)
        : undefined;
      const brief = await this.options.brief!({
        markdown: renderDna(dna),
        text,
        shots,
        signal,
        progress: (step) => {
          entry.briefing = step;
        },
        onError: (error, part) =>
          this.options.onError(
            new Error(`Design brief, ${part}: ${String(error)}`),
            item.id,
          ),
      });
      if (!live()) return;
      await this.store.write(
        item.id,
        `${result}/${briefFile}`,
        JSON.stringify(brief),
      );
      entry.brief = brief;
    } catch (error) {
      if (!live() || signal.aborted) return;
      this.options.onError(error, item.id);
      entry.briefFailure =
        error instanceof DomainError
          ? error.message
          : "The design brief could not be written.";
    } finally {
      entry.briefing = null;
    }
  }

  /** A file of the current result, or of an earlier version. */
  private async file(id: string, name: string, version?: string) {
    const { item } = this.entries.get(id)!;
    const folder = version
      ? this.versions(item).find(({ id }) => id === version)?.folder
      : item.result;
    if (!folder) throw new Error("No such version");
    return this.store.read(id, `${folder}/${name}`);
  }

  /** Deletes the files of results that nothing points to any more. */
  private clean(item: Stored) {
    return this.store
      .prune(
        item.id,
        new Set([
          item.result,
          ...this.versions(item).map(({ folder }) => folder),
        ]),
      )
      .catch((error: unknown) => this.options.onError(error, item.id));
  }

  /**
   * A crawl that stops early still leaves what it read, and says so. A rescan
   * keeps the earlier, complete text instead. Returns what went wrong.
   */
  private async saveContent(entry: Entry, result: string, signal: AbortSignal) {
    const { item } = entry;
    // shortcut: holds the text of the whole crawl in memory, spool it to a
    // temporary file if sites near the page limit use too much.
    const text = [`# ${item.url}\n\n${contentNotice}\n\n`];
    try {
      const report = await this.options.scrape!({
        url: item.url!,
        signal,
        ...(item.maxPages === maxSitePages
          ? { maxPages: maxSitePages, timeoutMs: 4 * 60 * 60_000 }
          : {}),
        onPage: async (page) => {
          text.push(`${renderPage(page)}\n`);
        },
        progress: ({ url, read }) => {
          entry.progress = {
            ...entry.progress!,
            phase: "text",
            step: `Saving text from ${new URL(url).pathname} (${read} saved)`,
          };
        },
      });
      text.push(renderReport(report));
    } catch (error) {
      if (!this.entries.has(item.id)) return;
      this.options.onError(error, item.id);
      if (entry.dna && (await this.keepFile(entry, result, contentFile)))
        return "The website text could not be read again.";
      text.push(
        "## Incomplete\n\nReading the website stopped early. Pages may be missing.\n",
      );
    }
    await this.store.write(item.id, `${result}/${contentFile}`, text.join(""));
  }

  private keepFile({ item }: Entry, result: string, name: string) {
    return this.store
      .copy(item.id, `${item.result}/${name}`, `${result}/${name}`)
      .then(
        () => true,
        () => false,
      );
  }

  /**
   * The design is worth keeping when its motion cannot be read. A failed rescan
   * of the motion keeps the earlier files.
   */
  private async saveMotion(
    entry: Entry,
    result: string,
    signal: AbortSignal,
  ): Promise<{
    summary: Stored["motionSummary"];
    experience?: SiteDna["experience"];
    problem?: string;
  }> {
    const { item } = entry;
    try {
      const report = await this.options.motion!({
        url: item.url!,
        signal,
        progress: (step) => {
          entry.progress = { ...entry.progress!, phase: "motion", step };
        },
      });
      for (const [name, body] of Object.entries(motionFiles(report)))
        await this.store.write(item.id, `${result}/${name}`, body);
      const experience = describeExperience(report);
      return {
        summary: {
          counts: Object.fromEntries(
            triggers.map((trigger) => [
              trigger,
              report.tracks.filter((track) => track.trigger === trigger).length,
            ]),
          ),
          libraries: report.libraries,
          notes: report.notes,
          ...(experience.scene
            ? {
                scene: {
                  summary: experience.scene.summary,
                  replay: experience.scene.replay,
                  preview: experience.scene.preview,
                },
              }
            : {}),
        },
        experience,
      };
    } catch (error) {
      if (!this.entries.has(item.id)) return { summary: null };
      this.options.onError(error, item.id);
      if (!entry.dna) return { summary: null };
      const kept = item.motionSummary
        ? await Promise.all(
            motionNames(item.motionSummary).map((name) =>
              this.keepFile(entry, result, name),
            ),
          )
        : [];
      return {
        summary: kept.includes(true) ? item.motionSummary : null,
        ...(kept.includes(true) ? { experience: entry.dna.experience } : {}),
        problem: "The motion could not be read again.",
      };
    }
  }

  /**
   * Writes the item as it is when its turn comes. Without an order, a slower
   * earlier save could put a revoked share link back on disk.
   */
  private save(item: Stored) {
    return this.inOrder(async () => {
      if (this.entries.has(item.id)) await this.store.save(item);
    });
  }

  private inOrder(change: () => Promise<void>) {
    const pending = this.saves.then(change);
    this.saves = pending.catch(() => {});
    return pending;
  }
}
