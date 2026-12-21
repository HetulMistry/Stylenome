/**
 * Times a site scan with one page at a time against several, on a generated site
 * served from this computer, and checks that both give the same design file.
 * Usage: node benchmarks/crawl.mjs [pages] [pages at once, repeated]
 */
import { createServer } from "node:http";
import { clearInterval, setInterval } from "node:timers";
import { setTimeout as wait } from "node:timers/promises";
import { scanSite } from "../packages/core/dist/index.js";

const pages = Number(process.argv[2] ?? 12);
const modes = process.argv.slice(3).map(Number);
const card = (page, index) =>
  `<article class="card"><h3>Card ${index}</h3><p>Page ${page} says something about item ${index}.</p><a class="button" href="/p/${(page + index) % pages}">Read more</a></article>`;
const html = (page) => `<!doctype html><html lang="en"><head>
<title>Page ${page}</title><link rel="stylesheet" href="/site.css"></head><body>
<header><nav><a href="/">Home</a></nav></header><main><section><h1>Page ${page}</h1>
${Array.from({ length: 24 }, (_, index) => card(page, index + 1)).join("")}
</section></main></body></html>`;
const css = `body{margin:0;font:16px/1.5 "Helvetica Neue",Arial,sans-serif;color:#18243a;background:#f4f6fb}
section{padding:96px 24px;max-width:960px;margin:auto;display:grid;gap:24px;grid-template-columns:repeat(3,1fr)}
.card{padding:16px;background:#fff;border-radius:8px;box-shadow:0 1px 2px rgba(0,0,0,.2)}
.button{display:inline-block;padding:12px 24px;border-radius:8px;background:#294dc4;color:#fff}
.button:hover{background:#1f3a9a}`;

const server = createServer(async (request, response) => {
  // About the answer time of a remote site.
  await wait(80);
  const url = request.url ?? "/";
  const page = url === "/" ? 0 : Number(/^\/p\/(\d+)$/.exec(url)?.[1] ?? NaN);
  if (url === "/site.css")
    response.writeHead(200, { "content-type": "text/css" }).end(css);
  else if (page < pages)
    response.writeHead(200, { "content-type": "text/html" }).end(html(page));
  else response.writeHead(404).end();
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const { port } = server.address();

let first;
for (const pagesAtOnce of modes.length ? modes : [1, 3]) {
  const start = performance.now();
  let peak = 0;
  const sampler = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage.rss());
  }, 200);
  const { dna } = await scanSite({
    url: "http://site.example/",
    maxPages: pages,
    pagesAtOnce,
    resolve: async () => ({ address: "127.0.0.1", port }),
  });
  clearInterval(sampler);
  const result = JSON.stringify({ ...dna, capturedAt: null });
  first ??= result;
  console.log(
    JSON.stringify({
      pagesAtOnce,
      pages: dna.coverage.scanned,
      seconds: +((performance.now() - start) / 1000).toFixed(1),
      nodePeakRssMb: Math.round(peak / 1e6),
      sameResult: result === first,
    }),
  );
}
server.close();
