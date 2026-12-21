import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { withRevealedPage } from "@stylenome/core";
import { computedStyles } from "@stylenome/extractor";
import { generate } from "@stylenome/generator";
import { resolvePublicDestination } from "@stylenome/security";

// Two controlled local servers: "site.test" is routed to the first one, and the
// second stands in for a private service that a page must never reach.
let privateHits = 0;
let redirects = 0;
const privateServer = createServer((_, response) => {
  privateHits++;
  response.end("private");
});
const site = createServer((request, response) => {
  if (request.url === "/redirect") {
    redirects++;
    response.writeHead(302, { location: privateUrl() }).end();
  } else if (request.url === "/missing") {
    response.writeHead(404).end("Not found");
  } else {
    response.setHeader("content-type", "text/html");
    response.end(`<!doctype html><title>Controlled site</title>
      <link rel="stylesheet" href="${privateUrl()}style.css">
      <body style="color: rgb(1, 2, 3)"><h1>Heading</h1>
      <img src="${privateUrl()}image.png"><img src="/redirect"><iframe src="${privateUrl()}"></iframe>
      <script>document.body.style.color = "rgb(9, 9, 9)"</script></body>`);
  }
});
const port = (server: typeof site) => (server.address() as AddressInfo).port;
const privateUrl = () => `http://127.0.0.1:${port(privateServer)}/`;
const resolve = async (url: URL) =>
  url.hostname === "site.test"
    ? { address: "::1", alternatives: ["127.0.0.1"], port: port(site) }
    : resolvePublicDestination(url);
const signal = () => AbortSignal.timeout(40_000);

beforeAll(async () => {
  for (const server of [site, privateServer])
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});
beforeEach(() => {
  redirects = 0;
  privateHits = 0;
});
afterAll(() => {
  site.close();
  privateServer.close();
});

it("falls back to the reachable address while its private subresources stay blocked", async () => {
  const { snapshot } = await withRevealedPage(
    "http://site.test/",
    (page) =>
      computedStyles.extract(page, { sourceUrl: page.url(), signal: signal() }),
    signal(),
    resolve,
  );
  const system = generate(snapshot, "page-design-observations");
  expect(snapshot.metadata.title).toBe("Controlled site");
  // Page scripts run, so the color set by the inline script is the one read.
  expect(system.colors[0]?.value).toBe("#090909");
  // The image's redirect was served, so what stopped it was the next hop.
  expect(redirects).toBe(1);
  expect(privateHits).toBe(0);
});

it.each(["redirect", "missing"])("rejects a %s response", async (path) => {
  await expect(
    withRevealedPage(
      `http://site.test/${path}`,
      async () => undefined,
      signal(),
      resolve,
    ),
  ).rejects.toMatchObject({
    code: path === "redirect" ? "PAGE_UNAVAILABLE" : "PAGE_REFUSED",
  });
  expect(privateHits).toBe(0);
});

it("blocks direct navigation to a loopback service", async () => {
  await expect(
    withRevealedPage(privateUrl(), async () => undefined, signal()),
  ).rejects.toMatchObject({ code: "PAGE_UNAVAILABLE" });
  expect(privateHits).toBe(0);
});
