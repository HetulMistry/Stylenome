/** Page loading and discovery shared by the design scan and the text scraper. */
import { DomainError } from "@stylenome/errors";
import type { withPublicSite } from "@stylenome/browser";
import { revealPage } from "@stylenome/browser";
import {
  collectPage,
  parseRobots,
  parseSitemap,
  resolveCapture,
} from "@stylenome/dna";

type Context = Parameters<Parameters<typeof withPublicSite>[0]>[0];
export type Page = Awaited<ReturnType<Context["newPage"]>>;

function navigationFailure(error: unknown) {
  const code =
    error instanceof Error
      ? error.message.match(/net::(ERR_[A-Z0-9_]+)/)?.[1]
      : undefined;
  if (error instanceof Error && error.name === "TimeoutError")
    return "The website took too long to respond.";
  if (code?.startsWith("ERR_CERT_") || code?.startsWith("ERR_SSL_"))
    return (
      "The browser could not establish a secure connection (" + code + ")."
    );
  if (code === "ERR_TOO_MANY_REDIRECTS")
    return "The website redirected too many times.";
  if (code === "ERR_TUNNEL_CONNECTION_FAILED")
    return "The scan proxy could not connect to the website or a redirect. Check that the destination is public and reachable.";
  return code
    ? "The browser could not open the website (" + code + ")."
    : "The browser could not open the website.";
}

async function navigate(page: Page, url: string, signal?: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      if (url.includes("#")) await page.goto("about:blank");
      const response = await page.goto(url, {
        waitUntil: "commit",
        timeout: signal ? 30_000 : 20_000,
      });
      if (response?.ok()) {
        try {
          await page.waitForLoadState("domcontentloaded", { timeout: 15_000 });
        } catch (error) {
          // Deferred scripts can stall DOMContentLoaded after the page is readable.
          if (
            !(error instanceof Error && error.name === "TimeoutError") ||
            !(await page.evaluate(
              () =>
                !!document.body?.getClientRects().length &&
                (document.body.innerText.trim().length > 0 ||
                  !!document.body.querySelector("img,svg,canvas")),
            ))
          )
            throw error;
        }
      }
      return response;
    } catch (error) {
      signal?.throwIfAborted();
      if (
        signal &&
        !attempt &&
        error instanceof Error &&
        (error.name === "TimeoutError" ||
          /net::ERR_(CONNECTION_(RESET|CLOSED|TIMED_OUT)|TIMED_OUT|NETWORK_CHANGED|HTTP2_PROTOCOL_ERROR)\b/.test(
            error.message,
          ))
      )
        continue;
      throw new DomainError("PAGE_UNAVAILABLE", navigationFailure(error));
    }
  }
}

export async function loadPage(page: Page, url: string, signal?: AbortSignal) {
  const response = await navigate(page, url, signal);
  if (!response?.ok())
    return { status: response?.status() ?? 0, response: null };
  await page.waitForLoadState("load", { timeout: 8_000 }).catch(() => {});
  await page
    .waitForLoadState("networkidle", { timeout: 3_000 })
    .catch(() => {});
  return { status: response.status(), response };
}

export async function visit(
  page: Page,
  url: string,
  budget?: number,
  signal?: AbortSignal,
) {
  const opened = await loadPage(page, url, signal);
  if (!opened.response) return opened;
  // A page that navigates while being scrolled is still worth reading.
  await revealPage(page, budget ? { budget } : {}).catch(() => {});
  return opened;
}

export const pageLinks = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll("a[href]"), (link) =>
      String((link as HTMLAnchorElement).href),
    ),
  );

/** Measures the open page. Only a scan that asks for states gets them. */
export const capturePage = async (page: Page, limit: number, states = false) =>
  resolveCapture(await page.evaluate(collectPage, states ? { limit } : limit));

async function readText(page: Page, url: string) {
  try {
    const response = await page.goto(url, { timeout: 10_000 });
    return response?.ok() ? (await response.text()).slice(0, 5_000_000) : null;
  } catch {
    return null;
  }
}

/** The rules, "" for a site without any, or null when the site failed to answer. */
async function readRobots(page: Page, url: string) {
  for (let attempt = 0; attempt < 2; attempt++)
    try {
      const response = await page.goto(url, { timeout: 10_000 });
      if (response?.ok()) return (await response.text()).slice(0, 5_000_000);
      if (!response || response.status() < 500) return "";
    } catch (error) {
      // A robots.txt sent as a download is a site without readable rules.
      if (/download is starting|ERR_ABORTED/i.test(String(error))) return "";
    }
  return null;
}

export async function discover(
  context: Context,
  origin: URL,
  signal: AbortSignal,
  maxSitemaps = 8,
) {
  const probe = await context.newPage();
  const rules = await readRobots(probe, new URL("/robots.txt", origin).href);
  // Rules that exist but cannot be read forbid everything (RFC 9309).
  const robots = parseRobots(rules ?? "User-agent: *\nDisallow: /");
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
  return { robots, listed, unreadableRobots: rules === null };
}
