import type { FastifyInstance } from "fastify";

import { commandSearchText } from "@openbotia/web";

import type { ApiDependencies } from "../domain.js";
import { unavailable } from "../errors.js";
import {
  commandQuerySchema,
  guildParamsSchema,
  parseInput,
  publicProblemSchema,
} from "../schemas.js";

export async function registerPublicRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): Promise<void> {
  app.get(
    "/health/live",
    {
      config: { authorization: { kind: "public" } },
      schema: {
        operationId: "getLiveness",
        tags: ["Health"],
        summary: "Report whether the API process is alive.",
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["status"],
            properties: { status: { const: "ok" } },
          },
        },
      },
    },
    async () => ({ status: "ok" as const }),
  );

  app.get(
    "/health/ready",
    {
      config: { authorization: { kind: "public" } },
      schema: {
        operationId: "getReadiness",
        tags: ["Health"],
        summary: "Report dependency readiness without revealing infrastructure details.",
        response: {
          200: { type: "object", additionalProperties: true },
          503: { type: "object", additionalProperties: true },
        },
      },
    },
    async (_request, reply) => {
      const health = await dependencies.status.ready();
      return reply.status(health.status === "unavailable" ? 503 : 200).send(health);
    },
  );

  app.get(
    "/v1/status",
    {
      config: {
        authorization: { kind: "public" },
        rateLimit: { max: 120, timeWindow: "1 minute" },
      },
      schema: {
        operationId: "getStatus",
        tags: ["Status"],
        summary: "Read the public service status snapshot.",
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async (_request, reply) => {
      reply.header("cache-control", "public, max-age=30, stale-if-error=300");
      return dependencies.status.snapshot();
    },
  );

  app.get(
    "/v1/manifest",
    {
      config: { authorization: { kind: "public" } },
      schema: {
        operationId: "getManifest",
        tags: ["Manifest"],
        summary: "Read generated, JSON-safe module, command and setting declarations.",
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async () => dependencies.manifest,
  );

  app.get(
    "/v1/commands",
    {
      config: { authorization: { kind: "public" } },
      schema: {
        operationId: "listCommands",
        tags: ["Commands"],
        summary: "Search the commands generated from module manifests.",
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            q: { type: "string", maxLength: 200 },
            module: { type: "string", maxLength: 64 },
            permission: { type: "string", maxLength: 64 },
          },
        },
        response: {
          200: {
            type: "array",
            items: { type: "object", additionalProperties: true },
          },
        },
      },
    },
    async (request) => {
      const query = parseInput(commandQuerySchema, request.query);
      const normalized = query.q?.toLocaleLowerCase();
      return dependencies.manifest.modules
        .flatMap((module) => module.commands)
        .filter(
          (command) =>
            (!query.module || command.moduleId === query.module) &&
            (!query.permission || command.permission === query.permission) &&
            (!normalized || commandSearchText(command).includes(normalized)),
        );
    },
  );

  app.get(
    "/v1/public/guilds/:guildId/leaderboard",
    {
      config: { authorization: { kind: "public" } },
      schema: {
        operationId: "getPublicLeaderboard",
        tags: ["Public"],
        summary: "Read an opted-in server leaderboard.",
        params: guildParamsSchema,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
        },
        response: {
          200: { type: "object", additionalProperties: true },
          404: publicProblemSchema,
          503: publicProblemSchema,
        },
      },
    },
    async (request, reply) => {
      if (!dependencies.leaderboards.available) {
        throw unavailable("Public leaderboards");
      }
      const params = request.params as { guildId: string };
      const query = request.query as { limit?: number };
      const leaderboard = await dependencies.leaderboards.page(params.guildId, query.limit ?? 50);
      if (!leaderboard) {
        return reply.status(404).send({
          error: {
            code: "leaderboard_not_found",
            message: "This server has not published a leaderboard.",
            requestId: request.id,
          },
        });
      }
      reply.header("cache-control", "public, max-age=300, stale-if-error=900");
      return leaderboard;
    },
  );

  app.get(
    "/v1/openapi.json",
    {
      config: { authorization: { kind: "public" } },
      schema: {
        operationId: "getOpenApi",
        tags: ["Developer API"],
        summary: "Read the generated OpenAPI document for this API.",
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async (_request, reply) => {
      reply.header("cache-control", "public, max-age=60");
      return app.swagger();
    },
  );
}
