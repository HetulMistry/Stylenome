import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { scanSite } from "../../packages/core/src/site.js";
import { renderDna } from "../../packages/dna/src/index.js";

const page = (
  body: string,
) => `<!doctype html><html lang="en"><head><title>Audit</title><style>
body { margin: 0; font: 16px/1.5 Arial, sans-serif; color: #111; background: #fff; }
main { width: 1200px; margin: 0 auto; }
section { padding: 1px 0; margin-bottom: 96px; }
h2 { margin: 0 0 16px; } p { margin: 0 0 24px; }
.cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; }
.cards > div { height: 160px; background: #eee; }
.faint { color: #aaa; } .off { color: #ccc; border: 0; }
.ring:focus { outline: 3px solid #0055ff; } .bare:focus { outline: none; }
</style></head><body><main>${body}</main></body></html>`;

async function scan(
  pages: Record<string, string>,
  robots?: { status: number; body: string },
) {
  const requested: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url!;
    requested.push(path);
    if (path === "/robots.txt" && robots)
      return void response.writeHead(robots.status).end(robots.body);
    const body = pages[path];
    if (!body) return void response.writeHead(404).end();
    response.writeHead(200, { "content-type": "text/html" }).end(body);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  try {
    const { dna } = await scanSite({
      url: "http://site.example/",
      resolve: async () => ({ address: "127.0.0.1", port }),
    });
    return { dna, requested };
  } finally {
    server.close();
  }
}

const section = `<section><h2>Heading</h2><p>Some words to read here.</p><a class="ring" href="/other">Go on</a></section>`;

it("reports contrast, focus and layout evidence for each page", async () => {
  const { dna } = await scan({
    "/": page(
      `${section}${section}<div class="cards"><div></div><div></div><div></div></div>
      <p class="faint">Too faint to read</p><button class="off" disabled>Inactive</button>
      <button class="bare">No ring</button><button></button><img src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=" width="20" height="20">`,
    ),
    "/other": page("<h1>Fine</h1><p>Nothing to fix here at all.</p>"),
  });
  const { audit } = dna.accessibility;
  expect(audit).toMatchObject({ checkedPages: 2, pagesWithProblems: 1 });
  const home = audit!.pages.find(({ path }) => path === "/")!;
  expect(home.contrast.failures).toEqual([
    {
      selector: "p.faint",
      text: "#aaaaaa",
      background: "#ffffff",
      ratio: 2.32,
      required: 4.5,
      fontSize: 16,
      fontWeight: 400,
      count: 1,
    },
  ]);
  expect(home).toMatchObject({ images: 1, imagesMissingAlt: 1 });
  expect(home.unnamedButtons).toBe(1);
  expect(home.focus?.samples).toContainEqual({
    selector: "a.ring",
    indicator: "outline: 3px solid rgb(0, 85, 255)",
  });
  expect(home.focus?.missing).toEqual(["button.bare"]);

  const layout = dna.layout!;
  expect(layout.grids[0]).toMatchObject({
    columns: 3,
    gap: 24,
    rowGap: 24,
    even: true,
    width: 1200,
  });
  expect(layout.pairs).toContainEqual(
    expect.objectContaining({
      from: "heading",
      to: "text",
      gap: 16,
      share: 0.67,
    }),
  );
  expect(layout.edges[0]).toMatchObject({ x: 120 });

  const markdown = renderDna(dna);
  expect(markdown).toContain("| `/` | `p.faint` | #aaaaaa | #ffffff | 2.32 |");
  expect(markdown).toContain("no visible change on `button.bare`");
  expect(markdown).toContain("| heading | text | 16px | 67% |");
}, 120_000);

it("reads only the requested page when robots.txt cannot be read", async () => {
  const pages = { "/": page(section), "/other": page("<h1>Other</h1>") };
  const broken = await scan(pages, { status: 503, body: "" });
  expect(broken.dna.pages.map(({ path }) => path)).toEqual(["/"]);
  expect(broken.requested).not.toContain("/other");
  expect(broken.dna.coverage.notes.join(" ")).toContain(
    "robots.txt could not be read",
  );
  const missing = await scan(pages, { status: 404, body: "" });
  expect(missing.requested).toContain("/other");
}, 120_000);
