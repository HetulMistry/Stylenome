import { request } from "node:http";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { designSystemSchema } from "@stylenome/design-schema";
import { siteDnaSchema } from "@stylenome/dna";
import { DomainError } from "@stylenome/errors";
import { motionReportSchema } from "@stylenome/motion";
import type { scanPage } from "./index.js";
import type { captureMotion } from "./motion.js";
import type { scrapeSite } from "./scrape.js";
import type { scanSite } from "./site.js";

export type ScannerOperation = "page" | "site" | "scrape" | "motion";
/** One line of a scanner's answer. Files come before the result. */
export type ScannerEvent =
  | { type: "progress" | "page" | "result"; value: unknown }
  | { type: "file"; name: string; data: string }
  | { type: "error"; code?: string; message: string; status?: number };

const maxFileBytes = 16 * 1024 * 1024;
const maxFiles = 2_000;

async function call(
  scanner: string,
  operation: ScannerOperation,
  body: object,
  signal: AbortSignal | undefined,
  on: Partial<Record<"progress" | "page", (value: never) => unknown>>,
) {
  const response = await new Promise<Readable>((ready, reject) => {
    const outgoing = request(
      new URL(`/${operation}`, scanner),
      { method: "POST", agent: false, ...(signal ? { signal } : {}) },
      ready,
    );
    outgoing.on("error", reject);
    outgoing.end(JSON.stringify(body));
  });
  const files: { file: string; bytes: Buffer }[] = [];
  try {
    for await (const line of createInterface({ input: response })) {
      // Empty lines keep a quiet connection open.
      if (!line) continue;
      const event = JSON.parse(line) as ScannerEvent;
      if (event.type === "result") return { value: event.value, files };
      if (event.type === "error")
        throw event.code
          ? new DomainError(event.code, event.message, event.status)
          : new Error(event.message);
      if (event.type === "file") {
        const bytes = Buffer.from(event.data, "base64");
        if (bytes.length > maxFileBytes || files.length >= maxFiles)
          throw new Error("The scanner sent too many or too large files.");
        files.push({ file: event.name, bytes });
      } else await on[event.type]?.(event.value as never);
    }
  } finally {
    response.destroy();
  }
  signal?.throwIfAborted();
  throw new Error("The scanner stopped before the scan finished.");
}

/**
 * The scan functions, run by a scanner in a container of its own. That container
 * reads hostile pages, so its results are validated here like any other input.
 */
export function remoteScanner(scanner: string) {
  const page: typeof scanPage = async ({
    id,
    url,
    storage,
    progress = async () => {},
    signal,
  }) => {
    const { value, files } = await call(scanner, "page", { id, url }, signal, {
      progress,
    });
    const { system, contentTypes } = value as {
      system: unknown;
      contentTypes: Record<string, string>;
    };
    const parsed = designSystemSchema.parse(system);
    const artifacts = [];
    for (const { file, bytes } of files) {
      if (!file.startsWith(`${id}.`))
        throw new Error("The scanner sent a file of another scan.");
      artifacts.push({
        ...(await storage.put(file, bytes)),
        contentType: contentTypes[file] ?? "application/octet-stream",
      });
    }
    return { system: parsed, artifacts };
  };
  const site: typeof scanSite = async ({
    url,
    maxPages,
    progress = () => {},
    signal,
  }) => {
    const { value, files } = await call(
      scanner,
      "site",
      { url, maxPages },
      signal,
      { progress },
    );
    // The library sorts files by name and refuses any other.
    return { dna: siteDnaSchema.parse(value), shots: files };
  };
  const scrape: typeof scrapeSite = async ({
    url,
    maxPages,
    timeoutMs,
    onPage,
    progress = () => {},
    signal,
  }) => {
    const { value } = await call(
      scanner,
      "scrape",
      { url, maxPages, timeoutMs },
      signal,
      {
        progress,
        page: (read: Parameters<typeof onPage>[0]) =>
          onPage(read, { server: "", rendered: "" }),
      },
    );
    return value as Awaited<ReturnType<typeof scrapeSite>>;
  };
  const motion: typeof captureMotion = async ({
    url,
    progress = () => {},
    signal,
  }) => {
    const { value } = await call(scanner, "motion", { url }, signal, {
      progress,
    });
    return motionReportSchema.parse(value) as Awaited<
      ReturnType<typeof captureMotion>
    >;
  };
  return {
    scanPage: page,
    scanSite: site,
    scrapeSite: scrape,
    captureMotion: motion,
  };
}
