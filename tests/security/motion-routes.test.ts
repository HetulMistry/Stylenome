import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccounts } from "../../apps/api/src/auth.js";
import { Library } from "../../apps/api/src/library.js";
import { MemoryStore } from "../../apps/api/src/memory.js";
import { analyzeSite, readCss } from "../../packages/dna/src/index.js";
import type { PageCapture } from "../../packages/dna/src/index.js";
import { buildMotion } from "../../packages/motion/src/index.js";

const capture: PageCapture = {
  title: "Source",
  description: "",
  width: 1440,
  scrollWidth: 1440,
  elements: [],
  navLinks: 0,
  menuButton: false,
  sections: ["hero"],
  headlines: [],
  actions: [],
  paragraphs: [],
  images: 0,
  imagesMissingAlt: 0,
  landmarks: [],
  links: [],
  css: "",
};
const dna = analyzeSite({
  sourceUrl: "https://example.com/",
  pages: [{ path: "/", captures: [capture] }],
  css: readCss(""),
  dark: null,
  screenshots: [],
  coverage: { discovered: 1, scanned: 1, fromSitemap: 0, notes: [] },
});
const report = buildMotion({
  sourceUrl: "https://example.com/",
  title: "Source",
  libraries: [],
  phases: [],
  notes: [],
});

it("serves rebuilt motion sandboxed and keeps it through a failed rescan", async () => {
  const root = await mkdtemp(join(tmpdir(), "stylenome-motion-"));
  let fail = false;
  const library = await Library.open({
    root: join(root, "library"),
    publicUrl: "http://127.0.0.1:4000",
    scan: async () => ({ dna, shots: [] }),
    motion: async () => {
      if (fail) throw new Error("gone");
      return report;
    },
    onError: () => undefined,
  });
  const app = await createApp({
    db: new MemoryStore(
      async () => {
        throw new Error("unused");
      },
      () => undefined,
    ),
    enqueue: async () => null,
    origin: "http://127.0.0.1:3000",
    auth: { account: await LocalAccounts.open(root) },
    library,
  });
  const userId = "7a1f4c1e-2a7b-4f6e-9a57-6d0b7a3f9e10";
  try {
    const { id } = await library.createScan(
      userId,
      "https://example.com/",
      1,
      false,
      true,
    );
    await library.idle();
    const { link } = await library.share(userId, id);
    const base = new URL(link).pathname.replace("/DESIGN.md", "");
    const get = (file: string) => app.inject(`${base}/motion/${file}`);

    const replay = await get("replay.html");
    expect(replay.statusCode).toBe(200);
    expect(replay.headers["content-security-policy"]).toContain(
      "sandbox allow-scripts",
    );
    expect(replay.headers["content-security-policy"]).not.toContain(
      "allow-same-origin",
    );
    expect((await get("item.json")).statusCode).not.toBe(200);
    expect((await get("..%2Fitem.json")).statusCode).not.toBe(200);

    fail = true;
    await library.rescan(userId, id);
    await library.idle();
    expect(library.detail(userId, id).failure).toContain("motion");
    expect(library.detail(userId, id).motion?.files).toHaveLength(5);
    expect((await get("replay.html")).statusCode).toBe(200);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
