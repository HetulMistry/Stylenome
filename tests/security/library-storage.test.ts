import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Library } from "../../apps/api/src/library.js";
import { buildMotion } from "../../packages/motion/src/index.js";
import { siteFixture } from "../site-fixture.js";

const user = "3f0c1d7e-5b2a-4a51-9d0e-2f6c8a1b4e90";
let root: string;
let runs: number;
let during: (id: string) => Promise<void>;
let errors: unknown[];
let id: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "stylenome-storage-"));
  runs = 0;
  errors = [];
  id = "";
  during = async () => {};
});
afterEach(() => rm(root, { recursive: true, force: true }));

/** Every scan measures a different gap, so results can be told apart. */
const result = (run: number) => {
  const dna = siteFixture([
    {
      file: "1-1440.jpg",
      path: "/",
      width: 1440,
      tiles: ["1-1440-p1.jpg", "1-1440-p2.jpg"],
    },
  ]);
  dna.capturedAt = `2026-01-0${run}T00:00:00.000Z`;
  dna.spacing.gap = run;
  return dna;
};
const open = (more: Partial<Parameters<typeof Library.open>[0]> = {}) =>
  Library.open({
    root,
    publicUrl: "http://127.0.0.1:4000",
    scan: async () => {
      const run = ++runs;
      await during(id);
      return {
        dna: result(run),
        shots: ["1-1440", "1-1440-p1", "1-1440-p2"].map((name) => ({
          file: `${name}.jpg`,
          bytes: Buffer.from(`${name} v${run}`),
        })),
      };
    },
    onError: (error) => errors.push(error),
    ...more,
  });
const gap = (library: Library, item = id) =>
  library.mashupSource(user, item).dna.spacing.gap;
const stored = async () =>
  JSON.parse(await readFile(join(root, id, "item.json"), "utf8"));

async function scanned(library: Library) {
  ({ id } = await library.createScan(user, "https://example.com/", 1));
  await library.idle();
}
async function rescanned(library: Library) {
  await library.rescan(user, id);
  await library.idle();
}

it("keeps earlier results and deletes what no result uses", async () => {
  const library = await open();
  await scanned(library);
  await rescanned(library);
  await rescanned(library);
  expect(gap(library)).toBe(3);
  expect(await readdir(join(root, id, "results"))).toHaveLength(3);
  expect((await readdir(join(root, id))).sort()).toEqual([
    "item.json",
    "results",
  ]);
  expect(String(await library.screenshot(id, "1-1440.jpg", "previous"))).toBe(
    "1-1440 v2",
  );
  // The parts of a tall page belong to the design. Other files do not.
  expect(String(await library.screenshot(id, "1-1440-p2.jpg"))).toBe(
    "1-1440-p2 v3",
  );
  await expect(library.screenshot(id, "1-1440-p3.jpg")).rejects.toThrow(
    "not found",
  );
});

it("opens the earlier result after a crash in the middle of a rescan", async () => {
  await scanned(await open());
  const half = "results/00000000-0000-4000-8000-000000000000";
  await mkdir(join(root, id, half));
  await writeFile(join(root, id, half, "dna.json"), '{"half');
  await writeFile(
    join(root, id, "item.json"),
    JSON.stringify({
      ...(await stored()),
      status: "scanning",
      rescanning: true,
    }),
  );
  const library = await open();
  expect(gap(library)).toBe(1);
  expect(library.detail(user, id)).toMatchObject({ status: "completed" });
  expect(library.detail(user, id).failure).toContain("earlier result is kept");
  expect(await readdir(join(root, id, "results"))).toHaveLength(1);
});

it("changes nothing when a finished rescan cannot be saved", async () => {
  const library = await open();
  await scanned(library);
  // A folder in the place of item.json makes the last save fail.
  during = async () => {
    await rename(join(root, id, "item.json"), join(root, id, "kept"));
    await mkdir(join(root, id, "item.json", "x"), { recursive: true });
  };
  await rescanned(library);
  expect(errors).not.toHaveLength(0);
  expect(gap(library)).toBe(1);
  expect(String(await library.screenshot(id, "1-1440.jpg"))).toBe("1-1440 v1");
  expect(library.detail(user, id)).toMatchObject({
    status: "completed",
    previousAt: null,
  });
});

it("shows the earlier result when the latest one is damaged", async () => {
  const first = await open();
  await scanned(first);
  await rescanned(first);
  const { result: latest, previous } = await stored();
  await writeFile(join(root, id, latest, "dna.json"), "damaged");
  const second = await open();
  expect(gap(second)).toBe(1);
  expect(second.detail(user, id).failure).toContain("could not be read");
  // The damaged files stay for a repair.
  expect(await readdir(join(root, id, "results"))).toHaveLength(2);

  await writeFile(join(root, id, previous, "dna.json"), "damaged");
  const third = await open();
  expect(third.list(user)).toMatchObject([{ id, status: "failed" }]);
  await rescanned(third);
  expect(gap(third)).toBe(3);
});

it("reads and rescans a design saved by an older version", async () => {
  const library = await open();
  await scanned(library);
  const { result: folder, ...item } = await stored();
  delete item.previous;
  // What older versions wrote: files next to item.json, and in `previous`.
  for (const file of await readdir(join(root, id, folder)))
    await rename(join(root, id, folder, file), join(root, id, file));
  await rm(join(root, id, "results"), { recursive: true });
  await mkdir(join(root, id, "previous"));
  const earlier = result(9);
  await writeFile(
    join(root, id, "previous", "dna.json"),
    JSON.stringify(earlier),
  );
  await writeFile(
    join(root, id, "item.json"),
    JSON.stringify({ ...item, previousAt: earlier.capturedAt }),
  );

  const reopened = await open();
  expect(gap(reopened)).toBe(1);
  expect(
    (await reopened.compare(user, id, "previous")).changes[0],
  ).toMatchObject({ before: "9px", after: "1px" });
  await rescanned(reopened);
  expect(gap(reopened)).toBe(2);
  expect(
    (await reopened.compare(user, id, "previous")).changes[0],
  ).toMatchObject({ before: "1px", after: "2px" });
  expect(await readdir(join(root, id))).not.toContain("previous");
  await rescanned(reopened);
  expect((await readdir(join(root, id))).sort()).toEqual([
    "item.json",
    "results",
  ]);
});

it("keeps the earlier text, motion and brief when a rescan cannot read them", async () => {
  let works = true;
  const library = await open({
    scrape: async ({ onPage }) => {
      if (!works) throw new Error("offline");
      await onPage({
        url: "https://example.com/",
        title: "Home",
        lines: ["Saved words"],
        recorded: [],
        attributes: [],
        meta: [],
        structured: [],
        links: [],
      } as unknown as Parameters<typeof onPage>[0]);
      return {
        sourceUrl: "https://example.com/",
        pages: [],
        failed: [],
        blockedByRobots: [],
        files: [],
        external: [],
        unread: [],
        canvases: 0,
      };
    },
    motion: async () => {
      if (!works) throw new Error("offline");
      return buildMotion({
        sourceUrl: "https://example.com/",
        title: "Home",
        libraries: [],
        phases: [],
        notes: [],
      });
    },
    brief: async () => {
      if (!works) throw new Error("offline");
      return {
        model: "fake",
        writtenAt: "2026-01-01T00:00:00.000Z",
        sections: [{ id: "philosophy", title: "Philosophy", body: "Quiet." }],
        skipped: [],
      };
    },
  });
  ({ id } = await library.createScan(
    user,
    "https://example.com/",
    1,
    true,
    true,
  ));
  await library.idle();
  expect(errors).toEqual([]);
  const motion = String(await library.motionFile(id, "MOTION.md"));
  works = false;
  await rescanned(library);
  expect(gap(library)).toBe(2);
  expect(library.detail(user, id).failure).toBe(
    "The website text could not be read again. The motion could not be read again.",
  );
  const reopened = await open();
  for (const opened of [library, reopened]) {
    expect(String(await opened.content(id))).toContain("Saved words");
    expect(String(await opened.motionFile(id, "MOTION.md"))).toBe(motion);
    expect(opened.markdown(id)).toContain("Quiet.");
  }
});
