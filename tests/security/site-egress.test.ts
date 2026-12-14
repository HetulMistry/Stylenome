import { createSocket } from "node:dgram";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { withPublicSite } from "../../packages/browser/src/index.js";

const listen = (server: ReturnType<typeof createServer>) =>
  new Promise<number>((done) =>
    server.listen(0, "127.0.0.1", () =>
      done((server.address() as AddressInfo).port),
    ),
  );

it("gives page scripts no way around the filtering proxy", async () => {
  const hits: string[] = [];
  // Stands for an internal service the page must not reach.
  const secret = createServer((request, response) => {
    hits.push(request.url ?? "");
    response.end("secret");
  });
  const udp = createSocket("udp4");
  udp.on("message", () => hits.push("udp"));
  await new Promise<void>((done) => udp.bind(0, "127.0.0.1", done));
  const secretPort = await listen(secret);
  const udpPort = udp.address().port;

  const site = createServer((_request, response) => {
    response.setHeader("content-type", "text/html");
    response.end(`<!doctype html><body><script>
      window.done = (async () => {
        const tries = [
          () => fetch("http://127.0.0.1:${secretPort}/fetch", { mode: "no-cors" }),
          () => fetch("http://localhost:${secretPort}/localhost", { mode: "no-cors" }),
          () => fetch("/post", { method: "POST" }),
          () => new Promise((end) => { const s = new WebSocket("ws://127.0.0.1:${secretPort}/ws"); s.onclose = s.onerror = end; }),
          async () => { const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${udpPort}" }] }); peer.createDataChannel("x"); await peer.setLocalDescription(); },
          async () => { await new WebTransport("https://127.0.0.1:${udpPort}/").ready; },
          async () => {
            const code = 'new WebTransport("https://127.0.0.1:${udpPort}/").ready.catch(()=>0).finally(()=>postMessage(1))';
            const worker = new Worker(URL.createObjectURL(new Blob([code])));
            await new Promise((end) => { worker.onmessage = worker.onerror = end; setTimeout(end, 1500); });
          },
        ];
        for (const attempt of tries)
          await Promise.race([attempt().catch(() => 0), new Promise((r) => setTimeout(r, 2000))]);
        await new Promise((r) => setTimeout(r, 1000));
        document.body.dataset.done = "yes";
      })();
    </script></body>`);
  });
  const sitePort = await listen(site);

  try {
    await withPublicSite(
      async (context) => {
        const page = await context.newPage();
        await page.goto("http://site.example/");
        await page
          .locator("body[data-done=yes]")
          .waitFor({ state: "attached", timeout: 25_000 });
      },
      AbortSignal.timeout(40_000),
      // Only the test site resolves; everything else is refused.
      async (url) => {
        if (url.hostname !== "site.example") throw new Error("Blocked.");
        return { address: "127.0.0.1", port: sitePort };
      },
    );
    expect(hits).toEqual([]);
  } finally {
    secret.close();
    site.close();
    udp.close();
  }
});
