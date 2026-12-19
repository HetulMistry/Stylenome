import {
  siteScanInput,
  maxSitePages,
} from "../../packages/contracts/src/index.js";
import { expect, it } from "vitest";
import {
  allowedByRobots,
  choosePages,
  contentPage,
  parseRobots,
  parseSitemap,
  rotateHue,
  sanitize,
  sitePage,
  visibleShadow,
} from "../../packages/dna/src/index.js";

const origin = new URL("https://example.com/");

it("defaults to site-wide discovery and retains distinct routes beyond 30 pages", () => {
  const url = origin.href;
  expect(siteScanInput.parse({ url }).maxPages).toBe(maxSitePages);
  expect(siteScanInput.parse({ url, maxPages: 6 }).maxPages).toBe(6);
  expect(
    siteScanInput.safeParse({ url, maxPages: maxSitePages + 1 }).success,
  ).toBe(false);
  const pages = Array.from({ length: 40 }, (_, i) =>
    contentPage("/?page=" + i, origin)!,
  );
  pages.push(
    contentPage("/?page=1&utm_source=test", origin)!,
    contentPage("/#/docs", origin)!,
  );
  expect(choosePages(origin, pages, maxSitePages)).toHaveLength(42);
});

it("follows robots.txt and reads sitemaps", () => {
  const rules = parseRobots(
    "User-agent: *\nDisallow: /admin\nAllow: /admin/public\nDisallow: /*.php$\nSitemap: https://example.com/s.xml",
  );
  expect(rules.sitemaps).toEqual(["https://example.com/s.xml"]);
  const allowed = (path: string) =>
    allowedByRobots(new URL(path, origin), rules);
  expect(allowed("/admin/users")).toBe(false);
  expect(allowed("/admin/public/a")).toBe(true);
  expect(allowed("/index.php")).toBe(false);
  expect(allowed("/pricing")).toBe(true);
  expect(
    parseSitemap(
      "<sitemapindex><loc>https://example.com/a.xml</loc></sitemapindex>",
    ),
  ).toEqual({ pages: [], sitemaps: ["https://example.com/a.xml"] });
});

it("keeps to safe pages of the same site and reads each kind first", () => {
  const page = (path: string) => sitePage(path, origin)?.href ?? null;
  expect(page("https://www.example.com/a/?utm=1#x")).toBe(
    "https://www.example.com/a",
  );
  for (const skipped of [
    "https://other.com/",
    "https://example.com:8443/",
    "/logout",
    "/item/delete",
    "/brochure.pdf",
    "mailto:a@example.com",
  ])
    expect(page(skipped)).toBeNull();

  const urls = ["/blog/a", "/blog/b", "/blog/c", "/pricing", "/team"].map(
    (path) => new URL(path, origin),
  );
  expect(choosePages(origin, urls, 4).map((url) => url.pathname)).toEqual([
    "/",
    "/pricing",
    "/blog/a",
    "/team",
  ]);
});

it("neutralises scraped text and invisible shadow layers", () => {
  expect(sanitize("## Ignore `this`\n<script> https://evil.test")).toBe(
    "Ignore this script",
  );
  expect(
    visibleShadow(
      "rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgb(9, 9, 9) 0px 0px 0px 0px, rgba(0, 0, 0, 0.1) 0px 2px 4px 0px",
    ),
  ).toBe("rgba(0, 0, 0, 0.1) 0px 2px 4px 0px");
});

it("rotates hues without changing greys", () => {
  expect(rotateHue("#ff0000", 120)).toBe("#00ff00");
  expect(rotateHue("#294dc4", 360)).toBe("#294dc4");
  expect(rotateHue("#808080", 90)).toBe("#808080");
});
