import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { expect, it } from "vitest";
import { scanSite } from "../../packages/core/src/site.js";

const links = (...paths: string[]) =>
  paths.map((path) => `<a href="${path}">Go</a>`).join(" ");
// Pages past the first four are read side by side, and answer out of order.
const pages: Record<string, { body: string; delay?: number }> = {
  "/": { body: links("/a", "/b", "/c", "/slow", "/moved", "/target", "/gone") },
  "/a": { body: "A" },
  "/b": { body: "B" },
  "/c": { body: "C" },
  "/slow": { body: links("/late"), delay: 900 },
  "/target": { body: links("/deep") },
  "/late": { body: "Late" },
  "/deep": { body: "Deep" },
};

it("gives the same design file however many pages are open", async () => {
  const server = createServer(async (request, response) => {
    const path = request.url ?? "/";
    if (path === "/moved")
      return void response.writeHead(302, { location: "/target" }).end();
    // Two sheets with the same variable: the first page to ask must win.
    if (path === "/slow.css" || path === "/target.css")
      return void response
        .writeHead(200, { "content-type": "text/css" })
        .end(
          `:root { --accent: ${path === "/slow.css" ? "#111111" : "#222222"} }`,
        );
    const page = pages[path];
    if (!page) return void response.writeHead(404).end();
    await wait(page.delay ?? 0);
    const sheet = `<link rel="stylesheet" href="${path}.css">`;
    response
      .writeHead(200, { "content-type": "text/html" })
      .end(
        `<!doctype html><title>${path}</title>${/slow|target/.test(path) ? sheet : ""}<h1>${path}</h1><p>${page.body}</p>`,
      );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  const scan = async (pagesAtOnce: number) => {
    const { dna } = await scanSite({
      url: "http://site.example/",
      pagesAtOnce,
      resolve: async () => ({ address: "127.0.0.1", port }),
    });
    return { ...dna, capturedAt: null };
  };
  try {
    const [one, three] = await Promise.all([scan(1), scan(3)]);
    expect(three).toEqual(one);
    // The redirect and its target are one page, and the missing page is noted.
    expect(three.pages.map(({ path }) => path).sort()).toEqual(
      Object.keys(pages).sort(),
    );
    expect(three.variables["--accent"]).toBe("#111111");
    expect(three.coverage.notes).toContain("1 linked pages could not be read.");
  } finally {
    server.close();
  }
}, 120_000);
