import { expect, it } from "vitest";
import {
  canonicalUrl,
  guideMarkdown,
  jsonLd,
  llmsTxt,
  robotsTxt,
  sitemapXml,
} from "../../apps/web/lib/site.js";

const site = new URL("https://stylenome.example");

it("gives each page one address", () => {
  expect(canonicalUrl("/", site)).toBe("https://stylenome.example/");
  for (const path of ["/guides", "/guides/"])
    expect(canonicalUrl(path, site)).toBe("https://stylenome.example/guides/");
});

it("lists pages only when the site has a public address", () => {
  const pages = [{ path: "/" }, { path: "/guides/a/", updated: "2026-12-23" }];
  expect(robotsTxt(site)).toContain(
    "Sitemap: https://stylenome.example/sitemap.xml",
  );
  expect(sitemapXml(pages, site)).toContain(
    "<loc>https://stylenome.example/guides/a/</loc><lastmod>2026-12-23</lastmod>",
  );
  expect(robotsTxt()).toMatch(/Allow: \/api\/v1\/auth\/session\$/);
  expect(robotsTxt()).not.toContain("Sitemap");
  expect(sitemapXml(pages)).not.toContain("<loc>");
});

const guide = {
  title: "A guide",
  name: "Guide",
  description: "What it covers.",
  updated: "2026-12-30",
};

it("writes a guide as Markdown with links that work elsewhere", () => {
  const body =
    "\nSee [one](/guides/b-c/), [two](/signup) and [three](https://a.test/).\n";
  expect(guideMarkdown(guide, body, site)).toBe(
    "# A guide\n\n> What it covers.\n\nUpdated 2026-12-30.\n\nSee [one](https://stylenome.example/guides/b-c.md), [two](https://stylenome.example/signup) and [three](https://a.test/).\n",
  );
});

it("describes only a public site in llms.txt", () => {
  const guides = [{ ...guide, markdown: "/guides/a.md" }];
  const text = llmsTxt(guides, site);
  expect(text).toMatch(
    /^# Stylenome\n\n> .+\n\nBase URL: https:\/\/stylenome\.example\/\n/,
  );
  expect(text).toContain("- [A guide](/guides/a.md): What it covers.");
  expect(llmsTxt(guides)).toBe("# Stylenome\n");
});

it("keeps structured data inside its script element", () => {
  const text = jsonLd([{ name: "</script><b>" }]);
  expect(text).not.toContain("<");
  expect(JSON.parse(text)["@graph"][0].name).toBe("</script><b>");
});
