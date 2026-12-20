import type { FastifyInstance } from "fastify";

import type { ApiDependencies } from "../domain.js";
import { tenantContext } from "../domain.js";
import {
  giveawayCreateSchema,
  giveawayParamsSchema,
  giveawayUpdateSchema,
  listQuerySchema,
  noBodySchema,
  parseInput,
  publicProblemSchema,
  ticketCloseSchema,
  ticketParamsSchema,
  ticketReplySchema,
} from "../schemas.js";

export async function registerDeveloperRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): Promise<void> {
  app.get(
    "/v1/guilds/:guildId/tickets",
    {
      config: {
        authorization: { kind: "tenant", scope: "tickets:read", access: "member" },
      },
      schema: {
        operationId: "listTickets",
        tags: ["Tickets"],
        summary: "List tickets available to this member or scoped API key.",
        security: [{ sessionCookie: [] }, { bearerKey: [] }],
        params: {
          type: "object",
          additionalProperties: false,
          required: ["guildId"],
          properties: { guildId: { type: "string", pattern: "^[0-9]{2,20}$" } },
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
      const query = parseInput(listQuerySchema, request.query);
      return dependencies.tickets.list(tenantContext(request, dependencies.botId), {
        limit: query.limit,
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      });
    },
  );

  app.get("/v1/guilds/:guildId/tickets/:ticketId", ticketReadOptions(), async (request) =>
    dependencies.tickets.get(
      tenantContext(request, dependencies.botId),
      (request.params as { ticketId: string }).ticketId,
    ),
  );

  app.get(
    "/v1/guilds/:guildId/tickets/:ticketId/transcript",
    {
      ...ticketReadOptions(),
      config: {
        authorization: {
          kind: "tenant",
          scope: "tickets:transcript",
          access: "member",
        },
      },
      schema: {
        operationId: "getTicketTranscript",
        tags: ["Tickets"],
        summary: "Read a private transcript after participant or staff authorization.",
        security: [{ sessionCookie: [] }, { bearerKey: ["tickets:transcript"] }],
        params: ticketParamsSchema,
        response: {
          200: { type: "object", additionalProperties: true },
          404: publicProblemSchema,
        },
      },
    },
    async (request) =>
      dependencies.tickets.transcript(
        tenantContext(request, dependencies.botId),
        (request.params as { ticketId: string }).ticketId,
      ),
  );

  app.post(
    "/v1/guilds/:guildId/tickets/:ticketId/reply",
    {
      config: {
        authorization: { kind: "tenant", scope: "tickets:write", access: "member" },
      },
      schema: {
        operationId: "replyToTicket",
        tags: ["Tickets"],
        summary: "Post a reply through the owning ticket service.",
        params: ticketParamsSchema,
        security: [{ sessionCookie: [], csrfToken: [] }, { bearerKey: [] }],
        body: {
          type: "object",
          additionalProperties: false,
          required: ["content"],
          properties: { content: { type: "string", minLength: 1, maxLength: 4_000 } },
        },
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async (request) => {
      const params = request.params as { ticketId: string };
      const body = parseInput(ticketReplySchema, request.body);
      return dependencies.tickets.reply(
        tenantContext(request, dependencies.botId),
        params.ticketId,
        body.content,
      );
    },
  );

  app.post(
    "/v1/guilds/:guildId/tickets/:ticketId/claim",
    ticketActionOptions("claimTicket", "Claim one ticket."),
    async (request) =>
      dependencies.tickets.claim(
        tenantContext(request, dependencies.botId),
        (request.params as { ticketId: string }).ticketId,
      ),
  );

  app.post(
    "/v1/guilds/:guildId/tickets/:ticketId/close",
    {
      ...ticketActionOptions("closeTicket", "Close one ticket and record the reason."),
      schema: {
        operationId: "closeTicket",
        tags: ["Tickets"],
        summary: "Close one ticket and record the reason.",
        params: ticketParamsSchema,
        security: [{ sessionCookie: [], csrfToken: [] }, { bearerKey: [] }],
        body: {
          type: "object",
          additionalProperties: false,
          properties: { reason: { type: "string", maxLength: 1_000 } },
        },
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async (request) => {
      const params = request.params as { ticketId: string };
      const body = parseInput(ticketCloseSchema, request.body);
      return dependencies.tickets.close(
        tenantContext(request, dependencies.botId),
        params.ticketId,
        body.reason,
      );
    },
  );

  app.post(
    "/v1/guilds/:guildId/tickets/:ticketId/reopen",
    ticketActionOptions("reopenTicket", "Reopen one closed ticket."),
    async (request) =>
      dependencies.tickets.reopen(
        tenantContext(request, dependencies.botId),
        (request.params as { ticketId: string }).ticketId,
      ),
  );

  app.get(
    "/v1/guilds/:guildId/giveaways",
    {
      config: {
        authorization: { kind: "tenant", scope: "giveaways:read" },
      },
      schema: {
        operationId: "listGiveaways",
        tags: ["Giveaways"],
        summary: "List giveaways for an authorized server.",
        params: {
          type: "object",
          additionalProperties: false,
          required: ["guildId"],
          properties: { guildId: ticketParamsSchema.properties["guildId"] },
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
      const query = parseInput(listQuerySchema, request.query);
      return dependencies.giveaways.list(tenantContext(request, dependencies.botId), {
        limit: query.limit,
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      });
    },
  );

  app.post(
    "/v1/guilds/:guildId/giveaways",
    {
      config: {
        authorization: { kind: "tenant", scope: "giveaways:write" },
      },
      schema: {
        operationId: "createGiveaway",
        tags: ["Giveaways"],
        summary: "Create one giveaway through the owning giveaway service.",
        params: {
          type: "object",
          additionalProperties: false,
          required: ["guildId"],
          properties: { guildId: ticketParamsSchema.properties["guildId"] },
        },
        body: {
          type: "object",
          additionalProperties: false,
          required: ["prize", "endsAt", "winnerCount"],
          properties: {
            prize: { type: "string", minLength: 1, maxLength: 500 },
            endsAt: { type: "string", format: "date-time" },
            winnerCount: { type: "integer", minimum: 1, maximum: 100 },
            channelId: { type: "string", pattern: "^[0-9]{2,20}$" },
            description: { type: "string", maxLength: 4_000 },
          },
        },
        security: [{ sessionCookie: [], csrfToken: [] }, { bearerKey: [] }],
        response: { 201: { type: "object", additionalProperties: true } },
      },
    },
    async (request, reply) => {
      const body = parseInput(giveawayCreateSchema, request.body);
      const giveaway = await dependencies.giveaways.create(
        tenantContext(request, dependencies.botId),
        {
          prize: body.prize,
          endsAt: body.endsAt,
          winnerCount: body.winnerCount,
          ...(body.channelId !== undefined ? { channelId: body.channelId } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
        },
      );
      return reply.status(201).send(giveaway);
    },
  );

  app.get(
    "/v1/guilds/:guildId/giveaways/:giveawayId",
    giveawayReadOptions("getGiveaway", "Read one giveaway."),
    async (request) =>
      dependencies.giveaways.get(
        tenantContext(request, dependencies.botId),
        (request.params as { giveawayId: string }).giveawayId,
      ),
  );

  app.patch(
    "/v1/guilds/:guildId/giveaways/:giveawayId",
    {
      config: {
        authorization: { kind: "tenant", scope: "giveaways:write" },
      },
      schema: {
        operationId: "updateGiveaway",
        tags: ["Giveaways"],
        summary: "Update a giveaway that has not ended.",
        params: giveawayParamsSchema,
        security: [{ sessionCookie: [], csrfToken: [] }, { bearerKey: [] }],
        body: {
          type: "object",
          additionalProperties: false,
          minProperties: 1,
          properties: {
            prize: { type: "string", minLength: 1, maxLength: 500 },
            endsAt: { type: "string", format: "date-time" },
            winnerCount: { type: "integer", minimum: 1, maximum: 100 },
            channelId: { type: "string", pattern: "^[0-9]{2,20}$" },
            description: { type: "string", maxLength: 4_000 },
          },
        },
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async (request) => {
      const params = request.params as { giveawayId: string };
      const body = parseInput(giveawayUpdateSchema, request.body);
      return dependencies.giveaways.update(
        tenantContext(request, dependencies.botId),
        params.giveawayId,
        {
          ...(body.prize !== undefined ? { prize: body.prize } : {}),
          ...(body.endsAt !== undefined ? { endsAt: body.endsAt } : {}),
          ...(body.winnerCount !== undefined ? { winnerCount: body.winnerCount } : {}),
          ...(body.channelId !== undefined ? { channelId: body.channelId } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
        },
      );
    },
  );

  app.get(
    "/v1/guilds/:guildId/giveaways/:giveawayId/entries",
    giveawayReadOptions("listGiveawayEntries", "List entries for one giveaway."),
    async (request) => {
      const params = request.params as { giveawayId: string };
      const query = parseInput(listQuerySchema, request.query);
      return dependencies.giveaways.entries(
        tenantContext(request, dependencies.botId),
        params.giveawayId,
        { limit: query.limit, ...(query.cursor !== undefined ? { cursor: query.cursor } : {}) },
      );
    },
  );

  app.post(
    "/v1/guilds/:guildId/giveaways/:giveawayId/end",
    giveawayActionOptions("endGiveaway", "End one giveaway."),
    async (request) =>
      dependencies.giveaways.end(
        tenantContext(request, dependencies.botId),
        (request.params as { giveawayId: string }).giveawayId,
      ),
  );

  app.post(
    "/v1/guilds/:guildId/giveaways/:giveawayId/reroll",
    giveawayActionOptions("rerollGiveaway", "Reroll one ended giveaway."),
    async (request) =>
      dependencies.giveaways.reroll(
        tenantContext(request, dependencies.botId),
        (request.params as { giveawayId: string }).giveawayId,
      ),
  );

  app.post(
    "/v1/guilds/:guildId/giveaways/:giveawayId/cancel",
    giveawayActionOptions("cancelGiveaway", "Cancel one giveaway."),
    async (request) =>
      dependencies.giveaways.cancel(
        tenantContext(request, dependencies.botId),
        (request.params as { giveawayId: string }).giveawayId,
      ),
  );
}

function ticketReadOptions() {
  return {
    config: {
      authorization: { kind: "tenant" as const, scope: "tickets:read", access: "member" as const },
    },
    schema: {
      operationId: "getTicket",
      tags: ["Tickets"],
      summary: "Read one ticket after participant or staff authorization.",
      security: [{ sessionCookie: [] }, { bearerKey: [] }],
      params: ticketParamsSchema,
      response: { 200: { type: "object", additionalProperties: true } },
    },
  };
}

function ticketActionOptions(operationId: string, summary: string) {
  return {
    config: {
      authorization: { kind: "tenant" as const, scope: "tickets:write", access: "member" as const },
    },
    schema: {
      operationId,
      tags: ["Tickets"],
      summary,
      params: ticketParamsSchema,
      security: [{ sessionCookie: [], csrfToken: [] }, { bearerKey: [] }],
      body: noBodySchema,
      response: { 200: { type: "object", additionalProperties: true } },
    },
  };
}

function giveawayReadOptions(operationId: string, summary: string) {
  return {
    config: {
      authorization: { kind: "tenant" as const, scope: "giveaways:read" },
    },
    schema: {
      operationId,
      tags: ["Giveaways"],
      summary,
      params: giveawayParamsSchema,
      security: [{ sessionCookie: [] }, { bearerKey: [] }],
      response: {
        200:
          operationId === "listGiveawayEntries"
            ? {
                type: "array",
                items: { type: "object", additionalProperties: true },
              }
            : { type: "object", additionalProperties: true },
      },
    },
  };
}

function giveawayActionOptions(operationId: string, summary: string) {
  return {
    config: {
      authorization: { kind: "tenant" as const, scope: "giveaways:write" },
    },
    schema: {
      operationId,
      tags: ["Giveaways"],
      summary,
      params: giveawayParamsSchema,
      security: [{ sessionCookie: [], csrfToken: [] }, { bearerKey: [] }],
      body: noBodySchema,
      response: { 200: { type: "object", additionalProperties: true } },
    },
  };
}
