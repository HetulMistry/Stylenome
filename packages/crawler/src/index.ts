import { DomUtils, parseDocument } from "htmlparser2";
import { fixtureUrl } from "@stylenome/contracts";
import { DomainError } from "@stylenome/errors";
import { normalizeUrl } from "@stylenome/security";

export * from "./scrape.js";

export const fixture = {
  url: fixtureUrl,
  html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Fixture Studio</title>
<meta name="description" content="Controlled design extraction fixture">
<link rel="canonical" href="https://stylenome.test/"><link rel="icon" href="/mark.svg">
<style>
:root { --ink: #18243a; --paper: #f4f6fb; --accent: #294dc4; color-scheme: light dark; }
body { margin: 0; color: var(--ink); background: var(--paper); font: 16px Arial, sans-serif; }
main { padding: 24px; max-width: 720px; }
h1 { font-size: 32px; line-height: 1.2; }
article { padding: 16px; background: white; border-radius: 8px; }
button { color: white; background: var(--accent); padding: 8px 16px; border: 0; transition: background-color 150ms ease; }
@media (max-width: 600px) { main { padding: 16px; } }
@media (prefers-color-scheme: dark) { :root { --ink: #f4f6fb; --paper: #18243a; } article { background: #202e49; } }
</style></head><body><main><h1>Fixture Studio</h1>
<article><h2>Brand colors</h2><p>Fixture content for computed style extraction.</p><button type="button">Example action</button></article>
</main></body></html>`,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path fill="#294dc4" d="M0 0h8v8H0z"/></svg>',
} as const;

export function resolveFixture(input: string) {
  if (normalizeUrl(input).href !== fixture.url) {
    throw new DomainError(
      "FIXTURE_ONLY",
      "This build scans the bundled fixture at https://stylenome.test/.",
    );
  }
  return fixture;
}

export function readMetadata(html: string, sourceUrl: string) {
  const { children } = parseDocument(html);
  const title = DomUtils.findOne((node) => node.name === "title", children);
  const first = (tag: string, attribute: string, value: string) =>
    DomUtils.findOne(
      (node) =>
        node.name === tag && node.attribs[attribute]?.toLowerCase() === value,
      children,
    )?.attribs;
  const reference = (value: string | undefined) => {
    if (!value) return null;
    try {
      return normalizeUrl(new URL(value, sourceUrl).href).href;
    } catch {
      return null;
    }
  };
  return {
    title: title ? DomUtils.textContent(title).trim().slice(0, 300) : "",
    description:
      first("meta", "name", "description")?.content?.slice(0, 1000) ?? null,
    canonical: reference(first("link", "rel", "canonical")?.href),
    assets: [
      reference(first("link", "rel", "icon")?.href),
      reference(first("meta", "property", "og:image")?.content),
    ].filter((asset): asset is string => asset !== null),
  };
}
