import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { scanSite } from "../../packages/core/src/site.js";
import { renderDna } from "../../packages/dna/src/index.js";

const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><title>${title}</title><link rel="stylesheet" href="/site.css"></head>
<body><header><nav><a href="/">Home</a> <a href="/about">About</a> <a href="/private/x">Private</a> <a href="/logout">Log out</a></nav></header>
<main>${body}</main></body></html>`;

const css = `:root { --brand: #294dc4; }
body { margin: 0; font: 16px/1.5 Arial, sans-serif; color: #18243a; background: #f4f6fb; }
section { padding: 96px 24px; max-width: 960px; margin: 0 auto; }
h1 { font-size: 56px; }
.button { display: inline-block; padding: 12px 24px; border-radius: 8px; background: var(--brand); color: #fff; transition: background-color 150ms ease; }
.button:hover { background: #1f3a9a; }
.button:focus-visible { outline: 3px solid #294dc4; }
[data-theme="ocean"] { --brand: #006688; }
[data-theme="ocean"] .button { animation: rise 2s ease-in-out infinite; border-radius: 18px; }
@keyframes rise { from { transform: translateY(8px) } to { transform: translateY(0) } }
@media (prefers-reduced-motion: reduce) { .button { animation: none !important; transition: none; } }
body.theme-sand { background: #ffddaa; }
.dark .missing { color: white; }
@media (max-width: 600px) { h1 { font-size: 32px; } nav a { display: none; } }
@media (prefers-color-scheme: dark) { body { background: #101624; color: #eef1fa; } }`;

const files: Record<string, [type: string, body: string]> = {
  "/": [
    "text/html",
    page(
      "Fixture Co",
      `<section><h1>Build calmly</h1><p>You get what you need. Your work stays yours.</p><a class="button" href="/about">Get started</a></section>
       <section id="scripted"></section>
       <script>document.getElementById("scripted").innerHTML = '<h2>Added by script</h2><a href="/scripted-only">More</a>';</script>`,
    ),
  ],
  "/site.css": ["text/css", css],
  "/robots.txt": [
    "text/plain",
    "User-agent: *\nDisallow: /private\nSitemap: http://site.example/map.xml",
  ],
  "/map.xml": [
    "application/xml",
    "<urlset><url><loc>http://site.example/hidden</loc></url><url><loc>http://elsewhere.example/</loc></url></urlset>",
  ],
  "/hidden": [
    "text/html",
    page("Hidden", "<section><h1>Unlinked</h1></section>"),
  ],
  "/about": [
    "text/html",
    page(
      "About",
      `<section><h1>About us</h1><a href="/about?page=2&utm_source=test">Next</a></section>`,
    ),
  ],
  "/about?page=2": ["text/html", page("Next", "<h1>More</h1>")],
  "/scripted-only": [
    "text/html",
    page("Scripted", "<section><h1>Scripted page</h1></section>"),
  ],
  "/private/x": ["text/html", page("Private", "<h1>Secret</h1>")],
};

it("maps a site from its sitemap and links and writes its DNA", async () => {
  const requested: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    requested.push(path);
    const found = files[path];
    if (!found) return void response.writeHead(404).end();
    response.writeHead(200, { "content-type": found[0] }).end(found[1]);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;

  try {
    const { dna, shots } = await scanSite({
      url: "http://site.example/",
      resolve: async (url) => {
        if (new URL(url).hostname !== "site.example")
          throw new Error("Blocked.");
        return { address: "127.0.0.1", port };
      },
    });

    // Sitemap, linked and script-added pages are read; the rest is left alone.
    expect(dna.pages.map(({ path }) => path).sort()).toEqual([
      "/",
      "/about",
      "/about?page=2",
      "/hidden",
      "/scripted-only",
    ]);
    expect(requested).not.toContain("/private/x");
    expect(requested).not.toContain("/logout");
    expect(dna.coverage.notes.join(" ")).toContain("robots.txt");

    const color = (role: string) =>
      dna.color.colors.find((c) => c.role === role)?.hex;
    expect(color("background")).toBe("#f4f6fb");
    expect(color("accent")).toBe("#294dc4");
    expect(color("text")).toBe("#18243a");
    expect(dna.color.dark?.find((c) => c.role === "background")?.hex).toBe(
      "#101624",
    );
    const themes = dna.themes!.pages[0]!;
    expect(themes.variants.map((t) => t.name)).toEqual([
      "Default",
      "System dark",
      "ocean",
      "theme-sand",
    ]);
    const ocean = themes.variants[2]!;
    expect(ocean.styles["html · --brand"]).toBe("#006688");
    expect(ocean.styles["a.button · border-radius"]).toBe("18px");
    expect(ocean.motion["a.button · animation"]).toContain("rise");
    expect(ocean.motion["a.button · rise frames"]).toContain("translateY");
    expect(ocean.reduced).toEqual({});
    expect(themes.variants[3]!.styles["html · --brand"]).toBe("#294dc4");
    expect(dna.responsive.breakpoints).toEqual([600]);
    expect(
      dna.responsive.viewports.map((v) => [v.width, v.headingSize, v.navLinks]),
    ).toEqual([
      [1440, 56, 4],
      [768, 56, 4],
      [390, 32, 0],
    ]);
    expect(dna.components.states.map(({ state }) => state)).toEqual(
      expect.arrayContaining(["hover", "focus-visible"]),
    );
    expect(dna.motion.durations).toEqual([150]);
    expect(dna.variables["--brand"]).toBe("#294dc4");
    expect(shots.length).toBeGreaterThanOrEqual(3);

    const markdown = renderDna(dna);
    for (const heading of [
      "## Design philosophy",
      "## Themes",
      "## UX principles",
      "## Components",
      "## Responsive behavior",
    ])
      expect(markdown).toContain(heading);
    expect(markdown).toContain("--color-accent: #294dc4;");
  } finally {
    server.close();
  }
}, 120_000);
