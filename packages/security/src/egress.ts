import { createServer, request as httpRequest } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import { connect, isIP, type LookupFunction } from "node:net";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

export interface Destination {
  address: string;
  port: number;
  alternatives?: string[];
}

// Node can stagger connection attempts across families. Supply only pinned
// IPs, never the original hostname or a second system lookup.
function connectionOptions({ address, alternatives, port }: Destination) {
  if (!alternatives?.length) return { host: address, port };
  const addresses = [address, ...alternatives].map((address) => ({
    address,
    family: isIP(address),
  }));
  const lookup: LookupFunction = (_host, options, done) => {
    if (options.all) done(null, addresses);
    else done(null, address, isIP(address));
  };
  return {
    host: "pinned.invalid",
    port,
    lookup,
    autoSelectFamily: true,
    autoSelectFamilyAttemptTimeout: 500,
  };
}

/**
 * HTTP proxy that gives Chromium its only route to the network. It listens on
 * loopback unless it runs as the gateway of a separate worker network. Every
 * connection, including redirects and subresources, is resolved and checked
 * here, then opened to the checked address so a second DNS answer is never used.
 */
export async function openEgressProxy({
  resolve,
  maxBytes = 40 * 1024 * 1024,
  maxConnections = 400,
  host = "127.0.0.1",
  port = 0,
}: {
  resolve: (url: URL) => Promise<Destination>;
  maxBytes?: number;
  maxConnections?: number;
  host?: string;
  port?: number;
}) {
  const sockets = new Set<Duplex>();
  let bytes = 0;
  let connections = 0;

  const track = (socket: Duplex) => {
    sockets.add(socket);
    socket.on("error", () => socket.destroy());
    socket.once("close", () => sockets.delete(socket));
  };
  const closeSockets = () => {
    for (const socket of sockets) socket.destroy();
  };
  const count = (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > maxBytes) closeSockets();
  };
  const admit = (url: URL) => {
    if (++connections > maxConnections || bytes > maxBytes)
      throw new Error("The scan reached its network budget.");
    return resolve(url);
  };

  const server = createServer((request, response) => {
    const forward = async () => {
      const url = new URL(request.url ?? "");
      if (url.protocol !== "http:" || request.method !== "GET")
        throw new Error("Only HTTP GET requests are forwarded.");
      const destination = await admit(url);
      const headers: IncomingHttpHeaders = {
        ...request.headers,
        host: url.host,
      };
      delete headers["proxy-connection"];
      delete headers["proxy-authorization"];
      const upstream = httpRequest(
        {
          ...connectionOptions(destination),
          path: url.pathname + url.search,
          headers,
          agent: false,
        },
        (incoming) => {
          response.writeHead(incoming.statusCode ?? 502, incoming.headers);
          incoming.on("data", count);
          incoming.pipe(response);
        },
      );
      upstream.on("socket", track);
      upstream.on("error", () => response.destroy());
      response.once("close", () => upstream.destroy());
      upstream.end();
    };
    // Drop the connection so a block is never mistaken for the site's own answer.
    forward().catch(() => request.socket.destroy());
  });

  server.on("connection", track);
  server.on("connect", (request, client, head) => {
    const tunnel = async () => {
      const destination = await admit(new URL(`https://${request.url}`));
      if (client.destroyed) return;
      const upstream = connect(connectionOptions(destination));
      track(upstream);
      upstream.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        upstream.on("data", count);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.once("close", () => client.destroy());
      client.once("close", () => upstream.destroy());
    };
    tunnel().catch(() => client.end("HTTP/1.1 403 Forbidden\r\n\r\n"));
  });

  await new Promise<void>((ready, reject) => {
    server.once("error", reject);
    server.listen(port, host, ready);
  });
  return {
    budgetSpent: () => connections >= maxConnections || bytes >= maxBytes,
    url: `http://${host}:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        closeSockets();
      }),
  };
}
