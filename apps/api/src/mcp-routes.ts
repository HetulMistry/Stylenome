import type { FastifyPluginAsync } from "fastify";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AIProvider } from "@stylenome/ai";
import { DomainError } from "@stylenome/errors";
import { createDesignServer } from "@stylenome/mcp";
import type { Library } from "./library.js";

const params = z.object({ id: z.uuid() });

/**
 * One MCP server per design, over streamable HTTP and without sessions. Like
 * the other share links, the random id is the permission.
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
      url: "/dna/:id/mcp",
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
        const design = library.design(params.parse(request.params).id);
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
