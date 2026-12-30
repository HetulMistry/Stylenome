import { expect, it } from "vitest";
import {
  canonicalUrl,
  jsonLd,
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

it("keeps structured data inside its script element", () => {
  const text = jsonLd([{ name: "</script><b>" }]);
  expect(text).not.toContain("<");
  expect(JSON.parse(text)["@graph"][0].name).toBe("</script><b>");
});
