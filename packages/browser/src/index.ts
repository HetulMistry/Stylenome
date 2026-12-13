import { chromium } from "playwright";
import type { Page } from "playwright";
import { viewport } from "@stylenome/contracts";
import type { fixture } from "@stylenome/crawler";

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
