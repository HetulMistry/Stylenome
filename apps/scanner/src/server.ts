import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import type {
  captureMotion,
  ScannerEvent,
  scanPage,
  scanSite,
  scrapeSite,
} from "@stylenome/core";
import { DomainError } from "@stylenome/errors";

const maxActive = 3;
const target = z.object({ url: z.url().max(2048) });
const pageInput = target.extend({ id: z.uuid() });
const siteInput = target.extend({ maxPages: z.int().positive().optional() });
const scrapeInput = siteInput.extend({
  timeoutMs: z
    .int()
    .positive()
    .max(4 * 60 * 60_000)
    .optional(),
});

async function body(request: IncomingMessage) {
  let text = "";
  for await (const chunk of request) {
    text += String(chunk);
    if (text.length > 16_384) throw new Error("The request is too large.");
  }
  return JSON.parse(text) as unknown;
}

/** Runs scans for the API and worker. It answers with one JSON value per line. */
export function createScanner(
  scans: {
    scanPage: typeof scanPage;
    scanSite: typeof scanSite;
    scrapeSite: typeof scrapeSite;
    captureMotion: typeof captureMotion;
  },
  onError: (error: unknown) => void,
) {
  let active = 0;
  return createServer(async (request, response) => {
    if (request.url === "/health") return void response.end("ok");
    if (request.method !== "POST") return void response.writeHead(404).end();
    const stop = new AbortController();
    response.once("close", () => stop.abort());
    const send = (event: ScannerEvent) =>
      new Promise<void>((done) => {
        if (response.destroyed || response.write(`${JSON.stringify(event)}\n`))
          return done();
        // A slow reader must not fill the memory of this container.
        const settle = () => {
          response.off("drain", settle).off("close", settle);
          done();
        };
        response.on("drain", settle).on("close", settle);
      });
    const progress = (value: unknown) => void send({ type: "progress", value });
    const file = (name: string, bytes: Uint8Array) =>
      send({
        type: "file",
        name,
        data: Buffer.from(bytes).toString("base64"),
      });
    const { signal } = stop;
    const run = {
      "/page": async (input: unknown) => {
        const { id, url } = pageInput.parse(input);
        const files = new Map<string, Uint8Array>();
        const missing = async (): Promise<never> => {
          throw new Error("Not kept by the scanner.");
        };
        const { system, artifacts } = await scans.scanPage({
          id,
          url,
          signal,
          progress: (value) => send({ type: "progress", value }),
          storage: {
            put: async (key, bytes) => {
              files.set(key, bytes);
              return { key, bytes: bytes.length, sha256: "" };
            },
            delete: async (key) => void files.delete(key),
            exists: async (key) => files.has(key),
            get: missing,
            metadata: missing,
          },
        });
        for (const [name, bytes] of files) await file(name, bytes);
        return {
          system,
          contentTypes: Object.fromEntries(
            artifacts.map(({ key, contentType }) => [key, contentType]),
          ),
        };
      },
      "/site": async (input: unknown) => {
        const { url, maxPages } = siteInput.parse(input);
        const {
          dna,
          shots,
          brandFiles = [],
        } = await scans.scanSite({
          url,
          ...(maxPages ? { maxPages } : {}),
          signal,
          progress,
        });
        for (const { file: name, bytes } of [...brandFiles, ...shots])
          await file(name, bytes);
        return dna;
      },
      "/scrape": async (input: unknown) => {
        const { url, maxPages, timeoutMs } = scrapeInput.parse(input);
        return scans.scrapeSite({
          url,
          ...(maxPages ? { maxPages } : {}),
          ...(timeoutMs ? { timeoutMs } : {}),
          signal,
          progress,
          onPage: (value) => send({ type: "page", value }),
        });
      },
      "/motion": async (input: unknown) => {
        const { url } = target.parse(input);
        return scans.captureMotion({ url, signal, progress });
      },
    }[request.url ?? ""];
    if (!run) return void response.writeHead(404).end();
    const alive = setInterval(() => response.write("\n"), 20_000);
    active++;
    try {
      if (active > maxActive)
        throw new DomainError(
          "SCANNER_BUSY",
          "Other scans are running. Try again in a few minutes.",
          429,
        );
      await send({ type: "result", value: await run(await body(request)) });
    } catch (error) {
      if (!signal.aborted) {
        const known = error instanceof DomainError;
        if (!known) onError(error);
        await send({
          type: "error",
          message: known ? error.message : "The scanner failed.",
          ...(known ? { code: error.code, status: error.status } : {}),
        });
      }
    } finally {
      active--;
      clearInterval(alive);
      response.end();
    }
  });
}
