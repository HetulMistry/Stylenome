/** Draws everyone who has contributed on GitHub, for the README. Writes to the given path. */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const [output] = process.argv.slice(2);
if (!output) throw new Error("Usage: node scripts/contributors.mjs <file.svg>");

const hero = await readFile(
  new URL("../docs/assets/hero-light.svg", import.meta.url),
  "utf8",
);
const ribbon = [...hero.matchAll(/#face" fill="(#\w{6})"/g)].map(
  ([, color]) => color,
);
const half = Math.floor(ribbon.length / 2);
const ticks = 36;
const size = 44;
const gap = 8;
const perRow = 15;

async function get(url, headers) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${url} returned ${response.status}.`);
  return response;
}

/** The login picks the colors, ripple and lean, so a person's ring never changes. */
function ring(login) {
  const seed = createHash("sha256").update(login).digest();
  const start = Math.round(((seed[0] % 4) / 3) * half);
  const waves = [0, 2, 3, 6, 9, 12][seed[7] % 6];
  const lean = seed[1] % 2 ? 24 : -24;
  return Array.from({ length: ticks }, (_, i) => {
    const along = 1 - Math.abs((i / ticks) * 2 - 1);
    const color = ribbon[start + Math.round(along * (half - 1))];
    const length = waves
      ? 8 + 3 * Math.cos((i / ticks) * Math.PI * 2 * waves)
      : 10;
    const height = length.toFixed(1);
    return `<rect x="-2.5" y="-${height}" width="5" height="${height}" rx="2" opacity=".75" fill="${color}" transform="rotate(${(i * 360) / ticks}) translate(0 -75) rotate(${lean})"/>`;
  }).join("");
}

// shortcut: shows the first 100 contributors, add paging when there are more.
const response = await get(
  `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY ?? "HetulMistry/Stylenome"}/contributors?per_page=100`,
  process.env.GITHUB_TOKEN
    ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
    : {},
);
const people = (await response.json()).filter(({ type }) => type === "User");
if (!people.length) throw new Error("GitHub returned no contributors.");

const faces = await Promise.all(
  people.map(async ({ login, avatar_url }, i) => {
    const avatar = new URL(avatar_url);
    avatar.searchParams.set("s", "160");
    const picture = await sharp(await (await get(avatar)).arrayBuffer())
      .resize(160, 160)
      .flatten({ background: "#fff" })
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer();
    const x = (i % perRow) * (size + gap) + size / 2;
    const y = Math.floor(i / perRow) * (size + gap) + size / 2;
    return `<g transform="translate(${x} ${y}) scale(${size / 176})">${ring(login)}<image x="-71" y="-71" width="142" height="142" clip-path="url(#circle)" href="data:image/jpeg;base64,${picture.toString("base64")}"/></g>`;
  }),
);

const width = Math.min(people.length, perRow) * (size + gap) - gap;
const height = Math.ceil(people.length / perRow) * (size + gap) - gap;
await writeFile(
  output,
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><clipPath id="circle"><circle r="68"/></clipPath>${faces.join("")}</svg>\n`,
);
console.log(`Drew ${people.map(({ login }) => login).join(", ")}.`);
