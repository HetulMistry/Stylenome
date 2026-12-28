import { once } from "node:events";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { openEgressProxy, resolvePublicDestination } from "@stylenome/security";

async function connectStatus(proxyUrl: string, target: string) {
  const { hostname, port } = new URL(proxyUrl);
  const client = request({ hostname, port, method: "CONNECT", path: target });
  client.end();
  const [response, socket] = await once(client, "connect");
  socket.destroy();
  return response.statusCode;
}

it("refuses tunnels to private addresses and non-web ports", async () => {
  const proxy = await openEgressProxy({ resolve: resolvePublicDestination });
  try {
    for (const target of [
      "127.0.0.1:443",
      "169.254.169.254:443",
      "[::1]:443",
      "[64:ff9b::7f00:1]:443",
      "8.8.8.8:22",
    ])
      expect(await connectStatus(proxy.url, target)).toBe(403);
  } finally {
    await proxy.close();
  }
});

it("stops opening connections once the budget is spent", async () => {
  const target = createServer().listen(0, "127.0.0.1");
  await once(target, "listening");
  const { port } = target.address() as AddressInfo;
  const proxy = await openEgressProxy({
    resolve: async () => ({ address: "127.0.0.1", port }),
    maxConnections: 1,
  });
  try {
    expect(proxy.budgetSpent()).toBe(false);
    expect(await connectStatus(proxy.url, "site.test:443")).toBe(200);
    expect(proxy.budgetSpent()).toBe(true);
    expect(await connectStatus(proxy.url, "site.test:443")).toBe(403);
  } finally {
    await proxy.close();
    target.close();
  }
});

it("opens a tunnel through another pinned address when the first is unreachable", async () => {
  const target = createServer().listen(0, "127.0.0.1");
  await once(target, "listening");
  const { port } = target.address() as AddressInfo;
  let resolutions = 0;
  const proxy = await openEgressProxy({
    resolve: async () => {
      resolutions++;
      return { address: "::1", alternatives: ["127.0.0.1"], port };
    },
  });
  try {
    expect(await connectStatus(proxy.url, "site.test:443")).toBe(200);
    expect(resolutions).toBe(1);
  } finally {
    await proxy.close();
    target.close();
  }
});
