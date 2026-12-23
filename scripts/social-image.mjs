/** Draws the sharing images and the touch icon. Build the web app first. */
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const root = new URL("../", import.meta.url);
const web = new URL("apps/web/", root);
const font = await readFile(
  new URL(
    "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
    web,
  ),
  "base64",
);
const icon = await readFile(new URL("public/icon.svg", web), "utf8");
const mark = icon.replace(/<rect[^>]*>/, "");
// The hero's ribbon, as the landing page draws it.
const landing = await readFile(
  new URL("dist/client/index.html", web),
  "utf8",
).catch(() => "");
const ribbon = /<svg viewBox="0 0 640 480".*?<\/svg>/s.exec(landing)?.[0];
if (!ribbon) throw new Error("Run bun run build first.");

const headline = "Extract a<br>website’s<br>design DNA.";
const tagline = "Open source and self-hosted";

/** `inset` is the margin around the text, `art` the ribbon's position. */
const card = ({
  title,
  note,
  size,
  inset: [x, y],
  art,
  width,
  height,
}) => `<style>
@font-face { font-family: Geist; src: url(data:font/woff2;base64,${font}); font-weight: 100 900; }
* { margin: 0; box-sizing: border-box; }
body { width: ${width}px; height: ${height}px; overflow: hidden; position: relative; background: #121215; color: #ececf0; font-family: Geist; }
body::before { content: ""; position: absolute; inset: 0 0 0 440px; background: radial-gradient(#34343b 1.4px, transparent 1.6px) 0 0 / 24px 24px; mask-image: radial-gradient(ellipse, #000 35%, transparent 72%); }
.ribbon { position: absolute; left: ${art.left}px; top: ${art.top}px; width: ${art.width}px; }
.ribbon > svg { display: block; overflow: visible; }
.guides { stroke: #c3c3cc; }
.signals { display: none; }
.label { position: absolute; translate: 0 -50%; display: flex; align-items: center; gap: 12px; padding: 12px 18px; border: 1px solid #34343b; border-radius: 12px; background: #1a1a1e; font-size: 24px; font-weight: 500; letter-spacing: -.02em; }
.label i { width: 26px; height: 26px; border-radius: 6px; background: #294dc4; }
.brand { position: absolute; left: ${x}px; top: ${y}px; display: flex; align-items: center; gap: 12px; font-size: 38px; font-weight: 600; letter-spacing: -.05em; }
.brand svg { width: 54px; margin-left: -7px; }
h1 { position: absolute; left: ${x}px; top: ${y + 122}px; width: 430px; font-size: ${size}px; font-weight: 550; line-height: 1.02; letter-spacing: -.05em; text-wrap: balance; }
p { position: absolute; left: ${x}px; bottom: ${y}px; color: #c3c3cc; font-size: 30px; line-height: 1.3; letter-spacing: -.02em; }
</style>
<div class="ribbon">${ribbon}
  <span class="label" style="right:73%;top:20.833%">Arial</span>
  <span class="label" style="right:78%;top:79.58%"><i></i>#294DC4</span>
  <span class="label" style="left:80%;top:72.083%">16px</span>
</div>
<div class="brand">${mark}Stylenome</div>
<h1>${title}</h1>
<p>${note}</p>`;

const page = {
  width: 1200,
  height: 630,
  inset: [64, 56],
  art: { left: 494, top: 44, width: 712 },
};
// GitHub crops up to 80 pixels from each edge.
const repository = {
  width: 1280,
  height: 640,
  inset: [88, 88],
  art: { left: 516, top: 56, width: 680 },
};

const guides = new URL("src/pages/guides/", web);
const guideCards = [];
for (const file of await readdir(guides)) {
  if (!file.endsWith(".md")) continue;
  const text = await readFile(new URL(file, guides), "utf8");
  const title = /^title: (.+)$/m.exec(text)?.[1];
  if (!title) throw new Error(`${file} has no title.`);
  guideCards.push({
    ...page,
    path: `apps/web/public/social/${file.slice(0, -3)}.png`,
    html: card({ ...page, title, note: "Guide", size: 54 }),
  });
}

const images = [
  {
    ...page,
    path: "apps/web/public/social.png",
    html: card({ ...page, title: headline, note: tagline, size: 78 }),
  },
  ...guideCards,
  {
    ...repository,
    path: "docs/assets/social-preview.png",
    html: card({ ...repository, title: headline, note: tagline, size: 70 }),
  },
  {
    width: 180,
    height: 180,
    path: "apps/web/public/apple-touch-icon.png",
    // iOS rounds the corners itself.
    html: `<style>*{margin:0}svg{display:block}</style>${icon.replace(' rx="8"', "")}`,
  },
];

await mkdir(new URL("apps/web/public/social/", root), { recursive: true });
const browser = await chromium.launch();
try {
  for (const { path, width, height, html } of images) {
    const tab = await browser.newPage({ viewport: { width, height } });
    await tab.setContent(html);
    await tab.evaluate("document.fonts.ready");
    const { size } = await sharp(await tab.screenshot())
      .png({ palette: true, quality: 100, effort: 10 })
      .toFile(fileURLToPath(new URL(path, root)));
    console.log(`${path} ${Math.round(size / 1024)} KB`);
    await tab.close();
  }
} finally {
  await browser.close();
}
