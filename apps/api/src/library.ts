import { brandKit, brandFile } from "./brand-kit.js";
import { randomBytes, randomUUID } from "node:crypto";
import {
  appendFile,
  copyFile,
  mkdir,
  readdir,
  readFile,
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
import { writeFileAtomic } from "@stylenome/storage";

/** Older scans keep their files next to item.json, and in `previous`. */
const resultFolder = z
  .string()
  .regex(/^(\.|previous|results\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/);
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
  /** The folder with the files of the current result. */
  result: resultFolder.default("."),
  /** The one that the last rescan replaced, the "before" of a comparison. */
  previous: resultFolder.default("previous"),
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
  brief: Brief | null;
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

/**
 * Saved site scans and mashups, one folder each. Every scan writes its files to
 * a new folder in `results`, and saving item.json is what makes them current. A
 * crash at any moment leaves the earlier result or the new one, both complete.
 * Scans run one at a time in this process.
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
      brief?: WriteBrief;
      onError: (error: unknown, id: string) => void;
    },
  ) {}

  static async open(options: Library["options"]) {
    const library = new Library(options);
    await mkdir(options.root, { recursive: true, mode: 0o700 });
    for (const folder of await readdir(options.root, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue;
      const at = (...names: string[]) =>
        join(options.root, folder.name, ...names);
      const read = async (...names: string[]) =>
        JSON.parse(await readFile(at(...names), "utf8")) as unknown;
      try {
        const item = storedSchema.parse(await read("item.json"));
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
        options.onError(error, folder.name);
      }
    }
    return library;
  }

  // Serialize bookmark updates so concurrent saves cannot lose a URL.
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
      await writeFileAtomic(file, JSON.stringify(entries));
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
      (file) => readFile(this.file(id, file)).catch(() => null),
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
    await this.inOrder(() => this.discard(entry.item.id));
  }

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
    try {
      if (!this.entries.get(id)?.item.previousAt) throw new Error("None");
      const text = await readFile(this.file(id, "dna.json", true), "utf8");
      return siteDnaSchema.parse(JSON.parse(text));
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

  async content(id: string) {
    const entry = this.entries.get(id);
    const missing = () =>
      new DomainError("NOT_FOUND", "Website text not found.", 404);
    if (!entry?.item.content || !entry.dna) throw missing();
    return readFile(this.file(id, contentFile)).catch(() => {
      throw missing();
    });
  }

  async screenshot(id: string, file: string, previous = false) {
    const entry = this.entries.get(id);
    if (!entry || !shotPattern.test(file))
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    const dna = previous ? await this.previous(id) : entry.dna;
    if (
      !dna?.screenshots.some(
        (shot) => shot.file === file || shot.tiles?.includes(file),
      )
    )
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    return readFile(this.file(id, file, previous)).catch(() => {
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    });
  }

  async motionFile(id: string, file: MotionFile) {
    const entry = this.entries.get(id);
    const missing = () =>
      new DomainError("NOT_FOUND", "Motion file not found.", 404);
    if (!entry?.item.motionSummary || !entry.dna) throw missing();
    return readFile(this.file(id, file)).catch(() => {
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
        share: null,
        motionSummary: null,
        createdAt: new Date().toISOString(),
      },
      dna,
      progress: null,
    };
    const { id, result } = entry.item;
    try {
      if (dna) {
        await this.makeFolder(id, result);
        await writeFileAtomic(
          this.at(id, result, "dna.json"),
          JSON.stringify(dna),
        );
      }
      this.entries.set(id, entry);
      await this.save(entry.item);
    } catch (error) {
      this.entries.delete(id);
      await this.discard(id).catch(() => {});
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
      const folder = await this.makeFolder(item.id, result);
      for (const { file, bytes } of [...brandFiles, ...shots])
        if (brandFile.test(file) || shotPattern.test(file))
          await writeFileAtomic(join(folder, file), bytes);
      await writeFileAtomic(join(folder, "dna.json"), JSON.stringify(dna));
      // The earlier brief stays until a new one is written.
      if (entry.brief)
        await writeFileAtomic(
          join(folder, briefFile),
          JSON.stringify(entry.brief),
        );
      const problems = [
        item.content && (await this.saveContent(entry, folder, signal)),
      ].filter((problem) => typeof problem === "string");
      const motion = item.motion
        ? await this.saveMotion(entry, folder, signal)
        : { summary: null };
      if (motion.problem) problems.push(motion.problem);
      if (!live()) return await this.discard(item.id);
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
            }
          : {}),
      });
    } catch (error) {
      if (!live()) return await this.discard(item.id);
      this.options.onError(error, item.id);
      const reason =
        error instanceof DomainError
          ? error.message
          : "The scan failed. The API log has the details.";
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
    if (!live()) return await this.discard(item.id);
    await this.clean(item);
    // The design is usable now; the brief arrives when the model is done.
    if (item.result === result && !item.failure && this.options.brief)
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
        ? (await readFile(this.file(item.id, contentFile)).catch(() => null))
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
      await writeFileAtomic(
        this.file(item.id, briefFile),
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

  private at(id: string, ...names: string[]) {
    return join(this.options.root, id, ...names);
  }

  /** A file of the current result, or of the one before it. */
  private file(id: string, name: string, previous = false) {
    const { item } = this.entries.get(id)!;
    return this.at(id, previous ? item.previous : item.result, name);
  }

  private async makeFolder(id: string, result: string) {
    const folder = this.at(id, result);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    return folder;
  }

  private discard(id: string) {
    return this.erase(this.at(id));
  }

  private erase(path: string) {
    // On Windows a file that is being read cannot be deleted at that moment.
    return rm(path, { recursive: true, force: true, maxRetries: 4 });
  }

  /** Deletes the files of results that nothing points to any more. */
  private async clean(item: Stored) {
    const kept = new Set([
      item.result,
      ...(item.previousAt ? [item.previous] : []),
    ]);
    const names = (folder: string) => readdir(folder).catch(() => []);
    const unused = [
      ...(await names(this.at(item.id)))
        .filter((name) => !["item.json", "results"].includes(name))
        // The files of an older scan are next to item.json.
        .filter((name) =>
          name === "previous" || name.startsWith("previous.")
            ? !kept.has(name)
            : !kept.has("."),
        ),
      ...(await names(this.at(item.id, "results")))
        .map((name) => `results/${name}`)
        .filter((name) => !kept.has(name)),
    ];
    for (const name of unused)
      await this.erase(this.at(item.id, name)).catch((error: unknown) =>
        this.options.onError(error, item.id),
      );
  }

  /**
   * A crawl that stops early still leaves what it read, and says so. A rescan
   * keeps the earlier, complete text instead. Returns what went wrong.
   */
  private async saveContent(entry: Entry, folder: string, signal: AbortSignal) {
    const { item } = entry;
    const file = join(folder, contentFile);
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
      if (entry.dna && (await this.keepFile(entry, folder, contentFile)))
        return "The website text could not be read again.";
      await appendFile(
        file,
        "## Incomplete\n\nReading the website stopped early. Pages may be missing.\n",
      );
    }
  }

  /** Carries a file over from the current result to a new one. */
  private keepFile({ item }: Entry, folder: string, name: string) {
    return copyFile(this.file(item.id, name), join(folder, name)).then(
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
    folder: string,
    signal: AbortSignal,
  ): Promise<{ summary: Stored["motionSummary"]; problem?: string }> {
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
        await writeFileAtomic(join(folder, name), body);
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
        },
      };
    } catch (error) {
      if (!this.entries.has(item.id)) return { summary: null };
      this.options.onError(error, item.id);
      if (!entry.dna) return { summary: null };
      const kept = item.motionSummary
        ? await Promise.all(
            motionFileNames.map((name) => this.keepFile(entry, folder, name)),
          )
        : [];
      return {
        summary: kept.includes(true) ? item.motionSummary : null,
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
      if (this.entries.has(item.id)) {
        await this.makeFolder(item.id, ".");
        await writeFileAtomic(
          this.at(item.id, "item.json"),
          JSON.stringify(item),
        );
      }
    });
  }

  private inOrder(change: () => Promise<void>) {
    const pending = this.saves.then(change);
    this.saves = pending.catch(() => {});
    return pending;
  }
}
