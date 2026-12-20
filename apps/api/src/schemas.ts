import { z } from "zod";

import type { JsonValue } from "@openbotia/sdk";

import { ApiHttpError } from "./errors.js";

export const publicProblemSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error"],
  properties: {
    error: {
      type: "object",
      additionalProperties: false,
      required: ["code", "message", "requestId"],
      properties: {
        code: { type: "string" },
        message: { type: "string" },
        requestId: { type: "string" },
        field: { type: "string" },
      },
    },
  },
} as const;

export const guildParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["guildId"],
  properties: {
    guildId: {
      type: "string",
      pattern: "^[0-9]{2,20}$",
      maxLength: 20,
    },
  },
} as const;

export const idParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: {
    id: { type: "string", minLength: 1, maxLength: 191 },
  },
} as const;

export const ticketParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["guildId", "ticketId"],
  properties: {
    guildId: guildParamsSchema.properties.guildId,
    ticketId: { type: "string", minLength: 1, maxLength: 191 },
  },
} as const;

export const giveawayParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["guildId", "giveawayId"],
  properties: {
    guildId: guildParamsSchema.properties.guildId,
    giveawayId: { type: "string", minLength: 1, maxLength: 191 },
  },
} as const;

export const paginationQuerySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    cursor: { type: "string", maxLength: 191 },
    limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
  },
} as const;

export const noBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {},
} as const;

const jsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.string().max(65_536),
    z.boolean(),
    z.number().finite(),
    z.array(jsonValue).max(1_000),
    z.record(z.string().max(191), jsonValue),
  ]),
);

export const settingUpdateSchema = z
  .object({
    value: jsonValue,
    expectedVersion: z.string().min(1).max(191),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const auditUndoSchema = z
  .object({
    expectedCreatedAt: z.iso.datetime(),
  })
  .strict();

export const listQuerySchema = z
  .object({
    cursor: z.string().max(191).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const auditQuerySchema = listQuerySchema.extend({
  setting_key: z.string().min(1).max(191).optional(),
  source: z.string().min(1).max(64).optional(),
});

export const commandQuerySchema = z
  .object({
    q: z.string().trim().max(200).optional(),
    module: z.string().max(64).optional(),
    permission: z.string().max(64).optional(),
  })
  .strict();

export const oauthCallbackSchema = z
  .object({
    code: z.string().min(1).max(2_048),
    state: z.string().min(16).max(256),
  })
  .strict();

export const oauthStartQuerySchema = z
  .object({
    return_to: z
      .string()
      .max(500)
      .refine((value) => value.startsWith("/") && !value.startsWith("//"), {
        message: "return_to must be a relative local path.",
      })
      .optional(),
  })
  .strict();

export const ticketReplySchema = z
  .object({
    content: z.string().trim().min(1).max(4_000),
  })
  .strict();

export const ticketCloseSchema = z
  .object({
    reason: z.string().trim().min(1).max(1_000).optional(),
  })
  .strict();

export const giveawayCreateSchema = z
  .object({
    prize: z.string().trim().min(1).max(500),
    endsAt: z.iso.datetime(),
    winnerCount: z.number().int().min(1).max(100),
    channelId: z
      .string()
      .regex(/^[0-9]{2,20}$/)
      .optional(),
    description: z.string().trim().max(4_000).optional(),
  })
  .strict();

export const giveawayUpdateSchema = z
  .object({
    prize: z.string().trim().min(1).max(500).optional(),
    endsAt: z.iso.datetime().optional(),
    winnerCount: z.number().int().min(1).max(100).optional(),
    channelId: z
      .string()
      .regex(/^[0-9]{2,20}$/)
      .optional(),
    description: z.string().trim().max(4_000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one giveaway field is required.",
  });

export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiHttpError(
      422,
      "validation_failed",
      issue?.message ?? "The request body is invalid.",
      issue?.path.length ? { field: issue.path.join(".") } : {},
    );
  }
  return result.data;
}
