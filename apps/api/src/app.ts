import Fastify from "fastify";
import type { FastifyServerOptions } from "fastify";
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
import { resolveFixture } from "@stylenome/crawler";
import type { Database } from "@stylenome/database";
import { DomainError } from "@stylenome/errors";

type DatabasePort = Pick<
  Database,
  | "ready"
  | "addProject"
  | "listProjects"
  | "getProject"
  | "createScan"
  | "listScans"
  | "getScan"
>;

export async function createApp({
  db,
  enqueue,
  origin,
  loggerInstance,
}: {
  db: DatabasePort;
  enqueue: Parameters<Database["createScan"]>[1];
  origin: string;
  loggerInstance?: FastifyServerOptions["loggerInstance"];
}) {
  const app = Fastify({
    bodyLimit: 16_384,
    ajv: { customOptions: { removeAdditional: false } },
    ...(loggerInstance ? { loggerInstance } : {}),
  });
  await app.register(cors, { origin, methods: ["GET", "POST"] });
  await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
  await app.register(swagger, {
    openapi: { info: { title: "Stylenome", version } },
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

  app.post(
    `${prefix}/projects`,
    {
      schema: {
        summary: "Create a fixture project",
        body: z.toJSONSchema(projectInput, { io: "input", target: "draft-7" }),
      },
    },
    async (request, reply) => {
      const { name, url } = projectInput.parse(request.body);
      return reply
        .code(201)
        .send(await db.addProject({ name, url: resolveFixture(url).url }));
    },
  );
  app.get(
    `${prefix}/projects`,
    { schema: { summary: "List projects" } },
    async (request) => {
      return db.listProjects(pageQuery.parse(request.query));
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
      const project = await db.getProject(
        projectId.parse(request.params).projectId,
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
        summary: "Queue a fixture scan",
        params: z.toJSONSchema(projectId, { target: "draft-7" }),
        body: z.toJSONSchema(scanInput, { io: "input", target: "draft-7" }),
      },
      config: { rateLimit: { max: 15, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      scanInput.parse(request.body);
      const id = projectId.parse(request.params).projectId;
      const project = await db.getProject(id);
      if (!project)
        throw new DomainError("NOT_FOUND", "Project not found.", 404);
      resolveFixture(project.url);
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
      const id = projectId.parse(request.params).projectId;
      if (!(await db.getProject(id)))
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
      const scan = await db.getScan(scanId.parse(request.params).scanId);
      if (!scan) throw new DomainError("NOT_FOUND", "Scan not found.", 404);
      return scan;
    },
  );

  return app;
}
