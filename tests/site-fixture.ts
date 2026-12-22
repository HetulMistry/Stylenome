import {
  analyzeSite,
  readCss,
  type PageCapture,
  type SiteDna,
} from "../packages/dna/src/index.js";

export function siteFixture(screenshots: SiteDna["screenshots"] = []) {
  const capture: PageCapture = {
    title: "Source",
    description: "",
    width: 1440,
    scrollWidth: 1440,
    elements: [],
    variables: {},
    navLinks: 0,
    menuButton: false,
    sections: ["hero"],
    headlines: [],
    actions: [],
    paragraphs: [],
    images: 0,
    imagesMissingAlt: 0,
    landmarks: [],
    links: [],
    css: "",
  };
  return analyzeSite({
    sourceUrl: "https://example.com/",
    pages: [{ path: "/", captures: [capture] }],
    css: readCss(""),
    dark: null,
    screenshots,
    coverage: { discovered: 1, scanned: 1, fromSitemap: 0, notes: [] },
  });
}
