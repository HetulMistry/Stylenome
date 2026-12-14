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
  const queue = robots.sitemaps.length
    ? robots.sitemaps
    : ["/sitemap.xml", "/sitemap_index.xml"];
  const listed: string[] = [];
  for (let index = 0; index < queue.length && index < maxSitemaps; index++) {
    signal.throwIfAborted();
    const xml = await readText(probe, new URL(queue[index]!, origin).href);
    if (!xml) continue;
    const { pages, sitemaps } = parseSitemap(xml);
    for (const found of pages) listed.push(found);
    queue.push(...sitemaps);
  }
  await probe.close();
  return { robots, listed };
}
