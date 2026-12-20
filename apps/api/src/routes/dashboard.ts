import type { FastifyInstance, FastifyRequest } from "fastify";

import type { WebSetting } from "@openbotia/sdk";

import type { ApiDependencies } from "../domain.js";
import { tenantContext } from "../domain.js";
import { ApiHttpError, forbidden } from "../errors.js";
import {
  auditQuerySchema,
  auditUndoSchema,
  guildParamsSchema,
  parseInput,
  publicProblemSchema,
  settingUpdateSchema,
} from "../schemas.js";

const settingParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["guildId", "key"],
  properties: {
    guildId: guildParamsSchema.properties.guildId,
    key: { type: "string", minLength: 1, maxLength: 191, pattern: "^[a-z0-9_.-]+$" },
  },
} as const;

const auditParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["guildId", "id"],
  properties: {
    guildId: guildParamsSchema.properties.guildId,
    id: { type: "string", minLength: 1, maxLength: 191 },
  },
} as const;

export async function registerDashboardRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): Promise<void> {
  app.get(
    "/v1/guilds/:guildId/manifest",
    {
      config: { authorization: { kind: "tenant", scope: "settings:read" } },
      schema: {
        operationId: "getGuildManifest",
        tags: ["Dashboard"],
        summary: "Read generated setting declarations for one authorized server.",
        params: guildParamsSchema,
        security: [{ sessionCookie: [] }, { bearerKey: [] }],
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async () => dependencies.manifest,
  );

  app.get(
    "/v1/guilds/:guildId/settings/:key",
    {
      config: { authorization: { kind: "tenant", scope: "settings:read" } },
      schema: {
        operationId: "getGuildSetting",
        tags: ["Settings"],
        summary: "Read one setting for one authorized server.",
        params: settingParamsSchema,
        security: [{ sessionCookie: [] }, { bearerKey: [] }],
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async (request) => {
      const params = request.params as { key: string };
      requireSettingPermission(request, settingDefinition(dependencies, params.key));
      return dependencies.settings.read(tenantContext(request, dependencies.botId), params.key);
    },
  );

  app.put(
    "/v1/guilds/:guildId/settings/:key",
    {
      config: { authorization: { kind: "tenant", scope: "settings:write" } },
      schema: {
        operationId: "updateGuildSetting",
        tags: ["Settings"],
        summary: "Validate and update one setting through the registry audit path.",
        params: settingParamsSchema,
        security: [{ sessionCookie: [], csrfToken: [] }, { bearerKey: [] }],
        body: {
          type: "object",
          additionalProperties: true,
          required: ["value", "expectedVersion"],
          properties: {
            value: {},
            expectedVersion: { type: "string", maxLength: 191 },
            reason: { type: "string", maxLength: 500 },
          },
        },
        response: {
          200: { type: "object", additionalProperties: true },
          409: publicProblemSchema,
          422: publicProblemSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { key: string };
      requireSettingPermission(request, settingDefinition(dependencies, params.key));
      const parsed = parseInput(settingUpdateSchema, request.body);
      const input = {
        value: parsed.value,
        expectedVersion: parsed.expectedVersion,
        ...(parsed.reason !== undefined ? { reason: parsed.reason } : {}),
      };
      return dependencies.settings.update(
        tenantContext(request, dependencies.botId),
        params.key,
        input,
      );
    },
  );

  app.get(
    "/v1/guilds/:guildId/audit",
    {
      config: { authorization: { kind: "tenant", scope: "settings:read" } },
      schema: {
        operationId: "listGuildAudit",
        tags: ["Audit"],
        summary: "List append-only settings audit entries for one server.",
        params: guildParamsSchema,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            cursor: { type: "string", maxLength: 191 },
            limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
            setting_key: { type: "string", maxLength: 191 },
            source: { type: "string", maxLength: 64 },
          },
        },
        security: [{ sessionCookie: [] }, { bearerKey: [] }],
        response: {
          200: {
            type: "array",
            items: { type: "object", additionalProperties: true },
          },
        },
      },
    },
    async (request) => {
      const query = parseInput(auditQuerySchema, request.query);
      return dependencies.settings.audit(tenantContext(request, dependencies.botId), {
        limit: query.limit,
        ...(query.setting_key !== undefined ? { settingKey: query.setting_key } : {}),
        ...(query.source !== undefined ? { source: query.source } : {}),
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      });
    },
  );

  app.post(
    "/v1/guilds/:guildId/audit/:id/undo",
    {
      config: { authorization: { kind: "tenant", scope: "settings:write" } },
      schema: {
        operationId: "undoGuildAuditEntry",
        tags: ["Audit"],
        summary: "Undo one setting change through the same registry write path.",
        params: auditParamsSchema,
        security: [{ sessionCookie: [], csrfToken: [] }, { bearerKey: [] }],
        body: {
          type: "object",
          additionalProperties: false,
          required: ["expectedCreatedAt"],
          properties: { expectedCreatedAt: { type: "string", format: "date-time" } },
        },
        response: {
          200: { type: "object", additionalProperties: true },
          404: publicProblemSchema,
          409: publicProblemSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { id: string };
      const input = parseInput(auditUndoSchema, request.body);
      return dependencies.settings.undo(
        tenantContext(request, dependencies.botId),
        params.id,
        input.expectedCreatedAt,
      );
    },
  );

  app.get(
    "/v1/setup/:token",
    {
      config: { authorization: { kind: "session" } },
      schema: {
        operationId: "getSetupInvitation",
        tags: ["Setup"],
        summary: "Read the one-use owner-bound web setup invitation.",
        params: {
          type: "object",
          additionalProperties: false,
          required: ["token"],
          properties: { token: { type: "string", minLength: 32, maxLength: 256 } },
        },
        security: [{ sessionCookie: [] }],
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async (request) => {
      if (request.principal?.kind !== "session") {
        throw new ApiHttpError(401, "authentication_required", "A Discord session is required.");
      }
      return dependencies.setup.invitation(
        (request.params as { token: string }).token,
        request.principal.user.id,
      );
    },
  );
}

function settingDefinition(dependencies: ApiDependencies, key: string): WebSetting {
  for (const module of dependencies.manifest.modules) {
    const setting = module.settings.find((candidate) => candidate.key === key);
    if (setting) {
      return setting;
    }
  }
  throw new ApiHttpError(404, "setting_not_found", "The setting was not found.");
}

function requireSettingPermission(request: FastifyRequest, setting: WebSetting): void {
  if (setting.scope !== "guild") {
    throw forbidden("This setting requires a more specific target than a server.");
  }
  if (request.principal?.kind === "api-key") {
    if (setting.permission && setting.permission !== "manage_server") {
      throw forbidden("API keys cannot change protected settings.");
    }
    return;
  }
  const permission = setting.permission ?? "manage_server";
  if (permission === "manage_server") {
    return;
  }
  if (permission === "administrator" && request.guildAuthorization?.administrator) {
    return;
  }
  if (permission === "owner" && request.guildAuthorization?.guild.owner) {
    return;
  }
  throw forbidden(`The "${permission}" permission cannot be verified for this setting.`);
}
