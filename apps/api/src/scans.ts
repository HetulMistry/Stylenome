import { constructOrKeep, writeBrief } from "@stylenome/ai";
import type { AIProvider } from "@stylenome/ai";
import {
  captureMotion,
  remoteScanner,
  scanPage,
  scanSite,
  scrapeSite,
} from "@stylenome/core";
import type { createLogger } from "@stylenome/logger";
import type { Library, WriteBrief } from "./library.js";

export function openScans(
  ai: AIProvider,
  logger: ReturnType<typeof createLogger>,
  stopping: AbortSignal,
  scannerUrl: string | undefined,
) {
  const scanner = scannerUrl
    ? remoteScanner(scannerUrl)
    : { captureMotion, scanPage, scanSite, scrapeSite };
  const until = (signal: AbortSignal | undefined) =>
    signal ? AbortSignal.any([signal, stopping]) : stopping;
  // Without a model there is no brief, and the design file is measurements only.
  const brief: WriteBrief | undefined = ai.capabilities.text
    ? (options) => writeBrief({ ai, ...options })
    : undefined;
  const library: Omit<
    Parameters<typeof Library.open>[0],
    "root" | "publicUrl"
  > = {
    scan: async (options) => {
      const signal = until(options.signal);
      const result = await scanner.scanSite({ ...options, signal });
      if (!ai.capabilities.text) return result;
      const { coverage } = result.dna;
      options.progress({
        step: "Constructing design DNA with AI",
        phase: "analysis",
        scanned: coverage.scanned,
        discovered: coverage.discovered,
        total: options.maxPages,
      });
      return {
        ...result,
        dna: await constructOrKeep(ai, result, signal, (err) =>
          logger.error({ err, url: options.url }, "AI construction failed"),
        ),
      };
    },
    scrape: (options) =>
      scanner.scrapeSite({ ...options, signal: until(options.signal) }),
    ...(brief ? { brief } : {}),
    motion: (options) =>
      scanner.captureMotion({ ...options, signal: until(options.signal) }),
    onError: (err, id) => logger.error({ err, id }, "Scan task failed"),
  };
  return { scanPage: scanner.scanPage, library };
}
