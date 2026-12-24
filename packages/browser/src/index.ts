import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import { viewport } from "@stylenome/contracts";
import type { fixture } from "@stylenome/crawler";
import {
  openEgressProxy,
  openGatewaySession,
  resolvePublicDestination,
} from "@stylenome/security";

import { SharedBrowser } from "./shared.js";

export * from "./reveal.js";
export { SharedBrowser } from "./shared.js";

export function chromiumExecutable(): string {
  return chromium.executablePath();
}

export async function withFixturePage<T>(
  input: typeof fixture,
  render: (page: Page) => Promise<T>,
  signal: AbortSignal,
  /** Reuses the browser of a long-lived process. Starts one just for this otherwise. */
  shared?: SharedBrowser,
): Promise<T> {
  signal.throwIfAborted();
  const browsers = shared ?? new SharedBrowser();
  const open = (browser: Browser) => {
    signal.throwIfAborted();
    return browser.newContext({
      offline: true,
      javaScriptEnabled: false,
      serviceWorkers: "block",
      acceptDownloads: false,
      colorScheme: "light",
      viewport,
    });
  };
  const work = browsers.withContext(open, async (context) => {
    const abort = () => {
      void context.close().catch(() => undefined);
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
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
          await route.fulfill({
            contentType: "image/svg+xml",
            body: input.svg,
          });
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
    }
  });
  return shared ? work : work.finally(() => browsers.close());
}

/**
 * Opens a browser for reading a whole public site. Page scripts run, so every
 * route around the filtering proxy is closed: Chromium resolves no names of its
 * own, UDP transports are removed, and only GET requests leave the page.
 * `gateway` names a service that opens the filtering proxy outside this process,
 * for a scanner whose network has no other way out. It then keeps the budget.
 */
export async function withPublicSite<T>(
  use: (context: BrowserContext, budgetSpent: () => boolean) => Promise<T>,
  signal: AbortSignal,
  resolve = resolvePublicDestination,
  {
    maxBytes = 300 * 1024 * 1024,
    maxConnections = 5_000,
    gateway = process.env.STYLENOME_EGRESS_URL,
  }: {
    maxBytes?: number;
    maxConnections?: number;
    gateway?: string | undefined;
  } = {},
): Promise<T> {
  signal.throwIfAborted();
  const proxy = gateway
    ? await openGatewaySession(gateway, { maxBytes, maxConnections })
    : await openEgressProxy({ resolve, maxBytes, maxConnections });
  try {
    const browser = await chromium.launch({
      chromiumSandbox: true,
      timeout: 15_000,
      proxy: { server: proxy.url, bypass: "<-loopback>" },
      args: [
        `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE ${new URL(proxy.url).hostname}`,
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--disable-quic",
      ],
    });
    const abort = () => {
      void browser.close().catch(() => undefined);
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      const context = await browser.newContext({
        serviceWorkers: "block",
        acceptDownloads: false,
        colorScheme: "light",
        reducedMotion: "no-preference",
        viewport: { width: 1440, height: 900 },
      });
      // Some bundlers wrap functions sent to the page in this helper.
      await context.addInitScript("globalThis.__name = (value) => value");
      await context.addInitScript(() => {
        for (const name of [
          "RTCPeerConnection",
          "webkitRTCPeerConnection",
          "WebTransport",
        ])
          Reflect.deleteProperty(window, name);
      });
      await context.route("**/*", async (route) => {
        const request = route.request();
        if (request.method() !== "GET" || request.resourceType() === "media")
          await route.abort("blockedbyclient");
        else await route.continue();
      });
      await context.routeWebSocket(/.*/, (socket) => void socket.close());
      context.on("page", (page) => {
        void page.opener().then((opener) => opener && page.close());
      });
      return await use(context, proxy.budgetSpent);
    } finally {
      signal.removeEventListener("abort", abort);
      await browser.close();
    }
  } finally {
    await proxy.close();
  }
}
