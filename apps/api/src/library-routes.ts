import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  libraryUpdateInput,
  mashupInput,
  siteScanInput,
} from "@stylenome/contracts";
import { assertPublicDestination, normalizeUrl } from "@stylenome/security";
import { sameOrigin } from "./auth.js";
import type { LocalAccounts } from "./auth.js";
import type { Library } from "./library.js";

const params = z.object({ id: z.uuid() });
const fileName = z
  .enum(["DESIGN.md", "CLAUDE.md", "AGENTS.md"])
  .default("DESIGN.md");

export function libraryRoutes(
  library: Library,
  account: LocalAccounts,
  origin: string,
  check: (url: string) => Promise<void> = assertPublicDestination,
): FastifyPluginAsync {
  return async (app) => {
    const json = (schema: z.ZodType) =>
      z.toJSONSchema(schema, { io: "input", target: "draft-7" });
    const user = (request: { headers: { cookie?: string | undefined } }) =>
      account.require(request.headers.cookie).id;

    app.addHook("onRequest", sameOrigin(origin));

    app.get(
      "/library",
      { schema: { summary: "List your scans and mashups" } },
      async (request) => library.list(user(request)),
    );
    app.get(
      "/library/:id",
      { schema: { summary: "Get one design", params: json(params) } },
      async (request) =>
        library.detail(user(request), params.parse(request.params).id),
    );
    app.post(
      "/library/scans",
      {
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
        schema: { summary: "Scan a website", body: json(siteScanInput) },
      },
      async (request, reply) => {
        const userId = user(request);
        const { url, maxPages, fullText } = siteScanInput.parse(request.body);
        const { href } = normalizeUrl(url);
        await check(href);
        return reply
          .code(202)
          .send(await library.createScan(userId, href, maxPages, fullText));
      },
    );
    app.post(
      "/library/mashups",
      { schema: { summary: "Combine designs", body: json(mashupInput) } },
      async (request, reply) => {
        const userId = user(request);
        return reply
          .code(201)
          .send(
            await library.createMashup(userId, mashupInput.parse(request.body)),
          );
      },
    );
    app.post(
      "/library/:id",
      {
        schema: {
          summary: "Rename or save a design",
          params: json(params),
          body: json(libraryUpdateInput),
        },
      },
      async (request) =>
        library.update(
          user(request),
          params.parse(request.params).id,
          libraryUpdateInput.parse(request.body),
        ),
    );
    app.post(
      "/library/:id/delete",
      { schema: { summary: "Delete a design", params: json(params) } },
      async (request) => {
        await library.remove(user(request), params.parse(request.params).id);
        return { ok: true };
      },
    );

    // Share links: no login, so that a coding agent can read them.
    app.get(
      "/dna/:id/CONTENT.md",
      { schema: { summary: "Read all text of a scanned website" } },
      async (request, reply) => {
        const { id } = params.parse(request.params);
        const download =
          (request.query as { download?: string }).download !== undefined;
        return reply
          .type("text/markdown; charset=utf-8")
          .header("x-content-type-options", "nosniff")
          .header(
            "content-disposition",
            `${download ? "attachment" : "inline"}; filename="CONTENT.md"`,
          )
          .send(await library.content(id));
      },
    );
    app.get(
      "/dna/:id/:file",
      { schema: { summary: "Read a design file" } },
      async (request, reply) => {
        const { id, file } = params
          .extend({ file: fileName })
          .parse(request.params);
        const download =
          (request.query as { download?: string }).download !== undefined;
        return reply
          .type("text/markdown; charset=utf-8")
          .header("x-content-type-options", "nosniff")
          .header(
            "content-disposition",
            `${download ? "attachment" : "inline"}; filename="${file}"`,
          )
          .send(library.markdown(id));
      },
    );
    app.get(
      "/dna/:id/shots/:file",
      {
        config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
        schema: { summary: "Get a reference screenshot" },
      },
      async (request, reply) => {
        const { id, file } = params
          .extend({ file: z.string() })
          .parse(request.params);
        return reply
          .type("image/jpeg")
          .header("x-content-type-options", "nosniff")
          .send(await library.screenshot(id, file));
      },
    );
  };
}
