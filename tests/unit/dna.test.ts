import {
  siteScanInput,
  maxSitePages,
} from "../../packages/contracts/src/index.js";
import { expect, it } from "vitest";
import { siteFixture } from "../site-fixture.js";
import { inferDecisions } from "../../packages/dna/src/decisions.js";
import {
  type PageCapture,
  renderDna,
  siteDnaSchema,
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

it("omits unsupported decisions and accepts older scans", () => {
  const dna = siteFixture();
  expect(dna.decisions).toBeUndefined();
  const saved = siteDnaSchema.parse(JSON.parse(JSON.stringify(dna)));
  expect(renderDna(saved)).not.toContain("## Design decisions");
  expect(
    inferDecisions(
      [],
      [],
      { ...dna.spacing, gap: 16, sectionPadding: 47 },
      { ...dna.shape, depth: "borders", shadows: ["0 4px 8px black"] },
      [],
    ),
  ).toBeUndefined();
});

it("counts repeated fills by page and exports supported trade-offs", () => {
  const dna = siteFixture();
  const background = "#294dc4";
  const page = {
    elements: [
      { kind: "button", background },
      { kind: "button", background, labelled: false },
    ],
  } as PageCapture;
  dna.color.colors.push({ role: "accent", hex: background, uses: 2 });
  dna.spacing = { ...dna.spacing, gap: 16, sectionPadding: 48 };
  dna.shape.depth = "borders";
  const decisions = inferDecisions(
    ["/", "/about"].map((path) => ({ path, captures: [page] })),
    dna.color.colors,
    dna.spacing,
    dna.shape,
    [],
  );
  const saved = siteDnaSchema.parse({ ...dna, decisions });
  expect(saved.decisions?.version).toBe(1);
  expect(saved.decisions?.principles).toHaveLength(3);
  expect(saved.decisions?.principles[0]?.evidence).toContain(
    "2 labelled buttons across 2 of 2 sampled pages",
  );
  const file = renderDna(saved);
  expect(file).toContain("--color-accent: #294dc4;");
  expect(file).toContain("--space-section-padding: 48px;");
  expect(file).toContain("--space-gap: 16px;");
  const local = inferDecisions(
    [
      {
        path: "/",
        captures: [{ ...page, elements: [...page.elements, ...page.elements] }],
      },
      { path: "/about", captures: [{ ...page, elements: [] }] },
    ],
    dna.color.colors,
    dna.spacing,
    dna.shape,
    [],
  );
  expect(local?.principles[0]?.decision).toContain("on this page");
  expect(local?.principles[0]?.evidence).toContain("pages[0] · 2 matching");
  const migrated = siteDnaSchema.parse({ ...dna, taste: decisions });
  expect(migrated).toEqual(saved);
  expect(migrated).not.toHaveProperty("taste");
  expect(renderDna(migrated)).toBe(file);
  for (const item of saved.decisions!.principles) {
    expect(file).toContain(item.decision);
    expect(file).toContain(item.tradeoff);
    for (const fact of item.evidence) expect(file).toContain(fact);
  }
});

it("withholds a steady reading size rule when tablet text changes", () => {
  const dna = siteFixture();
  const viewport = dna.responsive.viewports[0]!;
  const views = [
    { ...viewport, width: 1440, headingSize: 56, bodySize: 16 },
    { ...viewport, width: 768, headingSize: 48, bodySize: 18 },
    { ...viewport, width: 390, headingSize: 32, bodySize: 16 },
  ];
  expect(inferDecisions([], [], dna.spacing, dna.shape, views)).toBeUndefined();
});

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
  // Rules that name the crawler replace the general ones, wherever they stand.
  expect(
    parseRobots(
      "User-agent: *\nDisallow: /\n\nUser-agent: other\nUser-agent: Stylenome\nDisallow: /private\n\nUser-agent: other\nDisallow: /x",
    ),
  ).toEqual({ sitemaps: [], disallow: ["/private"], allow: [] });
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
