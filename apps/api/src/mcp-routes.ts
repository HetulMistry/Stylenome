import type { FastifyPluginAsync } from "fastify";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AIProvider } from "@stylenome/ai";
import { shareToken } from "@stylenome/contracts";
import { DomainError } from "@stylenome/errors";
import { createDesignServer, toolNames } from "@stylenome/mcp";
import type { Library } from "./library.js";

const params = z.object({ token: shareToken });
const toolCall = z.object({
  method: z.literal("tools/call"),
  params: z.object({ name: z.string() }),
});

/**
 * One MCP server per shared design, over streamable HTTP and without sessions.
 * The token of the share link is the permission, until its owner revokes it.
 */
export function mcpRoutes(
  library: Library,
  origin: string,
  ai?: AIProvider,
  hosts?: ReadonlySet<string>,
): FastifyPluginAsync {
  return async (app) => {
    app.route({
      method: ["GET", "POST", "DELETE"],
      url: "/share/:token/mcp",
      bodyLimit: 262_144,
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
      schema: { summary: "Model Context Protocol server of a design" },
      handler: async (request, reply) => {
        // Browsers send an Origin. Refusing others stops DNS rebinding.
        const from = request.headers.origin;
        if (from && from !== origin)
          throw new DomainError("INVALID_ORIGIN", "Origin not allowed.", 403);
        // A rebound DNS name reaches this server with a foreign Host.
        if (hosts && !hosts.has((request.headers.host ?? "").toLowerCase()))
          throw new DomainError("INVALID_HOST", "Host not allowed.", 403);
        const { token } = params.parse(request.params);
        const design = library.design(token);
        const call = toolCall.safeParse(request.body);
        // Names come from the client, so only known ones reach storage.
        if (call.success && toolNames.has(call.data.params.name))
          library.recordUse(library.shared(token), call.data.params.name);
        reply.header("cache-control", "private, no-store");
        const headers = new Headers();
        for (const [name, value] of Object.entries(request.headers))
          if (typeof value === "string") headers.set(name, value);
        headers.delete("content-length");
        const closed = new AbortController();
        reply.raw.once("close", () => closed.abort());
        const handler = createMcpHandler(() => createDesignServer(design, ai), {
          onerror: (err) => request.log.warn({ err }, "MCP request failed"),
        });
        return reply.send(
          await handler.fetch(
            new Request(`http://localhost${request.url}`, {
              method: request.method,
              headers,
              signal: closed.signal,
              ...(request.method === "POST"
                ? { body: JSON.stringify(request.body) }
                : {}),
            }),
          ),
        );
      },
    });
  };
}
