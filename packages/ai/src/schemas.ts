import { z } from "zod";

import type { JsonValue } from "@openbotia/core";
import type { AiToolDefinition } from "./types.js";
import { AiProposalValidationError } from "./errors.js";

export const aiJsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(aiJsonValueSchema),
    z.record(z.string(), aiJsonValueSchema),
  ]),
);

export const settingChangeProposalSchema = z
  .object({
    kind: z.literal("setting"),
    proposalId: z.string().min(1).max(64),
    feature: z.string().trim().min(1).max(64),
    settingKey: z.string().trim().min(1).max(191),
    newValue: aiJsonValueSchema,
    explanation: z.string().trim().min(8).max(1_000),
    dangerous: z.boolean().optional(),
  })
  .strict();

export const workflowActionProposalSchema = z
  .object({
    type: z.string().trim().min(1).max(64),
    parameters: z.record(z.string(), aiJsonValueSchema),
    explanation: z.string().trim().min(8).max(500),
  })
  .strict();

export const workflowProposalSchema = z
  .object({
    kind: z.literal("workflow"),
    proposalId: z.string().min(1).max(64),
    feature: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(80),
    trigger: z.string().trim().min(1).max(100),
    actions: z.array(workflowActionProposalSchema).min(1).max(25),
    explanation: z.string().trim().min(8).max(1_000),
    dangerous: z.boolean().optional(),
  })
  .strict();

export const proposedChangesSchema = z
  .object({
    summary: z.string().trim().min(8).max(1_000),
    changes: z
      .array(z.union([settingChangeProposalSchema, workflowProposalSchema]))
      .min(1)
      .max(100),
  })
  .strict();

export const assistantToolProposalSchema = z.discriminatedUnion("name", [
  z
    .object({
      id: z.string().min(1).max(128),
      name: z.literal("propose_changes"),
      arguments: proposedChangesSchema,
    })
    .strict(),
  z
    .object({
      id: z.string().min(1).max(128),
      name: z.literal("propose_workflow"),
      arguments: workflowProposalSchema,
    })
    .strict(),
]);

export type SettingChangeProposal = z.infer<typeof settingChangeProposalSchema>;
export type WorkflowProposal = z.infer<typeof workflowProposalSchema>;
export type AssistantProposalChange = z.infer<
  typeof settingChangeProposalSchema | typeof workflowProposalSchema
>;
export type ProposedChanges = z.infer<typeof proposedChangesSchema>;
export type AssistantToolProposal = z.infer<typeof assistantToolProposalSchema>;

export function validateAssistantToolProposal(input: unknown): AssistantToolProposal {
  const parsed = assistantToolProposalSchema.safeParse(input);
  if (!parsed.success) {
    throw new AiProposalValidationError(
      parsed.error.issues.map((issue) => `${issue.path.join(".") || "proposal"}: ${issue.message}`),
    );
  }
  return parsed.data;
}

export const assistantToolDefinitions: readonly AiToolDefinition[] = [
  {
    name: "propose_changes",
    description:
      "Propose a validated batch of setting changes for the person to review. It never applies changes.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["summary", "changes"],
      properties: {
        summary: { type: "string", minLength: 8, maxLength: 1_000 },
        changes: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: {
            oneOf: [
              {
                type: "object",
                additionalProperties: false,
                required: [
                  "kind",
                  "proposalId",
                  "feature",
                  "settingKey",
                  "newValue",
                  "explanation",
                ],
                properties: {
                  kind: { const: "setting" },
                  proposalId: { type: "string", minLength: 1, maxLength: 64 },
                  feature: { type: "string", minLength: 1, maxLength: 64 },
                  settingKey: { type: "string", minLength: 1, maxLength: 191 },
                  newValue: {},
                  explanation: { type: "string", minLength: 8, maxLength: 1_000 },
                  dangerous: { type: "boolean" },
                },
              },
              {
                type: "object",
                additionalProperties: false,
                required: [
                  "kind",
                  "proposalId",
                  "feature",
                  "name",
                  "trigger",
                  "actions",
                  "explanation",
                ],
                properties: {
                  kind: { const: "workflow" },
                  proposalId: { type: "string", minLength: 1, maxLength: 64 },
                  feature: { type: "string", minLength: 1, maxLength: 64 },
                  name: { type: "string", minLength: 1, maxLength: 80 },
                  trigger: { type: "string", minLength: 1, maxLength: 100 },
                  actions: {
                    type: "array",
                    minItems: 1,
                    maxItems: 25,
                    items: {
                      type: "object",
                      additionalProperties: false,
                      required: ["type", "parameters", "explanation"],
                      properties: {
                        type: { type: "string", minLength: 1, maxLength: 64 },
                        parameters: {
                          type: "object",
                          additionalProperties: {},
                        },
                        explanation: { type: "string", minLength: 8, maxLength: 500 },
                      },
                    },
                  },
                  explanation: { type: "string", minLength: 8, maxLength: 1_000 },
                  dangerous: { type: "boolean" },
                },
              },
            ],
          },
        },
      },
    },
  },
  {
    name: "propose_workflow",
    description: "Propose one workflow for review. It never installs or starts the workflow.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "proposalId", "feature", "name", "trigger", "actions", "explanation"],
      properties: {
        kind: { const: "workflow" },
        proposalId: { type: "string", minLength: 1, maxLength: 64 },
        feature: { type: "string", minLength: 1, maxLength: 64 },
        name: { type: "string", minLength: 1, maxLength: 80 },
        trigger: { type: "string", minLength: 1, maxLength: 100 },
        actions: {
          type: "array",
          minItems: 1,
          maxItems: 25,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["type", "parameters", "explanation"],
            properties: {
              type: { type: "string", minLength: 1, maxLength: 64 },
              parameters: {
                type: "object",
                additionalProperties: {},
              },
              explanation: { type: "string", minLength: 8, maxLength: 500 },
            },
          },
        },
        explanation: { type: "string", minLength: 8, maxLength: 1_000 },
        dangerous: { type: "boolean" },
      },
    },
  },
];
