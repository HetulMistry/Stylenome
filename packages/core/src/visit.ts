/** Page loading and discovery shared by the design scan and the text scraper. */
import type { withPublicSite } from "@stylenome/browser";
import { revealPage } from "@stylenome/browser";
import { parseRobots, parseSitemap } from "@stylenome/dna";

type Context = Parameters<Parameters<typeof withPublicSite>[0]>[0];
export type Page = Awaited<ReturnType<Context["newPage"]>>;

/** Loads a page and brings out its scroll-triggered content. */
export async function visit(page: Page, url: string, budget?: number) {
  // A change of "#/" route alone would not load anything.
  if (url.includes("#")) await page.goto("about:blank");
  const response = await page.goto(url, {
    waitUntil: "domcontentloaded",
    timeout: 20_000,
  });
  if (!response?.ok())
    return { status: response?.status() ?? 0, response: null };
  await page.waitForLoadState("load", { timeout: 8_000 }).catch(() => {});
  await page
    .waitForLoadState("networkidle", { timeout: 3_000 })
    .catch(() => {});
  // A page that navigates while being scrolled is still worth reading.
  await revealPage(page, budget ? { budget } : {}).catch(() => {});
  return { status: response.status(), response };
}

/** Reads a text file such as robots.txt, or returns null when it is missing. */
async function readText(page: Page, url: string) {
  try {
    const response = await page.goto(url, { timeout: 10_000 });
    return response?.ok() ? (await response.text()).slice(0, 5_000_000) : null;
  } catch {
    return null;
  }
}

/** Reads robots.txt and every sitemap it leads to. */
export async function discover(
  context: Context,
  origin: URL,
  signal: AbortSignal,
  maxSitemaps = 8,
) {
  const probe = await context.newPage();
  const robots = parseRobots(
    (await readText(probe, new URL("/robots.txt", origin).href)) ?? "",
  );
  const queue = new Set<string>();
  const add = (href: string, base: URL) => {
    if (queue.size >= maxSitemaps || !URL.canParse(href, base)) return;
    const url = new URL(href, base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return;
    url.hash = "";
    queue.add(url.href);
  };
  for (const url of [...robots.sitemaps, "/sitemap.xml", "/sitemap_index.xml"])
    add(url, origin);
  const listed: string[] = [];
  for (const href of queue) {
    signal.throwIfAborted();
    const xml = await readText(probe, href);
    if (!xml) continue;
    const { pages, sitemaps } = parseSitemap(xml);
    for (const found of pages) listed.push(found);
    const base = new URL(href);
    for (const child of sitemaps) add(child, base);
  }
  await probe.close();
  return { robots, listed };
}
