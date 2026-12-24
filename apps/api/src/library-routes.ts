import { renderPreview, semanticTokens } from "@stylenome/dna";
import type {
  FastifyInstance,
  FastifyPluginAsync,
  FastifyRequest,
} from "fastify";
import { z } from "zod";
import {
  bookmarkInput,
  comparisonQuery,
  libraryUpdateInput,
  mashupInput,
  mashupSuggestionInput,
  mashupSourcesInput,
  shareToken,
  siteScanInput,
} from "@stylenome/contracts";
import { motionFileNames, sceneFileNames } from "@stylenome/core";
import type { MotionFile, SceneFile } from "@stylenome/core";
import { assertPublicDestination, normalizeUrl } from "@stylenome/security";
import type { AIProvider } from "@stylenome/ai";
import { previewMashup, suggestMashup } from "./mashup.js";
import { sameOrigin } from "./auth.js";
import type { LocalAccounts } from "./auth.js";
import type { Library } from "./library.js";

const params = z.object({ id: z.uuid() });
const motionTypes: Record<MotionFile | SceneFile, string> = {
  "replay.html": "text/html",
  "motion.css": "text/css",
  "motion.js": "text/javascript",
  "motion.json": "application/json",
  "MOTION.md": "text/markdown",
  "scene.html": "text/html",
  "SCENE.md": "text/markdown",
};
/**
 * These pages are built from another site's styles, so they get an origin of
 * their own and may not load or send anything.
 */
const isolated =
  "sandbox allow-scripts; default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";
const themeQuery = z.object({ theme: z.enum(["light", "dark"]).optional() });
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
    // Lists and details can include live share credentials as well as private data.
    app.addHook("onSend", async (_request, reply) => {
      reply.headers(privateFile);
    });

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
      "/library/mashups/page",
      {
        schema: {
          summary: "Get a sample page of a mix without saving",
          body: json(mashupInput),
          querystring: json(themeQuery),
        },
      },
      async (request) => ({
        html: renderPreview(
          library.composeMashup(
            await user(request),
            mashupInput.parse(request.body),
          ),
          themeQuery.parse(request.query),
        ),
      }),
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
          (err) => request.log.warn({ err }, "AI mashup suggestions failed"),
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

    app.post(
      "/library/:id/share",
      {
        schema: {
          summary: "Create or get the share link of a design",
          params: json(params),
        },
      },
      async (request) =>
        library.share(await user(request), params.parse(request.params).id),
    );
    app.post(
      "/library/:id/share/revoke",
      { schema: { summary: "Revoke the share link", params: json(params) } },
      async (request) => {
        await library.revokeShare(
          await user(request),
          params.parse(request.params).id,
        );
        return { revoked: true };
      },
    );
    app.get(
      "/library/:id/compare",
      {
        schema: {
          summary: "Compare a scan with an earlier one",
          params: json(params),
          querystring: json(comparisonQuery),
        },
      },
      async (request) =>
        library.compare(
          await user(request),
          params.parse(request.params).id,
          comparisonQuery.parse(request.query).with,
        ),
    );
    app.get(
      "/dna/:id/previous/shots/:file",
      {
        config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
        schema: { summary: "Get a screenshot from before the last rescan" },
      },
      async (request, reply) => {
        const owner = await user(request);
        const { id, file } = params
          .extend({ file: z.string() })
          .parse(request.params);
        return reply
          .type("image/jpeg")
          .send(
            await library.screenshot(
              library.requireOwner(owner, id),
              file,
              true,
            ),
          );
      },
    );

    // The same files under two addresses: one for the owner's session, and one
    // for whoever holds the share link, such as a coding agent.
    designFiles(app, library, {
      path: "/dna/:id",
      reader: "your design",
      open: async (request) => {
        const owner = await user(request);
        const id = library.requireOwner(owner, params.parse(request.params).id);
        return { id };
      },
    });
    designFiles(app, library, {
      path: "/share/:token",
      reader: "a shared design",
      open: async (request) => {
        const { token } = z.object({ token: shareToken }).parse(request.params);
        return { id: library.shared(token), base: library.shareBase(token) };
      },
    });
  };
}

/** Never stored by a browser or proxy, so that revoking a link takes effect. */
const privateFile = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
};

function designFiles(
  app: FastifyInstance,
  library: Library,
  {
    path,
    reader,
    open,
  }: {
    path: string;
    reader: string;
    open: (request: FastifyRequest) => Promise<{ id: string; base?: string }>;
  },
) {
  const disposition = (request: FastifyRequest, file: string) =>
    `${(request.query as { download?: string }).download !== undefined ? "attachment" : "inline"}; filename="${file}"`;

  app.get(
    `${path}/CONTENT.md`,
    { schema: { summary: `Read all website text of ${reader}` } },
    async (request, reply) => {
      const { id } = await open(request);
      return reply
        .type("text/markdown; charset=utf-8")
        .header("content-disposition", disposition(request, "CONTENT.md"))
        .send(await library.content(id));
    },
  );
  app.get(
    `${path}/motion/:file`,
    { schema: { summary: `Read a file of the rebuilt motion of ${reader}` } },
    async (request, reply) => {
      const { id } = await open(request);
      const { file } = z
        .object({ file: z.enum([...motionFileNames, ...sceneFileNames]) })
        .parse(request.params);
      return reply
        .type(`${motionTypes[file]}; charset=utf-8`)
        .header("content-security-policy", isolated)
        .header("content-disposition", disposition(request, file))
        .send(await library.motionFile(id, file));
    },
  );
  app.get(
    `${path}/preview.html`,
    { schema: { summary: `See a sample page in ${reader}` } },
    async (request, reply) => {
      const { id } = await open(request);
      return reply
        .type("text/html; charset=utf-8")
        .header("content-security-policy", isolated)
        .send(library.preview(id, themeQuery.parse(request.query).theme));
    },
  );
  app.get(
    `${path}/:file`,
    { schema: { summary: `Read the design file of ${reader}` } },
    async (request, reply) => {
      const { id, base } = await open(request);
      const { file } = z.object({ file: fileName }).parse(request.params);
      return reply
        .type("text/markdown; charset=utf-8")
        .header("content-disposition", disposition(request, file))
        .send(library.markdown(id, base));
    },
  );
  app.get(
    `${path}/shots/:file`,
    {
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
      schema: { summary: `Get a reference screenshot of ${reader}` },
    },
    async (request, reply) => {
      const { id } = await open(request);
      const { file } = z.object({ file: z.string() }).parse(request.params);
      return reply.type("image/jpeg").send(await library.screenshot(id, file));
    },
  );
}
