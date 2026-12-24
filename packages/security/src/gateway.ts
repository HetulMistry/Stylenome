import { createServer, request } from "node:http";
import type { Server } from "node:http";
import { hostname } from "node:os";
import { openEgressProxy } from "./egress.js";
import type { Destination } from "./egress.js";

const ceiling = { maxBytes: 4 * 1024 ** 3, maxConnections: 200_000 };
const maxSessions = 8;

/**
 * Hands out filtering proxies to a scanner that has no other route out. Each
 * session is one held-open request with a proxy and budget of its own, so a
 * scanner that stops or crashes also closes its proxy.
 */
export function createEgressGateway(
  resolve: (url: URL) => Promise<Destination>,
  host = hostname(),
): Server {
  let sessions = 0;
  return createServer(async (incoming, response) => {
    const url = new URL(incoming.url ?? "/", "http://gateway");
    const limit = (name: keyof typeof ceiling) => {
      const value = Number(url.searchParams.get(name));
      return Number.isSafeInteger(value) && value > 0 && value <= ceiling[name]
        ? value
        : undefined;
    };
    const maxBytes = limit("maxBytes");
    const maxConnections = limit("maxConnections");
    if (url.pathname !== "/session" || !maxBytes || !maxConnections) {
      response.writeHead(400).end();
      return;
    }
    if (sessions >= maxSessions) {
      response.writeHead(429).end();
      return;
    }
    sessions++;
    let closed = false;
    const ended = new Promise<void>((done) =>
      response.once("close", () => {
        closed = true;
        done();
      }),
    );
    try {
      const proxy = await openEgressProxy({
        resolve,
        maxBytes,
        maxConnections,
        host,
      });
      let spent = false;
      const watch = setInterval(() => {
        if (spent || !proxy.budgetSpent()) return;
        spent = true;
        response.write("spent\n");
      }, 500);
      if (!closed) response.write(`${new URL(proxy.url).port}\n`);
      await ended;
      clearInterval(watch);
      await proxy.close();
    } catch {
      response.destroy();
    } finally {
      sessions--;
    }
  });
}

export function openGatewaySession(
  gateway: string,
  limits: { maxBytes: number; maxConnections: number },
) {
  const url = new URL("/session", gateway);
  for (const [name, value] of Object.entries(limits))
    url.searchParams.set(name, String(value));
  type Session = {
    url: string;
    budgetSpent: () => boolean;
    close: () => Promise<void>;
  };
  return new Promise<Session>((ready, reject) => {
    const outgoing = request(url, { agent: false }, (response) => {
      if (response.statusCode !== 200) {
        response.destroy();
        reject(
          new Error(`The egress gateway answered ${response.statusCode}.`),
        );
        return;
      }
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        text += chunk;
        const end = text.indexOf("\n");
        if (end > 0)
          ready({
            url: `http://${url.hostname}:${Number(text.slice(0, end))}`,
            budgetSpent: () => text.includes("spent"),
            close: async () => void response.destroy(),
          });
      });
      response.on("error", reject);
      response.on("close", () =>
        reject(new Error("The egress gateway closed.")),
      );
    });
    const slow = setTimeout(
      () => outgoing.destroy(new Error("The egress gateway is not answering.")),
      10_000,
    );
    outgoing.once("response", () => clearTimeout(slow));
    outgoing.once("close", () => clearTimeout(slow));
    outgoing.on("error", reject);
    outgoing.end();
  });
}
