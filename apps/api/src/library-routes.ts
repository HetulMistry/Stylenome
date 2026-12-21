import { semanticTokens } from "@stylenome/dna";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  bookmarkInput,
  libraryUpdateInput,
  mashupInput,
  mashupSuggestionInput,
  mashupSourcesInput,
  siteScanInput,
} from "@stylenome/contracts";
import { motionFileNames } from "@stylenome/core";
import type { MotionFile } from "@stylenome/core";
import { assertPublicDestination, normalizeUrl } from "@stylenome/security";
import type { AIProvider } from "@stylenome/ai";
import { previewMashup, suggestMashup } from "./mashup.js";
import { sameOrigin } from "./auth.js";
import type { LocalAccounts } from "./auth.js";
import type { Library } from "./library.js";

const params = z.object({ id: z.uuid() });
const motionTypes: Record<MotionFile, string> = {
  "replay.html": "text/html",
  "motion.css": "text/css",
  "motion.js": "text/javascript",
  "motion.json": "application/json",
  "MOTION.md": "text/markdown",
};
const fileName = z
  .enum(["DESIGN.md", "CLAUDE.md", "AGENTS.md"])
  .default("DESIGN.md");

export function libraryRoutes(
  library: Library,
  account: LocalAccounts,
  origin: string,
  check: (url: string) => Promise<void> = assertPublicDestination,
  ai?: AIProvider,
): FastifyPluginAsync {
  return async (app) => {
    const json = (schema: z.ZodType) =>
      z.toJSONSchema(schema, { io: "input", target: "draft-7" });
    const user = async (request: {
      headers: { cookie?: string | undefined };
    }) => (await account.require(request.headers.cookie)).id;

    app.addHook("onRequest", sameOrigin(origin));

    app.get(
      "/bookmarks",
      { schema: { summary: "List your bookmarked pages" } },
      async (request) => library.bookmarks(await user(request)),
    );
    app.post(
      "/bookmarks",
      {
        schema: {
          summary: "Bookmark a page without scanning",
          body: json(bookmarkInput),
        },
      },
      async (request) =>
        library.changeBookmark(
          await user(request),
          bookmarkInput.parse(request.body),
        ),
    );
    app.post(
      "/bookmarks/:id/delete",
      { schema: { summary: "Remove a bookmark", params: json(params) } },
      async (request) => {
        await library.changeBookmark(
          await user(request),
          params.parse(request.params),
        );
        return { deleted: true };
      },
    );
    app.get(
      "/library",
      { schema: { summary: "List your scans and mashups" } },
      async (request) => library.list(await user(request)),
    );
    app.get(
      "/library/:id",
      { schema: { summary: "Get one design", params: json(params) } },
      async (request) =>
        library.detail(await user(request), params.parse(request.params).id),
    );
    for (const file of [
      "tokens.json",
      "tokens.css",
      "brand-kit.zip",
    ] as const) {
      app.get(
        "/library/:id/" + file,
        { schema: { params: json(params), summary: "Download " + file } },
        async (request, reply) => {
          const owner = await user(request);
          const { id } = params.parse(request.params);
          const data =
            file === "brand-kit.zip"
              ? await library.downloadKit(owner, id)
              : semanticTokens(library.mashupSource(owner, id).dna)[
                  file === "tokens.json" ? "json" : "css"
                ];
          return reply
            .header("Cache-Control", "private, no-store")
            .header(
              "Content-Disposition",
              'attachment; filename="' + file + '"',
            )
            .type(
              file === "brand-kit.zip"
                ? "application/zip"
                : file === "tokens.json"
                  ? "application/json"
                  : "text/css",
            )
            .send(data);
        },
      );
    }
    app.post(
      "/library/scans",
      {
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
        schema: { summary: "Scan a website", body: json(siteScanInput) },
      },
      async (request, reply) => {
        const userId = await user(request);
        const { url, maxPages, fullText, motion } = siteScanInput.parse(
          request.body,
        );
        const { href } = normalizeUrl(url);
        await check(href);
        return reply
          .code(202)
          .send(
            await library.createScan(userId, href, maxPages, fullText, motion),
          );
      },
    );
    app.post(
      "/library/:id/rescan",
      {
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
        schema: { summary: "Scan a website again", params: json(params) },
      },
      async (request, reply) => {
        const userId = await user(request);
        const { id } = params.parse(request.params);
        const { url } = library.detail(userId, id);
        // The address may point somewhere else since the first scan.
        if (url) await check(url);
        return reply.code(202).send(await library.rescan(userId, id));
      },
    );
    app.post(
      "/library/:id/brief",
      {
        config: { rateLimit: { max: 6, timeWindow: "1 minute" } },
        schema: {
          summary: "Have the AI write the in-depth design brief",
          params: json(params),
        },
      },
      async (request, reply) =>
        reply
          .code(202)
          .send(
            await library.writeBrief(
              await user(request),
              params.parse(request.params).id,
            ),
          ),
    );
    app.post(
      "/library/mashups/sources",
      {
        schema: {
          summary: "Get compact design tokens for local previews",
          body: json(mashupSourcesInput),
        },
      },
      async (request) => {
        const owner = await user(request);
        const { ids } = mashupSourcesInput.parse(request.body);
        return Object.fromEntries(
          [...new Set(ids)].map((id) => [
            id,
            previewMashup(library.mashupSource(owner, id).dna),
          ]),
        );
      },
    );
    app.post(
      "/library/mashups/preview",
      {
        schema: {
          summary: "Preview a mix without saving",
          body: json(mashupInput),
        },
      },
      async (request) =>
        previewMashup(
          library.composeMashup(
            await user(request),
            mashupInput.parse(request.body),
          ),
        ),
    );
    app.post(
      "/library/mashups/suggest",
      {
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
        schema: {
          summary: "Suggest a mashup",
          body: json(mashupSuggestionInput),
        },
      },
      async (request) =>
        suggestMashup(
          library,
          await user(request),
          mashupSuggestionInput.parse(request.body),
          ai,
        ),
    );
    app.post(
      "/library/mashups",
      { schema: { summary: "Combine designs", body: json(mashupInput) } },
      async (request, reply) => {
        const userId = await user(request);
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
          await user(request),
          params.parse(request.params).id,
          libraryUpdateInput.parse(request.body),
        ),
    );
    app.post(
      "/library/:id/delete",
      { schema: { summary: "Delete a design", params: json(params) } },
      async (request) => {
        await library.remove(
          await user(request),
          params.parse(request.params).id,
        );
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
      "/dna/:id/motion/:file",
      { schema: { summary: "Read a file of the rebuilt motion" } },
      async (request, reply) => {
        const { id, file } = params
          .extend({ file: z.enum(motionFileNames) })
          .parse(request.params);
        const download =
          (request.query as { download?: string }).download !== undefined;
        const body = await library.motionFile(id, file);
        return (
          reply
            .type(`${motionTypes[file]}; charset=utf-8`)
            .header("x-content-type-options", "nosniff")
            // The page is built from another site's styles, so it gets an
            // origin of its own and may not load or send anything.
            .header(
              "content-security-policy",
              "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
            )
            .header(
              "content-disposition",
              `${download ? "attachment" : "inline"}; filename="${file}"`,
            )
            .send(body)
        );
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
