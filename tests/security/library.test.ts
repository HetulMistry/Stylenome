import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccounts } from "../../apps/api/src/auth.js";
import { Library } from "../../apps/api/src/library.js";
import { MemoryStore } from "../../apps/api/src/memory.js";
import { analyzeSite, readCss } from "../../packages/dna/src/index.js";
import type { PageCapture } from "../../packages/dna/src/index.js";

const origin = "http://127.0.0.1:3000";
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
  screenshots: [{ file: "1-1440.jpg", path: "/", width: 1440 }],
  coverage: { discovered: 1, scanned: 1, fromSitemap: 0, notes: [] },
});

let root: string;
let library: Library;
let app: Awaited<ReturnType<typeof createApp>>;

const openLibrary = () =>
  Library.open({
    root: join(root, "library"),
    publicUrl: "http://127.0.0.1:4000",
    scan: async () => ({
      dna,
      shots: [{ file: "1-1440.jpg", bytes: Buffer.from("jpeg") }],
    }),
    onError: () => undefined,
  });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "stylenome-library-"));
  library = await openLibrary();
  app = await createApp({
    db: new MemoryStore(
      async () => {
        throw new Error("unused");
      },
      () => undefined,
    ),
    enqueue: async () => null,
    origin,
    auth: { account: await LocalAccounts.open(root) },
    library,
  });
});
afterAll(async () => {
  await app.close();
  await rm(root, { recursive: true, force: true });
});

const call = (path: string, cookie = "", payload?: object, from = origin) =>
  app.inject({
    method: payload ? "POST" : "GET",
    url: `/api/v1${path}`,
    headers: { cookie, ...(payload ? { origin: from } : {}) },
    ...(payload ? { payload } : {}),
  });
const signUp = async (email: string) => {
  const response = await call("/auth/register", "", {
    name: email,
    email,
    password: "test-password",
  });
  return String(response.headers["set-cookie"]).split(";")[0]!;
};

it("keeps each account's designs private but shares them by link", async () => {
  const owner = await signUp("owner@example.com");
  const other = await signUp("other@example.com");

  expect((await call("/library")).statusCode).toBe(401);
  expect(
    (await call("/library/scans", owner, { url: "http://127.0.0.1/" }))
      .statusCode,
  ).toBe(400);
  expect(
    (
      await call(
        "/library/scans",
        owner,
        { url: "https://93.184.215.14/" },
        "http://127.0.0.1:9999",
      )
    ).statusCode,
  ).toBe(403);

  // A public address literal needs no DNS lookup.
  const started = await call("/library/scans", owner, {
    url: "https://93.184.215.14/",
  });
  expect(started.statusCode).toBe(202);
  const { id } = started.json();
  await library.idle();

  const [item] = (await call("/library", owner)).json();
  expect(item).toMatchObject({ id, status: "completed", saved: false });
  expect((await call("/library", other)).json()).toEqual([]);
  for (const path of [`/library/${id}`])
    expect((await call(path, other)).statusCode).toBe(404);
  expect((await call(`/library/${id}/delete`, other, {})).statusCode).toBe(404);

  const shared = await call(`/dna/${id}/CLAUDE.md`);
  expect(shared.statusCode).toBe(200);
  expect(shared.headers["content-type"]).toContain("text/markdown");
  expect(shared.body).toContain("# Design DNA: Source");
  expect((await call(`/dna/${id}/shots/1-1440.jpg`)).body).toBe("jpeg");
  for (const file of ["item.json", "..%2F..%2Faccounts.json"])
    expect((await call(`/dna/${id}/shots/${file}`)).statusCode).toBe(404);

  // Saved designs survive a restart.
  await call(`/library/${id}`, owner, { saved: true, name: "Kept" });
  const reopened = await openLibrary();
  expect(reopened.markdown(id)).toContain("# Design DNA");

  const sources = Object.fromEntries(
    [
      "color",
      "typography",
      "spacing",
      "shape",
      "components",
      "motion",
      "responsive",
      "voice",
    ].map((aspect) => [aspect, id]),
  );
  expect(
    (await call("/library/mashups", other, { name: "Mine", sources }))
      .statusCode,
  ).toBe(404);
  const mixed = await call("/library/mashups", owner, {
    name: "Mine",
    sources,
    accent: "#ff5500",
  });
  expect(mixed.statusCode).toBe(201);
  const detail = (await call(`/library/${mixed.json().id}`, owner)).json();
  expect(detail.provenance.color).toBe("Kept");
  expect(detail.markdown).toContain("--color-accent: #ff5500;");

  expect((await call(`/library/${id}/delete`, owner, {})).statusCode).toBe(200);
  expect((await call(`/dna/${id}/DESIGN.md`)).statusCode).toBe(404);
});

it("saves the website text when asked and keeps it if the crawl stops", async () => {
  const withText = await Library.open({
    root: join(root, "text"),
    publicUrl: "http://127.0.0.1:4000",
    scan: async () => ({ dna, shots: [] }),
    scrape: async ({ onPage }) => {
      await onPage(
        {
          url: "https://example.com/",
          status: 200,
          title: "Home",
          language: "en",
          lines: ["Every word"],
          attributes: [],
          meta: [],
          structured: [],
          links: [],
          recorded: [],
          canvases: 0,
          images: 0,
        },
        { server: "", rendered: "" },
      );
      throw new Error("Connection lost");
    },
    onError: () => undefined,
  });
  const user = "3f0c1d7e-5b2a-4a51-9d0e-2f6c8a1b4e90";
  const { id } = await withText.createScan(
    user,
    "https://example.com/",
    1,
    true,
  );
  await withText.idle();

  expect(withText.detail(user, id).content).toContain(`/dna/${id}/CONTENT.md`);
  const text = String(await withText.content(id));
  expect(text).toContain("Every word");
  expect(text).toContain("stopped early");
});
