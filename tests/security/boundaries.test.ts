import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { resolveFixture } from "@stylenome/crawler";
import { assertPublicDestination, normalizeUrl } from "@stylenome/security";
import { LocalStorage } from "@stylenome/storage";

it.each([
  "file:///example",
  "ftp://example.com",
  "https://user:password@example.com",
])("blocks unsafe URL %s", (url) => {
  expect(() => normalizeUrl(url)).toThrow();
});
it.each([
  "http://127.1",
  "http://2130706433",
  "http://10.0.0.1",
  "http://169.254.169.254",
  "http://[::1]",
  "http://[::ffff:127.0.0.1]",
  "http://[fc00::1]",
])("blocks non-public destination %s", async (url) => {
  await expect(assertPublicDestination(url)).rejects.toMatchObject({
    code: "PRIVATE_DESTINATION",
  });
});
it("limits the crawl target to the bundled page and prevents private or external navigation", () => {
  expect(() => resolveFixture("http://localhost/")).toThrow();
  expect(() =>
    resolveFixture("https://stylenome.test/?redirect=https://example.com"),
  ).toThrow();
  expect(() => resolveFixture("https://example.com/")).toThrow();
});
it("limits storage keys and artifact sizes", async () => {
  const root = await mkdtemp(join(tmpdir(), "stylenome-storage-"));
  try {
    const storage = new LocalStorage(root);
    await expect(
      storage.put("../escape.json", Buffer.from("unsafe")),
    ).rejects.toThrow("Invalid artifact key");
    await expect(
      storage.put(`${randomUUID()}.png`, Buffer.alloc(17 * 1024 * 1024)),
    ).rejects.toThrow("storage limit");
    const key = `${randomUUID()}.json`;
    const artifact = await storage.put(key, Buffer.from("{}"));
    expect(await storage.metadata(key)).toEqual(artifact);
    await storage.delete(key);
    expect(await storage.exists(key)).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
