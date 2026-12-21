import { brandKit, brandFile } from "./brand-kit.js";
import { randomBytes, randomUUID } from "node:crypto";
import {
  appendFile,
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { bookmarkSchema, maxSitePages, shareToken } from "@stylenome/contracts";
import type {
  DesignComparison,
  DesignShare,
  LibraryItem,
  mashupInput,
} from "@stylenome/contracts";
import {
  contentNotice,
  motionFileNames,
  motionFiles,
  renderPage,
  renderReport,
  triggers,
} from "@stylenome/core";
import type {
  captureMotion,
  MotionFile,
  scanSite,
  scrapeSite,
} from "@stylenome/core";
import {
  aspects,
  briefSchema,
  compareDna,
  mashup,
  principles,
  renderDna,
  siteDnaSchema,
} from "@stylenome/dna";
import type { Brief, SiteDna } from "@stylenome/dna";
import { DomainError } from "@stylenome/errors";

const storedSchema = z.object({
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
  /** When the result that the last rescan replaced was captured. */
  previousAt: z.string().nullable().default(null),
  /** Lets anyone who has the token read this design. Null once revoked. */
  share: z
    .object({ token: shareToken, createdAt: z.string() })
    .nullable()
    .default(null),
  motion: z.boolean().default(false),
  /** What the motion capture found. Null when it was skipped or failed. */
  motionSummary: z
    .object({
      counts: z.record(z.string(), z.number()),
      libraries: z.array(z.string()),
      notes: z.array(z.string()),
    })
    .nullable()
    .default(null),
});
type Stored = z.infer<typeof storedSchema>;
interface Entry {
  item: Stored;
  dna: SiteDna | null;
  /** The AI's reading of the design, when one was written. */
  brief: Brief | null;
  /** The step of a brief being written now. */
  briefing: string | null;
  briefFailure: string | null;
  progress: LibraryItem["progress"];
  abort?: AbortController;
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

/** Has an AI model write the in-depth brief of a design. */
export type WriteBrief = (input: {
  dna: SiteDna;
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
/** The result a rescan replaced, kept as the "before" of a comparison. */
const previousFolder = "previous";
const shotPattern = /^\d{1,2}-\d{3,4}\.jpg$/;
const activePerUser = 3;

/**
 * Saved site scans and mashups, one folder each. Scans run one at a time in
 * this process.
 */
export class Library {
  private readonly entries = new Map<string, Entry>();
  private tail: Promise<void> = Promise.resolve();
  private saves: Promise<void> = Promise.resolve();

  private constructor(
    private readonly options: {
      root: string;
      publicUrl: string;
      scan: Scan;
      scrape?: Scrape;
      motion?: Motion;
      /** Present only when an AI model is configured. */
      brief?: WriteBrief;
      onError: (error: unknown, id: string) => void;
    },
  ) {}

  static async open(options: Library["options"]) {
    const library = new Library(options);
    await mkdir(options.root, { recursive: true, mode: 0o700 });
    for (const folder of await readdir(options.root, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue;
      const read = async (name: string) =>
        JSON.parse(
          await readFile(join(options.root, folder.name, name), "utf8"),
        ) as unknown;
      try {
        const item = storedSchema.parse(await read("item.json"));
        const dna =
          item.status === "completed" || item.rescanning
            ? siteDnaSchema.parse(await read("dna.json"))
            : null;
        const brief = dna
          ? await read(briefFile)
              .then((value) => briefSchema.parse(value))
              .catch(() => null)
          : null;
        const entry: Entry = {
          item,
          dna,
          brief,
          briefing: null,
          briefFailure: null,
          progress: null,
        };
        library.entries.set(item.id, entry);
        if (item.status === "queued" || item.status === "scanning") {
          item.status = item.rescanning ? "completed" : "failed";
          item.failure = item.rescanning
            ? "Stylenome stopped before the rescan finished. The earlier result is kept."
            : "Stylenome stopped before this scan finished.";
          item.rescanning = false;
          await library.save(item);
        }
      } catch (error) {
        // One damaged folder must not hide the rest of the library.
        options.onError(error, folder.name);
      }
    }
    return library;
  }

  // Separate from the scan queue and shared artifacts. Serialize read-modify-write
  // operations in this local API process so concurrent saves cannot lose a URL.
  private bookmarkWrites: Promise<void> = Promise.resolve();
  private bookmarkPath(userId: string) {
    return join(
      this.options.root,
      "bookmarks-" + z.uuid().parse(userId) + ".json",
    );
  }

  async bookmarks(userId: string) {
    const file = this.bookmarkPath(userId);
    try {
      return bookmarkSchema
        .array()
        .parse(JSON.parse(await readFile(file, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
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
      const file = this.bookmarkPath(userId);
      const temp = file + "." + randomUUID() + ".tmp";
      try {
        await writeFile(temp, JSON.stringify(entries), { mode: 0o600 });
        await rename(temp, file);
      } finally {
        await rm(temp, { force: true });
      }
      return entry;
    });
    this.bookmarkWrites = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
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
      previousAt: entry.item.previousAt,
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
              files: entry.item.motionSummary
                ? motionFileNames.map((name) => ({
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

  /** Has the AI write the brief of a finished scan, now or again. */
  async writeBrief(userId: string, id: string) {
    const entry = this.owned(userId, id);
    if (!this.options.brief)
      throw new DomainError("AI_DISABLED", "No AI model is configured.", 503);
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
    this.requireCapacity(userId);
    const entry = await this.create(userId, {
      kind: "scan",
      name: new URL(url).hostname.replace(/^www\./, "").slice(0, 100),
      url,
      status: "queued",
      saved: false,
      content: fullText && Boolean(this.options.scrape),
      motion: motion && Boolean(this.options.motion),
      maxPages,
    });
    this.enqueue(entry);
    return this.summary(entry);
  }

  /**
   * Scans a website again with its earlier settings. The design keeps its id,
   * name and links, and its earlier result stays until the new one is ready.
   */
  async rescan(userId: string, id: string) {
    const entry = this.owned(userId, id);
    const { item } = entry;
    if (item.kind !== "scan")
      throw new DomainError("NOT_A_SCAN", "A mashup has no website.", 409);
    if (item.status === "queued" || item.status === "scanning")
      throw new DomainError("SCAN_RUNNING", "This scan is still running.", 409);
    this.requireCapacity(userId);
    // Changed before the first await, so that a second request is refused.
    item.status = "queued";
    item.failure = null;
    item.rescanning = entry.dna !== null;
    await this.save(item);
    this.enqueue(entry);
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
      (file) => readFile(join(this.options.root, id, file)).catch(() => null),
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
    const entry = await this.create(userId, {
      kind: "mashup",
      name: input.name,
      url: null,
      status: "completed",
      saved: true,
      content: false,
      motion: false,
      maxPages: 1,
    });
    entry.dna = dna;
    await this.write(entry.item.id, "dna.json", JSON.stringify(dna));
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
    await this.inOrder(() => this.discard(entry.item.id));
  }

  /** Checks that an account owns a design before any of its files are read. */
  requireOwner(userId: string, id: string) {
    return this.owned(userId, id).item.id;
  }

  /** The design a share link opens. A revoked link looks like a missing one. */
  shared(token: string) {
    for (const { item, dna } of this.entries.values())
      if (dna && item.share?.token === token) return item.id;
    throw new DomainError("NOT_FOUND", "Design not found.", 404);
  }

  /** Returns the active share link, or creates one. */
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

  /** Compares a scan with another one, or with the result it replaced. */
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
    const before =
      earlier === "previous"
        ? { item: after.item, dna: await this.previous(id) }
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
        earlier === "previous"
          ? `${this.base(id)}/previous/shots/${file}?v=${Date.parse(before.dna.capturedAt)}`
          : this.shot(before.item, file),
      ),
      after: side(after, (file) => this.shot(after.item, file)),
      ...compareDna(before.dna, after.dna),
    };
  }

  private async previous(id: string) {
    const file = join(this.options.root, id, previousFolder, "dna.json");
    const text = await readFile(file, "utf8").catch(() => {
      throw new DomainError(
        "NOT_FOUND",
        "This scan has no earlier result.",
        404,
      );
    });
    return siteDnaSchema.parse(JSON.parse(text));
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

  /** What the MCP server of a share link reads. */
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
            motion: async (file: MotionFile) =>
              (await this.motionFile(id, file)).toString("utf8"),
          }
        : {}),
    };
  }

  /** Every page of text from the site. */
  async content(id: string) {
    const entry = this.entries.get(id);
    const missing = () =>
      new DomainError("NOT_FOUND", "Website text not found.", 404);
    if (!entry?.item.content || !entry.dna) throw missing();
    return readFile(join(this.options.root, entry.item.id, contentFile)).catch(
      () => {
        throw missing();
      },
    );
  }

  async screenshot(id: string, file: string, previous = false) {
    const entry = this.entries.get(id);
    if (!entry || !shotPattern.test(file))
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    const dna = previous ? await this.previous(id) : entry.dna;
    if (!dna?.screenshots.some((shot) => shot.file === file))
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    const folder = join(
      this.options.root,
      entry.item.id,
      previous ? previousFolder : "",
    );
    return readFile(join(folder, file)).catch(() => {
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    });
  }

  /** A file of the rebuilt motion. */
  async motionFile(id: string, file: MotionFile) {
    const entry = this.entries.get(id);
    const missing = () =>
      new DomainError("NOT_FOUND", "Motion file not found.", 404);
    if (!entry?.item.motionSummary || !entry.dna) throw missing();
    return readFile(join(this.options.root, entry.item.id, file)).catch(() => {
      throw missing();
    });
  }

  /** Resolves when queued scans and the briefs they start have finished. */
  async idle() {
    let seen: Promise<void>;
    do {
      seen = this.tail;
      await seen;
    } while (seen !== this.tail);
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

  private requireCapacity(userId: string) {
    const active = [...this.entries.values()].filter(
      ({ item }) =>
        item.userId === userId &&
        (item.status === "queued" || item.status === "scanning"),
    );
    if (active.length >= activePerUser)
      throw new DomainError(
        "SCAN_LIMIT",
        "Wait for one of your running scans to finish.",
        429,
      );
  }

  private enqueue(entry: Entry) {
    const abort = new AbortController();
    entry.abort = abort;
    this.tail = this.tail.then(() => this.run(entry, abort.signal));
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

  private summary({ item, dna, progress }: Entry): LibraryItem {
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
      palette:
        dna?.color.colors.filter((c) => c.role !== "other").map((c) => c.hex) ??
        [],
      font: dna?.typography.families[0]?.name ?? null,
      link: dna ? `${this.base(item.id)}/DESIGN.md` : null,
      share: dna ? this.shareOf(item) : null,
      thumbnail: shot ? this.shot(item, shot.file) : null,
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
  ) {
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
        share: null,
        motionSummary: null,
        createdAt: new Date().toISOString(),
      },
      dna: null,
      progress: null,
    };
    this.entries.set(entry.item.id, entry);
    await this.save(entry.item);
    return entry;
  }

  private async run(entry: Entry, signal: AbortSignal) {
    const { item } = entry;
    const live = () => this.entries.has(item.id);
    if (!live()) return;
    try {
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
      const replaced = item.rescanning ? entry.dna : null;
      if (replaced) await this.stagePrevious(item.id, replaced);
      for (const { file, bytes } of brandFiles)
        if (brandFile.test(file)) await this.write(item.id, file, bytes);
      for (const { file, bytes } of shots)
        if (shotPattern.test(file)) await this.write(item.id, file, bytes);
      await this.write(item.id, "dna.json", JSON.stringify(dna));
      entry.progress = {
        ...entry.progress,
        scanned: dna.coverage.scanned,
        discovered: dna.coverage.discovered,
        total: item.maxPages,
        step: "Saving the design",
      };
      if (item.content) await this.saveContent(entry, signal);
      if (item.motion) await this.saveMotion(entry, signal);
      if (!live()) return await this.discard(item.id);
      if (item.rescanning) {
        item.rescannedAt = new Date().toISOString();
        await this.removeStaleShots(
          item.id,
          [...shots, ...brandFiles].map(({ file }) => file),
        );
      }
      if (replaced) {
        await this.keepPrevious(item.id);
        item.previousAt = replaced.capturedAt;
      }
      entry.dna = dna;
      item.status = "completed";
    } catch (error) {
      if (!live()) return;
      this.options.onError(error, item.id);
      const reason =
        error instanceof DomainError
          ? error.message
          : "The scan failed. The API log has the details.";
      item.status = item.rescanning ? "completed" : "failed";
      await rm(this.staged(item.id), { recursive: true, force: true }).catch(
        () => {},
      );
      item.failure = item.rescanning
        ? `${reason} The earlier result is kept.`
        : reason;
    }
    const finished = item.status === "completed" && !item.failure;
    item.rescanning = false;
    entry.progress = null;
    // Deleted while files were being written: clean up what was left behind.
    if (live()) await this.save(item).catch(() => {});
    else await this.discard(item.id);
    // The design is usable now; the brief arrives when the model is done.
    if (live() && finished && this.options.brief) this.enqueueBrief(entry);
  }

  private enqueueBrief(entry: Entry) {
    entry.briefing = "Waiting for the model";
    entry.briefFailure = null;
    const abort = new AbortController();
    entry.abort = abort;
    this.tail = this.tail.then(() => this.runBrief(entry, abort.signal));
  }

  /** The earlier brief is kept when a new one cannot be written. */
  private async runBrief(entry: Entry, signal: AbortSignal) {
    const { item, dna } = entry;
    const live = () => this.entries.get(item.id) === entry;
    try {
      if (!dna || !live()) return;
      const folder = join(this.options.root, item.id);
      const shots = (
        await Promise.all(
          dna.screenshots.map(async ({ file, path, width }) =>
            shotPattern.test(file)
              ? readFile(join(folder, file)).then(
                  (bytes) => ({ path, width, bytes }),
                  () => null,
                )
              : null,
          ),
        )
      ).filter((shot) => shot !== null);
      const text = item.content
        ? (await readFile(join(folder, contentFile)).catch(() => null))
            ?.toString("utf8")
            .slice(0, 20_000)
        : undefined;
      const brief = await this.options.brief!({
        dna,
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
      await this.write(item.id, briefFile, JSON.stringify(brief));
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

  private discard(id: string) {
    return rm(join(this.options.root, id), { recursive: true, force: true });
  }

  private staged(id: string) {
    return join(this.options.root, id, `${previousFolder}.new`);
  }

  /** Copies the current result aside before a rescan writes over its files. */
  private async stagePrevious(id: string, dna: SiteDna) {
    const folder = this.staged(id);
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(join(folder, "dna.json"), JSON.stringify(dna), {
      mode: 0o600,
    });
    for (const { file } of dna.screenshots)
      if (shotPattern.test(file))
        await copyFile(
          join(this.options.root, id, file),
          join(folder, file),
        ).catch((error: NodeJS.ErrnoException) => {
          // A comparison is still useful without one of its images.
          if (error.code !== "ENOENT") throw error;
        });
  }

  /** Only a rescan that worked replaces the earlier "before". */
  private async keepPrevious(id: string) {
    const folder = join(this.options.root, id, previousFolder);
    await rm(folder, { recursive: true, force: true });
    await rename(this.staged(id), folder);
  }

  private async removeStaleShots(id: string, current: string[]) {
    const folder = join(this.options.root, id);
    for (const file of await readdir(folder))
      if (
        (shotPattern.test(file) || brandFile.test(file)) &&
        !current.includes(file)
      )
        await rm(join(folder, file), { force: true });
  }

  /**
   * A crawl that stops early still leaves what it read, and says so. A rescan
   * keeps the earlier, complete text instead.
   */
  private async saveContent(entry: Entry, signal: AbortSignal) {
    const { item } = entry;
    const target = join(this.options.root, item.id, contentFile);
    const file = `${target}.new`;
    await writeFile(file, `# ${item.url}\n\n${contentNotice}\n\n`, {
      mode: 0o600,
    });
    try {
      const report = await this.options.scrape!({
        url: item.url!,
        signal,
        ...(item.maxPages === maxSitePages
          ? { maxPages: maxSitePages, timeoutMs: 4 * 60 * 60_000 }
          : {}),
        onPage: (page) => appendFile(file, `${renderPage(page)}\n`),
        progress: ({ url, read }) => {
          entry.progress = {
            ...entry.progress!,
            phase: "text",
            step: `Saving text from ${new URL(url).pathname} (${read} saved)`,
          };
        },
      });
      await appendFile(file, renderReport(report));
    } catch (error) {
      if (!this.entries.has(item.id)) return;
      this.options.onError(error, item.id);
      if (item.rescanning) {
        item.failure = "The website text could not be read again.";
        return rm(file, { force: true });
      }
      await appendFile(
        file,
        "## Incomplete\n\nReading the website stopped early. Pages may be missing.\n",
      );
    }
    if (this.entries.has(item.id)) await rename(file, target);
  }

  /**
   * The design is worth keeping when its motion cannot be read. A failed rescan
   * of the motion keeps the earlier files.
   */
  private async saveMotion(entry: Entry, signal: AbortSignal) {
    const { item } = entry;
    try {
      const report = await this.options.motion!({
        url: item.url!,
        signal,
        progress: (step) => {
          entry.progress = { ...entry.progress!, phase: "motion", step };
        },
      });
      if (!this.entries.has(item.id)) return;
      for (const [name, body] of Object.entries(motionFiles(report)))
        await this.write(item.id, name, body);
      item.motionSummary = {
        counts: Object.fromEntries(
          triggers.map((trigger) => [
            trigger,
            report.tracks.filter((track) => track.trigger === trigger).length,
          ]),
        ),
        libraries: report.libraries,
        notes: report.notes,
      };
    } catch (error) {
      if (!this.entries.has(item.id)) return;
      this.options.onError(error, item.id);
      if (item.rescanning) item.failure = "The motion could not be read again.";
    }
  }

  /**
   * Writes the item as it is when its turn comes. Without an order, a slower
   * earlier save could put a revoked share link back on disk.
   */
  private save(item: Stored) {
    return this.inOrder(async () => {
      if (this.entries.has(item.id))
        await this.write(item.id, "item.json", JSON.stringify(item));
    });
  }

  private inOrder(change: () => Promise<void>) {
    const pending = this.saves.then(change);
    this.saves = pending.catch(() => {});
    return pending;
  }

  private async write(id: string, name: string, data: string | Buffer) {
    const folder = join(this.options.root, id);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const temporary = join(folder, `.${randomUUID()}.tmp`);
    await writeFile(temporary, data, { mode: 0o600 });
    await rename(temporary, join(folder, name));
  }
}
