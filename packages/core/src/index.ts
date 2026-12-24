import {
  chromiumExecutable,
  withFixturePage,
  watchContent,
  withPublicSite,
} from "@stylenome/browser";
import type { SharedBrowser } from "@stylenome/browser";
import { fixtureUrl, viewport } from "@stylenome/contracts";
import { DomainError } from "@stylenome/errors";
import { resolveFixture } from "@stylenome/crawler";
import { computedStyles } from "@stylenome/extractor";
import { generate } from "@stylenome/generator";
import { cssExport, jsonExport } from "@stylenome/exporters";
import { normalizeUrl } from "@stylenome/security";
import type { StorageProvider } from "@stylenome/storage";
import { visit } from "./visit.js";

export { chromiumExecutable };
export { SharedBrowser } from "@stylenome/browser";
export { cssExport, jsonExport };
export { resolveFixture };

type Page = Parameters<typeof computedStyles.extract>[0];
type Capture = Awaited<ReturnType<typeof computedStyles.extract>>;

interface ScanOptions {
  id: string;
  url: string;
  storage: StorageProvider;
  progress?: (stage: "rendering" | "extracting" | "analyzing") => Promise<void>;
  signal?: AbortSignal;
  /** The browser of a long-lived process, for fixture scans. */
  browser?: SharedBrowser;
}

export async function scanFixture(options: ScanOptions) {
  const fixture = resolveFixture(options.url);
  return runScan(options, "fixture-design-observations", (render, signal) =>
    withFixturePage(fixture, render, signal, options.browser),
  );
}

export async function scanPage(options: ScanOptions) {
  const url = normalizeUrl(options.url).href;
  if (url === fixtureUrl) return scanFixture(options);
  return runScan(options, "page-design-observations", (render, signal) =>
    withRevealedPage(url, render, signal),
  );
}

export async function withRevealedPage<T>(
  url: string,
  render: (page: Page) => Promise<T>,
  signal: AbortSignal,
  resolve?: Parameters<typeof withPublicSite>[2],
) {
  return withPublicSite(
    async (context) => {
      await watchContent(context);
      const page = await context.newPage();
      await page.setViewportSize(viewport);
      const { status, response } = await visit(page, url, 15_000, signal);
      if (!response)
        throw new DomainError(
          "PAGE_REFUSED",
          `The website answered with status ${status || "unknown"}, so there was no page to scan.`,
        );
      signal.throwIfAborted();
      return render(page);
    },
    signal,
    resolve,
  );
}

async function runScan(
  { id, storage, progress = async () => {}, signal }: ScanOptions,
  kind: Parameters<typeof generate>[1],
  open: (
    render: (page: Page) => Promise<Capture>,
    signal: AbortSignal,
  ) => Promise<Capture>,
) {
  const deadline = AbortSignal.timeout(60_000);
  const cancellation = signal ? AbortSignal.any([deadline, signal]) : deadline;
  await progress("rendering");
  const { snapshot, screenshot } = await open(async (page) => {
    await progress("extracting");
    return computedStyles.extract(page, {
      sourceUrl: page.url(),
      signal: cancellation,
    });
  }, cancellation);
  await progress("analyzing");
  cancellation.throwIfAborted();
  const system = generate(snapshot, kind);
  const artifacts = [];
  const outputs = [
    {
      format: "json",
      contentType: "application/json",
      bytes: Buffer.from(jsonExport.export(system)),
    },
    {
      format: "css",
      contentType: "text/css",
      bytes: Buffer.from(cssExport.export(system)),
    },
    { format: "png", contentType: "image/png", bytes: screenshot },
  ];
  try {
    for (const output of outputs) {
      cancellation.throwIfAborted();
      const artifact = await storage.put(
        `${id}.${output.format}`,
        output.bytes,
      );
      artifacts.push({ ...artifact, contentType: output.contentType });
    }
    return { system, artifacts };
  } catch (error) {
    await Promise.allSettled(artifacts.map(({ key }) => storage.delete(key)));
    throw error;
  }
}

export { describeExperience } from "./experience.js";
export { captureMotion, maxMotionPages } from "./motion.js";
export type { MotionOptions } from "./motion.js";
export {
  motionFileNames,
  motionFiles,
  motionReportSchema,
  sceneFileNames,
  triggers,
} from "@stylenome/motion";
export type { MotionFile, MotionReport, SceneFile } from "@stylenome/motion";
export { maxSitePages, scanSite } from "./site.js";
export type { SiteProgress, SiteScanOptions } from "./site.js";
export {
  contentNotice,
  defaultScrapePages,
  maxScrapePages,
  renderReport,
  scrapeSite,
} from "./scrape.js";
export type { ScrapeOptions, ScrapeReport } from "./scrape.js";
export { renderPage } from "@stylenome/crawler";
export { remoteScanner } from "./remote.js";
export type { ScannerEvent } from "./remote.js";
