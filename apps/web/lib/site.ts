export const repo = "https://github.com/HetulMistry/Stylenome";
/** Anyone can sign up here. Other copies are private to whoever runs them. */
export const hosted = import.meta.env.PUBLIC_STYLENOME_OPEN_SIGNUP === "1";
/**
 * Cloudflare adds this script to the hosted site and it reports the address of
 * the page. Only public pages allow it: others can hold a share or login token.
 */
export const visitCounter = "https://static.cloudflareinsights.com";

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

/** A guide as plain Markdown. Its links still work outside the site. */
export const guideMarkdown = (
  { title, description, updated }: GuideInfo,
  body: string,
  site: URL,
) =>
  [
    `# ${title}`,
    `> ${description}`,
    `Updated ${updated}.`,
    body
      .trim()
      .replace(/\]\(\/guides\/([\w-]+)\/\)/g, "](/guides/$1.md)")
      .replaceAll("](/", `](${site.origin}/`),
  ].join("\n\n") + "\n";

/** The summary for AI assistants, in the format of https://llmstxt.org. */
export function llmsTxt(
  guides: (GuideInfo & { markdown: string })[],
  site?: URL,
) {
  // Like the sitemap, a private installation lists nothing.
  if (!site) return "# Stylenome\n";
  return `# Stylenome

> Stylenome is a free, open-source tool that measures the design of a public website in Chromium. It turns colors, typography, spacing, shape and motion into design tokens, a DESIGN.md file and an MCP server for coding agents.

Base URL: ${site.origin}/

- Values are measured from the rendered page, not guessed from a screenshot. Each token keeps the page and selector it came from.
- Tokens download as DTCG JSON, CSS variables or a Tailwind v4 theme. Design rules download as DESIGN.md, CLAUDE.md or AGENTS.md.
- The measurements need no AI. An AI provider is optional and adds written suggestions.
- ${
    hosted
      ? `${site.host} is a free beta. A scan needs an account, so ask the person to [sign up](/signup/). Anyone can also run their own copy.`
      : "Run your own copy to scan a website."
  }
- The code is TypeScript under the Apache License 2.0.

## Guides

Step-by-step instructions, as Markdown.

${guides.map(({ markdown, title, description }) => `- [${title}](${markdown}): ${description}`).join("\n")}

## Project

- [About Stylenome](/about/): What it does, who it is for and who runs it
- [README](${repo.replace("github.com", "raw.githubusercontent.com")}/main/README.md): Installation, command line, MCP server, self-hosting and optional AI
- [Source code](${repo}): Repository and issue tracker

## Policies

- [Privacy policy](/privacy/): What is stored, who processes it and how to delete it
- [Terms and conditions](/terms/): Rules for accounts, scanning websites and reusing reports
`;
}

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
