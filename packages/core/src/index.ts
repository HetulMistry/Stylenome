import {
  chromiumExecutable,
  withFixturePage,
  withPublicPage,
} from "@stylenome/browser";
import { fixtureUrl } from "@stylenome/contracts";
import { resolveFixture } from "@stylenome/crawler";
import { computedStyles } from "@stylenome/extractor";
import { generate } from "@stylenome/generator";
import { cssExport, jsonExport } from "@stylenome/exporters";
import { normalizeUrl } from "@stylenome/security";
import type { StorageProvider } from "@stylenome/storage";

export { chromiumExecutable };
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
}

export async function scanFixture(options: ScanOptions) {
  const fixture = resolveFixture(options.url);
  return runScan(options, "fixture-design-observations", (render, signal) =>
    withFixturePage(fixture, render, signal),
  );
}

/** Scans a public page, or the bundled fixture when given its URL. */
export async function scanPage(options: ScanOptions) {
  const url = normalizeUrl(options.url).href;
  if (url === fixtureUrl) return scanFixture(options);
  return runScan(options, "page-design-observations", (render, signal) =>
    withPublicPage(url, render, signal),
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
  const deadline = AbortSignal.timeout(40_000);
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

export { maxSitePages, scanSite } from "./site.js";
export type { SiteProgress, SiteScanOptions } from "./site.js";
