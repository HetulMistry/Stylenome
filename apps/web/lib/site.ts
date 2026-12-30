export const repo = "https://github.com/HetulMistry/Stylenome";
/** Anyone can sign up here. Other copies are private to whoever runs them. */
export const hosted = import.meta.env.PUBLIC_STYLENOME_OPEN_SIGNUP === "1";

export interface GuideInfo {
  title: string;
  name: string;
  description: string;
  /** The day the text last changed, as YYYY-MM-DD. */
  updated: string;
}

/** A guide as /guides.json hands it to the dashboard. */
export interface Guide extends GuideInfo {
  id: string;
  html: string;
}

/** One address per page. Static hosts redirect to the trailing slash. */
export const canonicalUrl = (path: string, site: URL) =>
  new URL(path.replace(/\/?$/, "/"), site).href;

/** JSON-LD that cannot close the script element it is written into. */
export const jsonLd = (graph: object[]) =>
  JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(
    /</g,
    "\\u003c",
  );

export const robotsTxt = (site?: URL) =>
  [
    "User-agent: *",
    // The login page asks for the session before it shows its form.
    "Allow: /api/v1/auth/session$",
    // Private pages carry noindex, which a crawler has to be able to read.
    "Disallow: /api/",
    ...(site ? ["", `Sitemap: ${new URL("/sitemap.xml", site).href}`] : []),
    "",
  ].join("\n");

export function sitemapXml(
  pages: { path: string; updated?: string }[],
  site?: URL,
) {
  const urls = site
    ? pages.map(
        ({ path, updated }) =>
          `  <url><loc>${canonicalUrl(path, site)}</loc>${updated ? `<lastmod>${updated}</lastmod>` : ""}</url>\n`,
      )
    : [];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("")}</urlset>\n`;
}
