import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  renderPage,
  renderReport,
  scrapeSite,
  withRevealedPage,
} from "../../packages/core/src/index.js";
import type { ScrapeReport } from "../../packages/core/src/index.js";

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><title>${title}</title>
<meta name="description" content="Meta words"></head><body>${body}</body></html>`;

// Each block hides its text the way animated sites do.
const home = page(
  "Animated",
  `<style>
  section { min-height: 900px; }
  .fade { opacity: 0; transform: translateY(40px); transition: opacity .4s; }
  .fade.in { opacity: 1; transform: none; }
  [data-aos] { opacity: 0; }
  .label::after { content: "Drawn by CSS"; }
</style>
<h1 id="rotate">First headline</h1>
<section><img src="/x.png" alt="Picture words"><span class="label"></span>
  <p><span>Sp</span><span>lit </span><b>word</b></p>
  <p style="display:none">Hidden words</p>
  <div role="tablist"><button role="tab" id="tab">Tab</button></div><div id="panel">Panel one</div>
  <details><summary>Question</summary>Answer words</details>
  <ul id="list"><li>Item one</li></ul><button id="more">Load more</button>
</section>
<section><p class="fade">Revealed on scroll, reversed on exit</p></section>
<section><p id="lazy">Placeholder</p></section>
<section><p data-aos="up">Never triggered words</p></section>
<section id="host"></section>
<a href="/list?page=2&utm_source=x">Next</a> <a href="/private">Private</a> <a href="/file.pdf">PDF</a>
<a href="http://elsewhere.example/">Away</a>
<script>
  setTimeout(() => { rotate.textContent = "Second headline"; }, 100);
  tab.onclick = () => { panel.textContent = "Panel two"; };
  more.onclick = () => { list.insertAdjacentHTML("beforeend", "<li>Item two</li>"); more.remove(); };
  new IntersectionObserver((entries) => {
    for (const e of entries) e.target.classList.toggle("in", e.isIntersecting);
  }).observe(document.querySelector(".fade"));
  new IntersectionObserver((entries, self) => {
    if (entries[0].isIntersecting) { lazy.textContent = "Lazy words"; self.disconnect(); }
  }).observe(lazy);
  host.attachShadow({ mode: "open" }).innerHTML = "<p>Shadow words</p><a href='/shadow'>Shadow link</a>";
</script>`,
);

const files: Record<string, string> = {
  "/": home,
  "/robots.txt": "User-agent: *\nDisallow: /private",
  "/list?page=2": page("Second", "<p>Page two words</p>"),
  "/shadow": page("Shadow", "<p>Reached from a shadow root</p>"),
};

const resolve = async (url: URL) => {
  if (url.hostname !== "site.example") throw new Error("Blocked.");
  const { port } = server.address() as AddressInfo;
  return { address: "127.0.0.1", port };
};

const server = createServer((request, response) => {
  const found = files[request.url ?? "/"];
  if (!found) return void response.writeHead(404).end();
  response.writeHead(200, { "content-type": "text/html" }).end(found);
});
let report: ScrapeReport;
const texts = new Map<string, string>();

beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  report = await scrapeSite({
    url: "http://site.example/",
    resolve,
    onPage: (scraped) => {
      texts.set(new URL(scraped.url).pathname, renderPage(scraped));
    },
  });
}, 120_000);
afterAll(() => {
  server.close();
});

it("reads text behind animations, scrolling and clicks", () => {
  for (const words of [
    "First headline",
    "Second headline",
    "Picture words",
    "Drawn by CSS",
    "Split word",
    "Hidden words",
    "Panel one",
    "Panel two",
    "Answer words",
    "Item two",
    "Revealed on scroll, reversed on exit",
    "Lazy words",
    "Never triggered words",
    "Shadow words",
    "Meta words",
  ])
    expect(texts.get("/")).toContain(words);
});

it("crawls queries and shadow links and reports what it left out", () => {
  expect(report.pages.map(({ url }) => url).sort()).toEqual([
    "http://site.example/",
    "http://site.example/list?page=2",
    "http://site.example/shadow",
  ]);
  expect(report.blockedByRobots).toEqual(["http://site.example/private"]);
  expect(report.files).toEqual(["http://site.example/file.pdf"]);
  expect(report.external).toEqual(["http://elsewhere.example/"]);
  expect(renderReport(report)).toContain("/private");
});

it("leaves scroll effects visible for the design scan", async () => {
  const opacity = await withRevealedPage(
    "http://site.example/",
    (shown) =>
      shown.evaluate(() =>
        Array.from(
          document.querySelectorAll(".fade, [data-aos]"),
          (element) => getComputedStyle(element).opacity,
        ),
      ),
    AbortSignal.timeout(40_000),
    resolve,
  );
  expect(opacity).toEqual(["1", "1"]);
});
