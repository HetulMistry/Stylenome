import { chromium } from "playwright";
import type { Page } from "playwright";
import { viewport } from "@stylenome/contracts";
import type { fixture } from "@stylenome/crawler";
import { DomainError } from "@stylenome/errors";
import { openEgressProxy, resolvePublicDestination } from "@stylenome/security";

export function chromiumExecutable(): string {
  return chromium.executablePath();
}

export async function withFixturePage<T>(
  input: typeof fixture,
  render: (page: Page) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  const browser = await chromium.launch({
    chromiumSandbox: true,
    timeout: 15_000,
  });
  const abort = () => {
    void browser.close().catch(() => undefined);
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext({
      offline: true,
      javaScriptEnabled: false,
      serviceWorkers: "block",
      acceptDownloads: false,
      colorScheme: "light",
      viewport,
    });
    await context.route("**/*", async (route) => {
      const request = route.request();
      if (
        request.method() === "GET" &&
        request.url() === input.url &&
        request.isNavigationRequest()
      ) {
        await route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: input.html,
        });
      } else if (
        request.method() === "GET" &&
        request.url() === new URL("/mark.svg", input.url).href
      ) {
        await route.fulfill({ contentType: "image/svg+xml", body: input.svg });
      } else {
        await route.abort("blockedbyclient");
      }
    });
    const page = await context.newPage();
    await page.goto(input.url, { waitUntil: "load", timeout: 10_000 });
    signal.throwIfAborted();
    return await render(page);
  } finally {
    signal.removeEventListener("abort", abort);
    await browser.close();
  }
}

/**
 * Renders one public page. Page JavaScript stays disabled and the filtering
 * proxy is the browser's only network route.
 */
export async function withPublicPage<T>(
  url: string,
  render: (page: Page) => Promise<T>,
  signal: AbortSignal,
  resolve = resolvePublicDestination,
): Promise<T> {
  signal.throwIfAborted();
  const proxy = await openEgressProxy({ resolve });
  try {
    const browser = await chromium.launch({
      chromiumSandbox: true,
      timeout: 15_000,
      // "<-loopback>" stops Chromium from skipping the proxy for local hosts.
      proxy: { server: proxy.url, bypass: "<-loopback>" },
    });
    const abort = () => {
      void browser.close().catch(() => undefined);
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      const context = await browser.newContext({
        javaScriptEnabled: false,
        serviceWorkers: "block",
        acceptDownloads: false,
        colorScheme: "light",
        viewport,
      });
      await context.route("**/*", async (route) => {
        const request = route.request();
        if (request.method() !== "GET" || request.resourceType() === "media")
          await route.abort("blockedbyclient");
        else await route.continue();
      });
      const page = await context.newPage();
      const response = await page
        .goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 })
        .catch(() => {
          signal.throwIfAborted();
          throw new DomainError(
            "PAGE_UNAVAILABLE",
            "The page could not be opened. It may be slow, offline or redirecting to a blocked address.",
          );
        });
      if (!response?.ok()) {
        throw new DomainError(
          "PAGE_REFUSED",
          `The website answered with status ${response?.status() ?? "unknown"}, so there was no page to scan.`,
        );
      }
      // Slow images and fonts should not fail a page that is already readable.
      await page
        .waitForLoadState("load", { timeout: 8_000 })
        .catch(() => undefined);
      signal.throwIfAborted();
      return await render(page);
    } finally {
      signal.removeEventListener("abort", abort);
      await browser.close();
    }
  } finally {
    await proxy.close();
  }
}
