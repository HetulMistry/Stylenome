import { watchContent, withPublicSite } from "@stylenome/browser";
import {
  allowedByRobots,
  analyzeSite,
  choosePages,
  collectPage,
  commonPaths,
  readCss,
  sitePage,
} from "@stylenome/dna";
import type { PageCapture, PageSample, SiteDna } from "@stylenome/dna";
import { DomainError } from "@stylenome/errors";
import { normalizeUrl } from "@stylenome/security";
import type { resolvePublicDestination } from "@stylenome/security";
import { readThemes } from "./themes.js";
import { discover, visit } from "./visit.js";
import type { Page } from "./visit.js";

export const maxSitePages = 30;
const desktop = { width: 1440, height: 900 };
const narrowViewports = [
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];
// Pages read at every width. The rest are read at desktop width only.
const responsivePages = 4;
const elementLimit = 1500;
const cssLimit = 3_000_000;

export interface SiteProgress {
  step: string;
  scanned: number;
  total: number;
}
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
  maxPages = 12,
  progress = () => {},
  signal,
  resolve,
}: SiteScanOptions): Promise<{
  dna: SiteDna;
  shots: { file: string; bytes: Buffer }[];
}> {
  const requested = normalizeUrl(url);
  const limit = Math.min(Math.max(1, maxPages), maxSitePages);
  const deadline = AbortSignal.timeout(15 * 60_000);
  const cancellation = signal ? AbortSignal.any([deadline, signal]) : deadline;

  return withPublicSite(
    async (context) => {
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
      const capture = () => page.evaluate(collectPage, elementLimit);

      progress({ step: "Opening the website", scanned: 0, total: limit });
      const { status } = await visit(page, requested.href, 20_000).catch(() => {
        cancellation.throwIfAborted();
        throw new DomainError(
          "PAGE_UNAVAILABLE",
          "The website could not be opened. It may be slow, offline or redirecting to a blocked address.",
        );
      });
      if (status < 200 || status >= 300)
        throw new DomainError(
          "PAGE_REFUSED",
          `The website answered with status ${status || "unknown"}, so there was nothing to scan.`,
        );
      // Follow the site's own redirect, for example from the bare domain to www.
      const origin = new URL(page.url());
      const start = sitePage(origin.href, origin) ?? origin;
      const homeLinks = await page.evaluate(() =>
        Array.from(document.querySelectorAll("a[href]"), (link) =>
          String((link as HTMLAnchorElement).href),
        ),
      );

      progress({ step: "Finding pages", scanned: 0, total: limit });
      const { robots, listed } = await discover(context, origin, cancellation);

      let blocked = 0;
      const known = new Set([start.pathname]);
      const accept = (hrefs: string[]) =>
        hrefs.flatMap((href) => {
          const found = sitePage(href, origin);
          if (!found || known.has(found.pathname)) return [];
          known.add(found.pathname);
          if (allowedByRobots(found, robots)) return [found];
          blocked++;
          return [];
        });
      const fromSitemap = accept(listed);
      const fromLinks = accept(homeLinks);
      const queue = choosePages(
        start,
        [...fromSitemap, ...fromLinks],
        limit,
      ).slice(1);
      const guesses = accept(commonPaths);

      const samples: PageSample[] = [];
      const shots: { file: string; bytes: Buffer }[] = [];
      const screenshots: SiteDna["screenshots"] = [];
      const visited = new Set<string>();
      let dark: PageCapture | null = null;
      const themes: NonNullable<SiteDna["themes"]> = { version: 1, pages: [] };
      let failed = 0;
      const extra: URL[] = [];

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
          captures.push(await capture());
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
          progress({
            step: "Comparing themes on " + path,
            scanned: samples.length,
            total: limit,
          });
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
      };

      await read(start.pathname);
      const home = samples[0]!.captures[0]!;
      extra.push(...accept(home.links));

      // Real pages first, then links found on the way, then conventional paths.
      let attempts = 0;
      while (samples.length < limit && attempts < limit * 3) {
        const next = queue.shift() ?? extra.shift() ?? guesses.shift();
        if (!next) break;
        if (visited.has(next.pathname)) continue;
        attempts++;
        const guessed =
          !fromSitemap.includes(next) && !fromLinks.includes(next);
        progress({
          step: `Reading ${next.pathname}`,
          scanned: samples.length,
          total: limit,
        });
        try {
          const { status: response } = await visit(page, next.href, 15_000);
          const landed = sitePage(page.url(), origin);
          if (response < 200 || response >= 300 || !landed) {
            if (!guessed) failed++;
            continue;
          }
          // Two addresses that redirect to one page count once.
          if (landed.pathname !== next.pathname && visited.has(landed.pathname))
            continue;
          visited.add(next.pathname);
          await read(landed.pathname);
          extra.push(...accept(samples.at(-1)!.captures[0]!.links));
        } catch {
          cancellation.throwIfAborted();
          failed++;
        }
      }

      progress({
        step: "Working out the design system",
        scanned: samples.length,
        total: samples.length,
      });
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
          discovered: known.size - blocked - guesses.length,
          scanned: samples.length,
          fromSitemap: fromSitemap.length,
          notes,
        },
      });
      dna.coverage.discovered = Math.max(
        dna.coverage.discovered,
        samples.length,
      );
      return { dna, shots };
    },
    cancellation,
    resolve,
  );
}
