import { once } from "node:events";
import { createServer, request } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it } from "vitest";
import { remoteScanner } from "@stylenome/core";
import { DomainError } from "@stylenome/errors";
import { createEgressGateway, openGatewaySession } from "@stylenome/security";
import { createScanner } from "../../apps/scanner/src/server.js";

const servers: Server[] = [];
async function listen(server: Server) {
  servers.push(server.listen(0, "127.0.0.1"));
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close();
    server.closeAllConnections();
  }
});

function connectStatus(proxyUrl: string) {
  const { hostname, port } = new URL(proxyUrl);
  return new Promise<number | undefined>((done, reject) => {
    request({ hostname, port, method: "CONNECT", path: "site.test:443" })
      .on("connect", (response, socket) => {
        socket.destroy();
        done(response.statusCode);
      })
      .on("error", reject)
      .end();
  });
}

it("gives each scan a proxy and a budget of its own, and closes it", async () => {
  const target = createServer();
  const { port } = new URL(await listen(target));
  const gateway = await listen(
    createEgressGateway(
      async () => ({ address: "127.0.0.1", port: Number(port) }),
      "127.0.0.1",
    ),
  );
  const limits = { maxBytes: 1_000, maxConnections: 1 };
  const first = await openGatewaySession(gateway, limits);
  const second = await openGatewaySession(gateway, limits);
  expect(await connectStatus(first.url)).toBe(200);
  expect(await connectStatus(first.url)).toBe(403);
  await expect.poll(() => first.budgetSpent()).toBe(true);
  expect(second.budgetSpent()).toBe(false);
  expect(await connectStatus(second.url)).toBe(200);

  await second.close();
  await expect
    .poll(() => connectStatus(second.url).catch(() => "closed"))
    .toBe("closed");
  await first.close();
});

it("refuses sessions above the ceiling, without limits, or beyond the maximum", async () => {
  const gateway = await listen(
    createEgressGateway(async () => {
      throw new Error("unused");
    }, "127.0.0.1"),
  );
  await expect(
    openGatewaySession(gateway, { maxBytes: 2 ** 40, maxConnections: 1 }),
  ).rejects.toThrow("400");
  expect((await fetch(`${gateway}/session`)).status).toBe(400);
  const limits = { maxBytes: 1, maxConnections: 1 };
  const open = await Promise.all(
    Array.from({ length: 8 }, () => openGatewaySession(gateway, limits)),
  );
  await expect(openGatewaySession(gateway, limits)).rejects.toThrow("429");
  await Promise.all(open.map(({ close }) => close()));
});

const unused = async (): Promise<never> => {
  throw new Error("unused");
};
const scans = {
  scanPage: unused,
  scanSite: unused,
  scrapeSite: unused,
  captureMotion: unused,
};

it("passes on expected failures and hides the others", async () => {
  const errors: unknown[] = [];
  const url = await listen(
    createScanner(
      {
        ...scans,
        scanSite: async () => {
          throw new DomainError("PAGE_REFUSED", "The website said no.");
        },
      },
      (error) => errors.push(error),
    ),
  );
  const scanner = remoteScanner(url);
  await expect(
    scanner.scanSite({ url: "https://example.com/" }),
  ).rejects.toMatchObject({ code: "PAGE_REFUSED" });
  await expect(
    scanner.captureMotion({ url: "https://example.com/" }),
  ).rejects.toThrow("The scanner failed.");
  expect(errors).toHaveLength(1);
});

it("refuses a result that does not have the expected shape", async () => {
  const url = await listen(
    createScanner(
      {
        ...scans,
        scanSite: (async () => ({
          dna: { version: "hostile" },
          shots: [],
        })) as never,
      },
      () => {},
    ),
  );
  await expect(
    remoteScanner(url).scanSite({ url: "https://example.com/" }),
  ).rejects.toThrow();
});

it("stops the scan when the caller stops", async () => {
  let stopped = false;
  const started = Promise.withResolvers<void>();
  const url = await listen(
    createScanner(
      {
        ...scans,
        scrapeSite: async ({ signal }) => {
          started.resolve();
          await once(signal!, "abort");
          stopped = true;
          throw new Error("stopped");
        },
      },
      () => {},
    ),
  );
  const stop = new AbortController();
  const scan = remoteScanner(url).scrapeSite({
    url: "https://example.com/",
    onPage: () => {},
    signal: stop.signal,
  });
  await started.promise;
  stop.abort();
  await expect(scan).rejects.toThrow();
  await expect.poll(() => stopped).toBe(true);
});
