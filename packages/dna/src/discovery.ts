/** Deciding which pages of a site to read. Pure functions, no network. */

export function parseRobots(text: string) {
  const sitemaps: string[] = [];
  const everyone = { disallow: [] as string[], allow: [] as string[] };
  const ours = { disallow: [] as string[], allow: [] as string[] };
  let named = false;
  let groups: (typeof ours)[] = [];
  let grouping = false;
  for (const line of text.slice(0, 200_000).split("\n")) {
    const match = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line);
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    if (key === "sitemap") sitemaps.push(value);
    else if (key === "user-agent") {
      // Consecutive user-agent lines share one group of rules.
      if (!grouping) groups = [];
      grouping = true;
      if (value === "*") groups.push(everyone);
      else if (/stylenome/i.test(value)) {
        named = true;
        groups.push(ours);
      }
    } else if (key === "disallow" || key === "allow") {
      grouping = false;
      if (value) for (const group of groups) group[key].push(value);
    }
  }
  // A group that names the crawler replaces the rules for everyone (RFC 9309).
  return { sitemaps: sitemaps.slice(0, 10), ...(named ? ours : everyone) };
}

export function allowedByRobots(
  url: URL,
  { disallow, allow }: { disallow: string[]; allow: string[] },
) {
  const target = url.pathname + url.search;
  // The longest matching rule wins, and Allow wins a tie.
  const longest = (rules: string[]) =>
    rules.reduce(
      (best, rule) =>
        matches(target, rule) ? Math.max(best, rule.length) : best,
      -1,
    );
  return longest(allow) >= longest(disallow);
}

function matches(path: string, rule: string) {
  const anchored = rule.endsWith("$");
  const parts = (anchored ? rule.slice(0, -1) : rule).split("*");
  let at = 0;
  for (const [index, part] of parts.entries()) {
    const found = path.indexOf(part, at);
    if (found < 0 || (index === 0 && found !== 0)) return false;
    at = found + part.length;
  }
  return !anchored || at === path.length || parts.at(-1) === "";
}

export function parseSitemap(xml: string) {
  const source = xml.slice(0, 5_000_000);
  const locations = [...source.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)]
    .slice(0, 5000)
    .map((m) => m[1]!.replace(/&amp;/g, "&"));
  const index = /<sitemapindex[\s>]/i.test(source);
  return { pages: index ? [] : locations, sitemaps: index ? locations : [] };
}

const host = (url: URL) => url.hostname.replace(/^www\./, "");

/** Returns the canonical form of a page on the same site, or null. */
export function sitePage(input: string, origin: URL): URL | null {
  let url: URL;
  try {
    url = new URL(input, origin);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol)) return null;
  if (url.username || url.password) return null;
  if (host(url) !== host(origin) || url.port !== origin.port) return null;
  if (
    /\.(png|jpe?g|gif|webp|avif|svg|ico|pdf|zip|gz|mp4|webm|mp3|xml|json|txt|css|js|woff2?|dmg|exe)$/i.test(
      url.pathname,
    )
  )
    return null;
  // Links that change something are never followed.
  if (/(log-?out|sign-?out|unsubscribe|delete|remove)/i.test(url.pathname))
    return null;
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(/(.)\/+$/, "$1");
  return url;
}

const tracking = /^(utm_\w+|fbclid|gclid|msclkid|mc_cid|mc_eid|ref|_ga)$/i;

/**
 * Like sitePage, but keeps what can select different content: the query, and a
 * "#/" route. Tracking parameters are dropped.
 */
export function contentPage(input: string, origin: URL): URL | null {
  const page = sitePage(input, origin);
  if (!page) return null;
  const source = new URL(input, origin);
  for (const [key, value] of [...source.searchParams].sort()) {
    if (/(log-?out|sign-?out|unsubscribe|delete|remove)/i.test(key + value))
      return null;
    if (!tracking.test(key)) page.searchParams.append(key, value);
  }
  if (/^#!?\//.test(source.hash)) page.hash = source.hash;
  return page;
}

/** Public pages that are often left out of navigation and sitemaps. */
export const commonPaths = [
  "/pricing",
  "/about",
  "/features",
  "/login",
  "/signup",
  "/docs",
  "/blog",
  "/contact",
];

const priority =
  /^\/(pricing|features?|product|about|docs|login|signin|signup|register|blog|contact|dashboard|app|help|support|changelog)(\/|$)/i;

export const pagePath = (url: URL) => url.pathname + url.search + url.hash;

/** Orders pages so that each kind of template is read before repeats. */
export function choosePages(start: URL, candidates: URL[], limit: number) {
  const groups = new Map<string, URL[]>();
  const seen = new Set([pagePath(start)]);
  for (const url of candidates) {
    if (seen.has(pagePath(url))) continue;
    seen.add(pagePath(url));
    const segments = url.pathname.split("/").filter(Boolean);
    const section = `${segments[0] ?? ""}${segments.length > 1 ? "/*" : ""}`;
    const group = groups.get(section);
    if (group) group.push(url);
    else groups.set(section, [url]);
  }
  const rank = ([first]: URL[]) =>
    (priority.test(first!.pathname) ? 0 : 10) +
    first!.pathname.split("/").length;
  const ordered = [...groups.values()].sort((a, b) => rank(a) - rank(b));
  const chosen = [start];
  for (let round = 0; chosen.length < limit; round++) {
    const next = ordered.flatMap((list) => list[round] ?? []);
    if (!next.length) break;
    chosen.push(...next.slice(0, limit - chosen.length));
  }
  return chosen.slice(0, limit);
}
