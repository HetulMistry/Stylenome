import { createServer, request as httpRequest } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import { connect } from "node:net";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

export interface Destination {
  address: string;
  port: number;
}

/**
 * Loopback HTTP proxy that gives Chromium its only route to the network. Every
 * connection, including redirects and subresources, is resolved and checked
 * here, then opened to the checked address so a second DNS answer is never used.
 */
export async function openEgressProxy({
  resolve,
  maxBytes = 40 * 1024 * 1024,
  maxConnections = 400,
}: {
  resolve: (url: URL) => Promise<Destination>;
  maxBytes?: number;
  maxConnections?: number;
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
      const { address, port } = await admit(url);
      const headers: IncomingHttpHeaders = {
        ...request.headers,
        host: url.host,
      };
      delete headers["proxy-connection"];
      delete headers["proxy-authorization"];
      const upstream = httpRequest(
        {
          host: address,
          port,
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
      const { address, port } = await admit(new URL(`https://${request.url}`));
      if (client.destroyed) return;
      const upstream = connect({ host: address, port });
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
    server.listen(0, "127.0.0.1", ready);
  });
  return {
    budgetSpent: () => connections >= maxConnections || bytes >= maxBytes,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        closeSockets();
      }),
  };
}
