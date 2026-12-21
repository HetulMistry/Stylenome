import { maxSitePages, type SiteProgress } from "@stylenome/contracts";
import { watchContent, withPublicSite } from "@stylenome/browser";
import {
  allowedByRobots,
  analyzeSite,
  choosePages,
  collectPage,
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
import { readThemes } from "./themes.js";
import { discover, visit } from "./visit.js";
import type { Page } from "./visit.js";

export { maxSitePages };
const desktop = { width: 1440, height: 900 };
const narrowViewports = [
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];
// Pages read at every width. The rest are read at desktop width only.
const responsivePages = 4;
const elementLimit = 1500;
const cssLimit = 3_000_000;

export type { SiteProgress };
export interface SiteScanOptions {
  url: string;
  maxPages?: number;
  progress?: (progress: SiteProgress) => void;
  signal?: AbortSignal;
  resolve?: typeof resolvePublicDestination;
}

const screenshot = async (page: Page) => {
  const { width, height } = page.viewportSize()!;
  const full = await page.evaluate(() => document.documentElement.scrollHeight);
  return page.screenshot({
    type: "jpeg",
    quality: 70,
    fullPage: true,
    clip: {
      x: 0,
      y: 0,
      width,
      height: Math.max(height, Math.min(full, 12_000)),
    },
    timeout: 10_000,
  });
};

/**
 * Reads a public website and returns its design DNA. Pages come from the
 * sitemap, the site's own links and a few conventional paths, within the rules
 * of robots.txt.
 */
export async function scanSite({
  url,
  maxPages = maxSitePages,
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
      context.on("response", (response) => {
        if (response.request().resourceType() !== "stylesheet") return;
        void response
          .text()
          .then((text) => {
            if (sheets.has(response.url()) || cssLength > cssLimit) return;
            sheets.set(response.url(), text);
            cssLength += text.length;
          })
          .catch(() => {});
      });
      const page = await context.newPage();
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
      const homeLinks = await page.evaluate(() =>
        Array.from(document.querySelectorAll("a[href]"), (link) =>
          String((link as HTMLAnchorElement).href),
        ),
      );

      progress({ step: "Finding pages", scanned: 0, total: limit });
      const { robots, listed } = await discover(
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

      const read = async (path: string) => {
        visited.add(path);
        const detailed = samples.length < responsivePages;
        const captures: PageCapture[] = [];
        for (const viewport of detailed
          ? [desktop, ...narrowViewports]
          : [desktop]) {
          cancellation.throwIfAborted();
          await page.setViewportSize(viewport);
          if (viewport !== desktop) await page.waitForTimeout(500);
          // Keep the original detail for 30 pages, then taper memory use.
          const count = Math.ceil(
            (elementLimit * 30) / Math.max(30, samples.length + 1),
          );
          captures.push(
            await page.evaluate(
              collectPage,
              detailed ? { limit: count } : count,
            ),
          );
          if (detailed && viewport === desktop)
            await brand
              .read(page, path)
              .catch(() => cancellation.throwIfAborted());
          // Desktop shots of the first pages, every width of the first one.
          if (detailed && (samples.length === 0 || viewport.width !== 768)) {
            const file = `${screenshots.length + 1}-${viewport.width}.jpg`;
            const bytes = await screenshot(page).catch(() => null);
            if (bytes) {
              shots.push({ file, bytes });
              screenshots.push({ file, path, width: viewport.width });
            }
          }
        }
        await page.setViewportSize(desktop);
        samples.push({ path, captures });

        if (detailed) {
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
            if (samples.length === 1) dark = probe.dark;
          } catch {
            cancellation.throwIfAborted();
          }
        }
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

      await read(pagePath(start));

      // Real pages first, then links found on the way, then conventional paths.
      let attempts = 0;
      while (samples.length < limit && attempts < limit * 3) {
        if (Date.now() >= stopReading || budgetSpent()) break;
        let next = queue.shift() ?? extra.shift();
        const guessed = !next;
        while (!next && guesses.length) next = accept([guesses.shift()!])[0];
        if (!next) break;
        if (visited.has(pagePath(next))) continue;
        attempts++;
        report("Reading " + pagePath(next));
        try {
          const { status: response } = await visit(page, next.href, 15_000);
          const landed = contentPage(page.url(), origin);
          if (response < 200 || response >= 300 || !landed) {
            if (guessed) known.delete(pagePath(next));
            else failed++;
            continue;
          }
          // Two addresses that redirect to one page count once.
          if (
            pagePath(landed) !== pagePath(next) &&
            visited.has(pagePath(landed))
          )
            continue;
          visited.add(pagePath(next));
          await read(pagePath(landed));
        } catch {
          cancellation.throwIfAborted();
          if (guessed) known.delete(pagePath(next));
          else failed++;
        }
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
        blocked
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
