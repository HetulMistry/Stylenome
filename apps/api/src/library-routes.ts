import {
  figmaTokens,
  penpotTokens,
  renderPreview,
  semanticTokens,
  storybookFiles,
} from "@stylenome/dna";
import type { SiteDna } from "@stylenome/dna";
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
  scheduleInput,
  shareToken,
  siteScanInput,
  versionId,
} from "@stylenome/contracts";
import { motionFileNames, sceneFileNames } from "@stylenome/core";
import type { MotionFile, SceneFile } from "@stylenome/core";
import { assertPublicDestination, normalizeUrl } from "@stylenome/security";
import type { AIProvider } from "@stylenome/ai";
import { zip } from "./brand-kit.js";
import { previewMashup, suggestMashup } from "./mashup.js";
import { sameOrigin } from "./auth.js";
import type { LocalAccounts } from "./auth.js";
import type { Library } from "./library.js";
import { daily } from "./limits.js";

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
  .enum([
    "DESIGN.md",
    "CLAUDE.md",
    "AGENTS.md",
    "GUIDELINES.md",
    "DEVELOPER.md",
  ])
  .default("DESIGN.md");
const archive = (files: Record<string, string | null>) =>
  zip(
    new Map(
      Object.entries(files).flatMap(([name, text]) =>
        text === null ? [] : [[name, Buffer.from(text)]],
      ),
    ),
  );
/** Files made from the measurements alone, for scans and mashups. */
const downloads: Record<
  string,
  { type: string; make: (dna: SiteDna) => string | Buffer }
> = {
  "tokens.json": {
    type: "application/json",
    make: (dna) => semanticTokens(dna).json,
  },
  "tokens.css": { type: "text/css", make: (dna) => semanticTokens(dna).css },
  "figma-tokens.zip": {
    type: "application/zip",
    make: (dna) => {
      const { light, dark } = figmaTokens(dna);
      return archive({
        "Light.tokens.json": light,
        "Dark.tokens.json": dark,
      });
    },
  },
  "penpot-tokens.json": { type: "application/json", make: penpotTokens },
  "storybook.zip": {
    type: "application/zip",
    make: (dna) => archive(storybookFiles(dna)),
  },
};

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

    const countScan = daily(app, account, "website scans", 10);
    library.startSchedules(async (id) => {
      account.requireActive(id);
      await countScan(id);
    });
    const countAi = daily(app, account, "AI requests", 20);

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
    for (const file of [...Object.keys(downloads), "brand-kit.zip"]) {
      app.get(
        "/library/:id/" + file,
        { schema: { params: json(params), summary: "Download " + file } },
        async (request, reply) => {
          const owner = await user(request);
          const { id } = params.parse(request.params);
          const download = downloads[file];
          const data = download
            ? download.make(library.mashupSource(owner, id).dna)
            : await library.downloadKit(owner, id);
          return reply
            .header("Cache-Control", "private, no-store")
            .header(
              "Content-Disposition",
              'attachment; filename="' + file + '"',
            )
            .type(download?.type ?? "application/zip")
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
        library.requireTurn(userId, href);
        library.requireRoom(userId);
        await countScan(request);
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
        library.requireTurn(userId, url);
        await countScan(request);
        return reply.code(202).send(await library.rescan(userId, id));
      },
    );
    app.post(
      "/library/:id/schedule",
      {
        schema: {
          summary: "Repeat a scan every day or week, or stop repeating it",
          params: json(params),
          body: json(scheduleInput),
        },
      },
      async (request) =>
        library.schedule(
          await user(request),
          params.parse(request.params).id,
          scheduleInput.parse(request.body).every,
        ),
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
      async (request, reply) => {
        const userId = await user(request);
        const { id } = params.parse(request.params);
        library.requireOwner(userId, id);
        await countAi(request);
        return reply.code(202).send(await library.writeBrief(userId, id));
      },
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
      async (request) => {
        const userId = await user(request);
        const input = mashupSuggestionInput.parse(request.body);
        if (ai?.capabilities.text) await countAi(request);
        return suggestMashup(library, userId, input, ai, (err) =>
          request.log.warn({ err }, "AI mashup suggestions failed"),
        );
      },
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
      "/dna/:id/:version/shots/:file",
      {
        config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
        schema: { summary: "Get a screenshot of an earlier version" },
      },
      async (request, reply) => {
        const owner = await user(request);
        const { id, file, version } = params
          .extend({ file: z.string(), version: versionId })
          .parse(request.params);
        return reply
          .type("image/jpeg")
          .send(
            await library.screenshot(
              library.requireOwner(owner, id),
              file,
              version,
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
      const markdown =
        file === "GUIDELINES.md" || file === "DEVELOPER.md"
          ? library.handbook(id, file)
          : library.markdown(id, base);
      // Only the share address has a base. The owner's own reads do not count.
      if (base && file !== "GUIDELINES.md" && file !== "DEVELOPER.md")
        library.recordUse(id, "DESIGN.md");
      return reply
        .type("text/markdown; charset=utf-8")
        .header("content-disposition", disposition(request, file))
        .send(markdown);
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
