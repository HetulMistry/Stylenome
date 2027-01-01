import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  Client,
  InMemoryTransport,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccounts } from "../../apps/api/src/auth.js";
import { Library } from "../../apps/api/src/library.js";
import { MemoryStore } from "../../apps/api/src/memory.js";
import type { AIProvider } from "../../packages/ai/src/index.js";
import { createDesignServer, toolNames } from "../../packages/mcp/src/index.js";
import { siteFixture } from "../site-fixture.js";

const dna = siteFixture();

const prompts: string[] = [];
const ai: AIProvider = {
  id: "fake",
  capabilities: {
    text: true,
    vision: false,
    embeddings: false,
    structuredOutput: false,
  },
  async generate({ prompt }) {
    prompts.push(prompt);
    return { text: "Use the accent token." };
  },
};

const brief = {
  model: "fake-model",
  writtenAt: "2026-12-15T00:00:00.000Z",
  sections: [
    {
      id: "philosophy",
      title: "Design philosophy",
      body: "Quiet, precise and functional.",
    },
    {
      id: "applying",
      title: "Applying the design to new screens",
      body: "Keep accents for primary actions.",
    },
  ],
  skipped: [],
};

async function serve(
  provider?: AIProvider,
  writer?: () => Promise<typeof brief>,
  allowedHosts?: ReadonlySet<string>,
) {
  const root = await mkdtemp(join(tmpdir(), "stylenome-mcp-"));
  const open = () =>
    Library.open({
      root: join(root, "library"),
      publicUrl: "http://127.0.0.1:4000",
      scan: async () => ({ dna, shots: [] }),
      ...(writer ? { brief: writer } : {}),
      onError: () => undefined,
    });
  const library = await open();
  const app = await createApp({
    db: new MemoryStore(
      async () => {
        throw new Error("unused");
      },
      () => undefined,
    ),
    enqueue: async () => null,
    origin: "http://127.0.0.1:3000",
    auth: { account: await LocalAccounts.open(root) },
    library,
    ...(provider ? { ai: provider } : {}),
    ...(allowedHosts ? { allowedHosts } : {}),
  });
  const { id } = await library.createScan(
    "7a1f4c1e-2a7b-4f6e-9a57-6d0b7a3f9e10",
    "https://example.com/",
    1,
  );
  await library.idle();
  const userId = "7a1f4c1e-2a7b-4f6e-9a57-6d0b7a3f9e10";
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const share = await library.share(userId, id);
  const path = new URL(share.link).pathname;
  return {
    app,
    library,
    id,
    userId,
    reopen: open,
    file: path,
    url: base + path.replace("DESIGN.md", "mcp"),
    async close() {
      await app.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

async function connect(url: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  return client;
}
const text = (result: { content?: unknown }) =>
  (result.content as { text: string }[])[0]!.text;
const names = async (client: Client) =>
  (await client.listTools()).tools.map(({ name }) => name);

it("serves a design to an MCP client, without AI by default", async () => {
  const server = await serve();
  try {
    const client = await connect(server.url);
    const tools = await names(client);
    expect(tools).toContain("get_design_overview");
    expect(tools).toContain("check_css");
    expect(tools).not.toContain("ask_design");
    expect(tools).not.toContain("search_website_text");
    expect(tools).not.toContain("get_motion");

    const tokens = await client.callTool({
      name: "get_tokens",
      arguments: {},
    });
    expect(text(tokens)).toContain(":root {");
    const checked = await client.callTool({
      name: "check_css",
      arguments: { css: ".a { color: #ff00ff }" },
    });
    expect(text(checked)).toContain("#ff00ff");
    const missing = await client.callTool({
      name: "get_screenshot",
      arguments: { file: "../item.json" },
    });
    expect(missing.isError).toBe(true);
    const file = await client.readResource({ uri: "design://DESIGN.md" });
    expect(JSON.stringify(file.contents)).toContain("Design DNA");
    await client.close();
  } finally {
    await server.close();
  }
});

it("counts tool calls through the share link and keeps them after a restart", async () => {
  const server = await serve();
  const today = new Date().toISOString().slice(0, 10);
  const used = () => server.library.list(server.userId)[0]!;
  try {
    expect(used().usage).toBeNull();
    expect(used().stats).toMatchObject({ pages: dna.coverage.scanned });
    const client = await connect(server.url);
    // Every tool that exists must be countable.
    for (const name of await names(client))
      expect(toolNames.has(name)).toBe(true);
    await client.callTool({ name: "get_tokens", arguments: {} });
    await client.callTool({ name: "get_tokens", arguments: {} });
    await client.callTool({ name: "made_up", arguments: {} }).catch(() => null);
    await client.close();
    await server.app.inject({ url: server.file });
    const expected = { [today]: { get_tokens: 2, "DESIGN.md": 1 } };
    expect(used().usage?.days).toEqual(expected);
    expect(server.library.overview()).toMatchObject({
      calls: expected,
      scans: [{ calls: 3, shared: true, repeats: null }],
    });
    await server.library.saveUsage();
    expect((await server.reopen()).list(server.userId)[0]!.usage?.days).toEqual(
      expected,
    );
    // Counts that are waiting must not bring a deleted design back.
    server.library.recordUse(server.id, "get_tokens");
    await server.library.remove(server.userId, server.id);
    await server.library.saveUsage();
    expect((await server.reopen()).list(server.userId)).toEqual([]);
  } finally {
    await server.close();
  }
});

const jpeg = (height: number) =>
  Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0,
    4,
    0,
    0,
    0xff,
    0xc0,
    0,
    17,
    8,
    height >> 8,
    height & 255,
    5,
    160,
    3,
    0,
    0,
    0,
    0,
  ]);

it("gives tall screenshots in parts and components as CSS", async () => {
  const design = siteFixture([
    {
      file: "1-1440.jpg",
      path: "/",
      width: 1440,
      tiles: ["1-1440-p1.jpg", "1-1440-p2.jpg"],
    },
    { file: "2-1440.jpg", path: "/old", width: 1440 },
  ]);
  design.components.components = [
    {
      kind: "nav link",
      count: 2,
      variants: [
        {
          count: 2,
          style: { color: "#112233" },
          states: [
            {
              state: "hover",
              selector: "a:hover",
              declarations: "color: #445566",
            },
          ],
        },
      ],
    },
  ];
  const mcp = createDesignServer({
    name: "Tall",
    dna: design,
    markdown: "## Color\n\nRed.",
    screenshot: async (file) => jpeg(file === "2-1440.jpg" ? 12_000 : 2_000),
  });
  const client = new Client({ name: "test", version: "1.0.0" });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await Promise.all([mcp.connect(right), client.connect(left)]);
  const use = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args });
  const second = await use("get_screenshot", { file: "1-1440.jpg", part: 2 });
  expect(second.content).toMatchObject([
    { type: "text", text: "Part 2 of 2, from the top." },
    { type: "image", mimeType: "image/jpeg" },
  ]);
  const beyond = await use("get_screenshot", { file: "1-1440.jpg", part: 3 });
  expect(beyond.isError).toBe(true);
  // An older scan has no parts, and models refuse a picture this tall.
  const old = await use("get_screenshot", { file: "2-1440.jpg" });
  expect(old.isError).toBe(true);
  expect(text(old)).toContain("Scan the website again");

  const component = text(await use("get_component", { kind: "Nav Link" }));
  expect(component).toContain("color: #445566;");
  expect(text(await use("get_section", { section: "Color" }))).toContain(
    "Red.",
  );
  await client.close();
});

it("serves the AI brief as part of the design", async () => {
  let writes = 0;
  const server = await serve(undefined, async () => {
    writes += 1;
    if (writes === 3) throw new Error("model down");
    return brief;
  });
  try {
    const client = await connect(server.url);
    expect(await names(client)).toContain("get_design_brief");
    const part = await client.callTool({
      name: "get_design_brief",
      arguments: { part: "applying" },
    });
    expect(text(part)).toContain("primary actions");
    expect(text(part)).not.toContain("Quiet, precise");
    const overview = await client.callTool({
      name: "get_design_overview",
      arguments: {},
    });
    expect(text(overview)).toContain("Quiet, precise and functional.");
    const file = await server.app.inject(server.file);
    expect(file.body).toContain("## In-depth design brief");
    expect(file.body).toContain("Written by fake-model");

    // A brief that fails to rewrite leaves the earlier one in place.
    await server.library.writeBrief(server.userId, server.id);
    await server.library.idle();
    const rewritten = await server.library.writeBrief(server.userId, server.id);
    await server.library.idle();
    const detail = server.library.detail(server.userId, server.id).brief;
    expect(rewritten?.status).toBe("writing");
    expect(detail?.status).toBe("failed");
    expect(detail?.failure).toContain("could not be written");
    expect(detail?.sections).toHaveLength(2);
    expect((await server.app.inject(server.file)).body).toContain(
      "## In-depth design brief",
    );
    await client.close();
  } finally {
    await server.close();
  }
});

it("refuses to write a brief when no model is configured", async () => {
  const server = await serve();
  try {
    await expect(
      server.library.writeBrief(server.userId, server.id),
    ).rejects.toThrow("No AI model");
    expect(
      server.library.detail(server.userId, server.id).brief?.available,
    ).toBe(false);
  } finally {
    await server.close();
  }
});

it("adds AI tools when a model is configured", async () => {
  const server = await serve(ai);
  try {
    const client = await connect(server.url);
    expect(await names(client)).toContain("ask_design");
    const answer = await client.callTool({
      name: "ask_design",
      arguments: { question: "Which color for links?" },
    });
    expect(text(answer)).toContain("Use the accent token.");
    expect(prompts[0]).toContain("<design>");
    await client.close();
  } finally {
    await server.close();
  }
});

it("refuses other origins, unknown links and revoked links", async () => {
  const server = await serve();
  try {
    const path = new URL(server.url).pathname;
    const call = (url: string, origin?: string) =>
      server.app.inject({
        method: "POST",
        url,
        headers: {
          accept: "application/json, text/event-stream",
          ...(origin ? { origin } : {}),
        },
        payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      });
    expect((await call(path, "http://evil.example")).statusCode).toBe(403);
    expect((await call(`/api/v1/share/${"A".repeat(43)}/mcp`)).statusCode).toBe(
      404,
    );
    expect((await call(path)).statusCode).toBe(200);
    await server.library.revokeShare(server.userId, server.id);
    expect((await call(path)).statusCode).toBe(404);
  } finally {
    await server.close();
  }
});

it("answers only to the configured hosts", async () => {
  const server = await serve(undefined, undefined, new Set(["127.0.0.1:4000"]));
  try {
    const path = new URL(server.url).pathname;
    const call = (host: string) =>
      server.app.inject({
        method: "POST",
        url: path,
        headers: {
          host,
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
        },
        payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      });
    expect((await call("rebound.example:4000")).statusCode).toBe(403);
    expect((await call("127.0.0.1:4000")).statusCode).toBe(200);
  } finally {
    await server.close();
  }
});

it("caps how often a share link can call the model", async () => {
  const server = await serve(ai);
  try {
    const client = await connect(server.url);
    const asks = await Promise.all(
      Array.from({ length: 30 }, () =>
        client.callTool({
          name: "ask_design",
          arguments: { question: "Which color for links?" },
        }),
      ),
    );
    expect(asks.some((result) => result.isError)).toBe(true);
    expect(asks.some((result) => !result.isError)).toBe(true);
    await client.close();
  } finally {
    await server.close();
  }
});
