import { chromiumExecutable, withFixturePage } from "@stylenome/browser";
import { resolveFixture } from "@stylenome/crawler";
import { computedStyles } from "@stylenome/extractor";
import { generate } from "@stylenome/generator";
import { cssExport, jsonExport } from "@stylenome/exporters";
import type { StorageProvider } from "@stylenome/storage";

export { chromiumExecutable };
export { cssExport, jsonExport };
export { resolveFixture };

export async function scanFixture({
  id,
  url,
  storage,
  progress = async () => {},
  signal,
}: {
  id: string;
  url: string;
  storage: StorageProvider;
  progress?: (stage: "rendering" | "extracting" | "analyzing") => Promise<void>;
  signal?: AbortSignal;
}) {
  const fixture = resolveFixture(url);
  const deadline = AbortSignal.timeout(40_000);
  const cancellation = signal ? AbortSignal.any([deadline, signal]) : deadline;
  await progress("rendering");
  const { snapshot, screenshot } = await withFixturePage(
    fixture,
    async (page) => {
      await progress("extracting");
      return computedStyles.extract(page, {
        sourceUrl: fixture.url,
        signal: cancellation,
      });
    },
    cancellation,
  );
  await progress("analyzing");
  cancellation.throwIfAborted();
  const system = generate(snapshot);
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
