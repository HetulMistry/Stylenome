import { maxSitePages, type SiteProgress } from "@stylenome/contracts";
import { watchContent, withPublicSite } from "@stylenome/browser";
import {
  allowedByRobots,
  analyzeSite,
  choosePages,
  commonPaths,
  readCss,
  contentPage,
  pagePath,
} from "@stylenome/dna";
import type { PageCapture, PageSample, SiteDna } from "@stylenome/dna";
import { DomainError } from "@stylenome/errors";
import { normalizeUrl } from "@stylenome/security";
import type { resolvePublicDestination } from "@stylenome/security";
import { BrandCapture } from "./brand.js";
import { auditFocus } from "./focus.js";
import { internStrings } from "./intern.js";
import { readInOrder } from "./lanes.js";
import { readThemes } from "./themes.js";
import { capturePage, discover, pageLinks, visit } from "./visit.js";
import type { Page } from "./visit.js";

export { maxSitePages };
const desktop = { width: 1440, height: 900 };
const narrowViewports = [
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];
// Pages read at every width. The rest are read at desktop width only.
const responsivePages = 4;
/** Pages read at once after the detailed ones, as many as the text crawl opens. */
export const sitePagesAtOnce = 3;
const elementLimit = 1500;
const cssLimit = 3_000_000;

export type { SiteProgress };
export interface SiteScanOptions {
  url: string;
  maxPages?: number;
  /** Pages open at the same time. The result does not depend on it. */
  pagesAtOnce?: number;
  progress?: (progress: SiteProgress) => void;
  signal?: AbortSignal;
  resolve?: typeof resolvePublicDestination;
}

interface Sheet {
  url: string;
  text?: string;
}
interface Lane {
  page: Page;
  crashed: boolean;
  /** Stylesheets the current page asked for, in that order. */
  sheets: Sheet[];
  loading: Promise<void>[];
}
interface Reading {
  path: string;
  captures: PageCapture[];
  sheets: Sheet[];
}

/** Waits for all of them, but no longer than `ms`. */
async function settled(work: Promise<void>[], ms: number) {
  if (!work.length) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((done) => {
    timer = setTimeout(done, ms);
  });
  await Promise.race([Promise.all(work), late]);
  clearTimeout(timer);
}

// AI models shrink a tall picture until its text is lost, and refuse one over
// 8,000 pixels. They get the page in parts of this height instead.
const tileHeight = 2_000;

/** The whole page in one picture, then the parts of a tall one. */
async function takeShots(page: Page, name: string) {
  const { width, height } = page.viewportSize()!;
  const full = await page.evaluate(() => document.documentElement.scrollHeight);
  const total = Math.max(height, Math.min(full, 12_000));
  const take = (y: number, height: number) =>
    page.screenshot({
      type: "jpeg",
      quality: 70,
      fullPage: true,
      clip: { x: 0, y, width, height },
      timeout: 10_000,
    });
  // A busy browser can return a tall picture before its scrolling blocks are
  // painted, so take it again until two agree. A moving page never does.
  let whole = await take(0, total);
  for (let retry = 0; retry < 3; retry++) {
    const again = await take(0, total).catch(() => whole);
    const painted = again.equals(whole);
    whole = again;
    if (painted) break;
  }
  const files = [{ file: `${name}.jpg`, bytes: whole }];
  if (total > tileHeight)
    for (let y = 0; y < total; y += tileHeight) {
      const bytes = await take(y, Math.min(tileHeight, total - y)).catch(
        () => null,
      );
      // Parts are numbered from the top, so none may be missing in between.
      if (!bytes) break;
      files.push({ file: `${name}-p${files.length}.jpg`, bytes });
    }
  return files;
}

/** Average colors of a grid of blocks, to find what changed between scans. */
async function readBlocks(blank: Page, bytes: Buffer, width: number) {
  const columns = width >= 768 ? 32 : 16;
  const colors = await blank.evaluate(
    async ({ data, columns }) => {
      const binary = atob(data);
      const picture = await createImageBitmap(
        new Blob([Uint8Array.from(binary, (c) => c.charCodeAt(0))]),
      );
      const rows = Math.ceil((picture.height * columns) / picture.width);
      const source = new OffscreenCanvas(
        picture.width,
        picture.height,
      ).getContext("2d", { willReadFrequently: true })!;
      source.drawImage(picture, 0, 0);
      const size = picture.width / columns;
      let colors = "";
      for (let row = 0; row < rows; row++) {
        const top = Math.floor(row * size);
        const height = Math.min(Math.ceil(size), picture.height - top);
        for (let column = 0; column < columns; column++) {
          const { data } = source.getImageData(
            Math.floor(column * size),
            top,
            Math.ceil(size),
            Math.max(1, height),
          );
          const sum = [0, 0, 0];
          for (let i = 0; i < data.length; i += 4)
            for (let c = 0; c < 3; c++) sum[c]! += data[i + c]!;
          for (const value of sum)
            colors += Math.round(value / (data.length / 4))
              .toString(16)
              .padStart(2, "0");
        }
      }
      return colors;
    },
    { data: bytes.toString("base64"), columns },
  );
  return { columns, colors };
}

/**
 * Reads a public website and returns its design DNA. Pages come from the
 * sitemap, the site's own links and a few conventional paths, within the rules
 * of robots.txt.
 */
export async function scanSite({
  url,
  maxPages = maxSitePages,
  pagesAtOnce = sitePagesAtOnce,
  progress = () => {},
  signal,
  resolve,
}: SiteScanOptions): Promise<{
  dna: SiteDna;
  brandFiles?: BrandCapture["files"];
  shots: { file: string; bytes: Buffer }[];
}> {
  const requested = normalizeUrl(url);
  const limit = Math.min(Math.max(1, maxPages), maxSitePages);
  // Leave time for the last navigation and analysis before the hard stop.
  const fullSite = limit === maxSitePages;
  const duration = (fullSite ? 240 : 15) * 60_000;
  const stopReading = Date.now() + duration - 60_000;
  const deadline = AbortSignal.timeout(duration);
  const cancellation = signal ? AbortSignal.any([deadline, signal]) : deadline;

  return withPublicSite(
    async (context, budgetSpent) => {
      await watchContent(context);
      const sheets = new Map<string, string>();
      let cssLength = 0;
      const keepSheets = (found: Sheet[]) => {
        for (const { url, text } of found) {
          if (text === undefined || sheets.has(url) || cssLength > cssLimit)
            continue;
          sheets.set(url, text);
          cssLength += text.length;
        }
      };
      /** Opens a lane, or gives one whose page crashed a new page. */
      const openLane = async (crashed?: Lane): Promise<Lane> => {
        const page = await context.newPage();
        const lane = crashed ?? {
          page,
          crashed: false,
          sheets: [],
          loading: [],
        };
        Object.assign(lane, { page, crashed: false });
        page.on("crash", () => {
          lane.crashed = true;
        });
        page.on("response", (response) => {
          const url = response.url();
          if (
            response.request().resourceType() !== "stylesheet" ||
            sheets.has(url) ||
            cssLength > cssLimit
          )
            return;
          const sheet: Sheet = { url };
          lane.sheets.push(sheet);
          lane.loading.push(
            response.text().then(
              (text) => {
                sheet.text = text;
              },
              () => {},
            ),
          );
        });
        return lane;
      };
      const lanes = [await openLane()];
      const { page } = lanes[0]!;
      // Pictures are measured here, out of reach of the site's own scripts.
      const blank = await context.newPage();
      const intern = internStrings();
      let inlineLength = 0;

      progress({ step: "Opening the website", scanned: 0, total: limit });
      const { status } = await visit(
        page,
        requested.href,
        20_000,
        cancellation,
      );
      if (status < 200 || status >= 300)
        throw new DomainError(
          "PAGE_REFUSED",
          `The website answered with status ${status || "unknown"}, so there was nothing to scan.`,
        );
      // Follow the site's own redirect, for example from the bare domain to www.
      const origin = new URL(page.url());
      const start = contentPage(origin.href, origin) ?? origin;
      const homeLinks = await pageLinks(page);

      progress({ step: "Finding pages", scanned: 0, total: limit });
      const { robots, listed, unreadableRobots } = await discover(
        context,
        origin,
        cancellation,
        200,
      );

      let blocked = 0;
      const known = new Set([pagePath(start)]);
      const accept = (hrefs: string[]) =>
        hrefs.flatMap((href) => {
          const found = contentPage(href, origin);
          if (!found || known.has(pagePath(found))) return [];
          known.add(pagePath(found));
          if (allowedByRobots(found, robots)) return [found];
          blocked++;
          return [];
        });
      const fromSitemap = accept(listed);
      const fromLinks = accept(homeLinks);
      const queue = choosePages(
        start,
        [...fromSitemap, ...fromLinks],
        limit * 3 + 1,
      ).slice(1);
      const guesses = [...commonPaths];

      const samples: PageSample[] = [];
      const shots: { file: string; bytes: Buffer }[] = [];
      const screenshots: SiteDna["screenshots"] = [];
      const brand = new BrandCapture();
      const visited = new Set<string>();
      let dark: PageCapture | null = null;
      const themes: NonNullable<SiteDna["themes"]> = { version: 1, pages: [] };
      let failed = 0;
      const extra: URL[] = [];
      const report = (step: string, analysis = false) =>
        progress({
          step,
          scanned: samples.length,
          total: analysis ? samples.length : limit,
          discovered: Math.max(samples.length, known.size - blocked),
          failed,
          recent: samples
            .slice(-3)
            .reverse()
            .map(({ path }) => path.slice(0, 180)),
          ...(analysis ? { phase: "analysis" as const } : {}),
        });

      /** Reads the page a lane has open. `ordinal` counts the pages taken so far. */
      const read = async (
        { page, ...lane }: Lane,
        path: string,
        ordinal: number,
        detailed: boolean,
      ): Promise<Reading> => {
        const captures: PageCapture[] = [];
        for (const viewport of detailed
          ? [desktop, ...narrowViewports]
          : [desktop]) {
          cancellation.throwIfAborted();
          await page.setViewportSize(viewport);
          if (viewport !== desktop) await page.waitForTimeout(500);
          // Keep the original detail for 30 pages, then taper memory use.
          const count = Math.ceil((elementLimit * 30) / Math.max(30, ordinal));
          const capture = await capturePage(page, count, detailed);
          intern(capture.elements);
          intern(capture.variables);
          captures.push(capture);
          if (detailed && viewport === desktop)
            await brand
              .read(page, path)
              .catch(() => cancellation.throwIfAborted());
          // Desktop shots of the first pages, every width of the first one.
          if (detailed && (samples.length === 0 || viewport.width !== 768)) {
            const files = await takeShots(
              page,
              `${screenshots.length + 1}-${viewport.width}`,
            ).catch(() => []);
            const [whole, ...parts] = files;
            if (whole) {
              shots.push(...files);
              const blocks = await readBlocks(
                blank,
                whole.bytes,
                viewport.width,
              ).catch(() => null);
              screenshots.push({
                file: whole.file,
                path,
                width: viewport.width,
                ...(parts.length
                  ? { tiles: parts.map(({ file }) => file) }
                  : {}),
                ...(blocks ? { blocks } : {}),
              });
            }
          }
        }
        await page.setViewportSize(desktop);
        await settled(lane.loading, 2_000);

        if (detailed) {
          keepSheets(lane.sheets);
          report("Comparing themes on " + path);
          try {
            const probe = await readThemes(
              page,
              path,
              [captures[0]!.css, ...sheets.values()].join("\n"),
              elementLimit,
              cancellation,
            );
            themes.pages.push(probe.result);
            if (samples.length === 0) dark = probe.dark;
          } catch {
            cancellation.throwIfAborted();
          }
          // Last, because focusing a control can open menus.
          const focus = await auditFocus(page).catch(() => null);
          if (focus) captures[0]!.focus = focus;
        }
        return { path, captures, sheets: lane.sheets };
      };
      const keep = ({ path, captures, sheets: found }: Reading) => {
        visited.add(path);
        keepSheets(found);
        samples.push({ path, captures });
        for (const capture of captures) {
          extra.push(...accept(capture.links));
          capture.links = [];
          capture.css =
            capture === captures[0]
              ? capture.css.slice(0, cssLimit - inlineLength)
              : "";
          inlineLength += capture.css.length;
        }
      };

      let taken = 1;
      keep(await read(lanes[0]!, pagePath(start), taken, true));

      // Real pages first, then links found on the way, then conventional paths.
      let attempts = 0;
      const readUntil = (goal: number, detailed: boolean) =>
        readInOrder({
          lanes,
          next: (pending) => {
            while (samples.length + pending < goal && attempts < limit * 3) {
              if (Date.now() >= stopReading || budgetSpent()) return;
              let url = queue.shift() ?? extra.shift();
              const guessed = !url;
              // Links on the pages still being read come before guesses.
              if (guessed && pending) return;
              while (!url && guesses.length)
                url = accept([guesses.shift()!])[0];
              if (!url) return;
              if (visited.has(pagePath(url))) continue;
              attempts++;
              report("Reading " + pagePath(url));
              return { url, guessed, ordinal: ++taken };
            }
            return;
          },
          read: async (lane, { url, ordinal }) => {
            if (lane.crashed) {
              await lane.page.close().catch(() => {});
              await openLane(lane);
            }
            lane.sheets = [];
            lane.loading = [];
            const { status } = await visit(lane.page, url.href, 15_000);
            const landed = contentPage(lane.page.url(), origin);
            if (status < 200 || status >= 300 || !landed) return "refused";
            // Two addresses that redirect to one page count once.
            const path = pagePath(landed);
            if (path !== pagePath(url) && visited.has(path)) return "repeated";
            return read(lane, path, ordinal, detailed);
          },
          commit: ({ url, guessed }, result) => {
            cancellation.throwIfAborted();
            if (result.status === "rejected" || result.value === "refused") {
              if (guessed) known.delete(pagePath(url));
              else failed++;
              return;
            }
            // A page taken earlier may have redirected here in the meantime.
            const repeated =
              result.value === "repeated" || visited.has(result.value.path);
            visited.add(pagePath(url));
            if (!repeated) keep(result.value as Reading);
          },
        });

      // Detailed pages change the viewport and color scheme and fill the brand
      // kit, so they are read one after the other.
      await readUntil(Math.min(limit, responsivePages), true);
      if (samples.length < limit) {
        const wanted = Math.min(Math.max(1, pagesAtOnce), 4, limit);
        while (lanes.length < wanted) lanes.push(await openLane());
        await readUntil(limit, false);
      }

      report("Building the design system", true);
      const css = readCss(
        [
          ...sheets.values(),
          ...samples.map((sample) => sample.captures[0]!.css),
        ]
          .join("\n")
          .slice(0, cssLimit),
      );
      const notes = [
        "Only public pages were read. Screens behind a login are not included.",
        "Requests other than GET were blocked, so content loaded by form-style requests may be missing.",
        themes.pages.length < Math.min(samples.length, responsivePages)
          ? "Theme comparison was unavailable on some pages."
          : "",
        unreadableRobots
          ? "The website's robots.txt could not be read, so only the page you asked for was scanned."
          : blocked
            ? `${blocked} addresses were skipped because of robots.txt.`
            : "",
        budgetSpent()
          ? "The network budget was reached. Coverage may be incomplete."
          : samples.length < known.size - blocked &&
              (samples.length >= limit ||
                attempts >= limit * 3 ||
                Date.now() >= stopReading)
            ? "The scan reached its page, attempt or time limit. Some discovered pages were not read."
            : "",
        failed ? `${failed} linked pages could not be read.` : "",
      ].filter(Boolean);
      const dna = analyzeSite({
        sourceUrl: origin.href,
        pages: samples,
        css,
        dark,
        themes,
        screenshots,
        coverage: {
          // Every real address seen. Unconfirmed guesses do not count.
          discovered: known.size - blocked,
          scanned: samples.length,
          fromSitemap: fromSitemap.length,
          notes,
        },
      });
      dna.coverage.discovered = Math.max(
        dna.coverage.discovered,
        samples.length,
      );
      dna.brand = { assets: brand.assets };
      return { dna, shots, brandFiles: brand.files };
    },
    cancellation,
    resolve,
    fullSite ? { maxBytes: 4 * 1024 ** 3, maxConnections: 200_000 } : undefined,
  );
}
