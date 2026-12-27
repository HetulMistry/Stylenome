import type { Redis } from "ioredis";
import Fastify from "fastify";
import type { FastifyRequest, FastifyServerOptions } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import { z } from "zod";
import {
  apiVersion,
  pageQuery,
  projectInput,
  scanInput,
  version,
} from "@stylenome/contracts";
import type { PageQuery } from "@stylenome/contracts";
import { resolveFixture } from "@stylenome/crawler";
import type { Database, ScanRecord } from "@stylenome/database";
import { DomainError } from "@stylenome/errors";
import { authRoutes, sameOrigin } from "./auth.js";
import { tokenFrom } from "./sessions.js";
import type { AuthOptions } from "./auth.js";
import { libraryRoutes } from "./library-routes.js";
import type { Library } from "./library.js";
import { mcpRoutes } from "./mcp-routes.js";
import type { AIProvider } from "@stylenome/ai";
import type { StorageProvider } from "@stylenome/storage";

export type DatabasePort = Pick<
  Database,
  "ready" | "addProject" | "getProject" | "createScan" | "getScan"
> & {
  listProjects(page: PageQuery): PromiseLike<Project[]>;
  listScans(projectId: string, page: PageQuery): PromiseLike<ScanRecord[]>;
};
type Project = Awaited<ReturnType<Database["addProject"]>>;

export async function createApp({
  db,
  enqueue,
  origin,
  loggerInstance,
  resolveTarget = async (url) => resolveFixture(url).url,
  storage,
  auth,
  library,
  ai,
  allowedHosts,
  redis,
  trustProxy = false,
}: {
  db: DatabasePort;
  enqueue: Parameters<Database["createScan"]>[1];
  origin: string;
  loggerInstance?: FastifyServerOptions["loggerInstance"];
  /** Accepts a submitted URL. Only the bundled fixture is allowed by default. */
  resolveTarget?: (url: string) => Promise<string>;
  storage?: Pick<StorageProvider, "get">;
  auth?: AuthOptions;
  library?: Library;
  ai?: AIProvider;
  /** Host headers the MCP routes answer to. Any host when left out. */
  allowedHosts?: ReadonlySet<string>;
  redis?: { client: Redis; prefix: string } | undefined;
  /** Reads the client address that the gateway in front reports. */
  trustProxy?: boolean;
}) {
  const app = Fastify({
    bodyLimit: 16_384,
    // One hop: only the address that the gateway itself added counts.
    trustProxy: trustProxy && ((_address: string, hop: number) => hop === 0),
    ajv: { customOptions: { removeAdditional: false } },
    ...(loggerInstance ? { loggerInstance } : {}),
  });
  await app.register(cors, {
    origin,
    methods: ["GET", "POST"],
    credentials: auth !== undefined,
  });
  await app.register(rateLimit, {
    max: 120,
    timeWindow: "1 minute",
    ...(redis
      ? { redis: redis.client, nameSpace: `${redis.prefix}rate:` }
      : {}),
  });
  await app.register(swagger, {
    openapi: { info: { title: "Stylenome", version } },
  });

  app.addHook("onSend", async (_request, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof DomainError) {
      return reply.code(error.status).send({
        code: error.code,
        message: error.message,
        requestId: request.id,
      });
    }
    if (error instanceof z.ZodError) {
      return reply.code(400).send({
        code: "INVALID_REQUEST",
        message: "Check the request parameters and body.",
        requestId: request.id,
      });
    }
    const status =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
        ? error.statusCode
        : 500;
    if (status >= 400 && status < 500) {
      return reply.code(status).send({
        code: "INVALID_REQUEST",
        message: "The request could not be accepted.",
        requestId: request.id,
      });
    }
    request.log.error({ err: error }, "Request failed");
    return reply.code(500).send({
      code: "INTERNAL_ERROR",
      message: "The request failed.",
      requestId: request.id,
    });
  });
  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({
      code: "NOT_FOUND",
      message: "Route not found.",
      requestId: request.id,
    }),
  );

  // Local mode keeps projects in memory, so their owners live just as long. A
  // project created without a login has none, and its random id opens it.
  const accounts =
    auth && !auth.account.singleOperator ? auth.account : undefined;
  const owners = new Map<string, string>();
  const requireProject = async (id: string, request: FastifyRequest) => {
    const owner = owners.get(id);
    if (owner && (await accounts?.find(request.headers.cookie))?.id !== owner)
      return undefined;
    return db.getProject(id);
  };
  const readScan = async (id: string, request: FastifyRequest) => {
    const scan = await db.getScan(id);
    return scan && (await requireProject(scan.projectId, request))
      ? scan
      : undefined;
  };

  const projectId = z.object({ projectId: z.uuid() });
  const scanId = z.object({ scanId: z.uuid() });
  const prefix = "/api/v1";

  app.get(
    "/health",
    { schema: { summary: "Check process liveness" } },
    async () => ({ status: "ok" }),
  );
  app.get(
    "/ready",
    { schema: { summary: "Check database readiness" } },
    async (request, reply) => {
      try {
        await db.ready();
        return { status: "ready" };
      } catch (error) {
        request.log.warn({ err: error }, "Readiness check failed");
        return reply.code(503).send({
          code: "DATABASE_UNAVAILABLE",
          message: "Database unavailable.",
          requestId: request.id,
        });
      }
    },
  );
  app.get(
    `${prefix}/version`,
    { schema: { summary: "Get API and package versions" } },
    async () => ({ version, apiVersion }),
  );
  app.get(`${prefix}/openapi.json`, { schema: { hide: true } }, async () =>
    app.swagger(),
  );

  if (auth) {
    const checkOrigin = sameOrigin(origin);
    app.addHook("onRequest", async (request, reply) => {
      if (
        request.method === "OPTIONS" ||
        !/^\/api\/v1\/(projects|scans)(?:\/|$)/.test(
          request.routeOptions.url ?? "",
        )
      )
        return;
      reply.header("cache-control", "private, no-store");
      await checkOrigin(request);
      if (auth.account.singleOperator)
        await auth.account.require(request.headers.cookie);
    });
  }

  app.post(
    `${prefix}/projects`,
    {
      schema: {
        summary: "Create a project",
        body: z.toJSONSchema(projectInput, { io: "input", target: "draft-7" }),
      },
    },
    async (request, reply) => {
      const { name, url } = projectInput.parse(request.body);
      // Never silently turn a revoked account's request into an ownerless project.
      const owner = tokenFrom(request.headers.cookie)
        ? await accounts?.require(request.headers.cookie)
        : undefined;
      const project = await db.addProject({
        name,
        url: await resolveTarget(url),
      });
      if (owner) owners.set(project.id, owner.id);
      return reply.code(201).send(project);
    },
  );
  app.get(
    `${prefix}/projects`,
    { schema: { summary: "List projects" } },
    async (request) => {
      const page = pageQuery.parse(request.query);
      if (!accounts) return db.listProjects(page);
      const user = await accounts.require(request.headers.cookie);
      const own = [...owners].filter(([, owner]) => owner === user.id);
      const projects = await Promise.all(
        own
          .reverse()
          .slice(page.offset, page.offset + page.limit)
          .map(([id]) => db.getProject(id)),
      );
      return projects.filter((project) => project !== undefined);
    },
  );
  app.get(
    `${prefix}/projects/:projectId`,
    {
      schema: {
        summary: "Get a project",
        params: z.toJSONSchema(projectId, { target: "draft-7" }),
      },
    },
    async (request) => {
      const project = await requireProject(
        projectId.parse(request.params).projectId,
        request,
      );
      if (!project)
        throw new DomainError("NOT_FOUND", "Project not found.", 404);
      return project;
    },
  );
  app.post(
    `${prefix}/projects/:projectId/scans`,
    {
      schema: {
        summary: "Queue a scan",
        params: z.toJSONSchema(projectId, { target: "draft-7" }),
        body: z.toJSONSchema(scanInput, { io: "input", target: "draft-7" }),
      },
      config: { rateLimit: { max: 15, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      scanInput.parse(request.body);
      const id = projectId.parse(request.params).projectId;
      const project = await requireProject(id, request);
      if (!project)
        throw new DomainError("NOT_FOUND", "Project not found.", 404);
      await resolveTarget(project.url);
      return reply.code(202).send(await db.createScan(id, enqueue));
    },
  );
  app.get(
    `${prefix}/projects/:projectId/scans`,
    {
      schema: {
        summary: "List project scans",
        params: z.toJSONSchema(projectId, { target: "draft-7" }),
      },
    },
    async (request) => {
      await accounts?.require(request.headers.cookie);
      const id = projectId.parse(request.params).projectId;
      if (!(await requireProject(id, request)))
        throw new DomainError("NOT_FOUND", "Project not found.", 404);
      return db.listScans(id, pageQuery.parse(request.query));
    },
  );
  app.get(
    `${prefix}/scans/:scanId`,
    {
      schema: {
        summary: "Get scan status and artifact references",
        params: z.toJSONSchema(scanId, { target: "draft-7" }),
      },
    },
    async (request) => {
      const scan = await readScan(scanId.parse(request.params).scanId, request);
      if (!scan) throw new DomainError("NOT_FOUND", "Scan not found.", 404);
      return scan;
    },
  );

  if (auth) await app.register(authRoutes(auth, origin, library), { prefix });
  if (auth && library)
    await app.register(
      libraryRoutes(library, auth.account, origin, undefined, ai),
      {
        prefix,
      },
    );
  // Registered apart from the library: agents send no web Origin.
  if (auth && library)
    await app.register(mcpRoutes(library, origin, ai, allowedHosts), {
      prefix,
    });

  if (storage) {
    const artifact = scanId.extend({ format: z.enum(["json", "css", "png"]) });
    app.get(
      `${prefix}/scans/:scanId/artifacts/:format`,
      {
        schema: {
          summary: "Download a scan artifact",
          params: z.toJSONSchema(artifact, { target: "draft-7" }),
        },
      },
      async (request, reply) => {
        const { scanId: id, format } = artifact.parse(request.params);
        const found = (await readScan(id, request))?.artifacts.find(
          ({ key }) => key === `${id}.${format}`,
        );
        if (!found)
          throw new DomainError("NOT_FOUND", "Artifact not found.", 404);
        return reply
          .type(found.contentType)
          .header("x-content-type-options", "nosniff")
          .header("cache-control", "private, no-store")
          .header(
            "content-disposition",
            format === "png"
              ? "inline"
              : `attachment; filename="stylenome.${format}"`,
          )
          .send(await storage.get(found.key));
      },
    );
  }

  return app;
}
