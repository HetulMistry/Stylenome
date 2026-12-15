import { randomUUID } from "node:crypto";
import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { LibraryItem, mashupInput } from "@stylenome/contracts";
import { contentNotice, renderPage, renderReport } from "@stylenome/core";
import type { scanSite, scrapeSite } from "@stylenome/core";
import {
  aspects,
  mashup,
  principles,
  renderDna,
  siteDnaSchema,
} from "@stylenome/dna";
import type { SiteDna } from "@stylenome/dna";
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
});
type Stored = z.infer<typeof storedSchema>;
interface Entry {
  item: Stored;
  dna: SiteDna | null;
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
    "url" | "signal" | "onPage" | "progress"
  >,
) => ReturnType<typeof scrapeSite>;

const contentFile = "content.md";
const shotPattern = /^\d{1,2}-\d{3,4}\.jpg$/;
const activePerUser = 3;

/**
 * Saved site scans and mashups, one folder each. Scans run one at a time in
 * this process.
 */
export class Library {
  private readonly entries = new Map<string, Entry>();
  private tail: Promise<void> = Promise.resolve();

  private constructor(
    private readonly options: {
      root: string;
      publicUrl: string;
      scan: Scan;
      scrape?: Scrape;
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
          item.status === "completed"
            ? siteDnaSchema.parse(await read("dna.json"))
            : null;
        const entry: Entry = { item, dna, progress: null };
        library.entries.set(item.id, entry);
        if (item.status === "queued" || item.status === "scanning") {
          item.status = "failed";
          item.failure = "Stylenome stopped before this scan finished.";
          await library.save(item);
        }
      } catch (error) {
        // One damaged folder must not hide the rest of the library.
        options.onError(error, folder.name);
      }
    }
    return library;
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
      content:
        entry.item.content && entry.item.status === "completed"
          ? `${this.base(id)}/CONTENT.md`
          : null,
      markdown: dna && this.markdown(id),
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
          url: `${this.base(id)}/shots/${file}`,
          path,
          width,
        })) ?? [],
      coverage: dna?.coverage ?? null,
      provenance: dna?.provenance ?? null,
    };
  }

  async createScan(
    userId: string,
    url: string,
    maxPages: number,
    fullText = false,
  ) {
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
    const entry = await this.create(userId, {
      kind: "scan",
      name: new URL(url).hostname.replace(/^www\./, "").slice(0, 100),
      url,
      status: "queued",
      saved: false,
      content: fullText && Boolean(this.options.scrape),
    });
    const abort = new AbortController();
    entry.abort = abort;
    this.tail = this.tail.then(() => this.run(entry, maxPages, abort.signal));
    return this.summary(entry);
  }

  async createMashup(userId: string, input: z.infer<typeof mashupInput>) {
    const sources = Object.fromEntries(
      aspects.map((aspect) => {
        const { item, dna } = this.owned(userId, input.sources[aspect]);
        if (!dna)
          throw new DomainError(
            "NOT_READY",
            "A chosen source has no finished design yet.",
            409,
          );
        return [aspect, { name: item.name, dna }];
      }),
    ) as Parameters<typeof mashup>[0]["sources"];
    const dna = mashup({
      name:
        input.name.replace(/[^\p{L}\p{N} .,'&()-]/gu, "").trim() || "Mashup",
      sources,
      accent: input.accent,
      hueShift: input.hueShift,
    });
    const entry = await this.create(userId, {
      kind: "mashup",
      name: input.name,
      url: null,
      status: "completed",
      saved: true,
      content: false,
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
    await rm(join(this.options.root, entry.item.id), {
      recursive: true,
      force: true,
    });
  }

  /** The design file behind a share link. The random id is the permission. */
  markdown(id: string) {
    const dna = this.entries.get(id)?.dna;
    if (!dna) throw new DomainError("NOT_FOUND", "Design not found.", 404);
    return renderDna(dna, { screenshotBase: `${this.base(id)}/shots` });
  }

  /** Every page of text from the site, behind the same kind of share link. */
  async content(id: string) {
    const entry = this.entries.get(id);
    const missing = () =>
      new DomainError("NOT_FOUND", "Website text not found.", 404);
    if (!entry?.item.content || entry.item.status !== "completed")
      throw missing();
    return readFile(join(this.options.root, entry.item.id, contentFile)).catch(
      () => {
        throw missing();
      },
    );
  }

  async screenshot(id: string, file: string) {
    const entry = this.entries.get(id);
    if (!entry || !shotPattern.test(file))
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    return readFile(join(this.options.root, entry.item.id, file)).catch(() => {
      throw new DomainError("NOT_FOUND", "Screenshot not found.", 404);
    });
  }

  /** Resolves when queued scans have finished. */
  idle() {
    return this.tail;
  }

  private base(id: string) {
    return `${this.options.publicUrl.replace(/\/$/, "")}/api/v1/dna/${id}`;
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
      thumbnail: shot ? `${this.base(item.id)}/shots/${shot.file}` : null,
    };
  }

  private async create(
    userId: string,
    item: Pick<
      Stored,
      "kind" | "name" | "url" | "status" | "saved" | "content"
    >,
  ) {
    const entry: Entry = {
      item: {
        ...item,
        id: randomUUID(),
        userId,
        failure: null,
        createdAt: new Date().toISOString(),
      },
      dna: null,
      progress: null,
    };
    this.entries.set(entry.item.id, entry);
    await this.save(entry.item);
    return entry;
  }

  private async run(entry: Entry, maxPages: number, signal: AbortSignal) {
    const { item } = entry;
    const live = () => this.entries.has(item.id);
    if (!live()) return;
    try {
      item.status = "scanning";
      await this.save(item);
      const { dna, shots } = await this.options.scan({
        url: item.url!,
        maxPages,
        signal,
        progress: (progress) => {
          entry.progress = progress;
        },
      });
      if (!live()) return;
      for (const { file, bytes } of shots)
        if (shotPattern.test(file)) await this.write(item.id, file, bytes);
      await this.write(item.id, "dna.json", JSON.stringify(dna));
      if (item.content) await this.saveContent(entry, signal);
      if (!live()) return await this.discard(item.id);
      entry.dna = dna;
      item.status = "completed";
    } catch (error) {
      if (!live()) return;
      this.options.onError(error, item.id);
      item.status = "failed";
      item.failure =
        error instanceof DomainError
          ? error.message
          : "The scan failed. The API log has the details.";
    }
    entry.progress = null;
    // Deleted while files were being written: clean up what was left behind.
    if (live()) await this.save(item).catch(() => {});
    else await this.discard(item.id);
  }

  private discard(id: string) {
    return rm(join(this.options.root, id), { recursive: true, force: true });
  }

  /** A crawl that stops early still leaves what it read, and says so. */
  private async saveContent(entry: Entry, signal: AbortSignal) {
    const { item } = entry;
    const file = join(this.options.root, item.id, contentFile);
    await writeFile(file, `# ${item.url}\n\n${contentNotice}\n\n`, {
      mode: 0o600,
    });
    try {
      const report = await this.options.scrape!({
        url: item.url!,
        signal,
        onPage: (page) => appendFile(file, `${renderPage(page)}\n`),
        progress: ({ url, read }) => {
          entry.progress = {
            step: `Saving text from ${new URL(url).pathname}`,
            scanned: read,
            total: 500,
          };
        },
      });
      await appendFile(file, renderReport(report));
    } catch (error) {
      if (!this.entries.has(item.id)) return;
      this.options.onError(error, item.id);
      await appendFile(
        file,
        "## Incomplete\n\nReading the website stopped early. Pages may be missing.\n",
      );
    }
  }

  private save(item: Stored) {
    return this.write(item.id, "item.json", JSON.stringify(item));
  }

  private async write(id: string, name: string, data: string | Buffer) {
    const folder = join(this.options.root, id);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const temporary = join(folder, `.${randomUUID()}.tmp`);
    await writeFile(temporary, data, { mode: 0o600 });
    await rename(temporary, join(folder, name));
  }
}
