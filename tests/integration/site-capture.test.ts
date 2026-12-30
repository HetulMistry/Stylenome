import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { scanSite } from "../../packages/core/src/site.js";
import {
  cssTokens,
  renderDeveloperDocs,
  renderDna,
} from "../../packages/dna/src/index.js";

async function scan(files: Record<string, [type: string, body: string]>) {
  const server = createServer((request, response) => {
    const found = files[request.url ?? "/"];
    if (!found) return void response.writeHead(404).end();
    response.writeHead(200, { "content-type": found[0] }).end(found[1]);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  try {
    const { dna } = await scanSite({
      url: "http://site.example/",
      maxPages: 1,
      resolve: async () => ({ address: "127.0.0.1", port }),
    });
    return dna;
  } finally {
    server.close();
  }
}

const css = `
:root { --line: rgb(255 255 255 / .12); --glow: oklch(0.7 0.2 45); }
@layer base { body { margin: 0; background: #000; color: rgba(255,255,255,.92); font: 16px/1.5 __Inter_a1b2c3, __Inter_Fallback_a1b2c3, sans-serif } }
.wrap { max-width: 1000px; margin: auto; padding: 96px 24px }
h1 { font-size: 64px } h2 { font-size: 32px }
.muted { color: rgba(255,255,255,.6) }
.card { background: rgba(255,255,255,.06); border: 1px solid var(--line); border-radius: 16px; padding: 24px; width: 300px; min-height: 120px;
  box-shadow: 0 0 #0000, 0 0 #0000, 0 8px 24px lab(0 0 0 / .5) }
.btn { background: #ff6600; color: #000; border: 0; border-radius: 999px; padding: 12px 24px; height: 44px; --tw-x: 1; font-size: 15px; transition: background-color .2s, opacity .1s }
.btn { &:hover { @media (min-width: 1px) { background-color: var(--glow) } } &:focus-within { color: red } }
.md\\:up:active:not(:disabled) { opacity: .8 }
.icon { width: 40px; height: 40px; background: #333; border-radius: 4px; padding: 0 }
a { color: #ccc }
.ghost { color: #eee; background: none; border: 0; border-radius: 0; padding: 8px }
.tiny { font-size: 14px }
#onetrust-consent-sdk { position: fixed; bottom: 0; left: 0; right: 0; background: #0b5fff; padding: 40px }
#onetrust-consent-sdk button { background: #00ff00; padding: 20px }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden }
@media (max-width: 767.98px) { h1 { font-size: 40px } }
@media (width >= 48rem) { h2 { letter-spacing: -1px } }
@media not all and (min-width: 1024px) { .wrap { padding: 48px 16px } }
.quote::before { content: "} .fake:hover { color: red"; }
.dark-only { display: none }`;

const html = `<!doctype html><html lang="en"><head><title>Night</title><link rel="stylesheet" href="/s.css"></head><body>
<header><nav><a href="/">Home</a></nav></header>
<main><div class="wrap"><a class="sr" href="#x">Skip to content</a>
<h1>A dark product</h1><p>${"Readable body text for people. ".repeat(12)}</p><p class="muted">${"Quieter text. ".repeat(12)}</p>
<h2 class="tiny">Label</h2><h2>A proper section heading</h2><h3 class="tiny">Small</h3>
<div class="card"><h3>Card</h3><p>Text in a card</p></div>
<button class="btn md:up">Buy it</button> <button class="btn md:up">Try it</button>
<button class="icon"><svg width="16" height="16"><rect width="16" height="16"/></svg></button><button class="icon"></button><button class="icon"></button>
<button class="ghost">Cancel</button><button class="ghost">Close</button><button class="ghost">Later</button><button class="ghost">Never</button>
</div></main>
<div id="onetrust-consent-sdk"><p>We use cookies</p><button>Accept</button><button>Reject</button><button>More</button></div>
</body></html>`;

it("measures a dark, translucent site as people see it", async () => {
  const dna = await scan({
    "/": ["text/html", html],
    "/s.css": ["text/css", css],
  });
  const role = (name: string) =>
    dna.color.colors.find((c) => c.role === name)?.hex;
  expect(role("background")).toBe("#000000");
  expect(role("text")).toBe("#ebebeb");
  expect(role("muted")).toBe("#999999");
  expect(role("accent")).toBe("#ff6600");
  // The same black is the page and the text on the accent.
  expect(role("accent-text")).toBe("#000000");
  expect(role("surface")).toBe("#0f0f0f");
  expect(role("border")).toBe("#2c2c2c");

  // The consent banner is not part of the design.
  const text = JSON.stringify(dna);
  expect(text).not.toContain("#00ff00");
  expect(text).not.toContain("#0b5fff");
  expect(dna.voice.actions).not.toContain("Accept");

  expect(dna.typography.families[0]).toMatchObject({
    name: "Inter",
    stack: "'Inter', sans-serif",
  });
  const size = (name: string) =>
    dna.typography.scale.find((s) => s.role === name)?.size;
  expect([size("h1"), size("h2"), size("body")]).toEqual([64, 32, 16]);

  expect(dna.shape.pill).toBe(true);
  expect(dna.shape.cardRadius).toBe(16);
  expect(dna.shape.shadows).toEqual(["rgba(0, 0, 0, 0.5) 0px 8px 24px 0px"]);
  expect(dna.responsive.breakpoints).toEqual([768, 1024]);

  const button = dna.components.components.find((c) => c.kind === "button")!;
  expect(button.count).toBe(9);
  const [primary] = button.variants;
  expect(primary).toMatchObject({
    count: 2,
    style: {
      background: "var(--color-accent)",
      color: "var(--color-accent-text)",
      "border-radius": "9999px",
      height: "44px",
    },
  });
  // Nested rules, media queries inside them and escaped names are all read.
  expect(primary!.states).toEqual([
    expect.objectContaining({
      state: "hover",
      declarations: expect.stringMatching(/^background-color: #[\da-f]{6}$/),
    }),
    expect.objectContaining({ state: "active", declarations: "opacity: 0.8" }),
  ]);
  expect(dna.components.states.map(({ state }) => state)).toEqual([
    "hover",
    "active",
  ]);
  expect(dna.motion.durations.toSorted()).toEqual([100, 200]);
  expect(dna.accessibility.contrastFailures).toBe(0);
  expect(dna.accessibility.focusStyles).toBe(false);
}, 60_000);

it("finds dark mode behind a class and ignores a class that hides the page", async () => {
  const dna = await scan({
    "/": [
      "text/html",
      `<!doctype html><title>Class</title><style>
      body { margin: 0; background: #fff; color: #111 }
      .dark body { background: #101010; color: #eee }
      [data-theme="dark"] body { background: #101010; color: #eee }
      .theme-preview main > * { display: none } .theme-preview body { background: #abc }
      a { color: #0055ff }</style><main>${"<p>Some text for people</p>".repeat(8)}<a href="#">Link</a></main>`,
    ],
  });
  expect(dna.color.dark?.find((c) => c.role === "background")?.hex).toBe(
    "#101010",
  );
  expect(dna.themes!.pages[0]!.variants).toMatchObject([
    { name: "Default" },
    { name: "dark", trigger: 'html.dark, html[data-theme="dark"]' },
  ]);
}, 60_000);

it("is not misled by tabs, clickable cards and small dark tweaks", async () => {
  const dna = await scan({
    "/": [
      "text/html",
      `<!doctype html><title>Pills</title><style>
      body { margin: 0; background: #fff; color: #111; font: 16px sans-serif }
      button { background: none; border: 0; border-radius: 0; padding: 8px 16px }
      .tab { border-bottom: 1px solid #ccc }
      .cta { background: #0055ff; color: #fff; border-radius: 999px; height: 40px }
      .overlay { display: block; width: 300px; height: 400px; background: #eee }
      .logo { color: #0055ff }
      @media (prefers-color-scheme: dark) { .logo { color: #3377ff } }</style>
      <nav>${"<button class=tab>Tab</button>".repeat(6)}</nav>
      <main><p class="logo">Logo</p><p>Some text for people</p>
      <button class="cta">Start</button><button class="cta">Start</button>
      ${"<button class=overlay>Open the card</button>".repeat(5)}</main>
      <script>/* tall */ document.body.style.minHeight = "5000px"</script>`,
    ],
  });
  expect(dna.shape.pill).toBe(true);
  expect(dna.color.dark).toBeNull();
  const button = dna.components.components.find((c) => c.kind === "button")!;
  expect(button.count).toBe(8);
  // A tall page also comes in parts that an AI model can read.
  expect(dna.screenshots[0]).toMatchObject({
    file: "1-1440.jpg",
    tiles: ["1-1440-p1.jpg", "1-1440-p2.jpg", "1-1440-p3.jpg"],
  });
}, 60_000);

it.each([
  ["transparent", ".label { color: transparent }", undefined],
  [
    "hidden by its fill",
    ".label { color: #f2f6fa; -webkit-text-fill-color: transparent }",
    undefined,
  ],
  // A brand pair below 4.5 is still what people see.
  ["plain", ".label { color: #8a8a8a; background: none }", "#8a8a8a"],
])(
  "reads the painted color of a button label that is %s",
  async (_, label, expected) => {
    const dna = await scan({
      "/": [
        "text/html",
        `<!doctype html><title>Gradient</title><style>
        body { margin: 0; background: #0d0f14; color: #f2f6fa; font: 16px sans-serif }
        .cta { display: inline-flex; background: #fff; border-radius: 999px; padding: 8px 16px }
        .label { background: linear-gradient(90deg, #3245ff, #b845ed); background-clip: text }
        ${label}</style>
        <main><h1>Build it</h1><p>Some text for people</p>
        <a class="cta" href="#"><span class="label">Get started</span></a></main>`,
      ],
    });
    const role = (name: string) =>
      dna.color.colors.find((c) => c.role === name)?.hex;
    expect(role("accent")).toBe("#ffffff");
    expect(role("accent-text")).toBe(expected);
    const button = dna.components.components.find((c) => c.kind === "button")!;
    expect(button.variants[0]!.style.color).toBe(
      expected && "var(--color-accent-text)",
    );
    for (const file of [
      renderDna(dna),
      cssTokens(dna),
      renderDeveloperDocs(dna),
    ])
      expect(file.includes("accent-text")).toBe(Boolean(expected));
  },
  60_000,
);
